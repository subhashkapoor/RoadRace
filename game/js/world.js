// The Cloudsea Meadows course: terrain, road, walls, gate city, finish line, sky, clouds and streamed grass.
// Everything on the road is addressed in track coordinates (s = distance along the road, d = lateral offset, +d = rider's left).
import * as THREE from 'three';
import { mulberry32, fbm, ridged, vnoise, smooth, clamp, lerp, GLSL_NOISE } from './noise.js';
import { U, maps, bakeSurfaces, installSoftShadows, patchTerrain, patchRoad, patchBlockUV, patchFoliage, trackNormal } from './surfaces.js';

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
  top: new THREE.Color('#3f6ba8'), hor: new THREE.Color('#e9c0a0'), cloud: new THREE.Color('#ffe2c6'), shade: new THREE.Color('#77799c'),
  sun: new THREE.Color('#ffbf80'), sunI: 4.6, hemiS: new THREE.Color('#c9d3ea'), hemiG: new THREE.Color('#4d5a2c'), hemiI: 1.5,
  fog: .00082, fogCol: new THREE.Color('#9f98ac'), sunDir: new V3(Math.cos(.31) * Math.sin(-2.0), Math.sin(.31), Math.cos(.31) * Math.cos(-2.0)).normalize(),
};
export let sun, hemi;

/* ---------------- builders ---------------- */
let scene;
const F1 = mkF();
const stoneMatFn = () => trackNormal(patchBlockUV(std('#d8cfd0', .9, 0, { map: stoneTex, normalMap: maps.wallN }), 9, 18), .55);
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
  // one vertex buffer, 64 index tiles, so land behind the camera isn't drawn
  const mat = patchTerrain(std('#ffffff', .96, 0, { vertexColors: true })), T = 8, step = SEG / T, src = geo.index.array;
  for (let tz = 0; tz < T; tz++) for (let tx = 0; tx < T; tx++) {
    const idx = [];
    for (let z = tz * step; z < (tz + 1) * step; z++) for (let x = tx * step; x < (tx + 1) * step; x++) { const o = (z * SEG + x) * 6; for (let k = 0; k < 6; k++) idx.push(src[o + k]); }
    const g = new THREE.BufferGeometry(); for (const k of ['position', 'normal', 'color']) g.setAttribute(k, geo.attributes[k]);
    g.setIndex(idx);
    const b = new THREE.Box3(), q = new V3(); for (let i = 0; i < idx.length; i += 7) b.expandByPoint(q.fromBufferAttribute(pos, idx[i]));
    g.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 12;
    const m = new THREE.Mesh(g, mat); m.receiveShadow = true; scene.add(m);
  }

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
  scene.add(new THREE.Mesh(fg, patchTerrain(std('#ffffff', 1, 0, { vertexColors: true }))));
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
  const m = new THREE.Mesh(g, patchRoad(new THREE.MeshStandardMaterial({
    map: roadMaps.map, normalMap: roadMaps.normalMap, normalScale: new THREE.Vector2(.75, .75), roughnessMap: roadMaps.roughnessMap,
    roughness: 1, metalness: 0, vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  })));
  trackNormal(m.material, .5);
  m.receiveShadow = true; world.road = m; scene.add(m);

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
  im.castShadow = true; im.receiveShadow = true; im.layers.set(1); scene.add(im);
}

