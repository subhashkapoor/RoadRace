// Race simulation: riding, combat, disarms, crashes, the run back to the bike, AI rivals and tractors.
import * as THREE from 'three';
import { HW, SH, world, frameAt, mkF, nearestRoad, groundY, wallSideAt } from './world.js';
import { makeBike, makeRider, makeWeapon, makeTractor, POSE, WEAPONS, mirror, runPose, flailPose, applyPose } from './rider.js';
import { clamp, lerp, damp } from './noise.js';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const F = mkF(), F2 = mkF();

// wind-up, active and recovery times (s), reach (m), balance and health damage, sideways push (m/s), cooldown (s)
export const ATK = {
  punch: { wind: .13, act: .12, rec: .2, reach: 1.5, bal: 20, hp: 6, push: 1.5, cd: .3 },
  kick: { wind: .24, act: .14, rec: .32, reach: 1.7, bal: 12, hp: 4, push: 11.5, cd: .55 },
  swing: { wind: .28, act: .16, rec: .34, reach: 2.2, bal: 30, hp: 10, push: 2.5, cd: .65 },
};
const REACH_S = 1.8;          // how far ahead/behind (m) a hit can land
const BAL_REGEN_DELAY = 3;    // seconds untouched before balance comes back

const RIVALS = [
  { name: 'Mira Thapa', nick: 'The Courier', weapon: 'chain', aggr: .55, skill: .7, paint: '#2f7fd8', jacket: '#e9e3d6', helmet: '#2f7fd8', vmax: 58, lane: 1.8 },
  { name: 'Brother Tenzin', nick: 'The Monk', weapon: null, aggr: .3, skill: .85, paint: '#c8731f', jacket: '#a33d22', helmet: '#e0a030', vmax: 60, lane: -1.8 },
  { name: 'Kabir Sethi', nick: 'Silver Spoon', weapon: 'iron', aggr: .75, skill: .6, paint: '#d8d8de', jacket: '#14161c', helmet: '#16171b', vmax: 62, lane: 1.0 },
  { name: 'Dorje', nick: 'Yak Bell', weapon: 'flail', aggr: .9, skill: .5, paint: '#6b8f3a', jacket: '#6a4a2e', helmet: '#caa46a', vmax: 57, lane: -2.6 },
  { name: 'Lena Varga', nick: 'Black Ice', weapon: 'lathi', aggr: .65, skill: .9, paint: '#18181d', jacket: '#5a2bd6', helmet: '#8be0ff', vmax: 63, lane: 2.6 },
  { name: 'Anaya Rao', nick: 'Throttle', weapon: null, aggr: .5, skill: .75, paint: '#f2c230', jacket: '#2a2a30', helmet: '#f2c230', vmax: 61, lane: -1.0 },
];
export const PRIZES = [1500, 1000, 700, 500, 0, 0, 0];

export class Race {
  constructor(scene, hooks) {
    this.scene = scene; this.hooks = hooks;
    this.racers = []; this.tractors = [];
    this.settings = { autoRemount: false };
    RIVALS.forEach((r) => this.racers.push(this._makeRacer(r, false)));
    this.player = this._makeRacer({ name: 'You', nick: 'Kestrel 650', weapon: null, aggr: 0, skill: 1, paint: '#d63a2f', jacket: '#b3262a', accent: '#f2efe6', helmet: '#141518', number: '07', hair: true, vmax: 64, lane: 0 }, true);
    this.racers.push(this.player);
    for (let i = 0; i < 4; i++) { const m = makeTractor(['#b8322a', '#2f7a3a', '#2f5fa8', '#c98a1a'][i]); scene.add(m); this.tractors.push({ mesh: m, s: 0, d: 0, v: 8 }); }
    this.reset();
  }

  _makeRacer(o, isPlayer) {
    const bike = makeBike({ paint: o.paint, number: o.number, isPlayer }), rider = makeRider({ jacket: o.jacket, helmet: o.helmet, hair: o.hair, accent: o.accent || o.paint });
    bike.seat.add(rider.group); this.scene.add(bike.root);
    return { ...o, isPlayer, bike, rider, startWeapon: o.weapon, acc: isPlayer ? 15 : 10 + o.skill * 4, phase: Math.random() * 6 };
  }

