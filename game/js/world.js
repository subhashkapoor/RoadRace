// The Cloudsea Meadows course: terrain, road, walls, gate city, finish line, sky, clouds and streamed grass.
// Everything on the road is addressed in track coordinates (s = distance along the road, d = lateral offset, +d = rider's left).
import * as THREE from 'three';
import { mulberry32, fbm, ridged, vnoise, smooth, clamp, lerp, GLSL_NOISE } from './noise.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
export const HW = 4.2;   // half road width
export const SH = 1.8;   // shoulder width

const rand = mulberry32(2024);
export const world = { L: 0, sGate: 0, sFinish: 0, sGrid: 34, gatePos: new V3(), snowY: 260 };

/* ---------------- shape of the land ---------------- */
const CTRL = [[600, 1000], [520, 850], [380, 760], [250, 780], [120, 700], [90, 560], [200, 450], [330, 380], [360, 240], [250, 130], [100, 120], [-20, 40], [-60, -100], [20, -220], [150, -300], [170, -440], [60, -540], [-80, -560], [-180, -660], [-170, -800], [-100, -930]];

function heightCore(x, z) {
  let h = 40 + (fbm(x * .0028 + 11.3, z * .0028 + 7.1, 5) - .5) * 90 + (fbm(x * .014 + 3, z * .014 + 5, 3) - .5) * 10;
  h += smooth(1100, -1100, z) * 110;            // the course climbs north
  h -= smooth(-330, -620, x) * 160;             // western valley that holds the cloud sea
  return h;
}
function heightExtra(x, z) {
  const pk = Math.max(smooth(-950, -1180, z), smooth(800, 1100, x) * .85, smooth(-700, -1000, x));
  const edge = smooth(1000, 1200, Math.max(Math.abs(x), Math.abs(z)));
  const r = ridged(x * .0032 + 3.7, z * .0032 + 9.2, 5);
  return r * 330 * pk + edge * (80 + r * 260);
}

/* ---------------- road ---------------- */
const N = 8000;          // fine samples for placing things on the road
const NS_STEP = 4;       // every 4th sample is used for nearest-road queries
const CELL = 45;
const RP = [], RT = [], RN = [];
const grid = new Map();
const gkey = (ix, iz) => (ix + 500) * 1000 + (iz + 500);

export const mkF = () => ({ p: new V3(), t: new V3(), n: new V3() });
export function frameAt(s, o) {
  const f = clamp(s / world.L, 0, 1) * (N - 1);
  const i = Math.min(N - 2, Math.floor(f)), a = f - i;
  o.p.copy(RP[i]).lerp(RP[i + 1], a);
  o.t.copy(RT[i]).lerp(RT[i + 1], a).normalize();
  o.n.copy(RN[i]).lerp(RN[i + 1], a).normalize();
  return o;
}
export function nearestRoad(x, z) {
  const ix = Math.floor(x / CELL), iz = Math.floor(z / CELL);
  let best = Infinity, bi = -1;
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const arr = grid.get(gkey(ix + dx, iz + dz)); if (!arr) continue;
    for (const i of arr) { const p = RP[i]; const dd = (p.x - x) ** 2 + (p.z - z) ** 2; if (dd < best) { best = dd; bi = i; } }
  }
  if (bi < 0) return null;
  return { dist: Math.sqrt(best), y: RP[bi].y, s: bi / (N - 1) * world.L };
}
function flattenInner(s) {
  if (Math.abs(s - world.sGate) < 45) return 24;
  if (Math.abs(s - world.sFinish) < 30) return 16;
  return 8.5;
}
export function terrainHeight(x, z) {
  let h = heightCore(x, z) + heightExtra(x, z);
  const r = nearestRoad(x, z);
  if (r) { const inner = flattenInner(r.s); const t = smooth(inner, inner + 22, r.dist); h = (r.y - .35) * (1 - t) + h * t; }
  return h;
}
/** Height of whatever a rider would land on: the road surface on the road, terrain elsewhere. */
export function groundY(x, z) {
  const r = nearestRoad(x, z);
  if (r && r.dist < HW + SH) return r.y;
  return terrainHeight(x, z);
}

function buildRoadPath() {
  const c2 = new THREE.CatmullRomCurve3(CTRL.map(([x, z]) => new V3(x, 0, z)), false, 'centripetal');
  const pts = c2.getSpacedPoints(800);
  let ys = pts.map((p) => Math.max(30, heightCore(p.x, p.z)));
  for (let pass = 0; pass < 8; pass++) {
    const nx = ys.slice();
    for (let i = 0; i < ys.length; i++) { let s = 0; for (let k = -6; k <= 6; k++) s += ys[clamp(i + k, 0, ys.length - 1)]; nx[i] = s / 13; }
    ys = nx;
  }
  pts.forEach((p, i) => (p.y = ys[i]));
  const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal');
  curve.arcLengthDivisions = 12000;
  world.L = curve.getLength();
  for (let i = 0; i < N; i++) {
    const u = i / (N - 1);
    const p = curve.getPointAt(u), t = curve.getTangentAt(u);
    RP.push(p); RT.push(t); RN.push(new V3(t.z, 0, -t.x).normalize());
    if (i % NS_STEP === 0 || i === N - 1) {
      const k = gkey(Math.floor(p.x / CELL), Math.floor(p.z / CELL));
      if (!grid.has(k)) grid.set(k, []);
      grid.get(k).push(i);
    }
  }
  world.sGate = .88 * world.L;
  world.sFinish = world.L - 34;
}

