// Detailed procedural sport bike and leather-suited rider.
// Static parts are merged into one mesh per material to keep draw calls low (7 bikes on screen).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';

const V3 = THREE.Vector3;
const { PI } = Math;
let envTex = null;
export function setBikeEnv(t) { envTex = t; }

/* ---------------- materials ---------------- */
function withEnv(m, intensity) { if (envTex) { m.envMap = envTex; m.envMapIntensity = intensity; } return m; }
const physical = (o, envI = 1) => withEnv(new THREE.MeshPhysicalMaterial(o), envI);
const standard = (o, envI = .6) => withEnv(new THREE.MeshStandardMaterial(o), envI);
const luminance = (hex) => { const c = new THREE.Color(hex); return .2126 * c.r + .7152 * c.g + .0722 * c.b; };

let shared = null;
function sharedMats() {
  if (shared) return shared;
  const tread = treadTexture();
  shared = {
    rubber: standard({ color: '#1b1b1d', roughness: .88, map: tread, bumpMap: tread, bumpScale: 1.5 }, .2),
    plastic: standard({ color: '#16171b', roughness: .45, metalness: .1 }, .5),
    carbon: standard({ color: '#1e2024', roughness: .3, metalness: .4, map: carbonTexture() }, .9),
    alu: standard({ color: '#b9bcc2', roughness: .32, metalness: 1 }, 1),
    chrome: standard({ color: '#e4e6ea', roughness: .1, metalness: 1 }, 1.2),
    darkMetal: standard({ color: '#3a3d44', roughness: .4, metalness: .9 }, .8),
    gold: standard({ color: '#d1a23c', roughness: .28, metalness: 1 }, 1),
    disc: standard({ color: '#9a9ca2', roughness: .25, metalness: 1 }, 1),
    glass: physical({ color: '#1f2a36', roughness: .05, metalness: .1, transparent: true, opacity: .45, clearcoat: 1 }, 1.4),
    head: standard({ color: '#fff6e0', emissive: '#fff2d6', emissiveIntensity: 2.2, roughness: .2 }),
    tail: standard({ color: '#ff2a1a', emissive: '#ff2a1a', emissiveIntensity: 3, roughness: .3 }),
    leatherBlack: physical({ color: '#141518', roughness: .52, clearcoat: .25, clearcoatRoughness: .4 }, .5),
    sole: standard({ color: '#0c0c0d', roughness: .9 }),
    slider: standard({ color: '#e9e6df', roughness: .5 }),
    hair: standard({ color: '#2a1c16', roughness: .55 }),
    visor: physical({ color: '#16202c', roughness: .04, metalness: .9, clearcoat: 1, iridescence: .7, iridescenceIOR: 1.5 }, 1.6),
  };
  return shared;
}
function canvasTexture(w, h, draw, srgb = true) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  return t;
}
function treadTexture() {
  // torus UVs: u runs round the wheel, v round the tube; the tread face sits at v≈0/1, sidewalls at v≈.25/.75
  const t = canvasTexture(256, 128, (g, w, h) => {
    g.fillStyle = '#2a2a2d'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#3a3a3e'; g.fillRect(0, h * .2, w, h * .1); g.fillRect(0, h * .7, w, h * .1); // sidewall lettering bands
    g.strokeStyle = '#0a0a0b'; g.lineWidth = 5;
    for (let x = -32; x < w + 32; x += 32) {
      for (const [y0, y1] of [[0, h * .16], [h, h * .84]]) { g.beginPath(); g.moveTo(x, y0 + (y0 ? -4 : 4)); g.lineTo(x + 14, (y0 + y1) / 2); g.lineTo(x, y1); g.stroke(); }
    }
  });
  t.repeat.set(20, 1);
  return t;
}
function carbonTexture() {
  const t = canvasTexture(64, 64, (g, w) => {
    for (let y = 0; y < w; y += 8) for (let x = 0; x < w; x += 8) { const odd = ((x + y) / 8) % 2; const gr = g.createLinearGradient(x, y, x + 8, y + 8); gr.addColorStop(0, odd ? '#2c2f35' : '#16181c'); gr.addColorStop(1, odd ? '#1a1c20' : '#2a2d33'); g.fillStyle = gr; g.fillRect(x, y, 8, 8); }
  });
  t.repeat.set(6, 6);
  return t;
}
function numberTexture(num, plate) {
  return canvasTexture(128, 64, (g, w, h) => {
    if (plate) { g.fillStyle = '#f2efe6'; g.fillRect(0, 0, w, h); g.strokeStyle = '#15161a'; g.lineWidth = 4; g.strokeRect(2, 2, w - 4, h - 4); }
    g.font = 'bold 50px "Bebas Neue", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    if (!plate) { g.lineWidth = 6; g.strokeStyle = 'rgba(10,10,12,.9)'; g.strokeText(num, w / 2, h / 2 + 3); }
    g.fillStyle = plate ? '#15161a' : '#f4efe6'; g.fillText(num, w / 2, h / 2 + 3);
  });
}

