// Boot, render loop, camera, input, hit feel and HUD for the vertical slice.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { buildWorld, updateWorld, updateGrass, world, frameAt, mkF, softTex, groundY, inPuddle, HW, mood, sun, hemi } from './world.js';
import { ScenePass, FX, on, setFX, skyEnvironment } from './gfx.js';
import { Dust } from './dust.js';
import { setEnvMap, WEAPONS } from './rider.js';
import { loadModels } from './bike.js';
import { Race } from './race.js';
import { clamp, lerp, smooth, damp } from './noise.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const $ = (id) => document.getElementById(id);
const F = mkF();

/* ---------------- renderer & post ---------------- */
const renderer = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: false, powerPreference: 'high-performance' });
let pixelRatio = Math.min(devicePixelRatio, 1.4);
renderer.setPixelRatio(pixelRatio);
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.12;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(56, innerWidth / innerHeight, .1, 20000);
const pmrem = new THREE.PMREMGenerator(renderer);
const roomEnv = pmrem.fromScene(new RoomEnvironment(), .04).texture;
setEnvMap(roomEnv);
camera.layers.enable(1);   // layer 1 = small stuff that puddle reflections skip

const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType }));
composer.setPixelRatio(pixelRatio); composer.setSize(innerWidth, innerHeight);
let scenePass;   // added first, once the world exists
composer.addPass(new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), .2, .5, 1.5));
composer.addPass(new OutputPass());
// scroll-fisheye-dolly-zoom: barrel pass with curve = 0.30·w², plus radial speed blur, vignette and grain
const lens = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, curve: { value: 0 }, blur: { value: 0 }, aspect: { value: innerWidth / innerHeight }, vig: { value: .5 }, time: { value: 0 }, grain: { value: .03 }, flash: { value: 0 }, grade: { value: 1 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
  fragmentShader: `uniform sampler2D tDiffuse; uniform float curve,blur,aspect,vig,time,grain,flash,grade; varying vec2 vUv;
  float rnd(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
  void main(){
    vec2 c=vec2(.5), d=vUv-c, da=d*vec2(aspect,1.);
    float r2=dot(da,da)/(.25*aspect*aspect+.25);
    vec2 uv=c+d*(1.+curve*r2)/(1.+curve);
    float amt=blur*.07*r2; vec3 col=vec3(0.);
    if(blur<.004) col=texture2D(tDiffuse,uv).rgb;
    else { for(int i=0;i<7;i++){ float f=float(i)/6.; col+=texture2D(tDiffuse,c+(uv-c)*(1.-amt*f)).rgb; } col/=7.; }
    float ca=.004*(blur+curve)*r2;
    col.r=mix(col.r,texture2D(tDiffuse,c+(uv-c)*(1.+ca)).r,.6);
    float l=dot(col,vec3(.2126,.7152,.0722));
    vec3 g=mix(vec3(l),col,1.0+.28*(1.-abs(l*2.-1.)));                              // vibrance, strongest in the midtones
    g=mix(g,g*g*(3.-2.*g),.42);                                                     // contrast curve
    g*=mix(vec3(.90,1.0,1.13),vec3(1.07,1.005,.91),smoothstep(.08,.72,l));          // teal shadows, warm highlights
    g+=vec3(.012,.010,.020)*(1.-smoothstep(0.,.35,l));
    col=mix(col,clamp(g,0.,1.),grade);
    col*=mix(1.,smoothstep(1.45,.25,sqrt(r2)),vig);
    col=mix(col,vec3(1.,.35,.2),flash*smoothstep(.2,1.,r2));
    col+=(rnd(vUv*vec2(1731.,977.)+fract(time))-.5)*grain;
    gl_FragColor=vec4(col,1.);
  }`,
});
composer.addPass(lens);
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight); composer.setSize(innerWidth, innerHeight);
  lens.uniforms.aspect.value = innerWidth / innerHeight;
});

