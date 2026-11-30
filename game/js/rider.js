// Bikes, a jointed rider rig with named poses, weapons and tractors. All placeholder geometry, PBR materials.
import * as THREE from 'three';

const V3 = THREE.Vector3;
let envTex = null;
export function setEnvMap(t) { envTex = t; }
const std = (color, rough = .85, metal = 0, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
const env = (m, i) => { if (envTex) { m.envMap = envTex; m.envMapIntensity = i; } return m; };
function mesh(parent, geo, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
  const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.set(rx, ry, rz);
  m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
}
/** Capsule hanging down -y from its pivot, like a limb from a joint. */
function bone(parent, len, r, mat) {
  const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(.01, len - 2 * r), 4, 10), mat);
  m.position.y = -len / 2; m.castShadow = true; parent.add(m); return m;
}

/* ---------------- bike ---------------- */
export function makeBike({ paint }) {
  const root = new THREE.Group(), lean = new THREE.Group(); root.add(lean);
  root.rotation.order = 'YXZ';
  const pm = env(std(paint, .28, .55), .9), dark = env(std('#17181c', .55, .4), .5), chrome = env(std('#c9ccd2', .22, 1), 1), rubber = std('#0d0d0f', .95);
  const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => mesh(lean, geo, mat, x, y, z, rx, ry, rz);
  const wheels = [];
  const tg = new THREE.TorusGeometry(.31, .1, 12, 32), rg = new THREE.CylinderGeometry(.24, .24, .07, 20);
  for (const z of [.74, -.72]) {
    const w = new THREE.Group(); mesh(w, tg, rubber, 0, 0, 0, 0, Math.PI / 2); mesh(w, rg, chrome, 0, 0, 0, 0, 0, Math.PI / 2);
    w.position.set(0, .41, z); lean.add(w); wheels.push(w);
  }
  add(new THREE.BoxGeometry(.3, .34, .55), dark, 0, .58, 0);
  add(new THREE.BoxGeometry(.36, .24, .62), pm, 0, .88, .16, -.12);
  add(new THREE.BoxGeometry(.3, .09, .5), dark, 0, .93, -.3);
  add(new THREE.BoxGeometry(.28, .18, .46), pm, 0, .98, -.6, .28);
  add(new THREE.BoxGeometry(.42, .42, .32), pm, 0, .96, .62, -.55);
  add(new THREE.BoxGeometry(.3, .2, .03), std('#20262e', .1, .2, { transparent: true, opacity: .7 }), 0, 1.2, .66, -.75);
  for (const x of [-.1, .1]) { add(new THREE.CylinderGeometry(.03, .03, .72, 8), chrome, x, .72, .6, -.42); add(new THREE.BoxGeometry(.05, .06, .72), dark, x * 1.3, .46, -.36); }
  add(new THREE.CylinderGeometry(.065, .075, .55, 12), chrome, .2, .5, -.48, Math.PI / 2);
  add(new THREE.CylinderGeometry(.025, .025, .74, 8), dark, 0, 1.08, .46, 0, 0, Math.PI / 2);
  add(new THREE.BoxGeometry(.18, .06, .03), std('#ff2a1a', .4, 0, { emissive: '#ff2a1a', emissiveIntensity: 3 }), 0, 1.02, -.83);
  add(new THREE.SphereGeometry(.07, 10, 8), std('#fff6e0', .2, 0, { emissive: '#fff2d6', emissiveIntensity: 2 }), 0, .98, .79);
  const seat = new THREE.Object3D(); seat.position.set(0, 1.0, -.22); lean.add(seat);
  return { root, lean, wheels, seat };
}

