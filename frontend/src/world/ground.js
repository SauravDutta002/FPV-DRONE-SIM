import * as THREE from 'three';
import { clamp, smoothstep } from '../core/math.js';
import { CELLS, HALF, MAP, SIZE, STEP, WATER } from './terrain.js';
import { LOCATIONS, ROADS, SUMMIT, buildGates, trackLine } from './layout.js';
import { MEADOW } from '../render/glsl.js';
import { TIME } from '../render/atmosphere.js';
import { SCAN } from '../render/scans.js';
import { walk } from './town.js';

const CH = 14, Q = CELLS / CH, W = Q + 1;    // 14 x 14 chunks of 50 cells
let MASK, MS;

/** R mown course, G grass density, B bare/paved, A canopy occlusion. */
function buildMask(t, flora, town) {
  MASK = MAP.mask; MS = SIZE / MASK;
  const d = new Uint8Array(MASK * MASK * 4);
  for (let j = 0; j < MASK; j++) for (let i = 0; i < MASK; i++) {
    const x = (i + 0.5) * MS - HALF, z = (j + 0.5) * MS - HALF, k = (j * MASK + i) * 4;
    const h = t.height(x, z), sl = t.normal(x, z)[1];
    if (town) { const n = CELLS + 1, a = Math.min(CELLS - 1, Math.max(0, (x + HALF) / STEP - 0.5)), b = Math.min(CELLS - 1, Math.max(0, (z + HALF) / STEP - 0.5)), p = Math.floor(a), q = Math.floor(b), u = a - p, v = b - q, c = (i, j) => (t.cover[(q + j) * n + p + i] === 10 ? 1 : 0), f = (c(0, 0) * (1 - u) + c(1, 0) * u) * (1 - v) + (c(0, 1) * (1 - u) + c(1, 1) * u) * v; d[k] = 255 * f; const near = t.cover[(q + (v > 0.5 ? 1 : 0)) * n + p + (u > 0.5 ? 1 : 0)]; d[k + 1] = near === 61 || near === 80 ? 0 : 255 * smoothstep(0.62, 0.8, sl) * (1 - 0.55 * f); }
    else d[k + 1] = 255 * smoothstep(0.76, 0.88, sl) * smoothstep(0.9, 2.2, h) * (1 - smoothstep(110, 165, h));
    d[k + 3] = 255;
  }
  const stamp = (x, z, r, c, v, soft = 2.5) => {
    const i0 = Math.max(0, Math.floor((x - r - soft + HALF) / MS)), i1 = Math.min(MASK - 1, Math.ceil((x + r + soft + HALF) / MS));
    const j0 = Math.max(0, Math.floor((z - r - soft + HALF) / MS)), j1 = Math.min(MASK - 1, Math.ceil((z + r + soft + HALF) / MS));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const D = Math.hypot((i + 0.5) * MS - HALF - x, (j + 0.5) * MS - HALF - z), a = 1 - smoothstep(r, r + soft, D), k = (j * MASK + i) * 4 + c;
      if (c === 3 || (c === 1)) d[k] = Math.min(d[k], 255 * (1 - a * (1 - v))); else d[k] = Math.max(d[k], 255 * v * a);
    }
  };
  if (town) {
    const along = (p, w, v) => { for (const [x, z] of walk(p, 1.6)) stamp(x, z, w / 2 - 0.6, 2, v, 1.8); };
    for (const r of town.rail) along(r, 4, 0.62); for (const { w, p } of town.roads) along(p, Math.max(w, 2.6), w < 3 ? 0.6 : 1);
    for (const h of town.houses) stamp(h.x, h.z, Math.min(h.w, h.d) * 0.55, 2, 0.7, 3.5);
    for (const [x, z, r] of town.id === 'shimla' ? [[1392, -128, 24], [1432, -112, 20], [2200, 292, 22], [-21, 100, 16]] : town.river ? [] : [[-345, -418, 21], [1707, -834, 14], [-1300, -404, 12]]) stamp(x, z, r, 2, 1, 5);
    if (town.id === 'shimla') for (const [x, z, r] of [[-1814, 30, 30], [-205, -814, 70]]) { stamp(x, z, r, 0, 0, 1); }
  } else for (const l of LOCATIONS) if (l.gates.length) {
    const L = trackLine(l, buildGates(l, t));
    for (const p of L) if (l.id === 'meadow') stamp(p[0], p[2], 3.6, 0, 1, 2);
  }
  if (!town) {
  stamp(0, 56, 15, 0, 1, 4); stamp(24, 82, 16, 2, 0.7, 5);
  // Works yard: broken concrete apron
  for (const [x, z, r] of [[-400, 264, 34], [-400, 300, 40], [-420, 330, 38], [-370, 330, 36], [-355, 275, 26], [-400, 362, 22]]) stamp(x, z, r, 2, 1, 14);
  stamp(SUMMIT.x, SUMMIT.z, 12, 2, 0.75, 6);
  stamp(128, -176, 9, 0, 1, 4);
  for (let z = -470; z > -540; z -= 4) stamp(380, z, 4, 2, 1, 3);
  for (let z = -52; z < 30; z += 4) stamp(380 + (z + 52) * 0.1, z, 4, 2, 1, 3);
  for (const r of ROADS) for (const p of r) { stamp(p[0], p[2], 2.2, 2, 0.8, 2.4); stamp(p[0], p[2], 2, 1, 0, 2); }
  }
  for (const p of flora.trees) stamp(p.x, p.z, p.h * 0.1, 3, 0.36, p.h * 0.16);
  for (const p of flora.trees) stamp(p.x, p.z, 0.8, 1, 0.3, 2);
  for (let k = 1; k < d.length; k += 4) d[k] = d[k] * (1 - d[k + 1] / 255 * 0.93);
  const m = new THREE.DataTexture(d, MASK, MASK);
  m.magFilter = THREE.LinearFilter; m.minFilter = THREE.LinearMipmapLinearFilter; m.generateMipmaps = true; m.anisotropy = 8; m.needsUpdate = true;
  return m;
}

