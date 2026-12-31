// Surface detail: tileable noise, normal maps, and the shader patches that put them on terrain, road, stone,
// foliage and leather. Every effect reads a shared uniform in U, so gfx.js can switch it on and off live.
import * as THREE from 'three';
import { clamp, mulberry32 } from './noise.js';

const v = (value) => ({ value });
export const U = {
  uNoise: v(1), uNormal: v(1), uRough: v(1), uSSS: v(1), uRefl: v(1), uTime: v(0),
  tNoise: v(null), tGrassN: v(null), tRockN: v(null), tGrainN: v(null),
  tPud: v(null), uRoadL: v(1), tRefl: v(null), uReflM: v(new THREE.Matrix4()),
};
/** Materials with a normalMap slot; gfx.js scales these when normal maps are toggled. */
export const normalMapped = [];
export function trackNormal(mat, scale) { mat.normalScale.set(scale, scale); normalMapped.push({ mat, scale }); return mat; }

/* ---------------- tileable noise ---------------- */
function lattice(ix, iy, per, seed) {
  ix = ((ix % per) + per) % per; iy = ((iy % per) + per) % per;
  let h = (Math.imul(ix + seed * 131, 374761393) + Math.imul(iy + seed * 17, 668265263)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
function pnoise(x, y, per, seed) {
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = lattice(ix, iy, per, seed), b = lattice(ix + 1, iy, per, seed), c = lattice(ix, iy + 1, per, seed), d = lattice(ix + 1, iy + 1, per, seed);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}
/** Tileable fbm over the unit square; ridge = 1 gives sharp crests instead of soft blobs. */
function tile(u, w, per, oct, seed, ridge = 0) {
  let s = 0, a = .5, n = 0;
  for (let i = 0; i < oct; i++) {
    let q = pnoise(u * per, w * per, per, seed + i);
    if (ridge) { q = 1 - Math.abs(q * 2 - 1); q *= q; }
    s += a * q; n += a; a *= .5; per *= 2;
  }
  return s / n;
}
/** Tileable cellular noise: [distance to nearest stone centre, gap to the next stone, stone id]. */
function cells(u, w, per, seed) {
  const x = u * per, y = w * per, ix = Math.floor(x), iy = Math.floor(y);
  let f1 = 9, f2 = 9, id = 0;
  for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
    const cx = ix + dx, cy = iy + dy;
    const d = Math.hypot(cx + .15 + .7 * lattice(cx, cy, per, seed) - x, cy + .15 + .7 * lattice(cx, cy, per, seed + 9) - y);
    if (d < f1) { f2 = f1; f1 = d; id = lattice(cx, cy, per, seed + 21); } else if (d < f2) f2 = d;
  }
  return [f1, f2 - f1, id];
}

let aniso = 8;
function dataTex(data, w, h, srgb = false) {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = aniso; t.needsUpdate = true;
  return t;
}
function heightField(S, fn) { const h = new Float32Array(S * S); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = fn((x + .5) / S, (y + .5) / S); return h; }
function normalTex(h, S, strength) {
  const d = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = y * S + x;
    const dx = (h[y * S + (x + 1) % S] - h[y * S + (x + S - 1) % S]) * strength, dy = (h[((y + 1) % S) * S + x] - h[((y + S - 1) % S) * S + x]) * strength;
    const l = Math.hypot(dx, dy, 1);
    d[i * 4] = (-dx / l * .5 + .5) * 255; d[i * 4 + 1] = (-dy / l * .5 + .5) * 255; d[i * 4 + 2] = (1 / l * .5 + .5) * 255; d[i * 4 + 3] = clamp(h[i], 0, 1) * 255;
  }
  return dataTex(d, S, S);
}

