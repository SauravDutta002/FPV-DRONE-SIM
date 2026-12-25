import * as THREE from 'three';
import { fbm, noise2 } from '../core/math.js';
import { CELLS, HALF, SIZE, STEP } from '../world/terrain.js';

/*
 * Shared atmosphere. Every fogged material uses the same height fog with sun in-scatter, and the
 * sky dome resolves to the same colours at the horizon, so distance melts into sky.
 * Float32Array uniforms are kept by reference when three.js clones uniforms, which makes them global.
 */
export const ATM = {
  aSky: { value: new Float32Array(2) }, aSunCol: { value: new Float32Array(3) }, aShade: { value: null }, aNoise: { value: null },
  aFog: { value: new Float32Array(3) }, aFogSun: { value: new Float32Array(3) }, aSunDir: { value: new Float32Array(3) },
};
export const TIME = { value: 0 };

export const PRESETS = {
  golden: { name: 'Golden hour', az: 112, el: 24, sun: [1, 0.74, 0.47], sunI: 5.6, zenith: [0.075, 0.19, 0.42], horizon: [0.36, 0.43, 0.55], glow: [1.12, 0.68, 0.38], ground: [0.16, 0.14, 0.1], fog: 0.00036, cloud: 0.5, shade: 0.45, env: 0.75, exposure: 1.02, stars: 0 },
  midday: { name: 'Midday', az: 160, el: 54, sun: [1, 0.95, 0.86], sunI: 4.6, zenith: [0.06, 0.2, 0.55], horizon: [0.40, 0.57, 0.80], glow: [0.62, 0.72, 0.84], ground: [0.16, 0.17, 0.12], fog: 0.00025, cloud: 0.42, shade: 0.72, env: 0.8, exposure: 0.74, stars: 0 },
  overcast: { name: 'Overcast', az: 200, el: 40, sun: [0.86, 0.9, 1], sunI: 1.3, zenith: [0.3, 0.35, 0.41], horizon: [0.56, 0.6, 0.63], glow: [0.66, 0.68, 0.7], ground: [0.14, 0.15, 0.13], fog: 0.0008, cloud: 0.95, shade: 0.35, env: 1.05, exposure: 0.92, stars: 0 },
  night: { name: 'Night', az: 215, el: 34, sun: [0.55, 0.7, 1], sunI: 0.55, zenith: [0.004, 0.009, 0.024], horizon: [0.022, 0.036, 0.062], glow: [0.04, 0.055, 0.085], ground: [0.006, 0.008, 0.01], fog: 0.0006, cloud: 0.3, shade: 0.4, env: 0.9, exposure: 1.35, stars: 1 },
};

THREE.ShaderChunk.fog_pars_vertex = '#ifdef USE_FOG\nvarying vec3 vFogPos;\n#endif';
THREE.ShaderChunk.fog_vertex = '#ifdef USE_FOG\nvFogPos = mvPosition.xyz;\n#endif';
THREE.ShaderChunk.fog_pars_fragment = `#ifdef USE_FOG
varying vec3 vFogPos; uniform float fogDensity; uniform vec3 aFog; uniform vec3 aFogSun; uniform vec3 aSunDir;
vec3 airlight(vec3 c, vec3 vp){
  vec3 wd = normalize((vec4(vp,0.) * viewMatrix).xyz); float L = length(vp);
  const float k = .0042; float ky = k * wd.y;
  float path = abs(ky*L) > 1e-3 ? (1. - exp(-ky*L)) / ky : L;
  float a = 1. - exp(-fogDensity * exp(-k*max(cameraPosition.y,0.)) * path);
  float s = max(dot(wd, aSunDir), 0.);
  return mix(c, mix(aFog, aFogSun, .75*pow(s,5.)), clamp(a,0.,1.));
}
#endif`;
THREE.ShaderChunk.fog_fragment = '#ifdef USE_FOG\ngl_FragColor.rgb = airlight(gl_FragColor.rgb, vFogPos);\n#endif';
/** Textures must be in place before the first material is created. */
export function shareTextures(noise, shade) { for (const o of [ATM, ...LIBS.map((k) => THREE.ShaderLib[k].uniforms)]) { o.aNoise = { value: noise }; o.aShade = { value: shade }; } }
const LIBS = ['basic', 'lambert', 'standard', 'physical', 'points', 'sprite', 'phong'];
for (const k of ['basic', 'lambert', 'standard', 'physical', 'points', 'sprite', 'phong']) Object.assign(THREE.ShaderLib[k].uniforms, ATM);