/* ---------------- sparks ---------------- */
const SPARKS = 400;
const sparkGeo = new THREE.BufferGeometry();
const sPos = new Float32Array(SPARKS * 3), sCol = new Float32Array(SPARKS * 3), sVel = new Float32Array(SPARKS * 3), sLife = new Float32Array(SPARKS), sBase = new Float32Array(SPARKS * 3);
sparkGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
sparkGeo.setAttribute('color', new THREE.BufferAttribute(sCol, 3));
let sparks, sparkHead = 0;
function burst(p, n, hex, speed = 5) {
  const c = new THREE.Color(hex);
  for (let i = 0; i < n; i++) {
    const k = sparkHead = (sparkHead + 1) % SPARKS;
    sPos.set([p.x, p.y, p.z], k * 3);
    sVel.set([(Math.random() - .5) * speed, Math.random() * speed * .8, (Math.random() - .5) * speed], k * 3);
    sBase.set([c.r * 2, c.g * 2, c.b * 2], k * 3); sLife[k] = .5 + Math.random() * .4;
  }
}
function updateSparks(dt) {
  for (let k = 0; k < SPARKS; k++) {
    if (sLife[k] <= 0) { sCol[k * 3] = sCol[k * 3 + 1] = sCol[k * 3 + 2] = 0; continue; }
    sLife[k] -= dt;
    sVel[k * 3 + 1] -= 9 * dt;
    for (let j = 0; j < 3; j++) { sPos[k * 3 + j] += sVel[k * 3 + j] * dt; sCol[k * 3 + j] = sBase[k * 3 + j] * Math.max(0, sLife[k]) * 1.6; }
  }
  sparkGeo.attributes.position.needsUpdate = true; sparkGeo.attributes.color.needsUpdate = true;
}

/* ---------------- game state ---------------- */
let race, player;
let state = 'loading';        // loading | start | race | paused | results | wrecked
const settings = { reduceMotion: false };
let hitStop = 0, slowmo = 0, flash = 0, takedownVictim = null, finishT = 0;
const camKick = new V3();
const camPos = new V3(), camTgt = new V3(), dPos = new V3(), dTgt = new V3();
let camFov = 56, dFov = 56, lensCurve = 0, lensBlur = 0;

const toastsEl = $('toasts');
function toast(msg, kind = '') {
  const el = document.createElement('div'); el.className = 'toast glass ' + kind; el.textContent = msg;
  toastsEl.prepend(el);
  setTimeout(() => el.classList.add('out'), 2400); setTimeout(() => el.remove(), 2900);
  while (toastsEl.children.length > 4) toastsEl.lastChild.remove();
}
const tmp = new V3();
const hooks = {
  onHit(a, t, info) {
    t.rider.J.torso.getWorldPosition(tmp); tmp.y += .2;
    burst(tmp, info.blocked ? 10 : 22, info.blocked ? '#9fd0ff' : info.type === 'swing' ? '#ffd27a' : '#ffb347', info.type === 'kick' ? 6 : 4.5);
    if (a.isPlayer || t.isPlayer) {
      hitStop = info.blocked ? .04 : info.type === 'swing' ? .09 : .07;
      frameAt(t.s, F); camKick.addScaledVector(F.n, (a.isPlayer ? a.atk.side : -a.atk.side) * (settings.reduceMotion ? .05 : .22));
      if (t.isPlayer && !info.blocked) flash = Math.min(.5, flash + .25);
      if (a.isPlayer && info.blocked) toast(`${t.name} blocked`);
    }
  },
  onCrash(r, by, cause) {
    if (dust) { dust.puff(r.bike.root.position, 14); }
    r.bike.root.getWorldPosition(tmp); burst(tmp.add(new V3(0, .5, 0)), 26, '#c9b08a', 6);
    if (r.isPlayer) toast(cause === 'wall' ? 'You hit the wall' : cause === 'tractor' ? 'You hit a tractor' : 'You’re down', 'bad');
    else if (by && by.isPlayer) { slowmo = settings.reduceMotion ? 0 : .75; takedownVictim = r; toast(`${r.name} is down${cause === 'wall' ? ' — into the wall' : cause === 'tractor' ? ' — into a tractor' : ''}!`, 'good'); }
  },
  onDisarm(a, t, w) {
    const n = WEAPONS[w.key].name.toLowerCase();
    if (a.isPlayer) toast(`You took ${t.name}’s ${n}`, 'good');
    else if (t.isPlayer) toast(`${a.name} took your ${n}`, 'bad');
    else toast(`${a.name} took ${t.name}’s ${n}`);
  },
  onToast: (m) => toast(m),
  onRemount(r) { if (r.isPlayer) toast('Back on the bike'); },
  onFinish() { finishT = 0; setTimeout(showResults, 2600); },
  onWrecked() { setTimeout(() => { if (race.phase !== 'wrecked') return; state = 'wrecked'; showOverlay('wrecked'); }, 900); },
};