/* ---------------- walls (things you can be kicked into) ---------------- */
export const WALLS = [[.07, .13, -1], [.2, .27, 1], [.36, .42, -1], [.5, .58, 1], [.64, .71, -1], [.77, .83, 1]];
/** Which side of the road has a wall at s: +1 left, -1 right, 0 none. */
export function wallSideAt(s) {
  const f = s / world.L;
  for (const [a, b, side] of WALLS) if (f >= a && f <= b) return side;
  return 0;
}

/* ---------------- textures & materials ---------------- */
let anisotropy = 8;
function canvasTex(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = anisotropy;
  return t;
}
const std = (color, rough = .85, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
export let softTex, puffTex, stoneTex, checkerTex;
let roadMaps;
function makeTextures() {
  softTex = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(.4, 'rgba(255,255,255,.55)'); r.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
  puffTex = canvasTex(256, 256, (g, w) => {
    for (let i = 0; i < 30; i++) {
      const a = rand() * Math.PI * 2, d = rand() * w * .26, x = w / 2 + Math.cos(a) * d, y = w / 2 + Math.sin(a) * d * .6, r = w * (.12 + rand() * .16);
      const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, w);
    }
  });
  roadMaps = makeRoadMaps();
  stoneTex = canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#9b97a3'; g.fillRect(0, 0, w, h);
    for (let y = 0, r = 0; y < h; y += 16, r++) for (let x = (r % 2) * 20 - 20; x < w; x += 40) { const v = 130 + rand() * 40 | 0; g.fillStyle = `rgb(${v},${v - 4},${v + 6})`; g.fillRect(x + 1, y + 1, 38, 14); }
    for (let i = 0; i < 26; i++) { g.fillStyle = rand() < .25 ? '#e9b36a' : '#2a2830'; g.fillRect(rand() * (w - 20), rand() * (h - 40), 9, 18); }
    const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, 'rgba(40,50,35,.35)'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  });
  checkerTex = canvasTex(512, 64, (g, w, h) => {
    for (let x = 0; x < w; x += 32) for (let y = 0; y < h; y += 32) { g.fillStyle = ((x + y) / 32) % 2 ? '#f4efe6' : '#15161a'; g.fillRect(x, y, 32, 32); }
    g.fillStyle = '#ff7a1a'; g.fillRect(w * .3, 0, w * .4, h);
    g.fillStyle = '#1a0d02'; g.font = 'bold 44px "Bebas Neue", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('FINISH', w / 2, h / 2 + 2);
  });
}