  reset() {
    this.clock = 0; this.phase = 'count'; this.t = 0;
    this.racers.forEach((r, i) => {
      if (r.rider.group.parent !== r.bike.seat) this._remountRig(r);
      Object.assign(r, {
        s: world.sGrid - Math.floor(i / 2) * 6, d: i % 2 ? -1.8 : 1.8, v: 0, dv: 0, pushV: 0, lean: 0, wobble: 0,
        balance: 100, health: 100, bikeHP: 100, state: 'ride', st: 0, atk: null, cooldown: 0, blocking: false, blockT: 0,
        stagger: 0, lastHit: -9, grudgeHits: 0, grudge: false, finished: false, finishTime: 0, hunt: null, huntT: 0, thinkT: Math.random() * .5, crash: null, takedowns: 0,
      });
      this._setWeapon(r, r.startWeapon ? { key: r.startWeapon, dur: WEAPONS[r.startWeapon].dur } : null);
      this._placeBike(r);
      applyPose(r.rider, POSE.ride, 1);
    });
    const ts = [.18, .4, .6, .74];
    this.tractors.forEach((tr, i) => { tr.s = ts[i] * world.L; tr.d = i % 2 ? 2.3 : -2.3; tr.v = 8; this._placeTractor(tr); });
  }

  /* ---------- helpers ---------- */
  _setWeapon(r, w) {
    if (r.rider.weapon) { r.rider.weapon.removeFromParent(); r.rider.weapon = null; }
    r.weapon = w;
    if (w) { r.rider.weapon = makeWeapon(w.key); r.rider.J.handR.add(r.rider.weapon); r.rider.weapon.rotation.set(0, 0, -1.4); }
  }
  _placeBike(r) {
    frameAt(r.s, F);
    const b = r.bike.root;
    b.position.copy(F.p).addScaledVector(F.n, r.d);
    b.rotation.set(-Math.asin(clamp(F.t.y, -1, 1)), Math.atan2(F.t.x, F.t.z) + Math.atan2(r.dv + r.pushV, Math.max(r.v, 4)), 0);
    r.bike.lean.rotation.set(0, 0, r.lean + r.wobble);
  }
  _placeTractor(tr) {
    frameAt(tr.s, F);
    tr.mesh.position.copy(F.p).addScaledVector(F.n, tr.d);
    tr.mesh.rotation.set(0, Math.atan2(F.t.x, F.t.z), 0);
  }
  _curv(s) {
    frameAt(s - 4, F); const a = Math.atan2(F.t.x, F.t.z);
    frameAt(s + 4, F2); let d = Math.atan2(F2.t.x, F2.t.z) - a;
    return Math.atan2(Math.sin(d), Math.cos(d)) / 8;
  }
  position(r) { return 1 + this.racers.filter((o) => o !== r && (o.finished ? (!r.finished || o.finishTime < r.finishTime) : (!r.finished && o.s > r.s))).length; }
  riding(r) { return r.state === 'ride'; }

