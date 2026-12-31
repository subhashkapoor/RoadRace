// Frame pipeline: planar reflection -> scene -> ambient occlusion + volumetric light -> motion blur.
// Bloom, tone mapping and the lens/grade pass follow in main.js. FX lists the switchable effects.
import * as THREE from 'three';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { U, normalMapped } from './surfaces.js';

const V3 = THREE.Vector3;
const vert = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
const quad = (fragmentShader, uniforms) => new FullScreenQuad(new THREE.ShaderMaterial({ uniforms, vertexShader: vert, fragmentShader, depthTest: false, depthWrite: false }));
const v = (value) => ({ value });

/* ---------------- effect switches ---------------- */
export const FX = [
  { key: '1', code: 'Digit1', id: 'noise', label: 'Procedural noise' },
  { key: '2', code: 'Digit2', id: 'normal', label: 'Normal maps' },
  { key: '3', code: 'Digit3', id: 'rough', label: 'Roughness map' },
  { key: '4', code: 'Digit4', id: 'ao', label: 'Ambient occlusion' },
  { key: '5', code: 'Digit5', id: 'sky', label: 'HDRI sky' },
  { key: '6', code: 'Digit6', id: 'shadow', label: 'Soft shadows' },
  { key: '7', code: 'Digit7', id: 'mirror', label: 'Planar reflection' },
  { key: '8', code: 'Digit8', id: 'sss', label: 'Subsurface scattering' },
  { key: '9', code: 'Digit9', id: 'particles', label: 'Particles' },
  { key: '0', code: 'Digit0', id: 'volume', label: 'Volumetric light' },
  { key: '-', code: 'Minus', id: 'mblur', label: 'Motion blur' },
  { key: '=', code: 'Equal', id: 'grade', label: 'Color grade' },
];
export const on = Object.fromEntries(FX.map((f) => [f.id, true]));