/** Slope of a tiling fbm, for relief that stays smooth at any distance. */
export function makeSlope() {
  const N = 256, h = new Float32Array(N * N), d = new Uint16Array(N * N * 4), F = THREE.DataUtils.toHalfFloat;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) h[y * N + x] = fbm(x / N * 8, y / N * 8, 5, 41, 8) + 0.5 * (1 - Math.abs(fbm(x / N * 6, y / N * 6, 4, 87, 6)) * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = (y * N + x) * 4, a = (k) => (k + N) % N;
    d[i] = F((h[y * N + a(x + 1)] - h[y * N + a(x - 1)]) * N / 16); d[i + 1] = F((h[a(y + 1) * N + x] - h[a(y - 1) * N + x]) * N / 16); d[i + 2] = F(h[y * N + x]); d[i + 3] = F(1);
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}

const UV = `((wp.xz+${HALF.toFixed(1)}+${(STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)})`;
THREE.ShaderChunk.fog_pars_fragment += `
#ifdef USE_FOG
uniform sampler2D aShade, aNoise; uniform vec2 aSky; uniform vec3 aSunCol;
vec3 worldAt(){ return cameraPosition + (vec4(vFogPos,0.)*viewMatrix).xyz; }
float sunAt(vec3 wp){
  float lit = smoothstep(-2.,5., wp.y - texture2D(aShade, ${UV}).r);
  vec2 q = wp.xz + aSunDir.xz/max(aSunDir.y,.22)*(650.-wp.y);
  return lit*(1.-aSky.x*smoothstep(.47,.64, texture2D(aNoise, q*.00043+aSky.y*vec2(.0011,.0006)).r));
}
#endif`;
// Mountains and clouds shade everything, at any distance, for two texture reads
THREE.ShaderChunk.lights_fragment_begin = THREE.ShaderChunk.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#ifdef USE_FOG
		directLight.color *= sunAt(worldAt());
		#endif`);
THREE.ShaderChunk.aomap_fragment += `
#if defined(USE_FOG) && defined(RE_IndirectDiffuse)
{ vec3 wp = worldAt(); float hollow = texture2D(aShade, ${UV}).g; reflectedLight.indirectDiffuse *= hollow; reflectedLight.indirectSpecular *= hollow; }
#endif`;

/** Per-cell shadow ceiling (metres: below it the mountains block the sun) and ambient occlusion. */
export class Shade {
  constructor(H) {
    const n = (this.n = CELLS + 1), N = n * n; this.H = H; this.d = new Uint16Array(N * 4); this.S = new Float32Array(N);
    const ao = new Float32Array(N).fill(1), tmp = new Float32Array(N), out = new Float32Array(N);
    for (const r of [2, 7, 22]) {
      const pass = (a, b, st, line) => { for (let l = 0; l < n; l++) { let s = 0; const at = (k) => a[l * line + Math.max(0, Math.min(n - 1, k)) * st]; for (let k = -r; k <= r; k++) s += at(k); for (let k = 0; k < n; k++) { b[l * line + k * st] = s / (2 * r + 1); s += at(k + r + 1) - at(k - r); } } };
      pass(H, tmp, 1, n); pass(tmp, out, n, 1);
      for (let i = 0; i < N; i++) ao[i] *= 1 - 0.55 * Math.max(0, Math.min(1, (out[i] - H[i]) / (r * STEP * 0.42)));
    }
    for (let i = 0; i < N; i++) this.d[i * 4 + 1] = THREE.DataUtils.toHalfFloat(ao[i]);
    const t = (this.tex = new THREE.DataTexture(this.d, n, n, THREE.RGBAFormat, THREE.HalfFloatType)); t.magFilter = t.minFilter = THREE.LinearFilter; t.clone = () => t;
  }
  update(dir) {
    const { n, H, S } = this, ax = Math.abs(dir.x) > Math.abs(dir.z), M = ax ? dir.x : dir.z, m = (ax ? dir.z : dir.x) / Math.abs(M), sg = Math.sign(M), drop = STEP * Math.hypot(1, m) * dir.y / Math.hypot(dir.x, dir.z);
    const id = ax ? (a, b) => b * n + a : (a, b) => a * n + b;
    for (let k = 0; k < n; k++) {
      const a = sg > 0 ? n - 1 - k : k;
      for (let b = 0; b < n; b++) {
        let s = -500;
        if (k) { const q = Math.max(0, Math.min(n - 1.001, b + m)), i = Math.floor(q), f = q - i, u = id(a + sg, i), v = id(a + sg, i + 1); s = Math.max(H[u], S[u]) * (1 - f) + Math.max(H[v], S[v]) * f - drop; }
        S[id(a, b)] = s; this.d[id(a, b) * 4] = THREE.DataUtils.toHalfFloat(s);
      }
    }
    this.tex.needsUpdate = true;
  }
}