  /* ---------- combat ---------- */
  startAttack(r, type, side) {
    if (r.state !== 'ride' || r.atk || r.cooldown > 0 || r.blocking || this.phase === 'count') return false;
    if (type !== 'kick' && r.weapon) type = 'swing';
    r.atk = { type, side, phase: 'wind', t: 0, done: false };
    if (type === 'swing' && r.rider.weapon) { (side > 0 ? r.rider.J.handL : r.rider.J.handR).add(r.rider.weapon); r.rider.weapon.rotation.set(0, 0, 0); }
    return true;
  }
  /** The side (+1 left / -1 right) of the nearest rider in reach, or 0. */
  nearestSide(r, reach = 2.2) {
    let best = 0, bd = 1e9;
    for (const o of this.racers) {
      if (o === r || o.state !== 'ride') continue;
      const ds = Math.abs(o.s - r.s), dd = o.d - r.d;
      if (ds > REACH_S || Math.abs(dd) > reach || Math.abs(dd) < .2) continue;
      if (ds + Math.abs(dd) < bd) { bd = ds + Math.abs(dd); best = Math.sign(dd); }
    }
    return best;
  }
  _updateAttack(r, dt) {
    const a = r.atk; if (!a) return;
    const spec = ATK[a.type]; a.t += dt;
    if (a.phase === 'wind' && a.t >= spec.wind) { a.phase = 'act'; a.t = 0; }
    else if (a.phase === 'act') { if (!a.done) { this._resolve(r); a.done = true; } if (a.t >= spec.act) { a.phase = 'rec'; a.t = 0; } }
    else if (a.phase === 'rec' && a.t >= spec.rec) {
      r.atk = null; r.cooldown = spec.cd;
      if (r.rider.weapon) { r.rider.J.handR.add(r.rider.weapon); r.rider.weapon.rotation.set(0, 0, -1.4); }
    }
  }
  _resolve(a) {
    const spec = ATK[a.atk.type];
    let target = null, bd = 1e9;
    for (const t of this.racers) {
      if (t === a || t.state !== 'ride') continue;
      const ds = t.s - a.s, dd = (t.d - a.d) * a.atk.side;
      if (Math.abs(ds) > REACH_S || dd < .25 || dd > spec.reach) continue;
      const score = Math.abs(ds) + dd * .5;
      if (score < bd) { bd = score; target = t; }
    }
    if (!target) { this.hooks.onWhiff?.(a); return; }
    const t = target;
    if (t.blocking) {
      t.balance -= spec.bal * .15; a.balance -= 6; t.lastHit = this.clock;
      this.hooks.onHit(a, t, { blocked: true, type: a.atk.type });
      return;
    }
    const power = a.atk.type === 'swing' && a.weapon ? WEAPONS[a.weapon.key].power : 1;
    const disarm = t.atk && t.atk.phase === 'wind' && t.weapon && !a.weapon;
    t.balance -= spec.bal * power; t.health -= spec.hp * power;
    t.pushV += a.atk.side * spec.push; t.stagger = .35; t.lastHit = this.clock; t.lastBy = a;
    if (t.isPlayer) t.bikeHP -= a.atk.type === 'swing' ? 3 : 1;
    if (t.atk && t.atk.phase === 'wind') t.atk = null; // a clean hit interrupts the wind-up
    if (a.atk.type === 'swing' && a.weapon) {
      a.weapon.dur--;
      if (a.weapon.dur <= 0) { this.hooks.onToast(`${a.isPlayer ? 'Your' : a.name + '’s'} ${WEAPONS[a.weapon.key].name.toLowerCase()} snapped`); this._setWeapon(a, null); }
    }
    if (disarm) { const w = t.weapon; this._setWeapon(t, null); this._setWeapon(a, w); this.hooks.onDisarm(a, t, w); }
    if (a.isPlayer && !t.isPlayer && !t.grudge && ++t.grudgeHits >= 3) { t.grudge = true; this.hooks.onToast(`${t.name} will remember that`); }
    this.hooks.onHit(a, t, { blocked: false, type: a.atk.type, power });
    if (t.balance <= 0 || t.health <= 0) this._crash(t, a, 'knocked');
  }