/* ---------------- input ---------------- */
const keys = new Set();
let prevPad = [];
function attack(type, side) {
  if (state !== 'race' || !player) return;
  if (side === 0) side = race.nearestSide(player) || 1;
  race.startAttack(player, type, side);
}
addEventListener('keydown', (e) => {
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  keys.add(e.code);
  if (state === 'start' && e.code === 'Enter') return begin();
  if ((state === 'results' || state === 'wrecked') && e.code === 'Enter') return restart();
  if (e.code === 'KeyP' || e.code === 'Escape') return togglePause();
  if (e.code === 'KeyT') return toggleSetting('autoRemount');
  if (e.code === 'KeyM') return toggleSetting('reduceMotion');
  if (e.code === 'KeyG') return toggleFxPanel();
  const fx = FX.find((f) => f.code === e.code); if (fx && race) return switchFX(fx.id);
  if (e.code === 'KeyJ') attack(e.shiftKey ? 'kick' : 'punch', 1);
  if (e.code === 'KeyL') attack(e.shiftKey ? 'kick' : 'punch', -1);
  if (e.code === 'Space') attack(e.shiftKey ? 'kick' : 'punch', 0);
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
function readInput() {
  const has = (...c) => c.some((k) => keys.has(k));
  const inp = {
    steer: (has('KeyA', 'ArrowLeft') ? 1 : 0) - (has('KeyD', 'ArrowRight') ? 1 : 0),
    throttle: has('KeyW', 'ArrowUp'), brake: has('KeyS', 'ArrowDown'), block: has('KeyK'), run: has('KeyW', 'ArrowUp'),
  };
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
  if (gp) {
    const b = (i) => gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > .3);
    const edge = (i) => b(i) && !prevPad[i];
    if (Math.abs(gp.axes[0]) > .15) inp.steer = -gp.axes[0];
    if (b(7) || b(0)) { inp.throttle = true; inp.run = true; }
    if (b(6)) inp.brake = true;
    if (b(3)) inp.block = true;
    if (edge(2)) attack('punch', 1);
    if (edge(1)) attack('punch', -1);
    if (edge(4)) attack('kick', 1);
    if (edge(5)) attack('kick', -1);
    if (edge(9)) { if (state === 'start') begin(); else if (state === 'results' || state === 'wrecked') restart(); else togglePause(); }
    prevPad = gp.buttons.map((x) => x.pressed || x.value > .3);
  }
  return inp;
}

/* ---------------- overlays ---------------- */
function showOverlay(id) { document.querySelectorAll('.overlay').forEach((o) => o.classList.toggle('on', o.id === id)); }
function begin() { state = 'race'; showOverlay(null); race.phase = 'count'; race.t = 0; lastCount = null; }
function restart() {
  race.reset(); state = 'race'; showOverlay(null); lastCount = null; takedownVictim = null; slowmo = 0; hitStop = 0;
  snapCamera();
}
function togglePause() {
  if (state === 'race') { state = 'paused'; showOverlay('pause'); }
  else if (state === 'paused') { state = 'race'; showOverlay(null); }
}
function toggleSetting(k) {
  if (k === 'autoRemount') { race.settings.autoRemount = !race.settings.autoRemount; toast(`Auto-remount ${race.settings.autoRemount ? 'on' : 'off'}`); }
  else { settings.reduceMotion = !settings.reduceMotion; toast(`Reduce motion ${settings.reduceMotion ? 'on' : 'off'}`); }
  renderSettings();
}
function renderSettings() {
  document.querySelectorAll('[data-setting]').forEach((el) => {
    const on = el.dataset.setting === 'autoRemount' ? race.settings.autoRemount : settings.reduceMotion;
    el.classList.toggle('on', on); el.querySelector('b').textContent = on ? 'On' : 'Off';
  });
}
/* graphics switches: number row, or click the pills */
let fxCtx = null;
function switchFX(id) { setFX(id, !on[id], fxCtx); lens.uniforms.grade.value = on.grade ? 1 : 0; renderFX(); if (!$('fx').classList.contains('open')) toast(`${FX.find((f) => f.id === id).label} ${on[id] ? 'on' : 'off'}`); }
function toggleFxPanel() { $('fx').classList.toggle('open'); }
function renderFX() { $('fxList').querySelectorAll('button').forEach((b) => { b.classList.toggle('off', !on[b.dataset.fx]); b.setAttribute('aria-pressed', on[b.dataset.fx]); }); }
$('fxList').innerHTML = FX.map((f) => `<button data-fx="${f.id}" aria-pressed="true"><b>${f.key}</b>${f.label}</button>`).join('');
$('fxList').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b && race) { switchFX(b.dataset.fx); b.blur(); } });
document.querySelectorAll('[data-fxpanel]').forEach((b) => b.addEventListener('click', () => { toggleFxPanel(); b.blur(); }));