/* ---------------- geometry helpers ---------------- */
const tmpM = new THREE.Matrix4(), tmpQ = new THREE.Quaternion(), tmpE = new THREE.Euler();
/** Collects parts per material, bakes their transforms and merges them. */
class Parts {
  constructor() { this.byMat = new Map(); }
  add(geo, mat, pos = [0, 0, 0], rot = [0, 0, 0], scl = [1, 1, 1]) {
    let g = geo.index ? geo.toNonIndexed() : geo.clone();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
    g.clearGroups();
    g.applyMatrix4(tmpM.compose(new V3(...pos), tmpQ.setFromEuler(tmpE.set(...rot)), new V3(...scl)));
    if (!this.byMat.has(mat)) this.byMat.set(mat, []);
    this.byMat.get(mat).push(g);
    return this;
  }
  /** Cylinder (or any y-axis geometry) stretched between two points. */
  between(a, b, r0, r1, mat, seg = 10) {
    const A = new V3(...a), B = new V3(...b), d = new V3().subVectors(B, A), len = d.length();
    const g = new THREE.CylinderGeometry(r1, r0, len, seg);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new V3(0, 1, 0), d.normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return this.add(g, mat);
  }
  build(parent, castShadow = true) {
    for (const [mat, geos] of this.byMat) {
      const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
      m.castShadow = castShadow; m.receiveShadow = true; parent.add(m);
    }
    this.byMat.clear();
    return parent;
  }
}
/** Side-profile shape (x = forward, y = up) extruded symmetrically across the bike. */
function sideExtrude(points, width, bevel = .04, curves = 14) {
  const s = new THREE.Shape();
  points.forEach((p, i) => {
    if (i === 0) s.moveTo(p[0], p[1]);
    else if (p.length === 4) s.quadraticCurveTo(p[0], p[1], p[2], p[3]);
    else s.lineTo(p[0], p[1]);
  });
  const depth = Math.max(.002, width - 2 * bevel);
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel * .85, bevelSegments: 4, curveSegments: curves });
  g.translate(0, 0, -depth / 2);
  g.rotateY(-PI / 2); // shape x -> +z (forward), extrusion -> x (across)
  g.computeVertexNormals();
  return g;
}
/** Smooth tapered limb hanging down -y from its joint. */
function limbGeo(len, r0, r1, seg = 14) {
  const pts = [];
  const n = 10;
  pts.push(new THREE.Vector2(0, -len - r1 * .7));
  pts.push(new THREE.Vector2(r1 * .75, -len - r1 * .45));
  for (let i = n; i >= 0; i--) {
    const t = i / n, bulge = Math.sin(PI * Math.min(1, t * 1.15)) * .12;
    pts.push(new THREE.Vector2((r0 + (r1 - r0) * t) * (1 + bulge), -t * len));
  }
  pts.push(new THREE.Vector2(r0 * .75, r0 * .45));
  pts.push(new THREE.Vector2(0, r0 * .7));
  return new THREE.LatheGeometry(pts, seg);
}