/* ---------------- puddles ---------------- */
// Baked into a thin strip texture in track coordinates (u across, v along) so the shader and the splash logic agree.
const PUD_W = 64, PUD_H = 4096, pudData = new Uint8Array(PUD_W * PUD_H);
function buildPuddles() {
  const r = mulberry32(4242), span = 2 * (HW + SH), list = [[52, -1.4, 6, 1.7], [66, 1.9, 5, 1.3]];
  for (let s = 90; s < world.L - 20; s += 16 + r() * 34) {
    const rut = [-2.7, -1, 1, 2.7][r() * 4 | 0];
    list.push([s, rut + (r() - .5) * .6, 2.6 + r() * 5.5, .8 + r() * 1.3]);
    if (r() < .35) list.push([s + 3 + r() * 4, -rut + (r() - .5), 2 + r() * 3, .6 + r() * .9]);
  }
  for (const [s, d, rs, rd] of list) {
    const y0 = Math.floor((s - rs) / world.L * PUD_H), y1 = Math.ceil((s + rs) / world.L * PUD_H);
    for (let y = Math.max(0, y0); y <= Math.min(PUD_H - 1, y1); y++) for (let x = 0; x < PUD_W; x++) {
      const ds = ((y + .5) / PUD_H * world.L - s) / rs, dd = ((HW + SH) - (x + .5) / PUD_W * span - d) / rd, q = ds * ds + dd * dd;
      if (q < 1) pudData[y * PUD_W + x] = Math.max(pudData[y * PUD_W + x], (1 - q * q) * 255);
    }
  }
  const t = new THREE.DataTexture(pudData, PUD_W, PUD_H, THREE.RedFormat);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  U.tPud.value = t; U.uRoadL.value = world.L;
}
/** True when track position (s, d) is standing in water. */
export function inPuddle(s, d) {
  if (Math.abs(d) > HW) return false;
  const x = clamp(((HW + SH) - d) / (2 * (HW + SH)) * PUD_W | 0, 0, PUD_W - 1), y = clamp(s / world.L * PUD_H | 0, 0, PUD_H - 1);
  return pudData[y * PUD_W + x] > 135;
}