/* ---------------- rider rig ---------------- */
export const JOINTS = ['pelvis', 'torso', 'neck', 'shL', 'elL', 'shR', 'elR', 'hipL', 'kneeL', 'hipR', 'kneeR'];
// L = rider's left = +x (the rider faces +z)
export function makeRider({ jacket, helmet, hair = false }) {
  const jm = env(std(jacket, .7, .05), .3), pm = std('#1c1e25', .85), sm = std('#c08a6a', .7), bm = std('#111216', .6), hm = std('#2a1c16', .6);
  const group = new THREE.Group();
  const J = {};
  const pelvis = new THREE.Group(); group.add(pelvis); J.pelvis = pelvis;
  mesh(pelvis, new THREE.BoxGeometry(.32, .16, .22), pm);
  const torso = new THREE.Group(); pelvis.add(torso); J.torso = torso;
  const tm = mesh(torso, new THREE.CapsuleGeometry(.18, .2, 4, 10), jm, 0, .28, 0); tm.scale.set(1.15, 1, .82);
  const neck = new THREE.Group(); neck.position.y = .5; torso.add(neck); J.neck = neck;
  let hairPivot = null;
  if (hair) {
    mesh(neck, new THREE.SphereGeometry(.12, 16, 12), sm, 0, .13, 0);
    mesh(neck, new THREE.SphereGeometry(.132, 16, 12, 0, Math.PI * 2, 0, Math.PI * .62), hm, 0, .14, -.02, -.55);
    hairPivot = new THREE.Group(); hairPivot.position.set(0, .14, -.1); neck.add(hairPivot);
    const braid = new THREE.Group(); braid.rotation.x = 1.0; hairPivot.add(braid); bone(braid, .55, .055, hm);
  } else {
    mesh(neck, new THREE.SphereGeometry(.155, 18, 14), env(std(helmet, .25, .3), .9), 0, .14, .01);
    mesh(neck, new THREE.SphereGeometry(.16, 18, 10, Math.PI / 2 - .85, 1.7, 1.2, .62), env(std('#101218', .08, .6), 1.4), 0, .14, .01);
  }
  for (const [k, sx] of [['L', 1], ['R', -1]]) {
    const sh = new THREE.Group(); sh.position.set(.22 * sx, .44, 0); torso.add(sh); J['sh' + k] = sh; bone(sh, .3, .068, jm);
    const el = new THREE.Group(); el.position.y = -.3; sh.add(el); J['el' + k] = el; bone(el, .28, .058, jm);
    const hand = new THREE.Group(); hand.position.y = -.3; el.add(hand); J['hand' + k] = hand; mesh(hand, new THREE.SphereGeometry(.06, 8, 6), bm);
    const hip = new THREE.Group(); hip.position.set(.12 * sx, -.04, 0); pelvis.add(hip); J['hip' + k] = hip; bone(hip, .44, .085, pm);
    const kn = new THREE.Group(); kn.position.y = -.44; hip.add(kn); J['knee' + k] = kn; bone(kn, .44, .07, pm);
    mesh(kn, new THREE.BoxGeometry(.11, .09, .24), bm, 0, -.46, .06);
  }
  return { group, J, hair: hairPivot, weapon: null };
}

// Poses are written for the LEFT side; mirror() flips them for the right.
export const POSE = {
  ride: { torso: [.8, 0, 0], neck: [-.55, 0, 0], shL: [-1.55, 0, .14], elL: [-.6, 0, 0], shR: [-1.55, 0, -.14], elR: [-.6, 0, 0], hipL: [-1.45, 0, .22], kneeL: [1.95, 0, 0], hipR: [-1.45, 0, -.22], kneeR: [1.95, 0, 0] },
  punch_wind: { shL: [-2.0, 0, .6], elL: [-2.1, 0, 0], torso: [.8, 0, .12] },
  punch_act: { shL: [-1.2, 0, 1.5], elL: [-.05, 0, 0], torso: [.72, 0, -.22] },
  kick_wind: { hipL: [-1.1, 0, .55], kneeL: [2.3, 0, 0], torso: [.8, 0, .1] },
  kick_act: { hipL: [-.9, 0, 1.4], kneeL: [.12, 0, 0], torso: [.7, 0, .3] },
  swing_wind: { shL: [-2.9, 0, .35], elL: [-.9, 0, 0], torso: [.75, 0, .15] },
  swing_act: { shL: [-1.35, 0, 1.55], elL: [-.1, 0, 0], torso: [.7, 0, -.3] },
  block: { shL: [-2.35, 0, -.4], elL: [-2.3, 0, 0], shR: [-2.35, 0, .4], elR: [-2.3, 0, 0], neck: [-.25, 0, 0] },
  stand: { torso: [.05, 0, 0], neck: [0, 0, 0], shL: [.05, 0, .12], elL: [-.15, 0, 0], shR: [.05, 0, -.12], elR: [-.15, 0, 0], hipL: [0, 0, .04], kneeL: [0, 0, 0], hipR: [0, 0, -.04], kneeR: [0, 0, 0] },
  lie: { torso: [0, 0, 0], neck: [.2, 0, 0], shL: [-.3, 0, 1.2], elL: [-.4, 0, 0], shR: [-.3, 0, -1.2], elR: [-.4, 0, 0], hipL: [-.2, 0, .3], kneeL: [.5, 0, 0], hipR: [.1, 0, -.25], kneeR: [.3, 0, 0] },
};
export function mirror(p) {
  const o = {};
  for (const [k, v] of Object.entries(p)) {
    const nk = k.endsWith('L') ? k.slice(0, -1) + 'R' : k.endsWith('R') ? k.slice(0, -1) + 'L' : k;
    o[nk] = [v[0], -v[1], -v[2]];
  }
  return o;
}
export function runPose(ph) {
  const sL = Math.sin(ph), sR = Math.sin(ph + Math.PI);
  return {
    torso: [.25, 0, 0], neck: [-.15, 0, 0],
    hipL: [sL * .9, 0, .04], kneeL: [Math.max(0, Math.sin(ph + 1.6)) * 1.3, 0, 0],
    hipR: [sR * .9, 0, -.04], kneeR: [Math.max(0, Math.sin(ph + 1.6 + Math.PI)) * 1.3, 0, 0],
    shL: [-sL * .7, 0, .1], elL: [-1.0, 0, 0], shR: [-sR * .7, 0, -.1], elR: [-1.0, 0, 0],
  };
}
export function flailPose(t) {
  return {
    torso: [Math.sin(t * 5) * .6, 0, Math.sin(t * 4) * .4], neck: [Math.sin(t * 7) * .4, 0, 0],
    shL: [-1.5 + Math.sin(t * 9) * 1.2, 0, 1 + Math.sin(t * 7) * .6], elL: [-.6 + Math.sin(t * 11) * .5, 0, 0],
    shR: [-1.5 + Math.sin(t * 8 + 1) * 1.2, 0, -1 - Math.sin(t * 6) * .6], elR: [-.6 + Math.sin(t * 10) * .5, 0, 0],
    hipL: [-.6 + Math.sin(t * 6) * .8, 0, .5], kneeL: [.8 + Math.sin(t * 9) * .6, 0, 0],
    hipR: [-.6 + Math.sin(t * 7 + 2) * .8, 0, -.5], kneeR: [.8 + Math.sin(t * 8) * .6, 0, 0],
  };
}
const ZERO = [0, 0, 0];
export function applyPose(rider, pose, k) {
  for (const j of JOINTS) {
    const t = pose[j] || ZERO, r = rider.J[j].rotation;
    r.x += (t[0] - r.x) * k; r.y += (t[1] - r.y) * k; r.z += (t[2] - r.z) * k;
  }
}