/** Tiling RGBA noise: R broad fbm, G medium fbm, B cellular ridges, A grain. */
export function makeNoise() {
  const N = 512, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const u = x / N, v = y / N, i = (y * N + x) * 4;
    d[i] = 128 + 150 * fbm(u * 5, v * 5, 6, 1, 5);
    d[i + 1] = 128 + 150 * fbm(u * 22, v * 22, 4, 7, 22);
    d[i + 2] = 255 * (1 - Math.min(1, Math.abs(fbm(u * 9, v * 9, 4, 13, 9)) * 3.2));
    d[i + 3] = 128 + 127 * noise2(u * 128, v * 128, 3, 128);
  }
  const t = new THREE.DataTexture(d, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; t.clone = () => t;   // shared by every material
  return t;
}

export class Sky {
  constructor(noise, shade) {
    this.shade = shade; this.u = { zenith: { value: new THREE.Color() }, ground: { value: new THREE.Color() }, sunCol: { value: new THREE.Color() }, cloud: { value: 0 }, stars: { value: 0 }, clouds: { value: null }, time: TIME, disc: { value: 1 }, ...ATM };
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 32), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, depthTest: true, fog: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix)*position, 1.); gl_Position = p.xyww; }',
      fragmentShader: `
        varying vec3 vD; uniform vec3 zenith, ground, sunCol, aFog, aFogSun, aSunDir; uniform float cloud, stars, time, disc; uniform sampler2D clouds;
        float h21(vec3 p){ p = fract(p*vec3(443.897,441.423,437.195)); p += dot(p,p.yzx+19.19); return fract((p.x+p.y)*p.z); }
        void main(){
          vec3 d = normalize(vD); float s = max(dot(d,aSunDir),0.), y = max(d.y,0.);
          vec3 hz = mix(aFog, aFogSun, .75*pow(s,5.));
          vec3 c = mix(hz, zenith, 1.-exp(-y*4.6));
          c += sunCol * (.09*pow(s,28.) + .22*pow(s,380.)) ;
          if (stars > 0. && d.y > 0.) { vec3 q = floor(d*260.); float r = h21(q); vec3 f = fract(d*260.)-.5; c += stars * step(.9965,r) * smoothstep(.45,.0,length(f)) * (.25+1.2*fract(r*917.)) * vec3(.8,.9,1.); }
          c += sunCol * disc * smoothstep(.99985,.99994,s) * (stars > 0. ? 3. : 26.);
          if (d.y > .004) {
            // Volumetric clouds, ray-marched offline: colour in the top half of the image, coverage below
            float az = atan(d.z,d.x)/6.2831853+.5+time*.00006, v = sqrt(asin(min(d.y,1.))/1.5707963); v = clamp(v,.001,.999);
            vec3 cc = pow(texture2D(clouds, vec2(az,.5+v*.5)).rgb, vec3(2.2))*2.5; float a = texture2D(clouds, vec2(az,v*.5)).r;
            c = mix(c, cc, a);
          }
          if (d.y < 0.) c = mix(c, ground, smoothstep(0.,-.22,d.y));
          gl_FragColor = vec4(c,1.);
        }` }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10;   // last, so hidden sky costs nothing
    this.scene = new THREE.Scene(); this.dome = this.mesh.clone(); this.dome.scale.setScalar(10); this.scene.add(this.dome);
    this.sunDir = new THREE.Vector3();
  }

  /** Fetch the cloud image for a preset, keeping only the one in use. */
  async load(id) {
    const t = await new THREE.TextureLoader().loadAsync(`${import.meta.env.BASE_URL}sky/${id}.webp`);
    t.wrapS = THREE.RepeatWrapping; t.generateMipmaps = false; t.minFilter = THREE.LinearFilter; return t;
  }

  apply(p, clouds, scene, renderer, sun) {
    if (this.u.clouds.value !== clouds) { this.u.clouds.value?.dispose(); this.u.clouds.value = clouds; }
    const el = p.el * Math.PI / 180, az = p.az * Math.PI / 180;
    this.sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    ATM.aFog.value.set(p.horizon); ATM.aFogSun.value.set(p.glow); ATM.aSunDir.value.set(this.sunDir.toArray());
    this.u.zenith.value.setRGB(...p.zenith); this.u.ground.value.setRGB(...p.ground); this.u.sunCol.value.setRGB(...p.sun);
    this.u.cloud.value = p.cloud; this.u.stars.value = p.stars;
    this.shade.update(this.sunDir); ATM.aSky.value[0] = p.shade; ATM.aSunCol.value.set(p.sun.map((v) => v * p.sunI));
    sun.color.setRGB(...p.sun); sun.intensity = p.sunI;
    scene.fog.density = p.fog; scene.environmentIntensity = p.env; renderer.toneMappingExposure = p.exposure;
    this.u.disc.value = 0;
    const g = (this.pmrem ||= new THREE.PMREMGenerator(renderer)), rt = g.fromScene(this.scene, 0, 0.1, 50);
    this.u.disc.value = 1;
    this.rt?.dispose(); this.rt = rt; scene.environment = rt.texture;
  }
}