  /* ---------- crashes ---------- */
  _crash(r, by, cause) {
    if (r.state !== 'ride') return;
    frameAt(r.s, F);
    const fwd = F.t.clone(), side = F.n.clone();
    r.atk = null; r.blocking = false;
    r.state = 'crashed'; r.st = 0;
    this.scene.attach(r.rider.group);
    const rv = fwd.clone().multiplyScalar(r.v * .5).addScaledVector(UP, 4.5 + Math.random() * 2.5).addScaledVector(side, r.pushV * .8 + (Math.random() - .5) * 3);
    const bv = fwd.clone().multiplyScalar(r.v * .42).addScaledVector(side, r.pushV * .6);
    r.crash = { phase: 'fly', rv, spin: new V3((Math.random() - .3) * 9, (Math.random() - .5) * 5, (Math.random() - .5) * 8), bv, yawRate: (Math.random() - .5) * 4, roll: (Math.random() < .5 ? -1 : 1) * 1.45, t: 0 };
    r.bikeHP -= cause === 'wall' || cause === 'tractor' ? 22 : 14;
    r.v = 0; r.pushV = 0; r.dv = 0;
    if (by && by.isPlayer) by.takedowns++;
    this.hooks.onCrash(r, by, cause);
  }
  _updateCrash(r, dt) {
    const c = r.crash, g = r.rider.group; c.t += dt; r.st += dt;
    // rider body
    if (c.phase === 'fly' || c.phase === 'slide') {
      c.rv.y -= 22 * dt;
      g.position.addScaledVector(c.rv, dt);
      const gy = groundY(g.position.x, g.position.z) + .25;
      if (g.position.y < gy) {
        g.position.y = gy;
        if (c.rv.y < -2) { c.rv.y *= -.28; c.rv.x *= .7; c.rv.z *= .7; c.spin.multiplyScalar(.6); }
        else { c.rv.y = 0; c.phase = 'slide'; }
      }
      if (c.phase === 'slide') { const k = Math.exp(-dt * 3); c.rv.x *= k; c.rv.z *= k; c.spin.multiplyScalar(k); }
      g.rotation.x += c.spin.x * dt; g.rotation.y += c.spin.y * dt; g.rotation.z += c.spin.z * dt;
      applyPose(r.rider, c.phase === 'fly' ? flailPose(c.t) : POSE.lie, damp(10, dt));
      if (c.phase === 'slide' && Math.hypot(c.rv.x, c.rv.z) < .8 && c.t > 1.1) { c.phase = 'down'; c.downT = 0; }
    } else if (c.phase === 'down') {
      c.downT += dt;
      applyPose(r.rider, POSE.lie, damp(8, dt));
      if (c.downT > .7) {
        if (r.isPlayer && r.bikeHP <= 0) { if (this.phase === 'go') { this.phase = 'wrecked'; this.hooks.onWrecked(); } return; }
        c.phase = 'getup'; c.upT = 0;
      }
    } else if (c.phase === 'getup') {
      c.upT += dt;
      const b = r.bike.root.position, yaw = Math.atan2(b.x - g.position.x, b.z - g.position.z);
      g.quaternion.slerp(new THREE.Quaternion().setFromEuler(new THREE.Euler(0, yaw, 0)), damp(8, dt));
      g.position.y = lerp(g.position.y, groundY(g.position.x, g.position.z) + .98, damp(8, dt));
      applyPose(r.rider, POSE.stand, damp(8, dt));
      if (c.upT > .45) c.phase = 'run';
    } else if (c.phase === 'run') {
      const b = r.bike.root.position, dx = b.x - g.position.x, dz = b.z - g.position.z, dist = Math.hypot(dx, dz);
      const running = !r.isPlayer ? r.st > 1.6 + (1 - r.skill) * 1.5 : (this.input?.run || this.settings.autoRemount);
      if (running && dist > .9) {
        const sp = 6.8 * dt / dist; g.position.x += dx * sp; g.position.z += dz * sp;
        c.runPh = (c.runPh || 0) + dt * 13;
        applyPose(r.rider, runPose(c.runPh), damp(14, dt));
      } else applyPose(r.rider, POSE.stand, damp(8, dt));
      g.rotation.set(0, Math.atan2(dx, dz), 0);
      g.position.y = groundY(g.position.x, g.position.z) + .98;
      c.dist = dist;
      if (dist <= .9 && c.bikeStill) this._remount(r);
    }
    // bike tumble
    const b = r.bike.root;
    if (!c.bikeStill) {
      b.position.addScaledVector(c.bv, dt);
      const k = Math.exp(-dt * 1.6); c.bv.multiplyScalar(k); c.yawRate *= k;
      b.rotation.y += c.yawRate * dt;
      r.bike.lean.rotation.z = lerp(r.bike.lean.rotation.z, c.roll, damp(6, dt));
      b.rotation.x = lerp(b.rotation.x, 0, damp(4, dt));
      b.position.y = groundY(b.position.x, b.position.z) + .15;
      if (c.bv.length() < .5 && c.t > .8) c.bikeStill = true;
    }
  }
  _remountRig(r) {
    r.bike.seat.add(r.rider.group);
    r.rider.group.position.set(0, 0, 0); r.rider.group.rotation.set(0, 0, 0);
  }
  _remount(r) {
    const b = r.bike.root.position, nr = nearestRoad(b.x, b.z);
    r.s = nr ? nr.s : r.s;
    frameAt(r.s, F);
    const off = new V3().subVectors(b, F.p);
    r.d = clamp(off.dot(F.n), -(HW - .8), HW - .8);
    this._remountRig(r);
    Object.assign(r, { state: 'ride', st: 0, crash: null, v: 0, dv: 0, pushV: 0, lean: 0, wobble: 0, balance: 100, health: Math.max(r.health, 60), stagger: 0, cooldown: .4 });
    applyPose(r.rider, POSE.ride, 1);
    this._placeBike(r);
    this.hooks.onRemount?.(r);
  }