/* ---------------- bike ---------------- */
let bikeCount = 0;
export function makeBike(opts) {
  if (bikeAsset && (bikeAsset.forAll || opts.isPlayer)) return makeModelBike(opts);
  return makeProceduralBike(opts);
}
function makeProceduralBike({ paint, number }) {
  const M = sharedMats();
  const num = number || String(10 + (bikeCount++ * 7) % 90);
  const paintMat = physical({ color: paint, metalness: .35, roughness: .3, clearcoat: 1, clearcoatRoughness: .06 }, 1.1);
  const accentHex = luminance(paint) > .35 ? '#15161a' : '#f2efe6';
  const accent = physical({ color: accentHex, metalness: .2, roughness: .35, clearcoat: 1, clearcoatRoughness: .08 }, 1);

  const root = new THREE.Group(), lean = new THREE.Group(); root.add(lean);
  root.rotation.order = 'YXZ';
  const P = new Parts();

  // bodywork
  P.add(sideExtrude([[.02, .86], [.42, .88], [.56, .92, .54, 1.04], [.46, 1.15, .28, 1.14], [.1, 1.12, .0, 1.0], [.02, .86]], .38, .06), paintMat);            // tank
  P.add(sideExtrude([[-.48, .93], [.03, .92], [.03, .985], [-.2, 1.0, -.48, 1.03], [-.48, .93]], .3, .03), M.leatherBlack);                                     // seat
  P.add(sideExtrude([[-.4, .86], [-.06, .88], [-.08, .95], [-.48, 1.0], [-.78, 1.07, -.92, 1.06], [-.9, .98], [-.7, .9, -.4, .86]], .26, .04), paintMat);       // tail
  P.add(sideExtrude([[.52, .74], [.84, .79], [.99, .86, .98, .94], [.84, 1.03], [.7, 1.12, .6, 1.15], [.5, 1.0], [.52, .74]], .36, .06), paintMat);              // nose fairing
  P.add(sideExtrude([[.52, .9], [.52, .52], [.44, .36, .24, .34], [.06, .38], [.08, .56], [.22, .8, .52, .9]], .4, .04), paintMat);                              // side fairing
  P.add(sideExtrude([[.5, .78], [.12, .58], [.13, .63], [.5, .84], [.5, .78]], .415, .01), accent);                                                         // side stripe
  P.add(sideExtrude([[.97, .91], [.99, .94], [.62, 1.14], [.6, 1.11], [.97, .91]], .2, .015), accent);                                                         // nose stripe
  P.add(sideExtrude([[.6, 1.13], [.72, 1.12, .84, 1.03], [.86, 1.05], [.74, 1.26, .55, 1.27], [.6, 1.13]], .3, .01), M.glass);                                 // screen
  P.add(sideExtrude([[.05, .32], [.4, .3], [.36, .24, .1, .24], [.05, .32]], .34, .02), M.carbon);                                                              // belly pan

  // engine, frame, swingarm
  P.add(new THREE.BoxGeometry(.26, .3, .36), M.darkMetal, [0, .52, .1]);
  for (let i = 0; i < 5; i++) P.add(new THREE.BoxGeometry(.3, .012, .2), M.alu, [0, .66 + i * .03, .26], [-.35, 0, 0]);
  for (const sx of [-1, 1]) {
    const spar = new THREE.CatmullRomCurve3([new V3(.07 * sx, 1.0, .5), new V3(.15 * sx, .9, .25), new V3(.15 * sx, .72, -.02), new V3(.12 * sx, .55, -.1)]);
    P.add(new THREE.TubeGeometry(spar, 16, .035, 8), M.alu);
    P.between([.11 * sx, .53, -.08], [.11 * sx, .41, -.72], .03, .025, M.alu, 8);
    P.add(new THREE.BoxGeometry(.03, .06, .6), M.alu, [.11 * sx, .47, -.4], [-.18, 0, 0]);
    P.between([.17 * sx, .58, -.22], [.22 * sx, .58, -.22], .015, .015, M.darkMetal, 6);     // footpegs
    P.between([.15 * sx, .58, -.18], [.15 * sx, .7, -.3], .012, .012, M.alu, 6);            // rearsets
  }
  // rear shock spring
  const helix = []; for (let i = 0; i <= 60; i++) { const a = i / 60 * PI * 14; helix.push(new V3(Math.cos(a) * .035, .55 + i / 60 * .3, -.16 + Math.sin(a) * .035)); }
  P.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helix), 120, .007, 5), paintMat);
  P.between([0, .55, -.16], [0, .86, -.16], .015, .015, M.chrome, 8);

  // fork, clamps, bars, mirrors
  for (const sx of [-1, 1]) {
    P.between([.09 * sx, .41, .74], [.09 * sx, .72, .63], .026, .026, M.gold, 12);
    P.between([.09 * sx, .72, .63], [.09 * sx, 1.04, .52], .034, .034, M.plastic, 12);
    P.between([.08 * sx, 1.0, .5], [.3 * sx, .97, .44], .014, .014, M.darkMetal, 8);       // clip-on bar
    P.between([.27 * sx, .97, .44], [.33 * sx, .965, .43], .02, .02, M.plastic, 8);        // grip
    P.between([.16 * sx, 1.09, .66], [.27 * sx, 1.15, .65], .008, .008, M.darkMetal, 6);    // mirror stalk
    P.add(new THREE.BoxGeometry(.1, .055, .03), M.plastic, [.3 * sx, 1.16, .65]);
    P.add(new THREE.BoxGeometry(.08, .04, .005), M.chrome, [.3 * sx, 1.16, .634]);
    P.add(new THREE.SphereGeometry(.04, 12, 8), M.head, [.07 * sx, .9, .955], [0, 0, 0], [1.1, .6, .4]);
  }
  P.add(new THREE.BoxGeometry(.2, .03, .08), M.alu, [0, 1.04, .52], [-.35, 0, 0]);
  P.add(new THREE.TorusGeometry(.385, .028, 6, 18, 1.5), paintMat, [0, .41, .74], [0, PI / 2, 0]);   // front mudguard
  P.add(new THREE.TorusGeometry(.4, .02, 6, 14, .9), M.plastic, [0, .41, -.72], [PI * .55, PI / 2, 0]); // hugger

  // exhaust and chain
  const header = new THREE.CatmullRomCurve3([new V3(0, .64, .42), new V3(.02, .38, .38), new V3(.06, .3, .05), new V3(.14, .36, -.3), new V3(.17, .5, -.47)]);
  P.add(new THREE.TubeGeometry(header, 24, .028, 8), M.alu);
  P.add(new THREE.CylinderGeometry(.065, .075, .44, 16), M.carbon, [.18, .56, -.62], [PI / 2 - .3, 0, 0]);
  P.add(new THREE.CylinderGeometry(.05, .05, .06, 14), M.chrome, [.18, .62, -.85], [PI / 2 - .3, 0, 0]);
  const chain = new THREE.CatmullRomCurve3([new V3(.1, .56, .0), new V3(.1, .55, -.36), new V3(.1, .54, -.72), new V3(.1, .41, -.85), new V3(.1, .28, -.72), new V3(.1, .37, -.36), new V3(.1, .44, 0), new V3(.1, .5, .06)], true);
  P.add(new THREE.TubeGeometry(chain, 60, .011, 5, true), M.darkMetal);

  // lights, plate, numbers
  P.add(new THREE.BoxGeometry(.16, .025, .02), M.tail, [0, .985, -.905]);
  P.between([0, .95, -.85], [0, .86, -.96], .01, .01, M.darkMetal, 6);
  P.build(lean);

  const plate = new THREE.Mesh(new THREE.PlaneGeometry(.16, .09), standard({ map: numberTexture(num, true), roughness: .6 }));
  plate.position.set(0, .86, -.965); plate.rotation.set(-.2, PI, 0); lean.add(plate);
  const decalMat = standard({ map: numberTexture(num, false), transparent: true, roughness: .4, polygonOffset: true, polygonOffsetFactor: -4 });
  for (const sx of [-1, 1]) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(.2, .1), decalMat);
    d.position.set(.132 * sx, .985, -.62); d.rotation.set(0, sx * PI / 2, -.12 * sx); lean.add(d);
  }

  // wheels
  const wheels = [];
  for (const [z, front] of [[.74, true], [-.72, false]]) {
    const w = new THREE.Group(); w.position.set(0, .41, z); lean.add(w);
    const W = new Parts();
    W.add(new THREE.TorusGeometry(.33, .085, 16, 56), M.rubber, [0, 0, 0], [0, PI / 2, 0], [1, 1, 1.2]);
    W.add(new THREE.TorusGeometry(.262, .02, 8, 48), M.darkMetal, [0, 0, 0], [0, PI / 2, 0]);
    W.add(new THREE.TorusGeometry(.248, .008, 6, 48), paintMat, [.03, 0, 0], [0, PI / 2, 0]);      // rim tape
    W.add(new THREE.CylinderGeometry(.05, .05, .13, 16), M.darkMetal, [0, 0, 0], [0, 0, PI / 2]);
    for (let k = 0; k < 5; k++) { const a = k / 5 * PI * 2; W.add(new THREE.BoxGeometry(.03, .21, .022), M.darkMetal, [0, Math.cos(a) * .15, Math.sin(a) * .15], [a, 0, 0]); }
    for (const sx of front ? [-1, 1] : [-1]) W.add(new THREE.CylinderGeometry(front ? .16 : .11, front ? .16 : .11, .01, 32), M.disc, [.075 * sx, 0, 0], [0, 0, PI / 2]);
    W.add(new THREE.CylinderGeometry(.13, .13, .008, 28), M.darkMetal, [.1, 0, 0], [0, 0, PI / 2]);   // sprocket / carrier
    W.build(w);
    wheels.push(w);
    // calipers do not spin
    const C = new Parts();
    for (const sx of front ? [-1, 1] : [-1]) C.add(new THREE.BoxGeometry(.04, .09, .1), M.gold, [.08 * sx, .41 + (front ? .09 : .06), z + (front ? -.1 : .06)], [front ? .5 : -.4, 0, 0]);
    C.build(lean);
  }

  const seat = new THREE.Object3D(); seat.position.set(0, 1.0, -.22); lean.add(seat);
  return { root, lean, wheels, seat };
}