/* ---------------- road surface: packed dirt with ruts, pebbles and cracks ---------------- */
// One texture spans the full road width (u: left shoulder -> right shoulder, 12 m) and 24 m along (v).
const ROAD_W = 512, ROAD_H = 1024;
function makeRoadMaps() {
  const W = ROAD_W, H = ROAD_H, r = mulberry32(77);
  const hgt = new Float32Array(W * H), rough = new Float32Array(W * H), col = new Float32Array(W * H * 3);
  const tn = (x, y, f, o) => { const t = y / H; return fbm(x * f, y * f, o) * (1 - t) + fbm(x * f, (y - H) * f, o) * t; }; // tiles along v
  const edgeU = SH / (2 * (HW + SH));
  const ruts = [-2.7, -1.0, 1.0, 2.7].map((d) => .5 - d / (2 * (HW + SH)));
  const dirt = [.40, .35, .30], packed = [.30, .27, .25], gravel = [.50, .47, .43], verge = [.33, .31, .22], moss = [.26, .30, .16];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x, u = x / W;
    const n1 = tn(x, y, .008, 3), n2 = tn(x, y, .045, 2), grain = tn(x, y, .4, 2);
    const edge = Math.min(u, 1 - u) + (n2 - .5) * .025;
    const road = smooth(edgeU - .015, edgeU + .02, edge);
    let rut = 0;
    for (const ru of ruts) { const c = ru + Math.sin(y / H * PI2 * 2 + ru * 9) * .006; rut = Math.max(rut, Math.exp(-(((u - c) / .022) ** 2))); }
    rut *= road;
    const stain = smooth(.6, .72, n1) * road;
    let c0 = mixc(dirt, packed, n1 * .8), c1 = mixc(c0, packed, rut * .7);
    c1 = mixc(c1, [.2, .19, .19], stain * .5);
    c1 = mixc(c1, gravel, smooth(.62, .8, n2) * (1 - rut) * road * .5);
    const shoulder = mixc(verge, moss, smooth(.4, .7, n1));
    c1 = mixc(shoulder, c1, road);
    const g = .86 + grain * .28;
    col[i * 3] = c1[0] * g; col[i * 3 + 1] = c1[1] * g; col[i * 3 + 2] = c1[2] * g;
    hgt[i] = -rut * .9 + (grain - .5) * .5 + (n2 - .5) * .5 + (1 - road) * (grain - .5) * .8 - stain * .15;
    rough[i] = .97 - rut * .07 - stain * .1;
    rough[i] = rough[i] * road + .96 * (1 - road);
  }
  // pebbles, fewer in the ruts
  for (let k = 0; k < 11000; k++) {
    const cx = (.08 + r() * .84) * W, cy = r() * H, rr = .8 + r() ** 2 * 2.6, u = cx / W;
    let inRut = false; for (const ru of ruts) if (Math.abs(u - ru) < .025) inRut = true;
    if (inRut && r() < .85) continue;
    const shade = .7 + r() * .7;
    for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) {
      const d = Math.hypot(dx, dy) / rr; if (d > 1) continue;
      const px = Math.round(cx + dx), py = ((Math.round(cy + dy) % H) + H) % H; if (px < 0 || px >= W) continue;
      const i = py * W + px, f = 1 - d * d;
      hgt[i] += f * 1.3; rough[i] = Math.min(rough[i], .88);
      for (let ch = 0; ch < 3; ch++) col[i * 3 + ch] = col[i * 3 + ch] * (1 - f * .6) + .42 * shade * f * .6;
    }
  }
  // hairline cracks
  for (let k = 0; k < 60; k++) {
    let x = (.2 + r() * .6) * W, y = r() * H, a = r() * PI2;
    for (let st = 0; st < 40 + r() * 80; st++) {
      a += (r() - .5) * .7; x += Math.cos(a); y += Math.sin(a) * 1.5;
      const px = Math.round(x), py = ((Math.round(y) % H) + H) % H; if (px < 0 || px >= W) break;
      const i = py * W + px; hgt[i] -= 1.1; col[i * 3] *= .55; col[i * 3 + 1] *= .55; col[i * 3 + 2] *= .55;
    }
  }
  const mk = (fill, srgb) => {
    const c = document.createElement('canvas'); c.width = W; c.height = H;
    const g = c.getContext('2d'), img = g.createImageData(W, H);
    fill(img.data); g.putImageData(img, 0, 0);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.ClampToEdgeWrapping; t.wrapT = THREE.RepeatWrapping; t.anisotropy = anisotropy;
    return t;
  };
  const map = mk((d) => { for (let i = 0; i < W * H; i++) { d[i * 4] = clamp(col[i * 3], 0, 1) * 255; d[i * 4 + 1] = clamp(col[i * 3 + 1], 0, 1) * 255; d[i * 4 + 2] = clamp(col[i * 3 + 2], 0, 1) * 255; d[i * 4 + 3] = 255; } }, true);
  const normalMap = mk((d) => {
    const S = 2.2;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const i = y * W + x, xl = Math.max(0, x - 1), xr = Math.min(W - 1, x + 1), yu = (y + H - 1) % H, yd = (y + 1) % H;
      const dx = (hgt[y * W + xr] - hgt[y * W + xl]) * S, dy = (hgt[yd * W + x] - hgt[yu * W + x]) * S;
      const l = Math.hypot(dx, dy, 1);
      d[i * 4] = (-dx / l * .5 + .5) * 255; d[i * 4 + 1] = (-dy / l * .5 + .5) * 255; d[i * 4 + 2] = (1 / l * .5 + .5) * 255; d[i * 4 + 3] = 255;
    }
  }, false);
  const roughnessMap = mk((d) => { for (let i = 0; i < W * H; i++) { const v = clamp(rough[i], 0, 1) * 255; d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v; d[i * 4 + 3] = 255; } }, false);
  return { map, normalMap, roughnessMap };
}
const PI2 = Math.PI * 2;
const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/* ---------------- lighting & mood ---------------- */
export const mood = {
  top: new THREE.Color('#8592b4'), hor: new THREE.Color('#e6c9c2'), cloud: new THREE.Color('#f6e3dc'), shade: new THREE.Color('#9a8c9c'),
  sun: new THREE.Color('#ffd7ae'), sunI: 2.6, hemiS: new THREE.Color('#f3ddd6'), hemiG: new THREE.Color('#40602a'), hemiI: 1.1,
  fog: .00105, sunDir: new V3(Math.cos(.34) * Math.sin(-2.0), Math.sin(.34), Math.cos(.34) * Math.cos(-2.0)).normalize(),
};
export let sun, hemi;

/* ---------------- builders ---------------- */
let scene;
const F1 = mkF();
const stoneMatFn = () => std('#d2cdd8', .92, 0, { map: stoneTex });
let stoneMat, roofMat;