function chunkIndex(stride) {
  const ix = [], S = W * W;
  for (let j = 0; j < Q; j += stride) for (let i = 0; i < Q; i += stride) {
    const a = j * W + i, b = a + stride, c = a + stride * W, d = c + stride;
    ix.push(a, c, b, b, c, d);
  }
  // Skirts hide the cracks between levels of detail
  const edge = [(k) => k, (k) => Q * W + k, (k) => k * W, (k) => k * W + Q];
  for (let e = 0; e < 4; e++) for (let k = 0; k < Q; k += stride) {
    const a = edge[e](k), b = edge[e](k + stride), c = S + e * W + k, d = c + stride;
    if (e === 0 || e === 3) ix.push(a, b, c, b, d, c); else ix.push(a, c, b, b, c, d);
  }
  return new THREE.BufferAttribute(new Uint16Array(ix), 1);
}

const rgba = (d) => { const o = new Uint8Array(d.length / 3 * 4); for (let i = 0; i < d.length / 3; i++) o.set([d[i * 3], d[i * 3 + 1], d[i * 3 + 2], 255], i * 4); return o; };

/** Some phones cannot filter full-precision textures: half precision is close enough there. */
export const HEIGHTS = { float: true };

export class Ground {
  constructor(terrain, flora, noise, scans, town = null) {
    // Town maps are high in the hills: no lake or snow line, and altitude does not dry the grass
    const Y = town ? '70.' : 'vW.y', k = STEP / 4;
    this.group = new THREE.Group(); this.chunks = [];
    const mask = (this.mask = buildMask(terrain, flora, town));
    const n = CELLS + 1, H = terrain.H;
    this.heightTex = HEIGHTS.float ? new THREE.DataTexture(H, n, n, THREE.RedFormat, THREE.FloatType) : new THREE.DataTexture(Uint16Array.from(H, (v) => THREE.DataUtils.toHalfFloat(v)), n, n, THREE.RedFormat, THREE.HalfFloatType);
    this.heightTex.magFilter = this.heightTex.minFilter = THREE.LinearFilter; this.heightTex.needsUpdate = true;

    const river = MAP.river; if (river) { const s = new Uint8Array(n * n); for (let i = 0; i < s.length; i++) s[i] = terrain.cover[i] === 61 ? 255 : terrain.cover[i] === 80 ? 200 : 0; this.sand = new THREE.DataTexture(s, n, n, THREE.RedFormat); this.sand.magFilter = this.sand.minFilter = THREE.LinearFilter; this.sand.unpackAlignment = 1; this.sand.needsUpdate = true; }
    // Heights above the local water, where channels lie at different levels
    const lv = terrain.L ? (this.level = HEIGHTS.float ? new THREE.DataTexture(terrain.L, n, n, THREE.RedFormat, THREE.FloatType) : new THREE.DataTexture(Uint16Array.from(terrain.L, (v) => THREE.DataUtils.toHalfFloat(v)), n, n, THREE.RedFormat, THREE.HalfFloatType)) : null; if (lv) { lv.magFilter = lv.minFilter = THREE.LinearFilter; lv.needsUpdate = true; } const photo = (this.photo = town?.photo || null), GRID = `(p+${(HALF + STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)}`;
    const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    mat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { nz: { value: noise }, mk: { value: mask }, dA: { value: scans.diff }, nA: { value: scans.nor }, sd: { value: this.sand || null }, lvl: { value: lv }, ph: { value: photo } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vWN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vWN = normal;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vW; varying vec3 vWN; uniform sampler2D nz, mk; ${river ? 'uniform sampler2D sd;' : ''} ${lv ? 'uniform sampler2D lvl;' : ''} ${photo ? 'uniform sampler2D ph;' : ''} ${SCAN} ${MEADOW} float gRock, gWet, gSnow, gPave, gGrass; vec3 gS;
        // One scan at two tile sizes: detail near, structure far, and neither repeats where they overlap
        vec3 duo(int l, vec2 p, vec4 g, float s, float far){ vec3 b = scan(l,p.yx*s*.147+.31,g.yxwz*s*.147); return far > .98 ? b : mix(scan(l,p*s,g*s)*mix(vec3(1.),b,.5), b, far); }`)
        .replace('#include <map_fragment>', `
          vec2 p = vW.xz; float yy = ${lv ? `vW.y-texture2D(lvl,${GRID}).r` : 'vW.y'}; vec3 N0 = normalize(vWN); vec4 m = texture2D(mk, p/${SIZE.toFixed(1)}+.5); ${town ? 'float wood = m.r; m.r = 0.;' : ''}
          float dist = length(vViewPosition), nearF = 1.-smoothstep(30.,160.,dist), far = smoothstep(25.,170.,dist);
          vec4 gp = grad(p), n1 = texture2D(nz, p*.011), n2 = texture2D(nz, p*.11);
          float st = N0.y + (n1.r-.5)*.20 + (n2.g-.5)*.13, green = ${town ? 'smoothstep(.50,.66,st+.16*wood)' : 'smoothstep(.735,.835,st)'};
          gS = vec3(0.); vec3 c = vec3(0.);
          if (green < .98) {
            // Cliffs: projected from the sides so strata hang vertically, scree where the slope eases
            vec3 w = pow(abs(N0), vec3(5.)); w *= step(.14,w/(w.x+w.y+w.z)); w /= w.x+w.y+w.z; vec4 gx = grad(vW.zy), gz = grad(vW.xy); vec3 r = vec3(0.), k = vec3(0.); float s = mix(.062,.0125,smoothstep(60.,420.,dist)), s2 = .0125;
            #define SIDE(W,Q,G,U,V) if (W > .14) { vec3 a = dist < 420. ? scan(2,(Q)*.062,G*.062) : vec3(1.), b = scan(2,(Q)*.0125+.2,G*.0125), e = scan(3,(Q)*.021,G*.021); r += W*mix(a,b,.35+.65*smoothstep(60.,420.,dist))*mix(vec3(1.),e,.75); vec2 q = (dist < 380. ? relief(2,(Q)*.062,G*.062)*(1.-smoothstep(80.,380.,dist)) : vec2(0.)) + relief(2,(Q)*.0125+.2,G*.0125)*.95 + relief(3,(Q)*.0052,G*.0052)*.75; k += W*(U*q.x + V*q.y); }
            SIDE(w.x, vW.zy, gx, vec3(0.,0.,1.), vec3(0.,1.,0.)) SIDE(w.z, vW.xy, gz, vec3(1.,0.,0.), vec3(0.,1.,0.)) SIDE(w.y, p, gp, vec3(1.,0.,0.), vec3(0.,0.,1.))
            vec3 tone = mix(vec3(.180,.170,.158), vec3(.275,.245,.208), smoothstep(.35,.7,n1.r)); tone = mix(tone, vec3(.10,.098,.10), .5*smoothstep(.5,.75,texture2D(nz,vec2(vW.x+vW.z,vW.y*3.)*.004).r));
            r *= tone; r = mix(r, r*vec3(.75,.95,.45), .55*smoothstep(.5,.72,n2.g+N0.y*.12)*step(vW.y,230.));
            float sc = smoothstep(.60,.735,st)*.85; r = mix(r, duo(4,p,gp,.16,far)*vec3(.185,.172,.155), sc);
            c = r; gS = k*(1.-sc*.7);
          }
          if (green > .005) {
            float dry = dryness(p,nz,m.r,${Y}); vec3 tint = meadow(p,nz,m.r,${Y});
            vec3 g = tint*(dry < .04 ? duo(0,p,gp,.31,far) : dry > .96 ? duo(1,p,gp,.23,far) : mix(duo(0,p,gp,.31,far), duo(1,p,gp,.23,far), dry));
            float shade = 1.-m.a, fl = smoothstep(.18,.55,shade+(n2.r-.5)*.4); ${town ? 'float fw = smoothstep(.3,.75,wood+(n2.r-.5)*.5); g = mix(g, g*vec3(.34,.44,.38)+vec3(.006,.010,.004), fw); fl *= .35;' : ''} if (fl > .02) g = mix(g, duo(7,p,gp,.27,far)*vec3(.098,.082,.046), fl*.9);
            c = mix(c, g, green); vec2 q = nearF > .01 ? (relief(0,p*.31,gp*.31)*.75*(1.-m.r*.4) + relief(7,p*.045,gp*.045)*.22)*nearF : vec2(0.); gS = mix(gS, vec3(q.x,0.,q.y), green);
          }
          float sh = ${town ? '0.' : '1.-smoothstep(.6,2.6,vW.y+(n2.r-.5)*2.4)'};
          if (sh > .01) { vec3 b = duo(4,p,gp,.21,far)*vec3(.21,.19,.16); c = mix(c,b,sh); vec2 q = relief(4,p*.21,gp*.21); gS = mix(gS, vec3(q.x,0.,q.y)*nearF, sh); }
          ${river ? `{ // White sand, shingle and boulder beds beside the river
            float sf = smoothstep(.32,.62,texture2D(sd,(p+${(HALF + STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)}).r+(n2.r-.5)*.35);
            if (sf > .01) { float lowB = 1.-smoothstep(.8,3.2,yy+(n1.r-.5)*3.), peb = smoothstep(.56,.70,n1.g*.45+n2.r*.25+texture2D(nz,p*.0047).r*.35+lowB*.10); vec3 sa = vec3(.45,.415,.345)*(.86+.26*n2.g)*(.94+.12*n1.r), st4 = mix(vec3(1.),duo(4,p,gp,.17,far),.75)*vec3(.315,.30,.275); vec3 b = mix(sa, st4, peb); c = mix(c, b, sf); vec2 q = relief(4,p*.17,gp*.17)*peb + relief(5,p*.09,gp*.09)*.35*(1.-peb); gS = mix(gS, vec3(q.x,0.,q.y)*nearF, sf); } }` : ''}
          ${photo ? `{ // The real colour of the ground here, from the satellite picture, over the close-up detail
            vec3 sat = texture2D(ph, p/${SIZE.toFixed(1)}+.5).rgb; sat = sat*sat*.62; sat = max(mix(vec3(dot(sat,vec3(.3,.6,.1))), sat, 1.7), 0.); float det = .55+.45*clamp(dot(c,vec3(.333))/.105,.35,1.9); c = mix(c, sat*det*vec3(1.03,1.,.94), .86-.22*nearF); }` : ''}
          gWet = 1.-smoothstep(-.1,.5,yy+(n2.r-.5)*.3); c *= 1.-.5*gWet; c = mix(c, vec3(.02,.045,.04), smoothstep(-.5,-9.,yy));
          gPave = ${town ? 'smoothstep(.42,.58,m.b+(n2.r-.5)*.08)' : 'smoothstep(.3,.62,m.b+(n1.g-.5)*.6+(n2.r-.5)*.6)'};
          if (gPave > .01) {
            float cr = smoothstep(.90,.985,texture2D(nz,p*.052).b)*(1.-smoothstep(50.,220.,dist)); vec3 b = duo(6,p,gp,.19,far)*mix(vec3(.17,.166,.155),vec3(.25,.243,.225),n1.g); ${town ? 'b = mix(b*vec3(.60,.57,.52), duo(6,p,gp,.33,far)*vec3(.092,.09,.088), smoothstep(.72,.95,m.b)); cr *= .3;' : 'b = mix(b, duo(4,p,gp,.33,far)*vec3(.15,.138,.115), smoothstep(.55,.72,n2.r*.6+n1.r*.45));'}
            b = mix(b, vec3(.035,.045,.02), cr*.85); c = mix(c,b,gPave); vec2 q = relief(6,p*.19,gp*.19)*.8; gS = mix(gS, vec3(q.x,0.,q.y)*nearF, gPave); }
          gSnow = ${town ? '0.*' : ''}smoothstep(150.,245.,vW.y+(n1.r-.5)*120.)*smoothstep(.55,.74,N0.y+(n2.g-.5)*.24+(n1.g-.5)*.12);
          if (gSnow > .01) { vec3 b = duo(5,p,gp,.09,far); c = mix(c, vec3(.74,.785,.85)*mix(vec3(1.),b,.45), gSnow); vec2 q = relief(5,p*.09,gp*.09)*.55*nearF + relief(3,p*.006,gp*.006)*.3; gS = mix(gS, vec3(q.x,0.,q.y), gSnow); }
          gGrass = green*(1.-gSnow)*(1.-gPave)*m.g; gRock = (1.-green)*(1.-gSnow); c *= mix(.45,1.,m.a);
          // Trees beyond the shadow map still shade the ground, away from the sun
          { vec2 o = aSunDir.xz/max(aSunDir.y,.25); float cs = texture2D(mk,(p+o*5.)/${SIZE.toFixed(1)}+.5).a; c *= mix(1., mix(.42,1.,smoothstep(.36,.95,cs)), smoothstep(30.,75.,dist)); }
          c = turned(c, smoothstep(.35,.7,n1.g*.6+n2.r*.4));
          if (aTone.x > 0.) { float so = aTone.x*green*(1.-gPave)*(1.-gSnow)*smoothstep(-.2,.6,yy), lm = dot(c,vec3(.3,.59,.11)); c = mix(c, lm*vec3(1.42,1.02,.56), so*.62); }   // dry soil and straw between the tufts
          // Fallen leaves under and around the trees
          if (aTone.x > 0.) { float lf = aTone.x*(1.-gPave)*(1.-gSnow)*(1.-gRock)*smoothstep(.28,.62, max(${town ? 'wood*.95' : '0.'}, 1.-m.a)+(n2.r-.5)*.5)*smoothstep(-.2,.6,yy); if (lf > .01) c = mix(c, duo(7,p,gp,.27,far)*mix(vec3(.30,.155,.050), vec3(.33,.135,.045), smoothstep(.45,.62,n2.g)), lf*.8); } diffuseColor.rgb = clamp(c,0.,.95);`)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(.97,.86,gRock), .3, gWet); roughnessFactor = mix(roughnessFactor,.58,gSnow);')
        // Where the blades are too far to draw, the ground takes over the light they would scatter
        .replace('#include <opaque_fragment>', `{ float gg = gGrass*smoothstep(8.,46.,length(vViewPosition)); if (gg > .01) { vec3 wp = worldAt(); float k = pow(max(dot(normalize(wp-cameraPosition),aSunDir),0.),4.); outgoingLight += diffuseColor.rgb*gg*(aSunCol*(.03+.16*k)*sunAt(wp)+aFog*.42); } }\n#include <opaque_fragment>`)
        .replace('#include <normal_fragment_maps>', `{ vec3 wN = normalize(N0 + gS*(1.-.8*gWet) - N0*dot(gS,N0)*.6); normal = normalize((viewMatrix*vec4(wN,0.)).xyz); }`);
    };
    this.mat = mat;
    this.index = [1, 2, 5].map(chunkIndex);

    for (let cj = 0; cj < CH; cj++) for (let ci = 0; ci < CH; ci++) {
      const V = W * W + 4 * W, pos = new Float32Array(V * 3), nor = new Float32Array(V * 3);
      const put = (o, i, j, dy) => {
        const gi = ci * Q + i, gj = cj * Q + j, at = (a, b) => H[clamp(b, 0, CELLS) * n + clamp(a, 0, CELLS)];
        pos[o * 3] = gi * STEP - HALF; pos[o * 3 + 1] = at(gi, gj) - dy; pos[o * 3 + 2] = gj * STEP - HALF;
        const nx = at(gi - 1, gj) - at(gi + 1, gj), nz = at(gi, gj - 1) - at(gi, gj + 1), l = 1 / Math.hypot(nx, 2 * STEP, nz);
        nor[o * 3] = nx * l; nor[o * 3 + 1] = 2 * STEP * l; nor[o * 3 + 2] = nz * l;
      };
      for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) put(j * W + i, i, j, 0);
      for (let k = 0; k < W; k++) { put(W * W + k, k, 0, 9); put(W * W + W + k, k, Q, 9); put(W * W + 2 * W + k, 0, k, 9); put(W * W + 3 * W + k, Q, k, 9); }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setIndex(this.index[2]); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.renderOrder = 5;
      m.userData.c = g.boundingSphere.center; m.userData.l = 2;
      this.chunks.push(m); this.group.add(m);
    }