export const maps = {};
export function bakeSurfaces(anisotropy) {
  aniso = Math.min(8, anisotropy);
  const N = 256, nd = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = (x + .5) / N, w = (y + .5) / N, i = (y * N + x) * 4;
    nd[i] = tile(u, w, 4, 5, 1) * 255; nd[i + 1] = tile(u, w, 12, 4, 7) * 255; nd[i + 2] = tile(u, w, 32, 3, 13) * 255; nd[i + 3] = tile(u, w, 6, 4, 19, 1) * 255;
  }
  U.tNoise.value = dataTex(nd, N, N);

  const S = 512;
  U.tGrassN.value = normalTex(heightField(S, (u, w) => tile(u, w, 22, 3, 31) * .6 + tile(u * 3 % 1, w, 40, 2, 37) * .4), S, 5);
  U.tRockN.value = normalTex(heightField(S, (u, w) => tile(u, w, 5, 6, 41, 1) * .75 + tile(u, w, 9, 3, 47) * .25), S, 6);
  U.tGrainN.value = normalTex(heightField(256, (u, w) => { const c = cells(u, w, 40, 53); return Math.min(1, c[1] * 2.4) * .7 + tile(u, w, 30, 3, 59) * .3; }), 256, 1.6);

  // dry-stone wall: rounded cells with dark gaps, tinted per stone, moss in the joints
  const wd = new Uint8Array(S * S * 4), wh = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = (x + .5) / S, w = (y + .5) / S, i = y * S + x;
    const warp = (tile(u, w, 8, 3, 61) - .5) * .05;
    const [, gap, id] = cells(u + warp, w - warp, 7, 67);
    const joint = clamp(gap * 5.5, 0, 1), grain = tile(u, w, 26, 4, 71), moss = clamp((tile(u, w, 5, 4, 73) - .5) * 5, 0, 1) * (1 - joint * .6);
    wh[i] = Math.sqrt(joint) * .8 + grain * .25;
    const base = (92 + id * 62) * (.72 + grain * .56) * (.3 + .7 * joint);
    wd[i * 4] = clamp(base * (1.03 - moss * .38), 0, 255); wd[i * 4 + 1] = clamp(base * (.99 + moss * .02), 0, 255); wd[i * 4 + 2] = clamp(base * (.97 - moss * .55), 0, 255); wd[i * 4 + 3] = 255;
  }
  maps.wall = dataTex(wd, S, S, true); maps.wallN = normalTex(wh, S, 7);

  maps.leaf = foliageTex(false); maps.pine = foliageTex(true);
}

/** Alpha-cut foliage card. Transparent texels keep the leaf colour so mipmaps don't grow dark fringes. */
function foliageTex(pine) {
  const S = 256, r = mulberry32(pine ? 5 : 3), c = document.createElement('canvas'); c.width = c.height = S;
  const g = c.getContext('2d');
  const shade = (k) => `rgb(${k * (pine ? .8 : .9) | 0},${k | 0},${k * (pine ? .72 : .5) | 0})`;
  if (pine) {
    g.lineCap = 'round';
    const spray = (x0, y0, x1, y1, len, n) => {
      const a = Math.atan2(y1 - y0, x1 - x0);
      for (let i = 0; i < n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t, l = len * (1 - t * .55) * (.7 + r() * .5);
        for (const s of [-1, 1]) { g.strokeStyle = shade(120 + r() * 120); g.lineWidth = 2.2 + r() * 1.8; g.beginPath(); g.moveTo(x, y); g.lineTo(x + Math.cos(a + s * (.75 + r() * .3)) * l, y + Math.sin(a + s * (.75 + r() * .3)) * l); g.stroke(); }
      }
    };
    for (let k = 0; k < 9; k++) { const t = .06 + k / 10, y = S * t, w = S * (.5 - t * .4); spray(S / 2, y, S / 2 - w, y + S * .2, 24, 24); spray(S / 2, y, S / 2 + w, y + S * .2, 24, 24); }
    spray(S / 2, 4, S / 2, S - 14, 42, 60);
  } else {
    for (let i = 0; i < 260; i++) {
      const a = r() * 6.283, d = Math.sqrt(r()) * S * .41, x = S / 2 + Math.cos(a) * d, y = S / 2 + Math.sin(a) * d, l = 11 + r() * 11;
      g.save(); g.translate(x, y); g.rotate(r() * 6.283);
      g.fillStyle = shade(110 + r() * 130); g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * .62, l, 0); g.quadraticCurveTo(0, l * .62, -l, 0); g.fill();
      g.restore();
    }
  }
  const px = g.getImageData(0, 0, S, S).data, out = new Uint8Array(px.length);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const i = (y * S + x) * 4, o = ((S - 1 - y) * S + x) * 4;       // DataTexture rows run bottom-up
    const solid = px[i + 3] > 8;
    out[o] = solid ? px[i] : 130; out[o + 1] = solid ? px[i + 1] : 160; out[o + 2] = solid ? px[i + 2] : 80; out[o + 3] = px[i + 3];
  }
  return dataTex(out, S, S, true);
}

