// Particles thrown up by the race: dirt roost, exhaust haze, grass clippings and puddle splashes.
import * as THREE from 'three';
import { mood, puffTex, softTex } from './world.js';

const N = 1500;
export class Dust {
  constructor(scene) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(N * 3); this.vel = new Float32Array(N * 3); this.col = new Float32Array(N * 3);
    this.dat = new Float32Array(N * 4);                                        // size, alpha, rotation, kind (0 = cloud, 1 = droplet or clod)
    this.life = new Float32Array(N); this.max = new Float32Array(N).fill(1); this.size = new Float32Array(N); this.grow = new Float32Array(N); this.grav = new Float32Array(N); this.a0 = new Float32Array(N);
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3)); g.setAttribute('aCol', new THREE.BufferAttribute(this.col, 3)); g.setAttribute('aDat', new THREE.BufferAttribute(this.dat, 4));
    this.mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { tPuff: { value: puffTex }, tDot: { value: softTex }, uH: { value: 900 }, uSun: { value: mood.sun }, uSunDir: { value: mood.sunDir }, uSky: { value: mood.hemiS } },
      vertexShader: `attribute vec3 aCol; attribute vec4 aDat; varying vec3 vC; varying vec3 vK; uniform float uH; uniform vec3 uSun,uSunDir,uSky;
        void main(){ vec4 mv=modelViewMatrix*vec4(position,1.); gl_Position=projectionMatrix*mv; gl_PointSize=min(aDat.x*uH*projectionMatrix[1][1]*.5/max(.1,-mv.z),420.);
          float back=pow(max(dot(normalize(position-cameraPosition),uSunDir),0.),4.);
          vC=aCol*(uSky*.42+uSun*(.42+back*1.1)); vK=vec3(aDat.y*smoothstep(1.2,4.5,-mv.z),aDat.z,aDat.w); }`,
      fragmentShader: `uniform sampler2D tPuff,tDot; varying vec3 vC,vK;
        void main(){ vec2 p=gl_PointCoord-.5; float c=cos(vK.y),s=sin(vK.y); vec2 q=mat2(c,-s,s,c)*p+.5;
          float a=vK.z<.5?texture2D(tPuff,q).a*1.25*smoothstep(.5,.3,length(p)):smoothstep(.42,.2,length(p));
          a*=vK.x; if(a<.004) discard; gl_FragColor=vec4(vC,a); }`,
    });
    this.points = new THREE.Points(g, this.mat); this.points.frustumCulled = false; this.points.renderOrder = 5;
    scene.add(this.points); this.head = 0;
  }
  spawn(x, y, z, vx, vy, vz, o) {
    const k = this.head = (this.head + 1) % N, j = k * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z; this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    const t = .8 + Math.random() * .4; this.col[j] = o.c[0] * t; this.col[j + 1] = o.c[1] * t; this.col[j + 2] = o.c[2] * t;
    this.life[k] = this.max[k] = o.life * (.7 + Math.random() * .6); this.size[k] = o.size * (.7 + Math.random() * .6); this.grow[k] = o.grow || 0; this.grav[k] = o.g || 0; this.a0[k] = o.a;
    this.dat[k * 4 + 2] = Math.random() * 6.28; this.dat[k * 4 + 3] = o.kind || 0;
  }
  /** Rear-wheel roost. f = forward, n = left. */
  roost(p, f, n, speed, grass, amount, gap = 0) {
    const r = () => Math.random() - .5, back = -speed * .10, y = p.y + .14;
    for (let i = 0; i < amount; i++) {
      const g = .75 + Math.random() * gap, x = p.x - f.x * g, z = p.z - f.z * g;   // spread along the ground covered since last frame
      this.spawn(x + r() * .3, y, z + r() * .3, f.x * (speed * .28) + r() * 1.4, .5 + Math.random() * 1.1, f.z * (speed * .28) + r() * 1.4, { c: grass ? [.20, .21, .11] : [.33, .25, .18], life: 1.15, size: .75, grow: 2.7, a: .075 + .05 * Math.min(1, speed / 60), g: -.25 });
      if (Math.random() < .4) { const up = 1.5 + Math.random() * 3.2; this.spawn(x, y, z, f.x * (speed * .55 + back * up) + n.x * r() * 2.4, up, f.z * (speed * .55 + back * up) + n.z * r() * 2.4, { c: grass ? [.13, .22, .05] : [.10, .07, .05], life: .7, size: .05 + Math.random() * .05, a: .95, g: 11, kind: 1 }); }
    }
  }
  splash(p, f, n, speed, amount) {
    for (let i = 0; i < amount; i++) {
      const s = Math.random() < .5 ? 1 : -1, out = (.8 + Math.random() * 2.6) * (.5 + speed / 60), up = (1.2 + Math.random() * 3) * (.45 + speed / 70), a = Math.random() - .5;
      this.spawn(p.x + f.x * a + n.x * s * .15, p.y + .06, p.z + f.z * a + n.z * s * .15, f.x * speed * .5 + n.x * s * out, up, f.z * speed * .5 + n.z * s * out, { c: [.62, .66, .70], life: .65, size: .045 + Math.random() * .05, a: .8, g: 12, kind: 1 });
      if (Math.random() < .35) this.spawn(p.x + n.x * s * .3, p.y + .15, p.z + n.z * s * .3, f.x * speed * .45 + n.x * s * out * .6, up * .4, f.z * speed * .45 + n.z * s * out * .6, { c: [.55, .58, .62], life: .55, size: .45, grow: 1.8, a: .16, g: 1 });
    }
  }
  puff(p, n) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, s = 1 + Math.random() * 3; this.spawn(p.x, p.y + .3, p.z, Math.cos(a) * s, .8 + Math.random() * 1.8, Math.sin(a) * s, { c: [.36, .28, .2], life: 1.5, size: .8, grow: 2.2, a: .3, g: -.2 }); } }
  update(dt, height) {
    this.mat.uniforms.uH.value = height;
    for (let k = 0; k < N; k++) {
      if (this.life[k] <= 0) { this.dat[k * 4 + 1] = 0; continue; }
      this.life[k] -= dt; const j = k * 3, t = Math.max(0, this.life[k] / this.max[k]), drag = Math.exp(-dt * (this.dat[k * 4 + 3] ? .4 : 2.4));
      this.vel[j] *= drag; this.vel[j + 2] *= drag; this.vel[j + 1] = this.vel[j + 1] * drag - this.grav[k] * dt;
      for (let i = 0; i < 3; i++) this.pos[j + i] += this.vel[j + i] * dt;
      this.dat[k * 4] = this.size[k] + this.grow[k] * (1 - t); this.dat[k * 4 + 1] = this.a0[k] * Math.min(1, t * 2.2) * Math.min(1, (1 - t) * 12 + .25);
    }
    const at = this.points.geometry.attributes; at.position.needsUpdate = at.aCol.needsUpdate = at.aDat.needsUpdate = true;
  }
}