    this.k = k; this.town = !!town; if (!MAP.water) return;
    let flow = null; if (river) { flow = this.flow = new THREE.DataTexture(rgba(town.flow), 176, 176); flow.magFilter = flow.minFilter = THREE.LinearFilter; flow.needsUpdate = true; }
    // Water
    const wm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.13, metalness: 0, transparent: true, envMapIntensity: 1.25 });
    wm.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { nz: { value: noise }, ht: { value: this.heightTex }, uT: TIME, fl: { value: flow } });
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = (modelMatrix*vec4(position,1.)).xyz;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; uniform sampler2D nz, ht; uniform float uT;
        float HT(vec2 p){ return texture2D(ht, (p+${(HALF + STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)}).r; }
        vec2 slope(vec2 p){ const float e=.35; float h=0.,x=0.,y=0.; vec2 a=p*.028+uT*vec2(.006,.004), b=p*.083-uT*vec2(.007,.011);
          x=texture2D(nz,a+vec2(e*.028,0.)).r-texture2D(nz,a-vec2(e*.028,0.)).r+.5*(texture2D(nz,b+vec2(e*.083,0.)).r-texture2D(nz,b-vec2(e*.083,0.)).r);
          y=texture2D(nz,a+vec2(0.,e*.028)).r-texture2D(nz,a-vec2(0.,e*.028)).r+.5*(texture2D(nz,b+vec2(0.,e*.083)).r-texture2D(nz,b-vec2(0.,e*.083)).r);
          vec2 s = vec2(x,y)*.55; float near = 1.-smoothstep(12.,130.,distance(p,cameraPosition.xz));
          // Small wind ripples up close; far away they only roughen the shine
          if (near > .01) { vec2 c = p*.31+uT*vec2(.021,.013), d = p.yx*.77-uT*vec2(.017,.026); const float q = .0035; float c0 = texture2D(nz,c).g, d0 = texture2D(nz,d).g; s += near*(vec2(texture2D(nz,c+vec2(q,0.)).g-c0, texture2D(nz,c+vec2(0.,q)).g-c0)*1.3 + vec2(texture2D(nz,d+vec2(0.,q)).g-d0, texture2D(nz,d+vec2(q,0.)).g-d0)*.8); }
          return s; }
        ${river ? `uniform sampler2D fl; vec4 cur; vec2 dA, dB; float mixAB;
        // The current: two copies of the ripples slide downstream and take turns, so neither ever stretches
        void current(vec2 p){ cur = texture2D(fl, p/${SIZE.toFixed(1)}+.5); vec2 d = normalize(cur.rg*2.-1.+1e-4)*(5.+22.*cur.b); float a = fract(uT*.11), b = fract(a+.5); dA = p-d*a; dB = p-d*b+vec2(37.,11.); mixAB = abs(1.-2.*a); }` : ''}`)
        .replace('#include <map_fragment>', `
          float dep = vW.y-texture2D(ht, (vW.xz+${HALF.toFixed(1)}+${(STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)}).r;
          float nr = texture2D(nz, vW.xz*.12+uT*.012).g;
          ${river ? 'current(vW.xz); vec3 wc = mix(vec3(.285,.345,.265), vec3(.092,.188,.152), smoothstep(.1,3.8,dep)); wc *= .92+.16*texture2D(nz, vW.xz*.0031).r;' : 'vec3 wc = mix(vec3(.055,.125,.115), vec3(.008,.032,.040), smoothstep(.3,9.,dep));'}
          float foam = smoothstep(.5,.0,dep+.35*sin(uT*.7+vW.x*.12+nr*6.)*.4)*smoothstep(.42,.62,nr);
          ${river ? `{ // White water where the river is squeezed and shallow
            float n = mix(texture2D(nz, dA*.031).b*texture2D(nz, dA*.13).r, texture2D(nz, dB*.031).b*texture2D(nz, dB*.13).r, mixAB), patchy = smoothstep(.50,.66,texture2D(nz, vW.xz*.0043+.3).r); float rush = smoothstep(.50,.92,cur.b)*patchy*smoothstep(.15,.8,dep); float lace = smoothstep(.40,.62, mix(texture2D(nz, dA*.42).g, texture2D(nz, dB*.42).g, mixAB))*.8+.2; foam = max(foam*.6, rush*smoothstep(.36,.56,n)*lace*.75); }` : ''}
          diffuseColor = vec4(mix(wc, vec3(.78), min(1.,foam*${river ? '.85' : '.6'})), clamp(smoothstep(-.05,${river ? '.55' : '.9'},dep)*.96+foam*.4, 0., 1.));`)
        .replace('#include <opaque_fragment>', `{
          vec3 V = normalize(vW-cameraPosition), WN = normalize((vec4(normal,0.)*viewMatrix).xyz); WN = normalize(mix(vec3(0.,1.,0.),WN,.45)); vec3 R = reflect(V,WN); R.y = abs(R.y)+.004;
          float F = .02+.98*pow(1.-max(dot(-V,WN),0.),5.), t = 6., hitT = 0., prev = 0.; float jit = fract(sin(dot(gl_FragCoord.xy,vec2(12.99,78.23)))*43758.5); t *= 1.+jit*.4;
          for (int i=0;i<26;i++) { vec3 q = vW+R*t; if (q.y > 420. || max(abs(q.x),abs(q.z)) > ${HALF.toFixed(1)}) break; if (HT(q.xz) > q.y) { hitT = t; break; } prev = t; t *= 1.24; }
          if (hitT > 0.) {
            for (int i=0;i<4;i++) { float md = .5*(prev+hitT); vec3 q = vW+R*md; if (HT(q.xz) > q.y) hitT = md; else prev = md; }
            vec3 q = vW+R*hitT; vec3 n = normalize(vec3(HT(q.xz-vec2(5.,0.))-HT(q.xz+vec2(5.,0.)), 10., HT(q.xz-vec2(0.,5.))-HT(q.xz+vec2(0.,5.))));
            vec3 al = mix(vec3(.17,.16,.15), vec3(.075,.08,.032), smoothstep(.72,.84,n.y)); ${river ? 'al = mix(vec3(.045,.062,.028), vec3(.20,.19,.165), smoothstep(6.,2.,q.y-vW.y));' : 'al = mix(al, vec3(.74,.78,.85), smoothstep(160.,235.,q.y)*smoothstep(.55,.72,n.y));'}
            vec3 L = al*(aSunCol*.318*max(dot(n,aSunDir),0.)*sunAt(q) + aFog*.55); L = airlight(L, (viewMatrix*vec4(q-cameraPosition,0.)).xyz);
            outgoingLight = mix(outgoingLight, L, F*.92*smoothstep(-.05,.6,dep));
          }
          outgoingLight = min(outgoingLight, vec3(5.));
        }\n#include <opaque_fragment>`)
        .replace('#include <normal_fragment_maps>', `
          vec2 sp = ${river ? 'mix(slope(dA), slope(dB), mixAB)*(.75+.9*cur.b)' : 'slope(vW.xz)'}*mix(1.,.3,smoothstep(40.,500.,length(vViewPosition)));
          normal = normalize((viewMatrix*vec4(normalize(vec3(-sp.x,1.,-sp.y)),0.)).xyz);`);
    };
    const cut = lv ? 350 : 8, wg = new THREE.PlaneGeometry(SIZE, SIZE, cut, cut); wg.rotateX(-Math.PI / 2);
    if (lv) {
      // The surface follows every channel down its slope; squares with no water near them are left out
      const a = wg.attributes.position, I = wg.index.array, keep = []; for (let i = 0; i < a.count; i++) a.setY(i, terrain.waterAt(a.getX(i), a.getZ(i))); const wet = (i) => { const x = a.getX(i), z = a.getZ(i); return terrain.depth(x, z) > -0.6 || terrain.depth(x + 7, z) > 0 || terrain.depth(x - 7, z) > 0 || terrain.depth(x, z + 7) > 0 || terrain.depth(x, z - 7) > 0; };
      for (let i = 0; i < I.length; i += 3) if (wet(I[i]) || wet(I[i + 1]) || wet(I[i + 2])) keep.push(I[i], I[i + 1], I[i + 2]); wg.setIndex(keep); wg.computeVertexNormals();
    }
    this.water = new THREE.Mesh(wg, wm); this.water.position.y = WATER; this.water.receiveShadow = true;
    this.group.add(this.water);
  }

  update(cam, detail) {
    for (const m of this.chunks) {
      const d = Math.hypot(m.userData.c.x - cam.x, m.userData.c.z - cam.z), l = d < 330 * this.k * detail ? 0 : d < 760 * this.k * detail ? 1 : 2;
      if (l !== m.userData.l) { m.userData.l = l; m.geometry.setIndex(this.index[l]); }
    }
  }
}