  /* ---------- AI ---------- */
  _think(r, dt) {
    const p = this.player;
    r.thinkT -= dt; r.huntT -= dt;
    if (r.thinkT <= 0) {
      r.thinkT = .4 + Math.random() * .3;
      let best = null, bd = 1e9;
      for (const o of this.racers) {
        if (o === r || o.state !== 'ride') continue;
        const ds = Math.abs(o.s - r.s); if (ds > 9) continue;
        const want = r.aggr * (o.isPlayer ? 1.4 : .65) * (r.grudge && o.isPlayer ? 2 : 1);
        if (Math.random() < want * .55 && ds < bd) { bd = ds; best = o; }
      }
      if (best) { r.hunt = best; r.huntT = 1.6 + r.aggr * 1.5; }
      if (r.hunt && r.state === 'ride' && !r.atk && r.cooldown <= 0 && r.hunt.state === 'ride') {
        const ds = Math.abs(r.hunt.s - r.s), dd = r.hunt.d - r.d, reach = r.weapon ? 2.1 : 1.5;
        if (ds < REACH_S && Math.abs(dd) > .3 && Math.abs(dd) < reach && Math.random() < .55 + r.aggr * .35) {
          this.startAttack(r, r.weapon ? 'swing' : (Math.random() < .68 ? 'punch' : 'kick'), Math.sign(dd));
        }
      }
      // block an incoming wind-up from the player
      if (p.atk && p.atk.phase === 'wind' && Math.abs(p.s - r.s) < REACH_S && Math.sign(r.d - p.d) === p.atk.side && Math.random() < r.skill * .4) { r.blocking = true; r.blockT = .5; }
    }
    if (r.blockT > 0) { r.blockT -= dt; if (r.blockT <= 0) r.blocking = false; }
    if (r.huntT <= 0) r.hunt = null;

    // where to ride
    let targetD = r.lane + Math.sin(this.t * .4 + r.phase) * .6;
    let vT = r.vmax;
    if (r.s < p.s - 60) vT *= 1.06; else if (r.s > p.s + 90) vT *= .95;   // gentle rubber band
    if (r.hunt && r.hunt.state === 'ride') {
      const h = r.hunt, side = Math.sign(h.d - r.d) || (h.d > 0 ? -1 : 1);
      targetD = h.d - side * (r.weapon ? 1.5 : 1.05);
      if (Math.abs(h.s - r.s) < 10) vT = clamp(h.v + (h.s - r.s) * 1.8, 20, r.vmax * 1.04);
    }
    for (const tr of this.tractors) {
      const ahead = tr.s - r.s;
      if (ahead > -3 && ahead < 34 && Math.abs(tr.d - targetD) < 2.2) targetD = tr.d > 0 ? tr.d - 2.6 : tr.d + 2.6;
      if (ahead > 0 && ahead < 12 && Math.abs(tr.d - r.d) < 1.6) vT = Math.min(vT, tr.v + 2);
    }
    const ws = wallSideAt(r.s + 8);
    const lim = HW - .7;
    targetD = clamp(targetD, ws < 0 ? -lim + .6 : -lim, ws > 0 ? lim - .6 : lim);
    const control = r.stagger > 0 || Math.abs(r.pushV) > 2.5 ? .15 : 1;   // a kicked rider can't fight the push straight away
    r.dv = lerp(r.dv, clamp((targetD - r.d) * (1.6 + r.skill), -6.5, 6.5), damp(4 * control, dt));
    return { throttle: r.v < vT, brake: r.v > vT + 6 };
  }