/* ---------------- rider ---------------- */
// Joint layout is shared with the poses in rider.js: shoulders at (±.22,.44), upper arm .3, forearm .3, hips at (±.12,-.04), thigh and shin .44.
function makeProceduralRider({ jacket, helmet, accent, hair = false }) {
  const M = sharedMats();
  const accentHex = accent || (luminance(jacket) > .4 ? '#15161a' : '#f2efe6');
  const suit = physical({ color: jacket, roughness: .48, clearcoat: .35, clearcoatRoughness: .35, sheen: .4, sheenColor: new THREE.Color(jacket) }, .6);
  const trim = physical({ color: accentHex, roughness: .45, clearcoat: .35, clearcoatRoughness: .35 }, .6);
  const shell = physical({ color: helmet, roughness: .22, metalness: .25, clearcoat: 1, clearcoatRoughness: .04 }, 1.2);

  const group = new THREE.Group();
  const J = {};
  const joint = (name, parent, x = 0, y = 0, z = 0) => { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); J[name] = g; return g; };

  const pelvis = joint('pelvis', group);
  new Parts()
    .add(new THREE.SphereGeometry(.16, 18, 12), M.leatherBlack, [0, .0, -.01], [0, 0, 0], [1.05, .62, .82])
    .add(new THREE.TorusGeometry(.15, .018, 6, 24), trim, [0, .06, 0], [PI / 2, 0, 0], [1.05, .8, 1])
    .build(pelvis);

  const torso = joint('torso', pelvis);
  new Parts()
    .add(new THREE.CapsuleGeometry(.165, .22, 6, 16), suit, [0, .28, 0], [0, 0, 0], [1.15, 1, .8])
    .add(new THREE.SphereGeometry(.12, 16, 10), trim, [0, .38, -.1], [-.2, 0, 0], [1, .9, .75])       // aero hump
    .add(new THREE.BoxGeometry(.018, .36, .02), trim, [0, .27, .135])                                  // zip stripe
    .add(new THREE.TorusGeometry(.07, .022, 6, 18), M.leatherBlack, [0, .5, 0], [PI / 2, 0, 0])       // collar
    .add(new THREE.SphereGeometry(.088, 14, 10), trim, [.2, .44, 0], [0, 0, 0], [1, .9, 1.05])        // shoulder armour
    .add(new THREE.SphereGeometry(.088, 14, 10), trim, [-.2, .44, 0], [0, 0, 0], [1, .9, 1.05])
    .build(torso);

  const neck = joint('neck', torso, 0, .5, 0);
  let hairPivot = null;
  const H = new Parts()
    .add(new THREE.SphereGeometry(.152, 32, 22), shell, [0, .15, .0], [0, 0, 0], [1, 1.02, 1.12])
    .add(new THREE.SphereGeometry(.158, 28, 12, PI / 2 - .82, 1.64, 1.12, .58), M.visor, [0, .15, .0], [0, 0, 0], [1, 1.02, 1.12])
    .add(new THREE.SphereGeometry(.1535, 40, 4, 0, PI * 2, PI / 2 - .1, .2), trim, [0, .15, .0], [0, 0, PI / 2], [1.02, 1, 1.12]) // painted band front-to-back
    .add(new THREE.BoxGeometry(.13, .025, .07), shell, [0, .27, -.13], [.45, 0, 0])                  // spoiler
    .add(new THREE.BoxGeometry(.07, .03, .02), M.plastic, [0, .05, .16], [.3, 0, 0])                  // chin vent
    .add(new THREE.CylinderGeometry(.11, .12, .05, 18), M.leatherBlack, [0, .01, 0]);                 // neck roll
  H.build(neck);
  if (hair) {
    hairPivot = new THREE.Group(); hairPivot.position.set(0, .06, -.15); neck.add(hairPivot);
    const braid = new THREE.Group(); braid.rotation.x = 1.0; hairPivot.add(braid);
    const B = new Parts();
    for (let i = 0; i < 7; i++) B.add(new THREE.SphereGeometry(.05 - i * .004, 10, 8), M.hair, [((i % 2) - .5) * .012, -.04 - i * .075, 0], [0, 0, 0], [1, 1.35, 1]);
    B.add(new THREE.SphereGeometry(.03, 8, 6), M.hair, [0, -.58, 0], [0, 0, 0], [1, 1.6, 1]);
    B.build(braid);
  }

  for (const [k, sx] of [['L', 1], ['R', -1]]) {
    const sh = joint('sh' + k, torso, .22 * sx, .44, 0);
    new Parts().add(limbGeo(.3, .068, .056), suit).build(sh);
    const el = joint('el' + k, sh, 0, -.3, 0);
    new Parts()
      .add(limbGeo(.26, .056, .046), suit)
      .add(new THREE.SphereGeometry(.05, 12, 8), trim, [0, 0, -.02], [0, 0, 0], [1, .9, .8])            // elbow pad
      .add(new THREE.CylinderGeometry(.055, .05, .07, 14), M.leatherBlack, [0, -.24, 0])                // glove cuff
      .build(el);
    const hand = joint('hand' + k, el, 0, -.3, 0);
    new Parts()
      .add(new THREE.CapsuleGeometry(.042, .05, 4, 10), M.leatherBlack, [0, 0, .005], [0, 0, 0], [1.05, 1, .75])
      .add(new THREE.BoxGeometry(.075, .03, .03), M.carbon, [0, -.02, .035])                            // knuckle guard
      .build(hand);
    const hip = joint('hip' + k, pelvis, .12 * sx, -.04, 0);
    new Parts().add(limbGeo(.44, .092, .068), suit).add(new THREE.SphereGeometry(.095, 14, 10), trim, [0, -.03, 0], [0, 0, 0], [1, .55, 1]).build(hip);
    const kn = joint('knee' + k, hip, 0, -.44, 0);
    new Parts()
      .add(limbGeo(.3, .068, .055), suit)
      .add(new THREE.BoxGeometry(.035, .11, .08), M.slider, [.07 * sx, .0, .03], [0, 0, .25 * sx])     // knee slider
      .add(new THREE.CylinderGeometry(.062, .058, .2, 14), M.leatherBlack, [0, -.36, 0])               // boot shaft
      .add(new THREE.TorusGeometry(.061, .01, 6, 18), trim, [0, -.27, 0], [PI / 2, 0, 0])              // boot cuff
      .add(new THREE.CapsuleGeometry(.05, .14, 4, 10), M.leatherBlack, [0, -.45, .06], [PI / 2, 0, 0], [1.05, 1, .85])
      .add(new THREE.BoxGeometry(.1, .02, .24), M.sole, [0, -.49, .06])
      .add(new THREE.BoxGeometry(.03, .04, .06), M.slider, [.05 * sx, -.45, .14])                       // toe slider
      .build(kn);
  }
  return { group, J, hair: hairPivot, weapon: null };
}