/* ---------------- shader patches ---------------- */
function patch(mat, key, edit) {
  const prev = mat.onBeforeCompile, prevKey = mat.customProgramCacheKey ? mat.customProgramCacheKey() : '';
  mat.onBeforeCompile = (sh, r) => { if (prev) prev(sh, r); Object.assign(sh.uniforms, U); edit(sh); };
  mat.customProgramCacheKey = () => key + prevKey;
  return mat;
}
const swap = (src, token, code) => { if (!src.includes(token)) throw new Error('shader token missing: ' + token); return src.replace(token, code); };

/** Terrain: noise-broken grass/rock edges, triplanar rock normals, per-surface roughness. */
export function patchTerrain(mat) {
  return patch(mat, 'terrain', (sh) => {
    let a = 'varying vec3 vWP, vWN;\n' + sh.vertexShader;
    a = swap(a, '#include <begin_vertex>', '#include <begin_vertex>\n vWP=(modelMatrix*vec4(transformed,1.)).xyz; vWN=normalize(mat3(modelMatrix)*objectNormal);');
    let f = 'varying vec3 vWP, vWN; uniform sampler2D tNoise,tGrassN,tRockN; uniform float uNoise,uNormal,uRough;\n' + sh.fragmentShader;
    f = swap(f, '#include <color_fragment>', `
      vec3 wN=normalize(vWN); vec2 wuv=vWP.xz;
      vec4 nA=texture2D(tNoise,wuv*.0062), nB=texture2D(tNoise,mat2(.8,-.6,.6,.8)*wuv*.043), nC=texture2D(tNoise,mat2(.6,.8,-.8,.6)*wuv*.31);
      vec3 vc=vColor.rgb; float snowM=smoothstep(.42,.75,min(vc.r,vc.b));
      float slope=1.-wN.y, mix2=nB.g*.6+nC.g*.4;
      float rockM=smoothstep(.13,.25,slope+(mix2-.5)*.22)*(1.-snowM);
      vec3 rockC=mix(vec3(.10,.095,.10),vec3(.30,.27,.25),nB.a*.55+nC.r*.45);
      rockC*=.75+.5*texture2D(tNoise,vec2(vWP.y*.05+nB.r*.4,wuv.x*.004)).b;              // strata
      vec3 detailed=vc*(.52+.55*nA.r+.30*nB.g+.22*nC.b);
      detailed=mix(detailed,detailed*vec3(1.35,1.12,.62),smoothstep(.5,.72,nA.g)*(1.-snowM)*.75);     // sun-dried patches
      detailed=mix(detailed,rockC,rockM);
      diffuseColor.rgb*=mix(vc,detailed,uNoise);`);
    f = swap(f, '#include <roughnessmap_fragment>', `
      float roughnessFactor=mix(roughness, mix(mix(.97-.16*nC.g,.58+.36*nB.g,rockM),.42+.3*nC.b,snowM), uRough);`);
    f = swap(f, '#include <normal_fragment_maps>', `
      vec3 gn=texture2D(tGrassN,wuv*.22).xyz*2.-1.; vec3 gn2=texture2D(tGrassN,wuv*.031).xyz*2.-1.;
      vec3 bl=pow(abs(wN),vec3(4.)); bl/=bl.x+bl.y+bl.z;
      vec3 rx=texture2D(tRockN,vWP.zy*.055).xyz*2.-1., ry=texture2D(tRockN,vWP.xz*.055).xyz*2.-1., rz=texture2D(tRockN,vWP.xy*.055).xyz*2.-1.;
      vec3 rockD=vec3(0.,rx.y,rx.x)*bl.x+vec3(ry.x,0.,ry.y)*bl.y+vec3(rz.x,rz.y,0.)*bl.z;
      vec3 grassD=vec3(gn.x+gn2.x*.8,0.,gn.y+gn2.y*.8)*.55;
      vec3 pN=normalize(wN+mix(grassD,rockD*1.5,max(rockM,snowM*.35))*uNormal);
      normal=normalize((viewMatrix*vec4(pN,0.)).xyz);`);
    sh.vertexShader = a; sh.fragmentShader = f;
  });
}