function buildTerrain() {
  const SIZE = 2400, SEG = 440;
  const geo = new THREE.PlaneGeometry(SIZE, SIZE, SEG, SEG); geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const dists = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    const r = nearestRoad(x, z); dists[i] = r ? r.dist : 999;
  }
  geo.computeVertexNormals();
  const nrm = geo.attributes.normal;
  const cols = new Float32Array(pos.count * 3);
  const gA = new THREE.Color('#4b7326'), gB = new THREE.Color('#7aa83c'), dry = new THREE.Color('#9b9a55'), rock = new THREE.Color('#6e6b70'), rockD = new THREE.Color('#4a4a55'), snow = new THREE.Color('#eef2f9'), dirt = new THREE.Color('#5d4c3c'), deep = new THREE.Color('#2f4a22');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), ny = nrm.getY(i);
    c.copy(gA).lerp(gB, fbm(x * .03, z * .03, 3)).lerp(dry, smooth(.55, .75, fbm(x * .012 + 5, z * .012, 3)) * .6);
    c.lerp(deep, smooth(10, -60, y) * .7);
    c.lerp(rock, Math.max(smooth(.86, .66, ny), smooth(world.snowY - 60, world.snowY, y) * .5));
    if (dists[i] < 11) c.lerp(dirt, smooth(11, 6.5, dists[i]) * .8);
    const sl = world.snowY + (fbm(x * .01, z * .01, 3) - .5) * 40;
    c.lerp(snow, smooth(sl - 8, sl + 8, y) * smooth(.42, .68, ny));
    c.lerp(rockD, smooth(sl, sl + 60, y) * smooth(.62, .4, ny));
    cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  const m = new THREE.Mesh(geo, std('#ffffff', .96, 0, { vertexColors: true }));
  m.receiveShadow = true; scene.add(m);

  // far mountain ring
  const fg = new THREE.PlaneGeometry(12000, 12000, 200, 200); fg.rotateX(-Math.PI / 2);
  const fp = fg.attributes.position; const fc = new Float32Array(fp.count * 3);
  for (let i = 0; i < fp.count; i++) {
    const x = fp.getX(i), z = fp.getZ(i), r = Math.max(Math.abs(x), Math.abs(z));
    const rr = ridged(x * .0011 + 2, z * .0011 + 4, 6);
    fp.setY(i, r < 1230 ? -400 : smooth(1230, 2600, r) * (420 + rr * 1100) - 80);
  }
  fg.computeVertexNormals();
  for (let i = 0; i < fp.count; i++) {
    const y = fp.getY(i), ny = fg.attributes.normal.getY(i);
    c.copy(rockD).lerp(rock, .4).lerp(snow, smooth(420, 600, y + (vnoise(fp.getX(i) * .006, fp.getZ(i) * .006) - .5) * 200) * smooth(.35, .6, ny));
    fc[i * 3] = c.r; fc[i * 3 + 1] = c.g; fc[i * 3 + 2] = c.b;
  }
  fg.setAttribute('color', new THREE.BufferAttribute(fc, 3));
  scene.add(new THREE.Mesh(fg, std('#ffffff', 1, 0, { vertexColors: true })));
}

function buildRoad() {
  // cross-section: shoulder, edge, outer rut, crown, outer rut, edge, shoulder (a slight crown so light catches it)
  const offs = [HW + SH, HW, 2.2, 0, -2.2, -HW, -(HW + SH)], lift = [-.22, 0, .035, .06, .035, 0, -.22];
  const K = offs.length, span = 2 * (HW + SH);
  const pos = [], uv = [], col = [], idx = [];
  for (let i = 0; i < N; i++) {
    const p = RP[i], n = RN[i], s = i / (N - 1) * world.L;
    for (let j = 0; j < K; j++) {
      pos.push(p.x + n.x * offs[j], p.y + .03 + lift[j], p.z + n.z * offs[j]);
      uv.push((HW + SH - offs[j]) / span, s / 24);
      const outer = j === 0 || j === K - 1;
      col.push(...(outer ? [.85, .85, .8] : [1, 1, 1]));
    }
    if (i < N - 1) for (let j = 0; j < K - 1; j++) { const a = i * K + j, b = a + 1, c = a + K, d = c + 1; idx.push(a, b, c, b, d, c); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    map: roadMaps.map, normalMap: roadMaps.normalMap, normalScale: new THREE.Vector2(.75, .75), roughnessMap: roadMaps.roughnessMap,
    roughness: 1, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  }));
  m.receiveShadow = true; scene.add(m);

  const COUNT = 3200;
  const im = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), std('#4d4843', .95), COUNT);
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), sc = new V3(), pp = new V3();
  for (let i = 0; i < COUNT; i++) {
    const s = rand() * world.L; frameAt(s, F1);
    const side = rand() < .5 ? -1 : 1;
    if (wallSideAt(s) === side) { im.setMatrixAt(i, mt.makeScale(0, 0, 0)); continue; }
    const d = side * (HW - .4 + rand() * 2.4), k = .06 + rand() ** 2 * .32;
    pp.copy(F1.p).addScaledVector(F1.n, d); pp.y += k * .2 - .05;
    e.set(rand() * 3, rand() * 3, rand() * 3); q.setFromEuler(e); sc.set(k * (1 + rand() * .5), k * .7, k);
    mt.compose(pp, q, sc); im.setMatrixAt(i, mt);
  }
  im.castShadow = true; im.receiveShadow = true; scene.add(im);
}