/* ---------------- weapons ---------------- */
export const WEAPONS = {
  lathi: { name: 'Bamboo lathi', dur: 8, power: 1.0 },
  chain: { name: 'Tow chain', dur: 10, power: 1.1 },
  iron: { name: 'Tyre iron', dur: 12, power: 1.2 },
  flail: { name: 'Yak-bell flail', dur: 7, power: 1.3 },
};
export function makeWeapon(key) {
  const g = new THREE.Group();
  const metal = env(std('#8a8e96', .35, .9), 1), wood = std('#8a6a3a', .75);
  if (key === 'lathi') mesh(g, new THREE.CylinderGeometry(.022, .026, 1.5, 8), std('#c9a35e', .65), 0, -.6, 0);
  else if (key === 'chain') { const link = new THREE.TorusGeometry(.04, .013, 6, 10); for (let i = 0; i < 11; i++) mesh(g, link, metal, 0, -.02 - i * .065, 0, 0, i % 2 ? Math.PI / 2 : 0); }
  else if (key === 'iron') { mesh(g, new THREE.CylinderGeometry(.018, .018, .7, 8), metal, 0, -.3, 0); mesh(g, new THREE.BoxGeometry(.22, .03, .03), metal, 0, -.64, 0); }
  else if (key === 'flail') { mesh(g, new THREE.CylinderGeometry(.022, .022, .5, 8), wood, 0, -.2, 0); mesh(g, new THREE.CylinderGeometry(.008, .008, .3, 4), std('#5a4630', .9), 0, -.6, 0); mesh(g, new THREE.CylinderGeometry(.06, .09, .14, 12), env(std('#c9a03a', .3, .9), 1), 0, -.8, 0); }
  return g;
}

/* ---------------- tractor with hay trailer ---------------- */
export function makeTractor(color = '#b8322a') {
  const g = new THREE.Group();
  const body = std(color, .5, .2), dark = std('#1b1c20', .7), tyre = std('#0f0f10', .95), hay = std('#d9b560', .95), wood = std('#6b4a2f', .9);
  mesh(g, new THREE.BoxGeometry(1.3, .9, 1.9), body, 0, 1.05, 1.8);
  mesh(g, new THREE.BoxGeometry(.9, .7, 1.2), body, 0, .95, 3.0);
  for (const [x, z] of [[-.6, 1.3], [.6, 1.3], [-.6, 2.3], [.6, 2.3]]) mesh(g, new THREE.CylinderGeometry(.04, .04, 1.1, 6), dark, x, 2.05, z);
  mesh(g, new THREE.BoxGeometry(1.4, .08, 1.2), body, 0, 2.6, 1.8);
  for (const sx of [-1, 1]) {
    mesh(g, new THREE.TorusGeometry(.55, .22, 10, 22), tyre, sx * .85, .75, 1.6, 0, Math.PI / 2);
    mesh(g, new THREE.TorusGeometry(.32, .14, 8, 18), tyre, sx * .7, .45, 3.2, 0, Math.PI / 2);
    mesh(g, new THREE.TorusGeometry(.4, .15, 8, 18), tyre, sx * .95, .55, -1.6, 0, Math.PI / 2);
  }
  mesh(g, new THREE.BoxGeometry(2.0, .3, 3.4), wood, 0, .85, -1.6);
  for (let i = 0; i < 6; i++) mesh(g, new THREE.BoxGeometry(.9, .5, 1.05), hay, (i % 2 ? .48 : -.48), 1.25 + (i > 3 ? .5 : 0), -2.8 + (i % 3) * 1.1);
  return g;
}