function buildWalls() {
  const segs = [], wallMat = patchBlockUV(std('#e8e0d6', .92, 0, { map: maps.wall, normalMap: maps.wallN }), 1.9, 1.9);
  trackNormal(wallMat, 1.3);
  for (const [a, b, side] of WALLS) for (let s = a * world.L; s < b * world.L; s += 2.6) segs.push([s, side]);
  const im = new THREE.InstancedMesh(new THREE.BoxGeometry(.75, 1, 2.75), wallMat, segs.length);
  const cap = new THREE.InstancedMesh(new THREE.BoxGeometry(.9, .16, 2.8), wallMat, segs.length);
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
  s.layers.set(1); s.position.copy(p); s.scale.set(sx, sy, 1); s.material.rotation = rand() * 6; scene.add(s); sprites.push(s);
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

/** Merges alpha-cut cards into one tree crown. Normals point out from the crown so it shades like a soft volume. */
function crown(cards) {
  const pos = [], nor = [], uv = [], col = [], idx = [];
  for (const { c, u, w, n, ao } of cards) {
    const b = pos.length / 3;
    for (const [a, h] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      const x = c.x + u.x * a + w.x * h, y = c.y + u.y * a + w.y * h, z = c.z + u.z * a + w.z * h;
      pos.push(x, y, z); uv.push((a + 1) / 2, (h + 1) / 2); col.push(ao, ao, ao);
      const m = n.clone().add(new V3(u.x * a + w.x * h, u.y * a + w.y * h, u.z * a + w.z * h).multiplyScalar(.35)).normalize(); nor.push(m.x, m.y, m.z);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setIndex(idx);
  return g;
}
function leafyCrown() {
  const r = mulberry32(91), cards = [], mid = new V3(0, 5.0, 0);
  const blobs = [[0, 5.3, 0, 1.9], [1.3, 4.5, .5, 1.35], [-1.1, 4.6, .9, 1.3], [-.4, 4.4, -1.3, 1.35], [.5, 6.4, -.2, 1.2]];
  for (const [bx, by, bz, br] of blobs) for (let i = 0; i < 9; i++) {
    const a = r() * 6.283, h = r() * 2 - 1, k = Math.sqrt(1 - h * h), n = new V3(Math.cos(a) * k, h, Math.sin(a) * k);
    const c = new V3(bx, by, bz).addScaledVector(n, br * (.55 + r() * .4)), size = .95 + r() * .5;
    const face = n.clone().add(new V3(r() - .5, r() - .5, r() - .5).multiplyScalar(1.1)).normalize();
    const u = new V3().crossVectors(Math.abs(face.y) > .9 ? new V3(1, 0, 0) : UP, face).normalize(), w = new V3().crossVectors(face, u);
    const out = c.clone().sub(mid).normalize();
    cards.push({ c, u: u.multiplyScalar(size), w: w.multiplyScalar(size), n: out, ao: .5 + .5 * smooth(3.4, 6.4, c.y + out.length() * .4) });
  }
  return crown(cards);
}
function pineCrown() {
  const r = mulberry32(17), cards = [];
  for (let t = 0; t < 10; t++) {
    const f = t / 9, y = 1.7 + f * 7.4, R = 2.35 * (1 - f) + .42, n = 7 - Math.floor(f * 3);
    for (let i = 0; i < n; i++) {
      const a = (i + r() * .5 + t * .37) / n * 6.283, dir = new V3(Math.cos(a), 0, Math.sin(a)), side = new V3(-dir.z, 0, dir.x);
      const tip = dir.clone().multiplyScalar(R).setY(-R * .42), half = tip.clone().multiplyScalar(-.5);
      cards.push({ c: new V3(0, y + .3, 0).addScaledVector(tip, .5), u: side.multiplyScalar(R * .52 + .12), w: half, n: dir.clone().multiplyScalar(.85).add(new V3(0, .65, 0)).normalize(), ao: .5 + .5 * f });
    }
  }
  return crown(cards);
}
function buildTrees() {
  const MAX = 5200;
  const trunkG = new THREE.CylinderGeometry(.13, .3, 4.6, 7); trunkG.translate(0, 2.2, 0);
  const cardMat = (map, sway) => patchFoliage(std('#ffffff', .78, 0, { map, alphaTest: .42, vertexColors: true, side: THREE.DoubleSide, shadowSide: THREE.DoubleSide }), { sway });
  const trunkM = trackNormal(std('#5b4636', .95, 0, { normalMap: U.tRockN.value }), 1.2);
  const kinds = { pine: [pineCrown(), cardMat(maps.pine, .12)], leaf: [leafyCrown(), cardMat(maps.leaf, .22)] };
  const cellsOf = new Map(), CELLM = 210;    // trees are grouped by map tile so only tiles in view (or casting into it) are drawn
  const mt = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new V3(), pp = new V3(), c = new THREE.Color();
  const pineC = new THREE.Color('#4f7a4a'), pineC2 = new THREE.Color('#6d9455'), roundC = new THREE.Color('#7fa646'), roundC2 = new THREE.Color('#b0b44c'), gold = new THREE.Color('#d9a441');
  let nt = 0;
  for (let a = 0; a < 30000 && nt < MAX; a++) {
    const x = (rand() - .5) * 2300, z = (rand() - .5) * 2300;
    const r = nearestRoad(x, z), dist = r ? r.dist : 999;
    if (dist < 10.5) continue;
    if (r && Math.abs(r.s - world.sGate) < 120 && dist < 120) continue;
    const dens = smooth(.42, .6, fbm(x * .006 + 40, z * .006, 3)) * (dist < 60 ? .7 : 1);
    if (rand() > dens) continue;
    const y = terrainHeight(x, z);
    if (y > world.snowY - 20 || y < -60) continue;
    const isPine = y > 90 || rand() < .4;
    const k = .8 + rand() ** 2 * .95; pp.set(x, y - .25, z); q.setFromAxisAngle(UP, rand() * 6.283); sc.set(k, k * (.9 + rand() * .35), k);
    mt.compose(pp, q, sc); nt++;
    if (isPine) c.copy(pineC).lerp(pineC2, rand()); else { c.copy(roundC).lerp(roundC2, rand()); if (rand() < .18) c.lerp(gold, .7); }
    const key = `${isPine ? 'pine' : 'leaf'},${Math.floor(x / CELLM)},${Math.floor(z / CELLM)}`;
    if (!cellsOf.has(key)) cellsOf.set(key, []);
    cellsOf.get(key).push([mt.clone(), c.clone()]);
  }
  for (const [key, list] of cellsOf) {
    const [geo, mat] = kinds[key.split(',')[0]];
    const top = new THREE.InstancedMesh(geo, mat, list.length), trunk = new THREE.InstancedMesh(trunkG, trunkM, list.length);
    list.forEach(([m, col], i) => { top.setMatrixAt(i, m); top.setColorAt(i, col); trunk.setMatrixAt(i, m); });
    for (const m of [top, trunk]) { m.computeBoundingSphere(); m.castShadow = m.receiveShadow = true; scene.add(m); }
  }
}

/* ---------- grass streamed in chunks around the player (endless-riding-parallax: one distance station drives a recycled pool) ---------- */
let grassMat;
/** One instance is a clump of six curved blades. Normals lean upward so the meadow is lit as one surface. */
function clumpGeometry() {
  const r = mulberry32(8), pos = [], nor = [], uv = [], idx = [];
  for (let b = 0; b < 6; b++) {
    const a = r() * 6.283, ox = (r() - .5) * .62, oz = (r() - .5) * .62, h = .34 + r() * .42, w = .020 + r() * .018, lean = .08 + r() * .26, fx = Math.cos(a), fz = Math.sin(a), base = pos.length / 3;
    for (let k = 0; k <= 3; k++) {
      const t = k / 3, ww = w * (1 - t * t), y = h * t * (1 - lean * t * .35), f = lean * t * t;
      for (const sd of k === 3 ? [0] : [-1, 1]) { pos.push(ox + fx * f - fz * ww * sd, y, oz + fz * f + fx * ww * sd); nor.push(fx * .28 - fz * sd * .3, .9, fz * .28 + fx * sd * .3); uv.push((sd + 1) / 2, t); }
    }
    idx.push(base, base + 1, base + 2, base + 1, base + 3, base + 2, base + 2, base + 3, base + 4, base + 3, base + 5, base + 4, base + 4, base + 5, base + 6);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
  return g;
}
const CHUNK = 16, CHUNKS = 17, BLADES = 1700, FLOWERS = 110;
const grass = { im: null, fl: null, slots: [] };
function buildGrass() {
  // the unused 1x1 map only makes three.js pass uv through to the shader
  grassMat = patchFoliage(std('#ffffff', .72, 0, { map: new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1), side: THREE.DoubleSide }), { grass: true, sway: .2 });
  grassMat.map.needsUpdate = true;
  grass.im = new THREE.InstancedMesh(clumpGeometry(), grassMat, CHUNKS * BLADES); grass.im.receiveShadow = true;
  grass.fl = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(.045, 0), std('#ffffff', .6, 0, { emissive: '#ffffff', emissiveIntensity: .15 }), CHUNKS * FLOWERS);
  grass.im.frustumCulled = grass.fl.frustumCulled = false;
  for (let i = 0; i < CHUNKS; i++) grass.slots.push(-1);
  grass.im.layers.set(1); grass.fl.layers.set(1);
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
    const d = side * (HW + SH - .5 + r() ** 1.75 * 44);
    const nearGate = Math.abs(s - world.sGate) < 30 && Math.abs(d) < 26, nearFinish = Math.abs(s - world.sFinish) < 8 && Math.abs(d) < 8;
    if (s > world.L || nearGate || nearFinish || (wallSideAt(s) === side && Math.abs(d) < HW + 1.2)) { grass.im.setMatrixAt(idx, hide); continue; }
    pp.copy(F.p).addScaledVector(F.n, d);
    const y = terrainHeight(pp.x, pp.z);
    const patchy = fbm(pp.x * .06, pp.z * .06, 2), edge = smooth(HW + SH - .6, HW + SH + 2.2, Math.abs(d));
    pp.y = y - .06; q.setFromAxisAngle(UP, r() * 6.283); const k = (.75 + r() * .6) * (.6 + patchy * .9); sc.set(k * 1.15, k * (.45 + .55 * edge) * (.8 + r() * .6), k * 1.15);
    mt.compose(pp, q, sc); grass.im.setMatrixAt(idx, mt);
    c.setHSL(.235 + r() * .055 - smooth(.52, .75, patchy) * .06, .44 + r() * .16, .40 + r() * .13, THREE.SRGBColorSpace); grass.im.setColorAt(idx, c);
    if (nf < FLOWERS && r() < .12) { pp.y = y + .3 + r() * .22; mt.compose(pp, q, sc.setScalar(.8 + r() * .6)); grass.fl.setMatrixAt(slot * FLOWERS + nf, mt); grass.fl.setColorAt(slot * FLOWERS + nf, flowerCols[r() * 4 | 0]); nf++; }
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
    uniforms: { top: { value: mood.top }, horizon: { value: mood.hor }, cloudCol: { value: mood.cloud }, shadeCol: { value: mood.shade }, sunCol: { value: mood.sun }, sunDir: { value: mood.sunDir }, time: { value: 0 }, cloudAmt: { value: .55 }, uGround: { value: 0 }, tNoise: U.tNoise },
    vertexShader: `varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position=p.xyww; }`,
    fragmentShader: `varying vec3 vDir; uniform vec3 top,horizon,cloudCol,shadeCol,sunCol,sunDir; uniform float time,cloudAmt,uGround; uniform sampler2D tNoise;
    // three octave groups from the baked noise: cheap enough to sample again towards the sun for cloud lighting
    float dens(vec2 p){ vec2 w=(texture2D(tNoise,p*.06).rg-.5)*.35; float n=texture2D(tNoise,p*.045+w*.3).r*.58+texture2D(tNoise,p*.17+w).g*.28+texture2D(tNoise,p*.52-w).g*.14; return smoothstep(.56-cloudAmt*.18,.80,n); }
    void main(){
      vec3 d=normalize(vDir), S=normalize(sunDir); float y=max(d.y,0.), sd=max(dot(d,S),0.);
      vec3 col=mix(horizon,mix(horizon,top,.62),smoothstep(0.,.22,y)); col=mix(col,top,smoothstep(.12,.75,y));
      col=mix(col,sunCol*1.05,pow(sd,12.)*.34*(1.-y*.6));
      col+=sunCol*(pow(sd,40.)*.35+pow(sd,260.)*1.4+smoothstep(.99945,.9998,sd)*42.);
      if(d.y>0.){
        vec2 uv=d.xz/(d.y+.16)*2.2+vec2(time*.006,time*.0025), toSun=S.xz*.30;
        float c=dens(uv), shade=dens(uv+toSun*.5)*.5+dens(uv+toSun)*.5;
        float lit=exp(-shade*2.1), rim=pow(sd,9.)*(1.-c)*1.5;
        vec3 cc=mix(shadeCol*.62,cloudCol*.95,lit)+sunCol*(rim+pow(sd,4.)*lit*.3);
        float haze=smoothstep(.02,.26,d.y); col=mix(col,mix(mix(horizon,cc,.55),cc,haze),c*smoothstep(0.,.13,d.y)*.95);
      } else col=mix(col,mix(col,vec3(.16,.17,.075)+sunCol*.05,smoothstep(0.,-.12,d.y)),uGround);
      gl_FragColor=vec4(col*mix(mix(.60,.80,smoothstep(0.,.5,y)),1.,uGround),1.);
    }`,
  });
  sky = new THREE.Mesh(new THREE.SphereGeometry(9000, 48, 24), skyMat);
  sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky); world.skyMat = skyMat;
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
  [-24, -14, -4].forEach((y, i) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(10000, 10000).rotateX(-Math.PI / 2), mat(i)); m.position.y = y; m.renderOrder = 2; m.layers.set(1); scene.add(m); cloudPlanes.push(m); });
  for (let i = 0; i < 90; i++) addMist(new V3(-380 - rand() * 600, -10 + rand() * 30, -900 + rand() * 1900), 160 + rand() * 160, 40 + rand() * 30, .5);
}
function buildParticles() {
  const g = new THREE.BufferGeometry(), arr = new Float32Array(PCOUNT * 3);
  for (let i = 0; i < PCOUNT; i++) { arr[i * 3] = (rand() - .5) * 2 * PB; arr[i * 3 + 1] = (rand() - .5) * PB; arr[i * 3 + 2] = (rand() - .5) * 2 * PB; }
  g.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  particles = new THREE.Points(g, new THREE.PointsMaterial({ size: .085, map: softTex, transparent: true, depthWrite: false, color: '#fff0c8', opacity: .75 }));
  particles.frustumCulled = false; particles.layers.set(1); world.pollen = particles; scene.add(particles);
}
const wrap = (v, b) => ((v + b) % (2 * b) + 2 * b) % (2 * b) - b;