function buildWalls() {
  const segs = [];
  for (const [a, b, side] of WALLS) for (let s = a * world.L; s < b * world.L; s += 2.6) segs.push([s, side]);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.75, 1, 2.75), std('#a19c97', .95, 0, { map: stoneTex }), segs.length);
  const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(.9, .14, 2.8), std('#6f6a66', .9), segs.length);
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(), pp = new V3();
  segs.forEach(([s, side], i) => {
    frameAt(s, F1);
    const h = .9 + vnoise(s * .2, side) * .35;
    pp.copy(F1.p).addScaledVector(F1.n, side * (HW + .55)); pp.y += h / 2 - .25;
    q.setFromAxisAngle(UP, Math.atan2(F1.t.x, F1.t.z) + (rand() - .5) * .05);
    sc.set(1, h + .25, 1); mt.compose(pp, q, sc); im.setMatrixAt(i, mt);
    pp.y += (h + .25) / 2; sc.set(1, 1, 1); mt.compose(pp, q, sc); cap.setMatrixAt(i, mt);
  });
  for (const m of [im, cap]) { m.castShadow = m.receiveShadow = true; scene.add(m); }
}

function placeOnRoad(obj, s, d, yawOff = 0) {
  frameAt(s, F1);
  obj.position.copy(F1.p).addScaledVector(F1.n, d);
  obj.rotation.set(0, Math.atan2(F1.t.x, F1.t.z) + yawOff, 0);
  return F1;
}
function boxIn(g, w, h, d, x, y, z, mat = stoneMat, ry = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat); m.position.set(x, y, z); m.rotation.y = ry;
  m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
function meshIn(g, geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = m.receiveShadow = true; g.add(m); return m;
}
const sprites = [];
function addMist(p, sx, sy, op) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: mood.cloud, transparent: true, opacity: op, depthWrite: false }));
  s.position.copy(p); s.scale.set(sx, sy, 1); s.material.rotation = rand() * 6; scene.add(s); sprites.push(s);
}

function buildGate() {
  const g = new THREE.Group(); const f = placeOnRoad(g, world.sGate, 0);
  world.gatePos.copy(g.position); g.updateMatrixWorld();
  boxIn(g, 9, 120, 10, -15, 20, 0); boxIn(g, 9, 120, 10, 15, 20, 0);
  meshIn(g, new THREE.TorusGeometry(15, 4.5, 10, 40, Math.PI), stoneMat, 0, 80, 0);
  boxIn(g, 42, 16, 11, 0, 104, 0);
  for (let i = -4; i <= 4; i++) boxIn(g, 2.6, 3, 11.5, i * 4.6, 113.5, 0);
  boxIn(g, 22, 34, 13, 0, 129, 0); boxIn(g, 14, 22, 10, 0, 157, 0);
  meshIn(g, new THREE.ConeGeometry(10, 24, 4), roofMat, 0, 180, 0, 0, Math.PI / 4);
  for (const sx of [-1, 1]) {
    meshIn(g, new THREE.CylinderGeometry(3.4, 3.8, 56, 12), stoneMat, sx * 21, 128, 0);
    meshIn(g, new THREE.ConeGeometry(4.6, 13, 12), roofMat, sx * 21, 162.5, 0);
  }
  for (let i = 0; i < 40; i++) {
    const side = i % 2 ? 1 : -1, x = side * (26 + rand() * 80), z = -60 + rand() * 160, w = 8 + rand() * 10, h = 22 + rand() * 62;
    const wp = g.localToWorld(new V3(x, 0, z)), nr = nearestRoad(wp.x, wp.z);
    if (nr && nr.dist < 16) continue;
    if (rand() < .35) {
      const r = 3 + rand() * 2.5;
      meshIn(g, new THREE.CylinderGeometry(r, r * 1.1, h + 40, 12), stoneMat, x, (h - 40) / 2, z);
      meshIn(g, new THREE.ConeGeometry(r * 1.25, 12 + rand() * 14, 12), roofMat, x, h + 8, z);
    } else {
      boxIn(g, w, h + 40, w * (.8 + rand() * .5), x, (h - 40) / 2, z, stoneMat, rand() * .4);
      for (let k = 0; k < 3; k++) meshIn(g, new THREE.ConeGeometry(w * (.78 - k * .17), 4.2, 4), roofMat, x, h + 1.6 + k * 3.6, z, 0, Math.PI / 4);
    }
  }
  scene.add(g);
  for (let i = 0; i < 18; i++) {
    const p = new V3().copy(f.p).addScaledVector(f.n, (rand() - .5) * 140).addScaledVector(f.t, rand() * 140 - 50); p.y += 10 + rand() * 90;
    addMist(p, 50 + rand() * 50, 24 + rand() * 20, .38);
  }
}