/** Scanned grass clumps that wrap around the camera. Height, colour and density come from the ground textures. */
export class Grass {
  constructor(ground, noise, scans, count, radius) {
    const pos = [], uv = [], ix = [];
    for (let b = 0; b < 3; b++) {
      const a = b * 1.047 + 0.2, cx = Math.cos(a) * 0.5, cz = Math.sin(a) * 0.5, lx = -Math.sin(a) * 0.16 * (b % 2 ? 1 : -1), lz = Math.cos(a) * 0.16 * (b % 2 ? 1 : -1), o = pos.length / 3;
      pos.push(-cx, 0, -cz, cx, 0, cz, -cx + lx, 1, -cz + lz, cx + lx, 1, cz + lz); uv.push(0, 0, 1, 0, 0, 1, 1, 1); ix.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(Array.from({ length: pos.length }, (_, i) => (i % 3 === 1 ? 1 : 0)), 3)); g.setIndex(ix);
    const o = new Float32Array(count * 4); for (let i = 0; i < o.length; i++) o[i] = Math.random() * (i % 4 === 3 ? 6.283 : 1);
    g.setAttribute('off', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = count;
    const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, map: scans.tuft, alphaTest: 0.36 });
    this.u = { cam: { value: new THREE.Vector3() }, R: { value: radius } };
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { nz: { value: noise }, mk: { value: ground.mask }, ht: { value: ground.heightTex }, ph: { value: ground.photo || null }, uT: TIME, uCam: this.u.cam, uR: this.u.R });
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 off; uniform sampler2D nz, mk, ht${ground.photo ? ', ph' : ''}; uniform float uT, uR; uniform vec3 uCam; varying vec3 vG; ${MEADOW}`)
        .replace('#include <uv_vertex>', 'vMapUv = vec2((uv.x*.96+.02+floor(off.z*3.999))*.25, uv.y);')
        .replace('#include <begin_vertex>', `
          vec2 q = off.xy*2.*uR; q = uCam.xz + mod(q-uCam.xz, 2.*uR) - uR; float bend = uv.y;
          vec4 mm = texture2D(mk, q/${SIZE.toFixed(1)}+.5); float hy = texture2D(ht, (q+${(HALF + STEP / 2).toFixed(1)})/${(SIZE + STEP).toFixed(1)}).r;
          float D = distance(q, uCam.xz), keep = step(off.z*.94+.05, mm.g)*(1.-smoothstep(.12,.3,mm.b))*${ground.town ? '1.' : 'step(mm.r,.4)'}*(1.-smoothstep(uR*.55, uR*.98, D+(off.z-.35)*uR*.55)), pt = texture2D(nz, q*.03).g;
          float tall = (.24+.46*fract(off.z*17.)*pt*1.5)*keep*mix(.55,1.,mm.a), wide = (.5+.45*pt)*step(.01,tall)*(1.+D*.012);
          float cs = cos(off.w), sn = sin(off.w); vec3 v = position; v.xz = mat2(cs,sn,-sn,cs)*v.xz*wide;
          float gust = texture2D(nz, q*.012 - uT*vec2(.05,.03)).r; v.xz += vec2(.9,.5)*bend*tall*((gust-.42)*1.1 + .06*sin(uT*4.+off.w*3.));
          vec3 transformed = vec3(q.x+v.x, hy+v.y*tall*1.25-.015, q.y+v.z);
          vG = meadow(q, nz, ${ground.town ? '0., 70.' : 'mm.r, hy'})*vec3(.82,1.1,1.)*mix(.95,1.7,bend)*mix(.5,1.,mm.a)*(.82+.36*fract(off.z*41.));
          ${ground.photo ? `{ vec3 st = texture2D(ph, q/${SIZE.toFixed(1)}+.5).rgb; st *= st*.62; st = max(mix(vec3(dot(st,vec3(.3,.6,.1))), st, 1.7), 0.); vG = mix(vG, st*vec3(1.,1.18,.8)*mix(.6,1.,bend), .8); }` : ''}`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <map_fragment>', `vec4 tx = texture2D(map, vMapUv); vec3 gc = turned(vG, .25); gc = mix(gc, dot(gc,vec3(.3,.59,.11))*vec3(1.36,1.03,.60), aTone.x*.7); diffuseColor = vec4(gc*mix(1., ${ground.photo ? '1.5' : '.8'}*mix(.55,1.,smoothstep(0.,.55,vMapUv.y)), aTone.x)*mix(vec3(1.),min(vec3(dot(tx.rgb,vec3(1.54))),2.2),.8), tx.a);`)
        .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal; float faceDirection = 1.;')
        // Light through the blades when looking toward the sun
        .replace('#include <opaque_fragment>', '{ vec3 wp = worldAt(); float k = pow(max(dot(normalize(wp-cameraPosition),aSunDir),0.),4.); outgoingLight += diffuseColor.rgb*(aSunCol*k*.18*sunAt(wp)+aFog*.55); }\n#include <opaque_fragment>');
    };
    this.mesh = new THREE.Mesh(g, m); this.mesh.frustumCulled = false; this.mesh.receiveShadow = true;
  }
  update(cam, above) { this.u.cam.value.copy(cam); this.mesh.visible = above < this.u.R.value * 0.9; }
}