/** Road: macro noise, damp mud and puddles that mirror the scene through the planar reflection target. */
export function patchRoad(mat) {
  return patch(mat, 'road', (sh) => {
    let a = 'varying vec3 vWP;\n' + sh.vertexShader;
    a = swap(a, '#include <begin_vertex>', '#include <begin_vertex>\n vWP=(modelMatrix*vec4(transformed,1.)).xyz;');
    let f = 'varying vec3 vWP; uniform sampler2D tNoise,tPud,tRefl; uniform mat4 uReflM; uniform float uNoise,uNormal,uRough,uRefl,uTime,uRoadL;\n' + sh.fragmentShader;
    f = swap(f, '#include <color_fragment>', `
      diffuseColor.rgb*=vColor.rgb;
      vec2 wuv=vWP.xz; vec4 rA=texture2D(tNoise,wuv*.021), rB=texture2D(tNoise,mat2(.8,-.6,.6,.8)*wuv*.17), rC=texture2D(tNoise,wuv*.9);
      diffuseColor.rgb*=mix(1.,.62+.42*rA.r+.26*rB.g+.12*rC.b,uNoise);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.2,1.02,.8),smoothstep(.45,.7,rA.g)*uNoise*.7);
      float pb=texture2D(tPud,vec2(vMapUv.x,vMapUv.y*24./uRoadL)).r;
      float pm=pb+((rB.g*.6+rC.g*.4)-.5)*.55*smoothstep(.02,.2,pb);
      float puddle=smoothstep(.50,.535,pm), damp=smoothstep(.12,.5,pm);
      diffuseColor.rgb*=mix(1.,.42,damp); diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.028,.024,.02),puddle*.8);`);
    f = swap(f, '#include <roughnessmap_fragment>', `
      #include <roughnessmap_fragment>
      roughnessFactor=mix(.93,mix(roughnessFactor*(.86+.2*rB.b),.5,damp*.8),uRough); roughnessFactor=mix(roughnessFactor,mix(.5,.05,uRough),puddle);`);
    f = swap(f, '#include <normal_fragment_maps>', `
      #include <normal_fragment_maps>
      vec2 rip=(texture2D(tNoise,wuv*.35+uTime*vec2(.02,.013)).gb-texture2D(tNoise,wuv*.35-uTime*vec2(.017,.02)).gb);
      normal=normalize(mix(normal,nonPerturbedNormal+(viewMatrix*vec4(rip.x,0.,rip.y,0.)).xyz*.05,puddle));`);
    f = swap(f, '#include <lights_fragment_end>', '#include <lights_fragment_end>\n reflectedLight.indirectSpecular*=1.-puddle*uRefl;');
    f = swap(f, '#include <opaque_fragment>', `
      vec4 rc=uReflM*vec4(vWP,1.); vec3 mir=texture2D(tRefl,rc.xy/rc.w+rip*.018).rgb;
      float fr=.05+.95*pow(1.-saturate(dot(nonPerturbedNormal,normalize(vViewPosition))),3.);
      outgoingLight=mix(outgoingLight,mir,puddle*uRefl*saturate(fr*1.35+.08));
      #include <opaque_fragment>`);
    sh.vertexShader = a; sh.fragmentShader = f;
  });
}

/** Stone blocks use object-space UVs, so a 120 m tower and an 8 m house get the same size of brick. */
export function patchBlockUV(mat, w, h) {
  return patch(mat, `block${w}x${h}`, (sh) => {
    sh.vertexShader = swap(sh.vertexShader, '#include <uv_vertex>', `#include <uv_vertex>
      vec3 bn=abs(normal); vec2 buv=(bn.x>bn.z&&bn.x>bn.y)?position.zy:(bn.y>bn.z?position.xz:position.xy);
      buv/=vec2(${w.toFixed(1)},${h.toFixed(1)});
      #ifdef USE_MAP
        vMapUv=buv;
      #endif
      #ifdef USE_NORMALMAP
        vNormalMapUv=buv;
      #endif`);
  });
}