function buildFinish() {
  const g = new THREE.Group(); placeOnRoad(g, world.sFinish, 0);
  const pole = std('#2a2b30', .5, .6);
  for (const x of [-5.4, 5.4]) meshIn(g, new THREE.CylinderGeometry(.12, .14, 6.4, 10), pole, x, 3.2, 0);
  meshIn(g, new THREE.BoxGeometry(10.8, 1.2, .08), std('#ffffff', .7, 0, { map: checkerTex, side: THREE.DoubleSide }), 0, 5.6, 0);
  const flagCols = ['#2f6fd6', '#f4f1ea', '#d6342f', '#2f9a4a', '#f2c230'];
  for (let i = 0; i < 16; i++) meshIn(g, new THREE.PlaneGeometry(.5, .66), std(flagCols[i % 5], .8, 0, { side: THREE.DoubleSide }), -5 + i * .66, 4.7 - Math.sin(Math.PI * i / 15) * .5, .02);
  scene.add(g);
}

function buildTrees() {
  const MAX = 6000;
  const trunkG = new THREE.CylinderGeometry(.22, .34, 2.6, 6); trunkG.translate(0, 1.3, 0);
  const pineG = new THREE.ConeGeometry(2.2, 6.5, 8); pineG.translate(0, 5.2, 0);
  const pine2 = new THREE.ConeGeometry(1.5, 4.6, 8); pine2.translate(0, 8, 0);
  const roundG = new THREE.IcosahedronGeometry(2.4, 1); roundG.scale(1, .85, 1); roundG.translate(0, 4.6, 0);
  const trunks = new THREE.InstancedMesh(trunkG, std('#4a3628', .95), MAX);
  const p1 = new THREE.InstancedMesh(pineG, std('#ffffff', .9), MAX), p2 = new THREE.InstancedMesh(pine2, std('#ffffff', .9), MAX);
  const rd = new THREE.InstancedMesh(roundG, std('#ffffff', .9, 0, { flatShading: true }), MAX);
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(), pp = new V3(), c = new THREE.Color();
  const pineC = new THREE.Color('#24432a'), pineC2 = new THREE.Color('#355a32'), roundC = new THREE.Color('#4c7a2e'), roundC2 = new THREE.Color('#6c8f3a');
  let nt = 0, np = 0, nr = 0;
  for (let a = 0; a < 30000 && nt < MAX; a++) {
    const x = (rand() - .5) * 2300, z = (rand() - .5) * 2300;
    const r = nearestRoad(x, z), dist = r ? r.dist : 999;
    if (dist < 11) continue;
    if (r && Math.abs(r.s - world.sGate) < 120 && dist < 120) continue;
    const dens = smooth(.42, .6, fbm(x * .006 + 40, z * .006, 3)) * (dist < 60 ? .55 : 1);
    if (rand() > dens) continue;
    const y = terrainHeight(x, z);
    if (y > world.snowY - 20 || y < -60) continue;
    const isPine = y > 90 || rand() < .35;
    const k = .75 + rand() * .75; pp.set(x, y - .2, z); q.setFromAxisAngle(UP, rand() * 6); sc.set(k, k * (.9 + rand() * .3), k);
    mt.compose(pp, q, sc); trunks.setMatrixAt(nt++, mt);
    if (isPine) { c.copy(pineC).lerp(pineC2, rand()); p1.setMatrixAt(np, mt); p1.setColorAt(np, c); p2.setMatrixAt(np, mt); p2.setColorAt(np, c); np++; }
    else { c.copy(roundC).lerp(roundC2, rand()); rd.setMatrixAt(nr, mt); rd.setColorAt(nr, c); nr++; }
  }
  for (const [m, n] of [[trunks, nt], [p1, np], [p2, np], [rd, nr]]) { m.count = n; m.castShadow = true; m.receiveShadow = true; scene.add(m); }
}