/* ---------------- licensed models (see ASSETS.md) ---------------- */
// assets/models.json lists which glTF files to use; a missing entry falls back to the procedural model.
let riderAsset = null, bikeAsset = null;
export async function loadModels(base) {
  let manifest;
  try { manifest = await (await fetch(base + 'models.json')).json(); } catch { return; }
  const loader = new GLTFLoader();
  if (manifest.bike) {
    try { bikeAsset = prepareBike(await loader.loadAsync(base + manifest.bike), manifest.bikeOptions || {}); }
    catch (e) { console.warn('Bike model failed to load; using the procedural bike.', e); }
  }
  if (manifest.rider) {
    try { riderAsset = prepareRider(await loader.loadAsync(base + manifest.rider)); }
    catch (e) { console.warn('Rider model failed to load; using the procedural rider.', e); }
  }
}

/** Paint zones from skin weights: red = suit, green = accent (forearms, shoulders), blue = black (gloves, boots, head). */
function prepareRider(gltf) {
  const scene = gltf.scene;
  let skinned = null;
  scene.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
  if (!skinned) throw new Error('rider model has no skinned mesh');
  const geo = skinned.geometry, bones = skinned.skeleton.bones;
  const zoneOf = bones.map((b) => (/Hand|neck|Head|head/.test(b.name) || /^(Left|Right)(Leg|Foot|ToeBase)$/.test(b.name)) ? 2 : /ForeArm/.test(b.name) ? 1 : 0);
  const si = geo.attributes.skinIndex, sw = geo.attributes.skinWeight, n = si.count, col = new Float32Array(n * 3);
  const get = ['getX', 'getY', 'getZ', 'getW'];
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) col[i * 3 + zoneOf[si[get[k]](i)]] += sw[get[k]](i);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const old = skinned.material;
  for (const k of ['map', 'metalnessMap', 'roughnessMap', 'normalMap']) if (old[k]) old[k].dispose();
  old.dispose();
  scene.updateMatrixWorld(true);
  const wp = (name) => scene.getObjectByName(name).getWorldPosition(new V3());
  const facesBack = wp('headfront').z < wp('Head').z;
  return { scene, facesBack, scale: .44 / wp('LeftUpLeg').distanceTo(wp('LeftLeg')) };
}