const MAX_BODIES = 14;
export class ScenePass extends Pass {
  constructor(renderer, scene, camera, sun, mood) {
    super();
    this.scene = scene; this.camera = camera; this.sun = sun; this.renderer = renderer;
    this.exposure = 1 / 95;           // motion blur shutter time, seconds
    this.dt = 1 / 60;
    this.mirror = { on: false, p: new V3(), n: new V3(0, 1, 0) };
    this.bodies = [];                 // moving things that need their own blur: { p, f, d, lying }

    const half = { type: THREE.HalfFloatType, depthBuffer: false };
    this.rtScene = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: 4 });
    this.rtScene.depthTexture = new THREE.DepthTexture(4, 4);
    this.rtFx = new THREE.WebGLRenderTarget(4, 4, half); this.rtFx2 = new THREE.WebGLRenderTarget(4, 4, half);
    this.rtVel = new THREE.WebGLRenderTarget(4, 4, { ...half, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
    this.rtMix = new THREE.WebGLRenderTarget(4, 4, half);
    this.rtMirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
    U.tRefl.value = this.rtMirror.texture;
    this.mirrorCam = new THREE.PerspectiveCamera();   // layer 0 only: grass and particles are skipped in puddles

    this.invVP = new THREE.Matrix4(); this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.first = true;
    const tDepth = v(this.rtScene.depthTexture), uInvVP = v(this.invVP), uCam = v(new V3()), uRes = v(new THREE.Vector2());
    this.common = { tDepth, uInvVP, uCam, uRes };
    const rebuild = `uniform sampler2D tDepth; uniform mat4 uInvVP; uniform vec3 uCam; uniform vec2 uRes; varying vec2 vUv;
      vec3 worldAt(vec2 uv,float z){ vec4 p=uInvVP*vec4(vec3(uv,z)*2.-1.,1.); return p.xyz/p.w; }
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }`;

    // half resolution: rgb = light scattered by haze, a = ambient occlusion
    this.fx = quad(`#include <packing>
      ${rebuild}
      uniform sampler2D tShadow,tNoise; uniform mat4 uShadowM; uniform vec3 uSunDir,uSunCol; uniform float uAO,uVol,uTime,uScale,uGround,uHasShadow;
      float occlusion(vec3 P,vec2 px,float dist){
        vec2 e=1.5/uRes;
        vec3 l=worldAt(vUv-vec2(e.x,0.),texture2D(tDepth,vUv-vec2(e.x,0.)).r), r=worldAt(vUv+vec2(e.x,0.),texture2D(tDepth,vUv+vec2(e.x,0.)).r);
        vec3 b=worldAt(vUv-vec2(0.,e.y),texture2D(tDepth,vUv-vec2(0.,e.y)).r), t=worldAt(vUv+vec2(0.,e.y),texture2D(tDepth,vUv+vec2(0.,e.y)).r);
        vec3 dx=dot(r-P,r-P)<dot(P-l,P-l)?r-P:P-l, dy=dot(t-P,t-P)<dot(P-b,P-b)?t-P:P-b;
        vec3 N=normalize(cross(dx,dy)); if(dot(N,uCam-P)<0.) N=-N;
        float R=.85, sr=min(R*uScale/dist,.11), phi=ign(px)*6.2831853, sum=0.;
        for(int i=0;i<12;i++){
          float k=(float(i)+.5)/12., a=float(i)*2.399963+phi; vec2 o=vec2(cos(a)*uRes.y/uRes.x,sin(a))*k*sr;
          vec2 q=vUv+o; vec3 d=worldAt(q,texture2D(tDepth,q).r)-P; float dd=dot(d,d);
          sum+=max(0.,dot(d,N)-.02-dist*.0012)/(dd+.03)*smoothstep(R*R*1.6,0.,dd);
        }
        return mix(clamp(1.-sum*.21,0.,1.),1.,smoothstep(50.,130.,dist));
      }
      void main(){
        float z=texture2D(tDepth,vUv).r; vec3 P=worldAt(vUv,z), ray=P-uCam; float dist=length(ray); vec3 rd=ray/dist;
        float ao=(uAO>.5&&z<1.)?occlusion(P,gl_FragCoord.xy,dist):1.;
        vec3 L=vec3(0.);
        if(uVol>.5){
          float cs=dot(rd,uSunDir), g=.66, hg=(1.-g*g)/pow(1.+g*g-2.*g*cs,1.5)*.0796, phase=hg+.028;
          float T=min(dist,150.), st=T/18., t=st*ign(gl_FragCoord.xy+floor(mod(uTime*60.,8.))*5.588);
          for(int i=0;i<18;i++){
            vec3 q=uCam+rd*t; float lit=1.;
            if(uHasShadow>.5){ vec3 s=(uShadowM*vec4(q,1.)).xyz; vec2 m=min(s.xy,1.-s.xy); if(m.x>0.&&m.y>0.&&s.z<1.) lit=mix(1.,step(s.z-.0015,unpackRGBAToDepth(texture2D(tShadow,s.xy))),smoothstep(0.,.05,min(m.x,m.y))); }
            vec3 c=q-uSunDir*((q.y-uGround)/max(uSunDir.y,.08));                                   // slide along the sunbeam: gaps in the cloud make drifting beams
            float beam=smoothstep(.36,.62,texture2D(tNoise,c.xz*.0042+uTime*.0016).g);
            float dens=exp(-max(0.,q.y-uGround)*.055)*(.55+.9*texture2D(tNoise,q.xz*.012+vec2(uTime*.006,q.y*.03)).r);
            L+=lit*(.35+.65*beam)*dens*st; t+=st;
          }
          L*=uSunCol*phase*.0058;
          if(z<1.) L+=uSunCol*pow(max(cs,0.),6.)*.012*(1.-exp(-dist*.0016));                       // sun glow in the far haze
        }
        gl_FragColor=vec4(L,ao);
      }`, { ...this.common, tShadow: v(null), tNoise: U.tNoise, uShadowM: v(sun.shadow.matrix), uSunDir: v(mood.sunDir), uSunCol: v(new THREE.Color()), uAO: v(1), uVol: v(1), uTime: U.uTime, uScale: v(1), uGround: v(0), uHasShadow: v(0) });

    // depth-aware blur so occlusion and beams don't leak across edges
    this.blur = quad(`${rebuild} uniform sampler2D tSrc; uniform vec2 uDir;
      float lin(vec2 uv){ return distance(worldAt(uv,texture2D(tDepth,uv).r),uCam); }
      void main(){ float d0=lin(vUv), wsum=0.; vec4 c=vec4(0.);
        for(int i=-3;i<=3;i++){ vec2 q=vUv+uDir*float(i); float w=exp(-float(i*i)*.16)*exp(-abs(lin(q)-d0)/(d0*.03+.05)); c+=texture2D(tSrc,q)*w; wsum+=w; }
        gl_FragColor=c/max(wsum,1e-4); }`, { ...this.common, tSrc: v(null), uDir: v(new THREE.Vector2()) });

    this.mix = quad(`${rebuild} uniform sampler2D tScene,tFx;
      void main(){ vec4 s=texture2D(tScene,vUv), f=texture2D(tFx,vUv); vec3 c=min(s.rgb,vec3(40.));
        float lum=dot(c,vec3(.3,.6,.1)); float ao=mix(f.a,1.,smoothstep(.7,2.2,lum)*.7);               // keep sunlit highlights bright
        gl_FragColor=vec4(c*mix(vec3(ao),vec3(1.),vec3(0.,.02,.06)*(1.-ao))+f.rgb,1.); }`, { ...this.common, tScene: v(this.rtScene.texture), tFx: v(this.rtFx.texture) });

    // screen velocity from depth, with each bike's own movement added back in
    this.vel = quad(`${rebuild} uniform mat4 uPrevVP,uVP; uniform vec3 uBP[${MAX_BODIES}],uBF[${MAX_BODIES}],uBD[${MAX_BODIES}]; uniform float uBL[${MAX_BODIES}]; uniform int uBN; uniform float uGain;
      void main(){ float z=texture2D(tDepth,vUv).r; vec3 P=worldAt(vUv,z), Q=P; float id=0.;
        for(int i=0;i<${MAX_BODIES};i++){ if(i>=uBN) break; vec3 d=P-uBP[i]; if(dot(d,d)>6.) continue;
          float a=abs(dot(d,uBF[i])), side=length(d-uBF[i]*dot(d,uBF[i])-vec3(0.,d.y,0.));
          bool hit=uBL[i]>.5?(a<1.2&&side<1.2&&d.y>-.15):(a<1.3&&side<.8&&d.y>.17); if(hit){ Q=P-uBD[i]; id=float(i+1); break; } }
        vec4 p=uPrevVP*vec4(Q,1.), c=uVP*vec4(P,1.); vec2 vel=(c.xy/c.w-p.xy/p.w)*.5*uGain;
        if(p.w<=0.) vel=vec2(0.); float l=length(vel); vel*=min(1.,.05/max(l,1e-5));
        gl_FragColor=vec4(vel,id,1.); }`, { ...this.common, uPrevVP: v(this.prevVP), uVP: v(this.vp), uGain: v(1), uBN: v(0), uBP: v(Array.from({ length: MAX_BODIES }, () => new V3())), uBF: v(Array.from({ length: MAX_BODIES }, () => new V3())), uBD: v(Array.from({ length: MAX_BODIES }, () => new V3())), uBL: v(new Float32Array(MAX_BODIES)) });

    this.smear = quad(`uniform sampler2D tSrc,tVel; varying vec2 vUv;
      float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
      void main(){ vec3 m=texture2D(tVel,vUv).xyz; vec4 c=texture2D(tSrc,vUv);
        if(dot(m.xy,m.xy)<1e-7){ gl_FragColor=c; return; }
        float j=ign(gl_FragCoord.xy)-.5, ws=1.; vec3 s=c.rgb;
        for(int i=0;i<12;i++){ vec2 q=clamp(vUv+m.xy*((float(i)+.5+j)/12.-.5),0.,1.); float o=texture2D(tVel,q).z; float w=(o>.5&&abs(o-m.z)>.5)?0.:1.; s+=texture2D(tSrc,q).rgb*w; ws+=w; }
        gl_FragColor=vec4(s/ws,1.); }`, { tSrc: v(this.rtMix.texture), tVel: v(this.rtVel.texture) });
  }

  setSize(w, h) {
    this.rtScene.setSize(w, h); this.rtMix.setSize(w, h); this.rtVel.setSize(w, h);
    const hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    this.rtFx.setSize(hw, hh); this.rtFx2.setSize(hw, hh); this.rtMirror.setSize(hw, hh);
    this.common.uRes.value.set(hw, hh); this.first = true;
  }

  /** Forget last frame's camera, so a cut doesn't smear the whole screen. */
  cut() { this.first = true; }

  /** Render the scene mirrored in the plane of the road just ahead, for puddles to sample. */
  renderMirror(renderer) {
    const { p, n } = this.mirror, cam = this.camera, m = this.mirrorCam;
    const view = new V3().subVectors(p, cam.position);
    if (view.dot(n) > 0) return;
    view.reflect(n).negate().add(p);
    const look = new V3(0, 0, -1).applyQuaternion(cam.quaternion).add(cam.position);
    const target = new V3().subVectors(p, look).reflect(n).negate().add(p);
    m.position.copy(view); m.up.set(0, 1, 0).applyQuaternion(cam.quaternion).reflect(n); m.lookAt(target);
    m.near = cam.near; m.far = cam.far; m.updateMatrixWorld(); m.projectionMatrix.copy(cam.projectionMatrix);
    U.uReflM.value.set(.5, 0, 0, .5, 0, .5, 0, .5, 0, 0, .5, .5, 0, 0, 0, 1).multiply(m.projectionMatrix).multiply(m.matrixWorldInverse);
    // clip everything under the water surface (oblique near plane)
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(n, p).applyMatrix4(m.matrixWorldInverse);
    const cp = new THREE.Vector4(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant), pm = m.projectionMatrix, e = pm.elements;
    const q = new THREE.Vector4((Math.sign(cp.x) + e[8]) / e[0], (Math.sign(cp.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
    cp.multiplyScalar(2 / cp.dot(q));
    e[2] = cp.x; e[6] = cp.y; e[10] = cp.z + 1; e[14] = cp.w;
    m.projectionMatrixInverse.copy(pm).invert();
    const auto = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
    const keep = U.uRefl.value; U.uRefl.value = 0;      // the target can't sample itself
    if (this.hideInMirror) this.hideInMirror.visible = false;
    renderer.setRenderTarget(this.rtMirror); renderer.clear(); renderer.render(this.scene, m);
    if (this.hideInMirror) this.hideInMirror.visible = true;
    U.uRefl.value = keep; renderer.shadowMap.autoUpdate = auto;
  }

  render(renderer, writeBuffer) {
    const cam = this.camera, auto = renderer.autoClear; renderer.autoClear = true;
    cam.updateMatrixWorld();
    const mirror = on.mirror && this.mirror.on && this.warm; U.uRefl.value = mirror ? 1 : 0;
    if (mirror) this.renderMirror(renderer);
    renderer.setRenderTarget(this.rtScene); renderer.render(this.scene, cam); this.warm = true;

    this.vp.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); this.invVP.copy(this.vp).invert();
    this.common.uCam.value.copy(cam.position);
    const draw = (q, target) => { renderer.setRenderTarget(target); q.render(renderer); };
    const f = this.fx.material.uniforms;
    f.uAO.value = on.ao ? 1 : 0; f.uVol.value = on.volume ? 1 : 0;
    f.uScale.value = .5 / Math.tan(cam.fov * Math.PI / 360);
    f.uSunCol.value.copy(this.sun.color).multiplyScalar(this.sun.intensity);
    f.tShadow.value = this.sun.shadow.map ? this.sun.shadow.map.texture : null; f.uHasShadow.value = this.sun.shadow.map ? 1 : 0;
    draw(this.fx, this.rtFx);
    if (on.ao || on.volume) {
      const b = this.blur.material.uniforms, r = this.common.uRes.value;
      b.tSrc.value = this.rtFx.texture; b.uDir.value.set(1 / r.x, 0); draw(this.blur, this.rtFx2);
      b.tSrc.value = this.rtFx2.texture; b.uDir.value.set(0, 1 / r.y); draw(this.blur, this.rtFx);
    }
    const blurOn = on.mblur && !this.first && this.exposure > 0;
    draw(this.mix, blurOn ? this.rtMix : writeBuffer);
    if (blurOn) {
      const u = this.vel.material.uniforms; u.uGain.value = Math.min(4, this.exposure / Math.max(this.dt, .002));
      const n = Math.min(MAX_BODIES, this.bodies.length); u.uBN.value = n;
      for (let i = 0; i < n; i++) { const o = this.bodies[i]; u.uBP.value[i].copy(o.p); u.uBF.value[i].copy(o.f); u.uBD.value[i].copy(o.d); u.uBL.value[i] = o.lying ? 1 : 0; }
      draw(this.vel, this.rtVel); draw(this.smear, writeBuffer);
    }
    this.prevVP.copy(this.vp); this.first = false; renderer.autoClear = auto;
  }
}

/* ---------------- image-based light from our own sky ---------------- */
/** Renders the game's HDR sky into a blurred environment map, so paint, chrome and mud reflect the sky you see. */
export function skyEnvironment(renderer, skyMat) {
  const s = new THREE.Scene(), m = new THREE.Mesh(new THREE.SphereGeometry(20, 48, 32), skyMat);
  m.frustumCulled = false; s.add(m);
  skyMat.uniforms.uGround.value = 1;
  const pm = new THREE.PMREMGenerator(renderer), tex = pm.fromScene(s, .015, .1, 100).texture;
  skyMat.uniforms.uGround.value = 0;
  pm.dispose(); m.geometry.dispose();
  return tex;
}

/** Applies one switch. ctx: { scene, sun, hemi, mood, skyEnv, roomEnv, particles } */
export function setFX(id, state, ctx) {
  on[id] = state; const k = state ? 1 : 0;
  if (id === 'noise') U.uNoise.value = k;
  if (id === 'rough') U.uRough.value = k;
  if (id === 'sss') U.uSSS.value = k;
  if (id === 'normal') { U.uNormal.value = k; for (const { mat, scale } of normalMapped) mat.normalScale.set(scale * k, scale * k); }
  if (id === 'shadow') ctx.sun.shadow.radius = k;
  if (id === 'particles') ctx.particles.forEach((p) => (p.visible = state));
  if (id === 'sky') {
    ctx.scene.environment = state ? ctx.skyEnv : null;
    ctx.hemi.intensity = state ? ctx.mood.hemiI * .55 : ctx.mood.hemiI;
    ctx.scene.traverse((o) => { for (const m of o.material ? [o.material].flat() : []) if (m.envMap) {
      m.userData.env ??= m.envMapIntensity; m.envMap = state ? ctx.skyEnv : ctx.roomEnv; m.envMapIntensity = m.userData.env * (state ? 1.6 : 1);
    } });
  }
}