/**
 * Leaves and grass. Light passes through thin blades: when the sun is behind them, a tinted glow is added,
 * scaled by thickness and by the same shadow the sun casts (that is the subsurface part).
 */
export function patchFoliage(mat, { grass = false, sway = .1 } = {}) {
  return patch(mat, grass ? 'grass' : 'leaf' + sway, (sh) => {
    let a = 'varying float vTh; uniform float uTime;\n' + sh.vertexShader;
    a = swap(a, '#include <project_vertex>', `
      vec4 wp=instanceMatrix*vec4(transformed,1.);
      float hh=${grass ? 'uv.y*uv.y' : 'smoothstep(1.,9.,position.y)'};
      float gust=sin(uTime*.7+wp.x*.05+wp.z*.03)*.5+.5, flut=sin(uTime*(2.+gust*2.5)+wp.x*.8+wp.z*.6);
      wp.xz+=vec2(gust*.75+flut*.25,flut*.35)*hh*${sway.toFixed(2)};
      vec4 mvPosition=modelViewMatrix*wp; gl_Position=projectionMatrix*mvPosition;
      vTh=${grass ? 'uv.y' : '.85'};`);
    let f = 'varying float vTh; uniform float uSSS;\n' + sh.fragmentShader;
    f = swap(f, '#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal=normalize(vNormal); nonPerturbedNormal=normal;');
    if (grass) f = swap(f, '#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb*=mix(vec3(.20,.26,.22),vec3(1.),smoothstep(0.,.85,vTh));');
    f = swap(f, '#include <opaque_fragment>', `
      #if NUM_DIR_LIGHTS > 0
        vec3 Vd=normalize(vViewPosition); float back=saturate(dot(-Vd,normalize(directionalLights[0].direction+normal*.25)));
        float thru=(pow(back,4.)*.95+.10)*vTh;
        outgoingLight+=uSSS*thru*directLight.color*diffuseColor.rgb*vec3(.92,1.12,.38);
      #endif
      #include <opaque_fragment>`);
    sh.vertexShader = a; sh.fragmentShader = f;
  });
}

/* ---------------- soft shadows ---------------- */
/** PCSS: finds how far the blocker is, then blurs by that distance. Shadows are crisp at the tyre and soft at the treetop. */
export function installSoftShadows() {
  const C = THREE.ShaderChunk;
  if (C.shadowmap_pars_fragment.includes('softShadow')) return;
  let s = C.shadowmap_pars_fragment;
  s = swap(s, 'float getShadow(', `
	vec2 vogel( int i, float n, float phi ) { float r = sqrt( ( float( i ) + .5 ) / n ), t = float( i ) * 2.399963 + phi; return r * vec2( cos( t ), sin( t ) ); }
	float softShadow( sampler2D map, vec3 c, float soft ) {
		float phi = 6.2831853 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( .06711056, .00583715 ) ) ) );
		float zb = 0., nb = 0.;
		for ( int i = 0; i < 8; i ++ ) { float z = unpackRGBAToDepth( texture2D( map, c.xy + vogel( i, 8., phi ) * .0075 * soft ) ); if ( z < c.z ) { zb += z; nb += 1.; } }
		if ( nb < .5 ) return 1.;
		float w = clamp( ( c.z - zb / nb ) * .30, .00028, .011 ) * soft, lit = 0.;
		for ( int i = 0; i < 14; i ++ ) lit += step( c.z - w * .02, unpackRGBAToDepth( texture2D( map, c.xy + vogel( i, 14., phi ) * w ) ) );
		return lit / 14.;
	}
	float getShadow(`);
  s = swap(s, '#if defined( SHADOWMAP_TYPE_PCF )', `#if defined( SHADOWMAP_TYPE_PCF_SOFT )

			vec2 eb = min( shadowCoord.xy, 1. - shadowCoord.xy );
			float raw = shadowRadius > .01 ? softShadow( shadowMap, shadowCoord.xyz, shadowRadius ) : texture2DCompare( shadowMap, shadowCoord.xy, shadowCoord.z );
			shadow = mix( 1., raw, smoothstep( 0., .06, min( eb.x, eb.y ) ) );

		#elif defined( SHADOWMAP_TYPE_PCF )`);
  C.shadowmap_pars_fragment = s;
}