document.querySelectorAll('[data-setting]').forEach((el) => el.addEventListener('click', () => toggleSetting(el.dataset.setting)));
$('resume').addEventListener('click', togglePause);
document.querySelectorAll('[data-restart]').forEach((b) => b.addEventListener('click', restart));
$('startBtn').addEventListener('click', begin);

const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(2).padStart(5, '0')}`;
function showResults() {
  if (state !== 'race' || race.phase !== 'finished') return;   // the race may have been restarted meanwhile
  state = 'results';
  const res = race.results();
  const me = res.find((x) => x.r.isPlayer);
  $('resTitle').textContent = me.pos <= 4 ? `Qualified · ${ordinal(me.pos)}` : `${ordinal(me.pos)} · not qualified`;
  $('resSub').textContent = me.pos <= 4 ? `You earned $${me.prize.toLocaleString()}. Finish 4th or better on every stretch to clear Tier 1.` : 'You need 4th or better to qualify. Try knocking a few riders out of your way.';
  $('resRows').innerHTML = res.map((x) => `<tr class="${x.r.isPlayer ? 'me' : ''}"><td>${x.pos}</td><td>${x.r.isPlayer ? 'You' : x.r.name}<small>${x.r.isPlayer ? `${player.takedowns} takedown${player.takedowns === 1 ? '' : 's'}` : x.r.nick}</small></td><td>${x.done ? fmt(x.time) : `~${fmt(x.time)}`}</td><td>${x.prize ? '$' + x.prize.toLocaleString() : '—'}</td></tr>`).join('');
  showOverlay('results');
}
const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');

/* ---------------- camera ---------------- */
function chaseShot(r) {
  const vmax = r.vmax;
  let w = smooth(.55, 1, r.v / vmax); if (settings.reduceMotion) w = Math.min(w, .2);
  const spread = 1 + .72 * w;
  frameAt(r.s, F);
  const b = r.bike.root.position;
  dPos.copy(b).addScaledVector(F.t, -6.2 / spread).addScaledVector(UP, 1.95).addScaledVector(F.n, -r.dv * .05);
  dTgt.copy(b).addScaledVector(F.t, 5).addScaledVector(UP, 1.05);
  dFov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(56) / 2) * spread));
  return w;
}
function updateCamera(real) {
  let rate = 9, w = 0, blurT = 0;
  const p = player;
  if (window.rr && window.rr.cam) { // debug override: rr.cam = { pos:[x,y,z], tgt:[x,y,z], fov }
    const c = window.rr.cam; camera.position.set(...c.pos); camera.lookAt(...c.tgt); camera.fov = c.fov || 40; camera.updateProjectionMatrix();
    lens.uniforms.curve.value = 0; lens.uniforms.blur.value = 0; return;
  }
  if (takedownVictim && slowmo > 0) {
    const v = takedownVictim, g = v.rider.group.position;
    frameAt(v.s, F);
    const side = Math.sign(v.d - p.d) || 1;
    dPos.copy(g).addScaledVector(F.n, side * 4.5).addScaledVector(UP, 1.6).addScaledVector(F.t, -2.5);
    dTgt.copy(g); dFov = 50; rate = 7;
  } else if (state === 'results' || (race.phase === 'finished' && p.state === 'ride')) {
    finishT += real;
    const b = p.bike.root.position, a = finishT * .25;
    frameAt(p.s, F);
    dPos.copy(b).addScaledVector(F.t, Math.cos(a) * 7).addScaledVector(F.n, Math.sin(a) * 7).addScaledVector(UP, 2.2);
    dTgt.copy(b).addScaledVector(UP, 1); dFov = 50; rate = 3;
  } else if (p.state === 'ride') {
    w = chaseShot(p); blurT = w + smooth(.3, .6, p.v / p.vmax) * .15;
    rate = race.phase === 'count' ? 4 : 10;
  } else {
    const g = p.rider.group.position, c = p.crash;
    frameAt(p.s, F);
    if (c.phase === 'run' || c.phase === 'getup') {
      const b = p.bike.root.position;
      const dir = new V3(b.x - g.x, 0, b.z - g.z).normalize();
      dPos.copy(g).addScaledVector(dir, -4.2).addScaledVector(UP, 2.3);
      dTgt.copy(b).addScaledVector(UP, .6); rate = 5;
    } else {
      dPos.copy(g).addScaledVector(F.t, -7).addScaledVector(UP, 3.2).addScaledVector(F.n, 1.5);
      dTgt.copy(g); rate = 4;
    }
    dFov = 54;
    dPos.y = Math.max(dPos.y, groundY(dPos.x, dPos.z) + 1.6); // never let the crash cam sink into a hillside
  }
  const k = damp(rate, real);
  camPos.lerp(dPos, k); camTgt.lerp(dTgt, k); camFov = lerp(camFov, dFov, k);
  camKick.multiplyScalar(Math.exp(-real * 10));
  camera.position.copy(camPos).add(camKick);
  camera.lookAt(camTgt); camera.fov = camFov; camera.updateProjectionMatrix();
  lensCurve = lerp(lensCurve, .3 * w * w + .02, damp(4, real));
  lensBlur = lerp(lensBlur, on.mblur ? blurT * .3 : 0, damp(4, real));   // velocity blur does most of the work now
  flash = Math.max(0, flash - real * 1.5);
  lens.uniforms.curve.value = lensCurve; lens.uniforms.blur.value = lensBlur; lens.uniforms.flash.value = flash;
}
function snapCamera() { chaseShot(player); camPos.copy(dPos); camTgt.copy(dTgt); camFov = dFov; if (scenePass) scenePass.cut(); }

/* ---------------- HUD ---------------- */
const tags = [];
let lastCount = null;
function buildTags() {
  race.racers.filter((r) => !r.isPlayer).forEach((r) => {
    const el = document.createElement('div'); el.className = 'tag';
    el.innerHTML = `<span class="hint l">J ◀</span><b>${r.name}</b><i><em></em></i><small></small><span class="hint r">▶ L</span>`;
    $('tags').appendChild(el); tags.push({ r, el, bar: el.querySelector('em'), wpn: el.querySelector('small') });
  });
}
function updateHUD() {
  const p = player;
  $('pos').innerHTML = `${race.position(p)}<small>/${race.racers.length}</small>`;
  $('timer').textContent = fmt(race.clock);
  $('speed').textContent = Math.round(p.state === 'ride' ? p.v * 3.6 : 0);
  $('hp').style.width = `${clamp(p.health, 0, 100)}%`;
  $('bal').style.width = `${clamp(p.balance, 0, 100)}%`;
  $('bike').style.width = `${clamp(p.bikeHP, 0, 100)}%`;
  $('bal').parentElement.parentElement.classList.toggle('low', p.balance < 35);
  $('weapon').textContent = p.weapon ? `${WEAPONS[p.weapon.key].name} · ${p.weapon.dur} hits left` : 'Fists';
  $('pfill').style.width = `${clamp((p.s - world.sGrid) / (world.sFinish - world.sGrid), 0, 1) * 100}%`;

  // countdown
  if (state === 'race' && race.phase === 'count') {
    const step = Math.floor(race.t / .85), label = step < 3 ? String(3 - step) : 'RIDE!';
    if (label !== lastCount) { const c = $('count'); c.textContent = label; c.className = 'count'; void c.offsetWidth; c.className = 'count pop'; lastCount = label; }
  } else if (race.phase === 'go' && lastCount !== 'RIDE!' && lastCount !== 'done') {
    const c = $('count'); c.textContent = 'RIDE!'; c.className = 'count'; void c.offsetWidth; c.className = 'count pop go'; lastCount = 'done';
  }

  // prompt
  let prompt = '';
  if (p.state === 'crashed' && p.crash) {
    if (p.crash.phase === 'run') prompt = race.settings.autoRemount ? `Running back to your bike · ${Math.ceil(p.crash.dist || 0)} m` : `Hold <kbd>W</kbd> to run back to your bike · ${Math.ceil(p.crash.dist || 0)} m`;
  } else if (p.state === 'ride' && race.phase === 'go' && p.v < 3 && race.clock > 1.5) prompt = 'Hold <kbd>W</kbd> to ride';
  $('prompt').innerHTML = prompt; $('prompt').classList.toggle('on', !!prompt);

  // name tags over nearby rivals
  // only the two nearest riders get a tag, so a bunched pack stays readable
  const w = innerWidth, h = innerHeight;
  const near = tags.filter((t) => Math.abs(t.r.s - p.s) < 26).sort((a, b) => Math.abs(a.r.s - p.s) - Math.abs(b.r.s - p.s)).slice(0, 2);
  for (const t of tags) {
    const r = t.r;
    r.rider.J.neck.getWorldPosition(tmp); tmp.y += .55;
    const dist = tmp.distanceTo(camera.position);
    tmp.project(camera);
    const vis = state === 'race' && near.includes(t) && tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1;
    t.el.style.opacity = vis ? clamp(1.5 - dist / 30, .35, 1) : 0;
    if (!vis) continue;
    t.el.style.transform = `translate(${(tmp.x * .5 + .5) * w}px, ${(-tmp.y * .5 + .5) * h}px) translate(-50%, -100%)`;
    t.bar.style.width = `${clamp(r.balance, 0, 100)}%`;
    t.wpn.textContent = r.state !== 'ride' ? 'down' : r.weapon ? WEAPONS[r.weapon.key].name : '';
    const ds = Math.abs(r.s - p.s), dd = r.d - p.d, reach = p.weapon ? 2.2 : 1.5;
    const inReach = p.state === 'ride' && r.state === 'ride' && ds < 1.8 && Math.abs(dd) > .25 && Math.abs(dd) < reach;
    t.el.classList.toggle('reach-l', inReach && dd > 0);
    t.el.classList.toggle('reach-r', inReach && dd < 0);
    t.el.classList.toggle('grudge', r.grudge);
    t.el.classList.toggle('winding', !!(r.atk && r.atk.phase === 'wind' && r.weapon));
  }
}

/* ---------------- effects driven by the race ---------------- */
let dust = null;
const F4 = mkF(), bodyPrev = new Map(), focus = new V3(), wet = new Map();
function trackBody(list, key, p, f, lying) {
  let b = bodyPrev.get(key); if (!b) bodyPrev.set(key, b = { p: p.clone(), f: new V3(), d: new V3(), last: p.clone() });
  b.d.subVectors(p, b.last); if (b.d.lengthSq() > 25) b.d.set(0, 0, 0);
  b.last.copy(p); b.p.copy(p); b.f.copy(f); b.lying = lying; list.push(b);
}
function updateEffects(real, dt) {
  const list = scenePass.bodies; list.length = 0;
  for (const r of race.racers) {
    frameAt(r.s, F4); const p = r.bike.root.position;
    trackBody(list, r, p, F4.t, r.state !== 'ride');
    if (r.state !== 'ride') { trackBody(list, r.rider, r.rider.group.position, F4.t, true); continue; }
    if (dt <= 0 || r.v < 6 || p.distanceToSquared(camera.position) > 4900) continue;
    const water = inPuddle(r.s, r.d) || inPuddle(r.s - 1.4, r.d), k = r.isPlayer ? 1 : .6;
    if (water) { dust.splash(p, F4.t, F4.n, r.v, Math.random() < 200 * dt * k ? 3 : 1); if (r.isPlayer && !wet.get(r) && r.v > 25) { camKick.y += settings.reduceMotion ? 0 : .05; } }
    else { const want = r.v * 2.2 * dt * k, count = Math.floor(want + Math.random()); if (count) dust.roost(p, F4.t, F4.n, r.v, Math.abs(r.d) > HW, count, r.v * dt); }
    wet.set(r, water);
  }
  for (const tr of race.tractors) { frameAt(tr.s, F4); if (dt > 0 && Math.random() < 9 * dt && tr.mesh.position.distanceToSquared(camera.position) < 6400) dust.roost(tr.mesh.position, F4.t, F4.n, 9, false, 1); }
  dust.update(dt || real * .15, renderer.domElement.height);

  // the mirror plane is the road surface a little way ahead of the camera
  const m = scenePass.mirror, s = clamp(player.s + 11, 0, world.L); frameAt(s, F4);
  m.p.copy(F4.p).addScaledVector(UP, .07); m.n.crossVectors(F4.t, F4.n).normalize(); if (m.n.y < 0) m.n.negate();
  m.on = false; for (let q = player.s - 8; q < player.s + 90 && !m.on; q += 1.5) for (const d of [-2.7, -1, 1, 2.7]) if (inPuddle(q, d)) { m.on = true; break; }
  scenePass.fx.material.uniforms.uGround.value = player.bike.root.position.y;
  scenePass.dt = real; scenePass.exposure = settings.reduceMotion ? 0 : 1 / 95;
}
/** Drops render resolution a notch when the frame rate stays low, so slower machines keep a playable race. */
const perf = { t: 0, n: 0, fps: 0 };
function watchPerf(raw) {
  if (document.hidden || raw > .25) { perf.t = perf.n = 0; return; }
  perf.t += raw; perf.n++;
  if (perf.t < 1.5) return;
  perf.fps = perf.n / perf.t; perf.t = perf.n = 0;
  if (state === 'race' && perf.fps < 48 && pixelRatio > .8) { pixelRatio = Math.max(.8, pixelRatio * .82); renderer.setPixelRatio(pixelRatio); composer.setPixelRatio(pixelRatio); }
  $('fxFps').textContent = `${Math.round(perf.fps)} fps · ${Math.round(pixelRatio * 100)}% scale`;
}

/* ---------------- loop ---------------- */
const clock = new THREE.Clock();
let time = 0;
function frame() {
  const raw = clock.getDelta(), real = Math.min(raw, .05); watchPerf(raw);
  time += real;
  let ts = 1;
  if (hitStop > 0) { hitStop -= real; ts = .06; }
  else if (slowmo > 0) { slowmo -= real; ts = .3; if (slowmo <= 0) takedownVictim = null; }
  const simOn = state === 'race' || state === 'results' || state === 'wrecked';
  const dt = simOn ? real * ts : 0;
  if (simOn) race.update(dt, readInput()); else readInput();
  for (const r of race.racers) r.rider.sync && r.rider.sync();
  updateCamera(real);
  updateGrass(player.s);
  // centre the shadow map ahead of the player, where they are looking
  frameAt(player.s, F); focus.copy(player.bike.root.position).addScaledVector(F.t, 42);
  updateWorld(real, time, camera, focus);
  updateEffects(real, dt);
  updateSparks(dt || real * .2);
  lens.uniforms.time.value = time;
  updateHUD();
  composer.render();
  requestAnimationFrame(frame);
}

/* ---------------- boot ---------------- */
const nextFrame = () => new Promise((r) => { requestAnimationFrame(() => r()); setTimeout(r, 40); });
(async function boot() {
  await buildWorld(scene, renderer, async (msg, pct) => { $('loadMsg').textContent = msg; $('lfill').style.width = pct + '%'; await nextFrame(); await nextFrame(); });
  $('loadMsg').textContent = 'Loading riders…'; $('lfill').style.width = '96%';
  await loadModels('assets/');
  sparks = new THREE.Points(sparkGeo, new THREE.PointsMaterial({ size: .09, map: softTex, vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  sparks.frustumCulled = false; sparks.layers.set(1); scene.add(sparks);
  dust = new Dust(scene); dust.points.layers.set(1);
  scenePass = new ScenePass(renderer, scene, camera, sun, mood); composer.insertPass(scenePass, 0);
  scenePass.setSize(innerWidth * pixelRatio, innerHeight * pixelRatio); scenePass.hideInMirror = world.road;
  race = new Race(scene, hooks); player = race.player;
  $('pgate').style.left = `${(world.sGate - world.sGrid) / (world.sFinish - world.sGrid) * 100}%`;
  fxCtx = { scene, sun, hemi, mood, roomEnv, skyEnv: skyEnvironment(renderer, world.skyMat), particles: [world.pollen, dust.points, sparks] };
  for (const f of FX) setFX(f.id, true, fxCtx);
  renderFX(); buildTags(); renderSettings();
  snapCamera();
  state = 'start'; showOverlay('start');
  frame();
  setTimeout(() => $('loading').classList.add('done'), 250);
  // debug hook for headless checks
  window.rr = { race, perf, renderer, scene, camera, composer, scenePass, on, fx: switchFX, frame, get state() { return state; }, begin, restart, snapCamera, step(sec, inp = {}) { const base = { steer: 0, throttle: true, brake: false, block: false, run: true }; for (let i = 0; i < sec * 60; i++) race.update(1 / 60, { ...base, ...inp }); snapCamera(); } };
})();