function suitMaterial(suitHex, accentHex) {
  const m = physical({ vertexColors: true, roughness: .5, metalness: .05, clearcoat: .35, clearcoatRoughness: .35 }, .6);
  const u = { cSuit: { value: new THREE.Color(suitHex) }, cAccent: { value: new THREE.Color(accentHex) }, cBlack: { value: new THREE.Color('#141518') } };
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.fragmentShader = 'uniform vec3 cSuit, cAccent, cBlack;\n' + sh.fragmentShader.replace('#include <color_fragment>', 'diffuseColor.rgb = cSuit * vColor.r + cAccent * vColor.g + cBlack * vColor.b;');
  };
  m.customProgramCacheKey = () => 'rider-zones';
  return m;
}

export function makeRider(opts) {
  const rider = makeProceduralRider(opts);
  if (riderAsset) attachSkinnedRider(rider, opts);
  return rider;
}

/**
 * Puts the licensed skinned rider on top of the procedural pose rig. The rig's joints stay as invisible
 * "drivers": every frame sync() copies each joint's rotation (relative to its rest pose, arms and legs
 * hanging straight down) onto the matching bone, so all poses in rider.js work unchanged.
 */
function attachSkinnedRider(rider, opts) {
  const { group, J } = rider;
  const model = SkeletonUtils.clone(riderAsset.scene);
  if (riderAsset.facesBack) model.rotation.y = PI;
  model.scale.multiplyScalar(riderAsset.scale);
  group.add(model);
  group.updateMatrixWorld(true);
  const B = (name) => model.getObjectByName(name);
  model.position.sub(B('Hips').getWorldPosition(new V3()));
  model.updateMatrixWorld(true);

  let skinned = null;
  model.traverse((o) => { if (o.isSkinnedMesh) skinned = o; });
  skinned.frustumCulled = false; skinned.castShadow = true; skinned.receiveShadow = true;
  const accentHex = opts.accent || (luminance(opts.jacket) > .4 ? '#15161a' : '#f2efe6');
  skinned.material = suitMaterial(opts.jacket, accentHex);

  // hide the procedural body; the helmet (and braid) moves onto the model's head
  for (const [name, g] of Object.entries(J)) if (name !== 'neck') g.children.forEach((c) => { if (c.isMesh) c.visible = false; });
  const head = B('Head'), headTop = B('head_end').getWorldPosition(new V3()), headPos = head.getWorldPosition(new V3());
  const boneScale = head.getWorldScale(new V3()).x;
  const helmetScale = THREE.MathUtils.clamp(headPos.distanceTo(headTop) / .26, .8, 1.35);
  const helmetRoot = new THREE.Group();
  head.add(helmetRoot);
  const centre = headPos.clone().lerp(headTop, .5).addScaledVector(new V3(0, 1, 0), -.15 * helmetScale);
  helmetRoot.position.copy(head.worldToLocal(centre));
  helmetRoot.quaternion.copy(head.getWorldQuaternion(new THREE.Quaternion()).invert());
  helmetRoot.scale.setScalar(helmetScale / boneScale);
  [...J.neck.children].forEach((c) => helmetRoot.add(c));

  // boots over the model's bare feet: built along +z, upright in the bind pose
  for (const side of ['Left', 'Right']) {
    const foot = B(side + 'Foot'), toe = B(side + 'ToeBase');
    const a = foot.getWorldPosition(new V3()), b = toe.getWorldPosition(new V3());
    const len = Math.max(.24, a.distanceTo(b) * 2.1);
    const boot = new THREE.Group(); foot.add(boot);
    boot.position.copy(foot.worldToLocal(a.clone().lerp(b, .6).add(new V3(0, -.005, 0))));
    boot.quaternion.copy(foot.getWorldQuaternion(new THREE.Quaternion()).invert());
    boot.scale.setScalar(1 / boneScale);
    const M = sharedMats(), yaw = Math.atan2(b.x - a.x, b.z - a.z);
    new Parts()
      .add(new THREE.CapsuleGeometry(.058, len - .116, 4, 12), M.leatherBlack, [0, 0, 0], [PI / 2, yaw, 0], [1.2, 1, .95])
      .add(new THREE.BoxGeometry(.11, .022, len + .02), M.sole, [0, -.045, 0], [0, yaw, 0])
      .add(new THREE.BoxGeometry(.03, .04, .06), M.slider, [side === 'Left' ? .055 : -.055, 0, len * .35], [0, yaw, 0])
      .add(new THREE.CylinderGeometry(.06, .055, .16, 14), M.leatherBlack, [0, .08, -len * .3])
      .build(boot);
  }

  // weapons ride on the model's hands; bones point along +y, our weapons hang along -y
  for (const [k, name] of [['L', 'LeftHand'], ['R', 'RightHand']]) {
    const holder = new THREE.Group(); B(name).add(holder);
    holder.scale.setScalar(1 / boneScale); holder.rotation.x = PI;
    J['hand' + k] = holder;
  }

  // joint -> bone map, with a rest correction that turns the A-pose into our straight-down rest pose
  const spineBase = B('Hips').children.find((c) => /spine/i.test(c.name));
  const MAP = [['pelvis', B('Hips')], ['torso', spineBase, 1, B('neck')], ['neck', B('neck'), 1, B('head_end')],
    ['shL', B('LeftArm'), -1, B('LeftForeArm')], ['elL', B('LeftForeArm'), -1, B('LeftHand')],
    ['shR', B('RightArm'), -1, B('RightForeArm')], ['elR', B('RightForeArm'), -1, B('RightHand')],
    ['hipL', B('LeftUpLeg'), -1, B('LeftLeg')], ['kneeL', B('LeftLeg'), -1, B('LeftFoot')],
    ['hipR', B('RightUpLeg'), -1, B('RightLeg')], ['kneeR', B('RightLeg'), -1, B('RightFoot')]];
  const links = MAP.map(([joint, bone, dir, end]) => {
    const bind = bone.getWorldQuaternion(new THREE.Quaternion());
    const fix = new THREE.Quaternion();
    if (dir) fix.setFromUnitVectors(end.getWorldPosition(new V3()).sub(bone.getWorldPosition(new V3())).normalize(), new V3(0, dir, 0));
    return { joint: J[joint], bone, rest: fix.multiply(bind) };
  });
  const gq = new THREE.Quaternion(), q = new THREE.Quaternion(), pq = new THREE.Quaternion();
  rider.sync = () => {
    group.getWorldQuaternion(gq).invert();
    for (const l of links) {
      l.joint.getWorldQuaternion(q).premultiply(gq).multiply(l.rest);
      l.bone.parent.getWorldQuaternion(pq).premultiply(gq).invert();
      l.bone.quaternion.copy(pq.multiply(q));
      l.bone.updateMatrixWorld(true);
    }
  };
  rider.sync();
}