  /* ---------- main update ---------- */
  update(dt, input) {
    this.input = input; this.t += dt;
    if (this.phase === 'count') { this.countT = (this.countT || 0) + dt; if (this.t >= 3 * .85) { this.phase = 'go'; } }
    if (this.phase === 'go') this.clock += dt;
    const racing = this.phase === 'go' || this.phase === 'finished' || this.phase === 'wrecked';
    const p = this.player;

    for (const tr of this.tractors) { if (racing) tr.s = Math.min(tr.s + tr.v * dt, world.L - 60); this._placeTractor(tr); }

    for (const r of this.racers) {
      r.cooldown = Math.max(0, r.cooldown - dt);
      if (r.state === 'crashed') { this._updateCrash(r, dt); continue; }
      let ctl;
      if (r.isPlayer) {
        ctl = { throttle: input.throttle, brake: input.brake };
        if (r.finished) ctl = { throttle: false, brake: true };
        r.blocking = input.block && !r.atk;
        r.dv = lerp(r.dv, input.steer * 7, damp(8, dt));
      } else ctl = r.finished ? { throttle: false, brake: false } : this._think(r, dt);
      if (!racing) { r.v = 0; ctl = { throttle: false, brake: false }; }

      const off = Math.abs(r.d) > HW;
      const vmax = r.vmax * (off ? .7 : 1) * (r.blocking ? .9 : 1);
      if (ctl.throttle) r.v += r.acc * (1 - .6 * r.v / vmax) * dt;
      else r.v -= (ctl.brake ? 28 : 5) * dt;
      if (r.v > vmax) r.v = lerp(r.v, vmax, damp(off ? 2.5 : 1, dt));
      r.v = Math.max(0, r.v);
      r.pushV *= Math.exp(-dt * 2.8);
      r.d += (r.dv + r.pushV) * dt;

      // walls & road edge
      const ws = wallSideAt(r.s);
      if (ws && Math.sign(r.d) === ws && Math.abs(r.d) > HW - .05) {
        if (r.v > 14 || Math.abs(r.pushV) > 3) { this._crash(r, r.lastBy, 'wall'); continue; }
        r.d = ws * (HW - .05); r.v *= .8; r.pushV = 0;
      }
      r.d = clamp(r.d, -(HW + SH + 5), HW + SH + 5);
      if (off) r.wobble = Math.sin(this.t * 22 + r.phase) * .05 * Math.min(1, r.v / 30); else r.wobble *= .9;

      // tractors
      let hitTractor = false;
      for (const tr of this.tractors) {
        const ds = r.s - tr.s;
        if (ds > -3.8 && ds < 3.9 && Math.abs(r.d - tr.d) < 1.45) {
          if (r.v - tr.v > 11) { this._crash(r, r.lastBy, 'tractor'); hitTractor = true; break; }
          r.v = Math.min(r.v, tr.v); r.s = tr.s - 3.8;
        }
      }
      if (hitTractor) continue;

      r.s += r.v * dt;
      r.stagger = Math.max(0, r.stagger - dt);
      if (this.clock - r.lastHit > BAL_REGEN_DELAY) r.balance = Math.min(100, r.balance + 25 * dt);
      const leanT = clamp(-(r.v * r.v * this._curv(r.s) * .012) - r.dv * .05 - r.pushV * .04, -.55, .55);
      r.lean = lerp(r.lean, leanT, damp(5, dt));
      r.wobble += Math.sin(this.t * 30) * r.stagger * .25;
      this._updateAttack(r, dt);
      this._placeBike(r);
      r.bike.wheels.forEach((w) => (w.rotation.x += r.v * dt / .41));

      // pose
      let pose = POSE.ride;
      if (r.blocking) pose = { ...POSE.ride, ...POSE.block };
      if (r.atk) {
        const key = `${r.atk.type}_${r.atk.phase === 'wind' ? 'wind' : 'act'}`;
        pose = { ...POSE.ride, ...(r.atk.side > 0 ? POSE[key] : mirror(POSE[key])) };
      }
      applyPose(r.rider, pose, damp(r.atk && r.atk.phase !== 'rec' ? 24 : 12, dt));
      if (r.stagger > 0) r.rider.J.torso.rotation.z += Math.sin(this.t * 25) * r.stagger * .4;
      if (r.rider.hair) { r.rider.hair.rotation.x = .1 + .45 * Math.min(1, r.v / 60) + Math.sin(this.t * 13) * .08 * Math.min(1, r.v / 40); r.rider.hair.rotation.z = Math.sin(this.t * 7.3) * .1 * Math.min(1, r.v / 40); }

      if (!r.finished && r.s >= world.sFinish) {
        r.finished = true; r.finishTime = this.clock;
        if (r.isPlayer) { this.phase = 'finished'; this.hooks.onFinish(); }
      }
    }

    // riders bumping shoulders
    for (let i = 0; i < this.racers.length; i++) for (let j = i + 1; j < this.racers.length; j++) {
      const a = this.racers[i], b = this.racers[j];
      if (a.state !== 'ride' || b.state !== 'ride') continue;
      if (Math.abs(a.s - b.s) < 1.9 && Math.abs(a.d - b.d) < .8) {
        const sg = Math.sign(a.d - b.d) || 1;
        a.pushV += sg * 16 * dt; b.pushV -= sg * 16 * dt;
      }
    }
    // remember who last hit whom, so wall crashes credit the kicker
    for (const r of this.racers) if (this.clock - r.lastHit > 1.5) r.lastBy = null;
  }

  results() {
    const est = (r) => r.finished ? r.finishTime : this.clock + (world.sFinish - r.s) / Math.max(r.state === 'ride' ? r.v : 20, 20);
    return this.racers.map((r) => ({ r, time: est(r), done: r.finished }))
      .sort((a, b) => a.time - b.time)
      .map((x, i) => ({ ...x, pos: i + 1, prize: PRIZES[i] }));
  }
}