/** Per-frame world animation. focus is where the sun's shadow map is centred. */
const sunRight = new V3(), sunUp = new V3();
export function updateWorld(dt, t, camera, focus) {
  U.uTime.value = t;
  skyMat.uniforms.time.value = t;
  cloudPlanes.forEach((m) => (m.material.uniforms.time.value = t));
  sky.position.copy(camera.position);
  // snap the shadow camera to whole texels so shadow edges don't crawl as you ride
  sunRight.crossVectors(UP, mood.sunDir).normalize(); sunUp.crossVectors(mood.sunDir, sunRight);
  const texel = SHADOW * 2 / sun.shadow.mapSize.x, a0 = focus.dot(sunRight), b0 = focus.dot(sunUp);
  sun.target.position.copy(focus).addScaledVector(sunRight, Math.round(a0 / texel) * texel - a0).addScaledVector(sunUp, Math.round(b0 / texel) * texel - b0);
  sun.position.copy(sun.target.position).addScaledVector(mood.sunDir, 400);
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

const SHADOW = 85;   // half-width of the shadow map, metres
export async function buildWorld(sc, renderer, progress) {
  installSoftShadows();
  scene = sc;
  anisotropy = renderer.capabilities.getMaxAnisotropy();
  scene.fog = new THREE.FogExp2(mood.hor.getHex(), mood.fog);
  scene.fog.color.copy(mood.fogCol);
  hemi = new THREE.HemisphereLight(mood.hemiS, mood.hemiG, mood.hemiI); scene.add(hemi);
  sun = new THREE.DirectionalLight(mood.sun, mood.sunI);
  sun.castShadow = true; sun.shadow.mapSize.set(4096, 4096);
  Object.assign(sun.shadow.camera, { left: -SHADOW, right: SHADOW, top: SHADOW, bottom: -SHADOW, near: 1, far: 900 });
  sun.shadow.bias = -.00025; sun.shadow.normalBias = .09;
  scene.add(sun, sun.target);
  await progress('Weathering stone and soil…', 2); bakeSurfaces(anisotropy);
  makeTextures(); stoneMat = stoneMatFn(); roofMat = std('#5d5a66', .8);
  await progress('Laying the road…', 6); buildRoadPath();
  await progress('Raising the meadows…', 16); buildTerrain();
  await progress('Carving the road and walls…', 46); buildPuddles(); buildRoad(); buildWalls();
  await progress('Building the Gate City…', 58); buildGate(); buildFinish();
  await progress('Planting trees…', 68); buildTrees();
  await progress('Growing grass…', 82); buildGrass();
  await progress('Rolling in the clouds…', 92); buildSky(); buildClouds(); buildParticles();
}