/* ---------- grass streamed in chunks around the player (endless-riding-parallax: one distance station drives a recycled pool) ---------- */
const grassMat = new THREE.ShaderMaterial({
  fog: true, side: THREE.DoubleSide,
  uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { time: { value: 0 }, base: { value: new THREE.Color('#25401a') }, tip: { value: new THREE.Color('#8fb85a') }, light: { value: new THREE.Color(1, 1, 1) } }]),
  vertexShader: `#include <common>
  #include <fog_pars_vertex>
  uniform float time; varying float vH; varying vec3 vCol;
  void main(){
    vec3 p=position; float hgt=uv.y; p.x*=(1.-hgt*.85);
    vec4 wp=modelMatrix*instanceMatrix*vec4(p,1.);
    float w=sin(time*1.9+wp.x*.35+wp.z*.25)*.5+.5, gust=sin(time*.7+wp.x*.05+wp.z*.03)*.5+.5;
    wp.x+=(w*.22+gust*.38)*hgt*hgt; wp.z+=w*.12*hgt*hgt;
    vH=hgt;
    #ifdef USE_INSTANCING_COLOR
      vCol=instanceColor;
    #else
      vCol=vec3(1.);
    #endif
    vec4 mvPosition=viewMatrix*wp; gl_Position=projectionMatrix*mvPosition;
    #include <fog_vertex>
  }`,
  fragmentShader: `#include <common>
  #include <fog_pars_fragment>
  uniform vec3 base,tip,light; varying float vH; varying vec3 vCol;
  void main(){
    vec3 c=mix(base,tip*vCol,smoothstep(0.,1.,vH))*light;
    gl_FragColor=vec4(c,1.);
    #include <fog_fragment>
  }`,
});
const CHUNK = 16, CHUNKS = 22, BLADES = 1400, FLOWERS = 120;
const grass = { im: null, fl: null, slots: [] };
function buildGrass() {
  const geo = new THREE.PlaneGeometry(.14, .95, 1, 4); geo.translate(0, .47, 0);
  grass.im = new THREE.InstancedMesh(geo, grassMat, CHUNKS * BLADES);
  grass.fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.07, 0), std('#ffffff', .6, 0, { emissive: '#ffffff', emissiveIntensity: .15 }), CHUNKS * FLOWERS);
  grass.im.frustumCulled = grass.fl.frustumCulled = false;
  for (let i = 0; i < CHUNKS; i++) grass.slots.push(-1);
  scene.add(grass.im, grass.fl);
  updateGrass(0, true);
}
const flowerCols = ['#ffffff', '#fff3b0', '#ffd34d', '#f7c6d9'].map((h) => new THREE.Color(h));
function fillChunk(slot, chunk) {
  const r = mulberry32(chunk * 7919 + 13);
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(), pp = new V3(), c = new THREE.Color(), F = mkF(), hide = new THREE.Matrix4().makeScale(0, 0, 0);
  let nf = 0;
  for (let b = 0; b < BLADES; b++) {
    const idx = slot * BLADES + b;
    const s = (chunk + r()) * CHUNK; frameAt(s, F);
    const side = r() < .5 ? -1 : 1;
    const d = side * (HW + SH - .2 + r() ** 1.6 * 42);
    const nearGate = Math.abs(s - world.sGate) < 30 && Math.abs(d) < 26, nearFinish = Math.abs(s - world.sFinish) < 8 && Math.abs(d) < 8;
    if (s > world.L || nearGate || nearFinish || (wallSideAt(s) === side && Math.abs(d) < HW + 1.2)) { grass.im.setMatrixAt(idx, hide); continue; }
    pp.copy(F.p).addScaledVector(F.n, d);
    const y = terrainHeight(pp.x, pp.z);
    pp.y = y - .05; q.setFromAxisAngle(UP, r() * 6); const k = .7 + r() * .9; sc.set(k, k * (.8 + r() * .7), k);
    mt.compose(pp, q, sc); grass.im.setMatrixAt(idx, mt);
    c.setHSL(.22 + r() * .06, .4 + r() * .2, .45 + r() * .2); c.convertSRGBToLinear(); grass.im.setColorAt(idx, c.multiplyScalar(1.45));
    if (nf < FLOWERS && r() < .12) { pp.y = y + .5 + r() * .3; mt.compose(pp, q, sc.setScalar(.8 + r() * .6)); grass.fl.setMatrixAt(slot * FLOWERS + nf, mt); grass.fl.setColorAt(slot * FLOWERS + nf, flowerCols[r() * 4 | 0]); nf++; }
  }
  for (; nf < FLOWERS; nf++) grass.fl.setMatrixAt(slot * FLOWERS + nf, hide);
  grass.slots[slot] = chunk;
}
/** Recycle chunks that fell behind the player to the front of the window. */
export function updateGrass(playerS, force = false) {
  const first = Math.max(0, Math.floor(playerS / CHUNK) - 3);
  const want = new Set(); for (let i = 0; i < CHUNKS; i++) want.add(first + i);
  let changed = false;
  const free = [];
  grass.slots.forEach((c, slot) => { if (!want.has(c) || force) free.push(slot); else want.delete(c); });
  for (const chunk of want) { const slot = free.shift(); if (slot === undefined) break; fillChunk(slot, chunk); changed = true; }
  if (changed) {
    grass.im.instanceMatrix.needsUpdate = true; if (grass.im.instanceColor) grass.im.instanceColor.needsUpdate = true;
    grass.fl.instanceMatrix.needsUpdate = true; if (grass.fl.instanceColor) grass.fl.instanceColor.needsUpdate = true;
  }
}