/* ---------------- licensed bike ---------------- */
// bikeOptions in models.json can override anything guessed here:
// { "flip": true, "length": 2.1, "seatY": .95, "seatZ": -.2, "forAll": false, "hide": ["regex"], "paint": ["regex"], "wheels": ["regex"] }
const WHEEL_RE = /wheel|tyre|tire|rim|spoke|disc|disk|brake|rotor|rueda|reifen|felge/i;
const LOGO_RE = /logo|decal|badge|emblem|sticker|ducati|brand|label|text/i;
function prepareBike(gltf, o) {
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(scene), size = box.getSize(new V3());
  const holder = new THREE.Group(); holder.add(scene);
  if (size.x > size.z) holder.rotation.y = PI / 2;        // long axis along z
  if (o.flip) holder.rotation.y += PI;                    // face +z
  holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder); size = box.getSize(new V3());
  const scale = (o.length || 2.1) / size.z;
  holder.scale.setScalar(scale); holder.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(holder);
  const c = box.getCenter(new V3());
  holder.position.set(-c.x, -box.min.y, -c.z);
  holder.updateMatrixWorld(true);
  const re = (list, fallback) => list ? new RegExp(list.join('|'), 'i') : fallback;
  const hideRe = re(o.hide, LOGO_RE), wheelRe = re(o.wheels, WHEEL_RE), paintRe = o.paint ? re(o.paint) : null;
  let triangles = 0;
  holder.traverse((m) => { if (m.isMesh) triangles += (m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count) / 3; });
  return { holder, hideRe, wheelRe, paintRe, forAll: !!o.forAll, seatY: o.seatY ?? .95, seatZ: o.seatZ ?? -.2, triangles };
}
const isPaintColour = (col) => col && col.r > .35 && col.r > col.g * 2.2 && col.r > col.b * 2.2;   // the stock red bodywork
function makeModelBike({ paint }) {
  const A = bikeAsset;
  const root = new THREE.Group(), lean = new THREE.Group(); root.add(lean);
  root.rotation.order = 'YXZ';
  const model = A.holder.clone(true);
  lean.add(model);
  model.updateMatrixWorld(true);
  const paintCol = new THREE.Color(paint), recoloured = new Map();
  const wheelMeshes = { front: [], rear: [] };
  model.traverse((m) => {
    if (!m.isMesh) return;
    m.castShadow = true; m.receiveShadow = true;
    const name = `${m.name} ${(m.material && m.material.name) || ''}`;
    if (A.hideRe.test(name)) { m.visible = false; return; }
    const mats = Array.isArray(m.material) ? m.material : [m.material];
    const next = mats.map((mat) => {
      if (!mat) return mat;
      const isPaint = A.paintRe ? A.paintRe.test(mat.name) : isPaintColour(mat.color);
      if (!isPaint) { if (envTex && !mat.envMap) { mat.envMap = envTex; mat.envMapIntensity = .8; } return mat; }
      if (!recoloured.has(mat)) {
        const pm = physical({ color: paintCol, metalness: .35, roughness: .3, clearcoat: 1, clearcoatRoughness: .06, map: null, normalMap: mat.normalMap || null }, 1.1);
        recoloured.set(mat, pm);
      }
      return recoloured.get(mat);
    });
    m.material = Array.isArray(m.material) ? next : next[0];
    if (A.wheelRe.test(name)) {
      const ctr = new THREE.Box3().setFromObject(m).getCenter(new V3());
      lean.worldToLocal(ctr);
      (ctr.z > 0 ? wheelMeshes.front : wheelMeshes.rear).push(m);
    }
  });
  // wheels spin about their own centre: re-parent their meshes into pivots
  const wheels = [];
  for (const list of [wheelMeshes.front, wheelMeshes.rear]) {
    if (!list.length) continue;
    const box = new THREE.Box3(); list.forEach((m) => box.expandByObject(m));
    const pivot = new THREE.Group(); pivot.position.copy(lean.worldToLocal(box.getCenter(new V3())));
    lean.add(pivot); pivot.updateMatrixWorld(true);
    list.forEach((m) => pivot.attach(m));
    wheels.push(pivot);
  }
  const seat = new THREE.Object3D(); seat.position.set(0, A.seatY, A.seatZ); lean.add(seat);
  return { root, lean, wheels, seat };
}