/* ---------------- sky, clouds, particles ---------------- */
let skyMat, sky, cloudPlanes = [], particles;
const PCOUNT = innerWidth < 800 ? 425 : 920, PB = 30;
function buildSky() {
  skyMat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { top: { value: mood.top }, horizon: { value: mood.hor }, cloudCol: { value: mood.cloud }, shadeCol: { value: mood.shade }, sunCol: { value: mood.sun }, sunDir: { value: mood.sunDir }, time: { value: 0 }, cloudAmt: { value: .55 } },
    vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 top,horizon,cloudCol,shadeCol,sunCol,sunDir; uniform float time,cloudAmt; ${GLSL_NOISE}
    void main(){
      vec3 d=normalize(vDir); float y=max(d.y,0.);
      vec3 col=mix(horizon,top,pow(y,.55));
      float sd=max(dot(d,normalize(sunDir)),0.);
      col+=sunCol*(pow(sd,8.)*.35+pow(sd,300.)*3.);
      if(d.y>0.){
        vec2 uv=d.xz/(d.y+.12)*1.4+vec2(time*.004,time*.0015);
        float c=fbm(uv), c2=fbm(uv*1.8+3.);
        float cov=smoothstep(.48-cloudAmt*.22,.82,c);
        vec3 cc=mix(shadeCol,cloudCol,smoothstep(.3,.85,c2))+sunCol*pow(sd,4.)*.3;
        col=mix(col,cc,cov*smoothstep(0.,.22,d.y)*.92);
      }
      gl_FragColor=vec4(col,1.);
    }`,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);
}
function buildClouds() {
  const mat = (layer) => new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false,
    uniforms: { time: { value: 0 }, col: { value: mood.cloud }, shade: { value: mood.shade }, layer: { value: layer } },
    vertexShader: `varying vec3 vW; void main(){ vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }`,
    fragmentShader: `varying vec3 vW; uniform float time,layer; uniform vec3 col,shade; ${GLSL_NOISE}
    void main(){
      vec2 p=vW.xz*.0035+vec2(time*.006,time*.003)+layer*3.1;
      float c=fbm(p), c2=fbm(p*3.-time*.01);
      float a=smoothstep(.36,.74,c*.8+c2*.32);
      float r=max(abs(vW.x),abs(vW.z));
      a*=max(smoothstep(-320.,-440.,vW.x),smoothstep(1150.,1300.,r));
      a*=smoothstep(5200.,1800.,length(vW.xz-cameraPosition.xz));
      vec3 cc=mix(shade,col,smoothstep(.35,.9,c2));
      gl_FragColor=vec4(cc,a*(.9-layer*.18));
    }`,
  });
  [-24, -14, -4].forEach((y, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(10000, 10000).rotateX(-Math.PI / 2), mat(i)); m.position.y = y; m.renderOrder = 2; scene.add(m); cloudPlanes.push(m); });
  for (let i = 0; i < 90; i++) addMist(new V3(-380 - rand() * 600, -10 + rand() * 30, -900 + rand() * 1900), 160 + rand() * 160, 40 + rand() * 30, .5);
}
function buildParticles() {
  const g = new THREE.BufferGeometry(), arr = new Float32Array(PCOUNT * 3);
  for (let i = 0; i < PCOUNT; i++) { arr[i * 3] = (rand() - .5) * 2 * PB; arr[i * 3 + 1] = (rand() - .5) * PB; arr[i * 3 + 2] = (rand() - .5) * 2 * PB; }
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  particles = new THREE.Points(g, new THREE.PointsMaterial({ size: .14, map: softTex, transparent: true, depthWrite: false, color: '#fff0c8', opacity: .75 }));
  particles.frustumCulled = false; scene.add(particles);
}
const wrap = (v, b) => ((v + b) % (2 * b) + 2 * b) % (2 * b) - b;

/** Per-frame world animation. focus is where the sun's shadow map is centred. */
export function updateWorld(dt, t, camera, focus) {
  skyMat.uniforms.time.value = t;
  cloudPlanes.forEach((m) => (m.material.uniforms.time.value = t));
  grassMat.uniforms.time.value = t;
  sky.position.copy(camera.position);
  sun.target.position.copy(focus); sun.position.copy(focus).addScaledVector(mood.sunDir, 400);
  const a = particles.geometry.attributes.position.array, cp = camera.position;
  for (let i = 0; i < PCOUNT; i++) {
    const j = i * 3;
    a[j] += (.8 + Math.sin(t * 1.3 + i) * .6) * dt;
    a[j + 1] += (.15 + Math.cos(t * 1.1 + i * 1.7) * .3) * dt;
    a[j + 2] += (.3 + Math.sin(t * .9 + i * 2.3) * .6) * dt;
    a[j] = cp.x + wrap(a[j] - cp.x, PB); a[j + 1] = cp.y + wrap(a[j + 1] - cp.y, PB * .5); a[j + 2] = cp.z + wrap(a[j + 2] - cp.z, PB);
  }
  particles.geometry.attributes.position.needsUpdate = true;
}

export async function buildWorld(sc, renderer, progress) {
  scene = sc;
  anisotropy = renderer.capabilities.getMaxAnisotropy();
  scene.fog = new THREE.FogExp2(mood.hor.getHex(), mood.fog);
  scene.fog.color.copy(mood.hor);
  hemi = new THREE.HemisphereLight(mood.hemiS, mood.hemiG, mood.hemiI); scene.add(hemi);
  sun = new THREE.DirectionalLight(mood.sun, mood.sunI);
  sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 900 });
  sun.shadow.bias = -.0004; sun.shadow.normalBias = .6;
  scene.add(sun, sun.target);
  makeTextures(); stoneMat = stoneMatFn(); roofMat = std('#5d5a66', .8);
  await progress('Laying the road…', 6); buildRoadPath();
  await progress('Raising the meadows…', 16); buildTerrain();
  await progress('Carving the road and walls…', 46); buildRoad(); buildWalls();
  await progress('Building the Gate City…', 58); buildGate(); buildFinish();
  await progress('Planting trees…', 68); buildTrees();
  await progress('Growing grass…', 82); buildGrass();
  await progress('Rolling in the clouds…', 92); buildSky(); buildClouds(); buildParticles();
}
