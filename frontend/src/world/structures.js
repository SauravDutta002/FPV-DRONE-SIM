import * as THREE from 'three';
import { BUMP } from '../render/glsl.js';
import { SCAN } from '../render/scans.js';
import { LIT } from '../render/atmosphere.js';
import { gateSolids } from './layout.js';

/** A list of numbers in a typed buffer that doubles as it fills. Towns have millions: plain arrays would need several times the memory. */
class Grow {
  constructor(T, scale = 1) { this.a = new T(192); this.length = 0; this.k = scale; }
  push(...v) { const n = this.length + v.length; if (n > this.a.length) { const b = new this.a.constructor(Math.max(n, this.a.length * 2)); b.set(this.a.subarray(0, this.length)); this.a = b; } for (let i = 0; i < v.length; i++) this.a[this.length + i] = v[i] * this.k; this.length = n; }
  last(...v) { this.length -= v.length; this.push(...v); }
  trim() { return this.a.slice(0, this.length); }
}

/** Collects primitives into one buffer per material and map region. UVs are in metres. */
export class Batch {
  constructor() { this.P = new Grow(Float32Array); this.N = new Grow(Int8Array, 127); this.U = new Grow(Float32Array); this.C = new Grow(Uint16Array, 65535); this.I = new Grow(Uint32Array); }
  quad(a, b, c, d, n, w, h, col) {
    const o = this.P.length / 3; this.P.push(...a, ...b, ...c, ...d); this.U.push(0, 0, w, 0, w, h, 0, h);
    for (let i = 0; i < 4; i++) { this.N.push(...n); this.C.push(...col); }
    this.I.push(o, o + 1, o + 2, o, o + 2, o + 3);
  }
  box(m, w, h, d, col) {
    const x = w / 2, y = h / 2, z = d / 2, T = (a, b, c) => new THREE.Vector3(a, b, c).applyMatrix4(m).toArray(), D = (a, b, c) => new THREE.Vector3(a, b, c).transformDirection(m).toArray();
    this.quad(T(-x, -y, z), T(x, -y, z), T(x, y, z), T(-x, y, z), D(0, 0, 1), w, h, col); this.quad(T(x, -y, -z), T(-x, -y, -z), T(-x, y, -z), T(x, y, -z), D(0, 0, -1), w, h, col);
    this.quad(T(x, -y, z), T(x, -y, -z), T(x, y, -z), T(x, y, z), D(1, 0, 0), d, h, col); this.quad(T(-x, -y, -z), T(-x, -y, z), T(-x, y, z), T(-x, y, -z), D(-1, 0, 0), d, h, col);
    this.quad(T(-x, y, z), T(x, y, z), T(x, y, -z), T(-x, y, -z), D(0, 1, 0), w, d, col); this.quad(T(-x, -y, -z), T(x, -y, -z), T(x, -y, z), T(-x, -y, z), D(0, -1, 0), w, d, col);
  }
  tube(a, b, r0, r1, col, seg, cap) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), ax = B.clone().sub(A), L = ax.length(); ax.normalize();
    const u = Math.abs(ax.y) > 0.99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(ax).normalize(), v = ax.clone().cross(u), o = this.P.length / 3;
    for (let i = 0; i <= seg; i++) {
      const t = i / seg * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
      for (const [Q, r, y] of [[A, r0, 0], [B, r1, L]]) { this.P.push(Q.x + n.x * r, Q.y + n.y * r, Q.z + n.z * r); this.N.push(n.x, n.y, n.z); this.U.push(i / seg * Math.PI * 2 * r0, y); this.C.push(...col); }
      if (i < seg) { const k = o + i * 2; this.I.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
    if (cap) {
      const c = this.P.length / 3; this.P.push(...b); this.N.push(ax.x, ax.y, ax.z); this.U.push(0, 0); this.C.push(...col);
      for (let i = 0; i <= seg; i++) { const t = i / seg * Math.PI * 2, n = u.clone().multiplyScalar(Math.cos(t) * r1).addScaledVector(v, Math.sin(t) * r1); this.P.push(B.x + n.x, B.y + n.y, B.z + n.z); this.N.push(ax.x, ax.y, ax.z); this.U.push(n.x, n.z); this.C.push(...col); if (i < seg) this.I.push(c, c + i + 1, c + i + 2); }
    }
  }
  tri(a, b, c, col) {
    const n = new THREE.Vector3(...b).sub(new THREE.Vector3(...a)).cross(new THREE.Vector3(...c).sub(new THREE.Vector3(...a))).normalize().toArray(), o = this.P.length / 3;
    this.P.push(...a, ...b, ...c); this.U.push(0, 0, 1, 0, 0.5, 1); for (let i = 0; i < 3; i++) { this.N.push(...n); this.C.push(...col); } this.I.push(o, o + 1, o + 2);
  }
  build() {
    const g = new THREE.BufferGeometry(), B = THREE.BufferAttribute;
    g.setAttribute('position', new B(this.P.trim(), 3)); g.setAttribute('normal', new B(this.N.trim(), 3, true));
    g.setAttribute('uv', new B(this.U.trim(), 2)); g.setAttribute('color', new B(this.C.trim(), 3, true)); g.setIndex(new B(this.I.trim(), 1)); this.P = this.N = this.U = this.C = this.I = null;
    return g;
  }
}

/** Weathered surface: grime, streaks and relief computed from metres, so nothing tiles or stretches. */
function surface(noise, scans, o, body) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { nz: { value: noise }, dA: { value: scans.diff }, nA: { value: scans.nor }, uLit: LIT });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec2 vM; varying vec3 vWN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vM = uv; vWN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec2 vM; varying vec3 vWN; uniform sampler2D nz; uniform float uLit; float gH, gR; vec3 gE; ${BUMP} ${SCAN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = abs(vWN.y) > .6 ? vW.xz : vec2(vW.x+vW.z, vW.y); float up = max(vWN.y,0.); gH = 0.; gR = 0.; gE = vec3(0.);
        vec4 a = texture2D(nz, wp*.045), b = texture2D(nz, wp*.31), st = texture2D(nz, vec2(wp.x*.55, wp.y*.02)); float aa = 1.-smoothstep(.25,1.1,fwidth(vM.x)*8.);
        vec3 c = diffuseColor.rgb; vec4 gq = grad(wp); ${body} diffuseColor.rgb = c;`)
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += gE;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness+gR, .08, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = bumpN(-vViewPosition, normal, gH);');
  };
  m.customProgramCacheKey = () => body;
  return m;
}

/** Shopfronts (upper half) and painted signs (lower half) for the bazaars. The names are made up. */
function shopAtlas() {
  const c = document.createElement('canvas'); c.width = c.height = 1024; const g = c.getContext('2d'); let sd = 11; const R = () => (sd = (sd * 16807) % 2147483647) / 2147483647, H = (h, s, l) => `hsl(${h} ${s}% ${l}%)`;
  for (let i = 0; i < 8; i++) {
    const X = (i % 4) * 256, Y = Math.floor(i / 4) * 256, k = i % 4; g.save(); g.translate(X, Y); g.beginPath(); g.rect(0, 0, 256, 256); g.clip(); g.fillStyle = '#17120e'; g.fillRect(0, 0, 256, 256);
    const lg = g.createLinearGradient(0, 0, 0, 256); lg.addColorStop(0, 'rgba(255,196,120,.55)'); lg.addColorStop(1, 'rgba(60,40,25,.25)'); g.fillStyle = lg; g.fillRect(14, 10, 228, 246);
    if (i === 6) { g.fillStyle = '#5b6f7a'; g.fillRect(14, 10, 228, 246); for (let y = 12; y < 256; y += 9) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(14, y, 228, 3); } } else {
      for (let y = 34; y < 200; y += 40) { g.fillStyle = '#4b3524'; g.fillRect(16, y + 30, 224, 5); for (let x = 18; x < 236;) { const w = 7 + R() * 17, h = 12 + R() * 17; g.fillStyle = k === 0 ? H(R() * 360, 62, 48) : k === 1 ? H(20 + R() * 25, 60, 30 + R() * 30) : k === 2 ? H([0, 45, 210, 330][Math.floor(R() * 4)], 48, 38 + R() * 25) : H(70 + R() * 60 - R() * 70, 55, 42); if (k === 3) { g.beginPath(); g.arc(x + w / 2, y + 26, 5 + w / 5, 0, 7); g.fill(); } else g.fillRect(x, y + 30 - h, w, h); g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(x + 1, y + 31 - h, 2, h - 2); x += w + 2; } }
      if (k === 2) for (let x = 24; x < 230; x += 26) { g.fillStyle = H(R() * 360, 50, 40); g.fillRect(x, 30, 20, 92); }
      g.fillStyle = '#6b4a30'; g.fillRect(14, 196, 170, 60); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(184, 150, 56, 106);
    }
    g.fillStyle = ['#e8e0cc', '#2f5d46', '#7a2f22', '#33597a'][k]; g.fillRect(0, 0, 14, 256); g.fillRect(242, 0, 14, 256); g.fillRect(0, 0, 256, 10); g.restore();
  }
  const N = ['HILL VIEW HOTEL', 'TEA & MAGGI POINT', 'PAHARI SHAWLS', 'NEW BAKERY', 'RIDGE BOOKS', 'MOMO CORNER', 'WOOLLEN HOUSE', 'SWEETS & NAMKEEN', 'CHEMIST', 'CEDAR CAFE', 'GENERAL STORE', 'FRUIT JUICES', 'WOODEN HANDICRAFTS', 'PHOTO STUDIO', 'GUEST HOUSE', 'DHABA'], col = [['#b3261e', '#fff3d6'], ['#0d5c3f', '#ffe9a8'], ['#f1c232', '#7a1712'], ['#16427a', '#ffffff'], ['#f3ead6', '#8a2a1c'], ['#7a1f4b', '#ffe3ef']];
  N.forEach((n, i) => { const X = (i % 2) * 512, Y = 512 + Math.floor(i / 2) * 64, [a, b] = col[(i * 5) % 6]; g.fillStyle = a; g.fillRect(X, Y, 512, 64); g.strokeStyle = b; g.lineWidth = 3; g.strokeRect(X + 6, Y + 6, 500, 52); g.fillStyle = b; g.textAlign = 'center'; g.textBaseline = 'middle'; let f = 40; do g.font = `800 ${f--}px "Archivo Variable", sans-serif`; while (g.measureText(n).width > 470); g.fillText(n, X + 256, Y + 34); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export function buildMaterials(noise, scans) {
  const S = (o, b) => surface(noise, scans, o, b);
  // Rust pattern from a scan: where the photographed paint has failed
  const RUST = 'vec3 rs = scan(9,wp*.36,gq*.36); float rm = smoothstep(.55,1.5,rs.r-rs.b); vec3 rc2 = rs*vec3(.125,.075,.05);';
  return {
    concrete: S({ roughness: 0.9 }, `vec3 t8 = scan(8,wp*.21,gq*.21), t3 = scan(3,wp*.11,gq*.11); c *= t8*mix(vec3(1.),t3,.45)*(.62+.4*a.r); float str = smoothstep(.5,.78,st.r)*(1.-up); c *= 1.-.5*str; c = mix(c, vec3(.17,.19,.10), .55*smoothstep(.55,.72,a.g)*up);
      float jl = smoothstep(.03,.0,abs(fract(vW.y/1.4)-.5)*1.4)*(1.-up)*aa; c *= 1.-.22*jl; c *= 1.-.35*smoothstep(.93,.99,b.b); gH = t8.g*.005*aa+t3.g*.012-jl*.006;`),
    metal: S({ roughness: 0.5, metalness: 0.45, side: THREE.DoubleSide }, `${RUST} float w = sin(vM.x*41.); gH = w*.011*aa; float rust = clamp(rm*.8*smoothstep(.36,.60,a.r)+smoothstep(.56,.74,a.r*.6+st.r*.45)*.8,0.,1.); c = mix(c*(.82+.3*b.g), rc2, rust*.9); c *= mix(1.,.86+.14*w,aa); gR = rust*.4;`),
    container: S({ roughness: 0.55, metalness: 0.2 }, `float w = smoothstep(-.35,.35,sin(vM.x*22.)); float rim = step(.12,vM.y)*(1.-step(2.47,vM.y))*(1.-up); w *= rim; gH = w*.034*aa; ${RUST} float rust = clamp(rm*smoothstep(.40,.62,a.g*.5+st.r*.5)+smoothstep(.60,.76,a.g*.5+st.r*.55)*.7,0.,1.); c = mix(c*(.78+.35*b.g)*(.7+.3*st.r), rc2, rust*.9); c *= mix(1.,.78+.22*w,aa*rim); gR = rust*.35;`),
    steel: S({ roughness: 0.55, metalness: 0.25 }, `${RUST} float rust = rm*smoothstep(.42,.64,a.r*.5+st.r*.5); c = mix(c*(.86+.24*b.g), rc2, rust*.85); gR = rust*.35;`),
    paint: S({ roughness: 0.4 }, 'c *= .88+.2*a.r-.12*smoothstep(.55,.8,st.r);'),
    rubber: S({ roughness: 0.88 }, 'c *= .75+.5*b.g; gH = b.a*.002;'),
    wood: S({ roughness: 0.82 }, 'float pl = fract(vM.y/.19); float gp = smoothstep(.06,.0,pl)*aa; float gr = texture2D(nz, vec2(vM.x*.12, vM.y*2.4)).g; c *= (.62+.75*gr)*(1.-.6*gp); gH = gr*.006-gp*.014;'),
    stone: S({ roughness: 0.92 }, 'vec3 sn = scan(13,wp*.33,gq*.33); c *= sn*(.8+.3*a.r); c = mix(c, vec3(.05,.065,.025)*sn, .45*smoothstep(.56,.76,a.g)); gH = sn.g*.03;'),
    brick: S({ roughness: 0.9 }, 'float ro = floor(vM.y/.24); vec2 bk = vec2(fract(vM.x/.5+.5*mod(ro,2.)), fract(vM.y/.24)); float mo = max(step(.94,bk.x),step(.86,bk.y))*aa; c = mix(c*(.62+.7*b.g), vec3(.33,.31,.28), mo*.6); float sb = smoothstep(45.,62.,vW.y); c = mix(c, vec3(.05), sb*.6); c *= 1.-.4*smoothstep(.55,.8,st.r); gH = -mo*.01;'),
    asphalt: S({ roughness: 0.93 }, 'c *= .3+.25*b.g+.15*a.r; float ln = up*step(abs(vW.x-380.),.08)*step(.45,fract(vW.z/6.)); c = mix(c, vec3(.75,.7,.55), ln*.8); gH = b.a*.004;'),
    fabric: S({ roughness: 0.85, side: THREE.DoubleSide }, 'c *= .93+.1*a.r;'),
    mat: S({ roughness: 0.8 }, 'vec2 e = min(vM, 1.5-vM); float bd = up*step(.05,min(e.x,e.y))*step(min(e.x,e.y),.085); vec2 rc = vM-.75; float rr = length(rc), ring = up*step(.40,rr)*step(rr,.43); float rib = smoothstep(-.3,.3,sin(vM.x*210.))*aa; c *= .95+.16*rib+.4*b.g; c = mix(c, vec3(.80,.19,.04), max(bd,ring)); c *= .8+.3*a.g; gH = rib*.0005*up;'),
    plaster: S({ roughness: 0.88 }, 'c *= mix(vec3(1.), scan(11,wp*.31,gq*.31), .8)*(.84+.24*a.r)*(1.-.14*smoothstep(.5,.8,st.r)*(1.-up)); c = mix(c, vec3(.10,.10,.07), .4*smoothstep(.60,.8,b.r)*up);'),
    tin: S({ roughness: 0.52, metalness: 0.12, side: THREE.DoubleSide }, `vec4 gm = grad(vM); vec3 ti = scan(12,vM*.36,gm*.36); float ta = 1.-smoothstep(.012,.045,fwidth(vM.x)+fwidth(vM.y)*.3), w = sin(vM.x*41.), sheet = fract(sin(floor(vM.x/.9)*12.9+floor(vM.y/2.4)*78.2)*437.5), fade = smoothstep(.35,.75,a.r);
      c *= ti*(.88+.16*sheet); c = mix(c, vec3(dot(c,vec3(.33)))*1.2, .16+.26*fade); c = mix(c, scan(9,vM*.3,gm*.3)*vec3(.13,.07,.042), clamp(.75*smoothstep(.60,.80,b.g*.45+a.g*.55)+.35*step(.93,sheet)+.4*smoothstep(.62,.8,st.r),0.,.85)); c *= mix(.95,.90+.10*w,ta); c *= 1.-.35*smoothstep(.05,.0,abs(fract(vM.y/2.4)-.5)*.0+min(fract(vM.y/2.4),.05)); gH = w*.006*ta;`),
    slate: S({ roughness: 0.75, side: THREE.DoubleSide }, 'vec4 gm = grad(vM); vec3 sl = scan(14,vM*.2,gm*.2); c *= sl*(.8+.35*a.r); c = mix(c, vec3(.09,.10,.05)*sl, .4*smoothstep(.55,.75,a.g)); gH = sl.g*.012;'),
    // House wall. u in metres plus 64 x a per-wall seed; v = 0 at a floor line. Windows are set back into the wall, with a room behind the glass.
    house: S({ roughness: 0.9 }, `float id = floor(vM.x/64.), u = vM.x-id*64., bay = floor(u/2.7), fl = floor(vM.y/3.); vec2 q = vec2(fract(u/2.7)*2.7, fract(vM.y/3.)*3.); float hs = fract(sin(id*12.9898+bay*78.233+fl*37.719)*43758.5453), hw = fract(sin(id*91.7)*4375.85), hv = fract(hw*57.3), px = fwidth(vM.y)+fwidth(u), fa = 1.-smoothstep(.10,.5,px), e = clamp(px*.7,.012,.5);
      #define BX(p,l,r,m) (smoothstep(l-m,l+m,p)*(1.-smoothstep(r-m,r+m,p)))
      vec2 wq = vec2(u+id*3.7, vM.y); vec4 g3 = grad(vec2(vM.x,vM.y))*.24; vec3 pl = scan(11,wq*.24,g3), wn = scan(10,wq*.24+hv,g3); float peel = smoothstep(.52,.74,a.r*.5+st.r*.22+hv*hv*.5);
      vec3 pc = c*mix(vec3(1.),pl,.85); c = mix(pc, mix(wn*vec3(.26,.24,.21), pc*wn, .6), peel*.8); if (hv > .84) { vec3 sn = scan(13,wq*.3,g3*1.25); c = sn*vec3(.27,.25,.22); gH = sn.g*.02*fa; }
      c *= 1.-.30*smoothstep(.45,.8,st.r)*(1.-hv*.5); c *= mix(vec3(1.), vec3(.60,.61,.52), .75*smoothstep(1.6,-.6,vM.y+a.g*1.5-.7)); c = mix(c, vec3(.60,.57,.50), BX(q.y,-.1,.16,e)*.55*fa); c *= 1.-.30*BX(q.y,2.86,3.1,e)*fa;
      float big = step(.72,hw), wl = mix(.74,.52,hw), wr = 2.7-wl, wb = step(.88,hs) > .5 ? .10 : .95, wt = 2.32, blank = step(hs,.15);
      if (blank < .5 && px > .45) {      // far away: just the shapes and the lamplight
        float o2 = BX(q.x,wl,wr,e)*BX(q.y,wb,wt,e); c = mix(c, vec3(.045,.052,.058), o2*.92); gR = -.4*o2; gE = o2*(aFog*.05 + step(fract(hs*7.13), .42)*uLit*mix(vec3(1.,.42,.13), vec3(1.,.64,.30), fract(hs*31.))*(.45+.7*fract(hs*53.)));
      } else if (blank < .5) {
        vec3 T = normalize(cross(vec3(0.,1.,0.), vWN)), V = normalize(vW-cameraPosition); vec3 L = vec3(dot(V,T), V.y, max(-dot(V,vWN),.06)); vec2 s = L.xy/L.z*.15*fa, g = q+s;     // where the view meets the glass, 15 cm in
        float open = BX(q.x,wl,wr,e)*BX(q.y,wb,wt,e), seen = BX(g.x,wl,wr,e)*BX(g.y,wb,wt,e); vec3 fc = hw < .35 ? vec3(.62,.60,.55) : hw < .58 ? vec3(.06,.16,.10) : hw < .8 ? vec3(.19,.095,.05) : vec3(.09,.19,.30);
        float sur = BX(q.x,wl-.13,wr+.13,e)*BX(q.y,wb-.12,wt+.14,e); c = mix(c, mix(vec3(.66,.63,.56), fc, step(.5,fract(hw*9.))), sur*.85*(1.-open)); c = mix(c, vec3(.50,.48,.44), BX(q.x,wl-.2,wr+.2,e)*BX(q.y,wb-.2,wb-.06,e)*fa);
        float mid = big > .5 ? .9 : 1.35, fw = max(1.-BX(g.x,wl+.07,wr-.07,e), 1.-BX(g.y,wb+.07,wt-.07,e)); fw = max(fw, max(BX(g.x,1.32,1.38,e), BX(g.y,1.86,1.91,e))*fa); if (big > .5) fw = max(fw, max(BX(g.x,wl+(wr-wl)*.32,wl+(wr-wl)*.32+.05,e), BX(g.x,wl+(wr-wl)*.66,wl+(wr-wl)*.66+.05,e))*fa);
        // The room: walls, ceiling and floor of a box 2.6 m deep, curtains at the sides
        vec2 far = vec2(L.x > 0. ? 2.7-g.x : g.x, L.y > 0. ? 2.8-g.y : g.y-.05)/max(abs(L.xy),vec2(.001)); float tb = 2.6/L.z, tt = min(tb,min(far.x,far.y)); vec3 rc = mix(vec3(.52,.44,.33), vec3(.40,.50,.50), fract(hs*23.)); rc *= tt == tb ? .8 : tt == far.y ? (L.y > 0. ? 1. : .35) : .6; rc *= exp(-tt*.22);
        float dr = .16+.30*fract(hs*41.), cu = max(1.-smoothstep(wl+dr,wl+dr+.05,g.x), smoothstep(wr-dr-.05,wr-dr,g.x)); if (fract(hs*17.) > .72) cu = 1.; vec3 cc = (fract(hs*67.) < .5 ? vec3(.62,.54,.42) : fract(hs*67.) < .75 ? vec3(.45,.16,.11) : vec3(.22,.33,.36))*(.75+.25*sin(g.x*46.)*fa); rc = mix(rc, cc*.8, cu);
        float on = step(fract(hs*7.13), .42)*uLit; vec3 sky = mix(aFog, aFog*vec3(.45,.6,.95), clamp(-L.y*2.+.3,0.,1.)), warm = mix(vec3(1.,.42,.13), vec3(1.,.64,.30), fract(hs*31.)); float fr = .06+.94*pow(1.-L.z,4.);
        vec3 gE2 = rc*aFog*.30*(1.-uLit*.7)+sky*fr*.55+on*warm*rc*(1.6+2.2*fract(hs*53.)); float glass = open*seen*(1.-fw);
        c = mix(c, fc*(.45+.55*seen), open*mix(1.,fw,seen)); c *= 1.-open*(1.-seen)*.45; c *= 1.-.45*open*(1.-glass)*BX(q.y,wt-.22,wt+.02,.08)*fa; c = mix(c, vec3(.012), glass); gR = -.78*glass; gE = gE2*glass; gH *= 1.-open;
      }`),
    shop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, map: shopAtlas() }),
    glass: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.1, emissive: 0xffa040, emissiveIntensity: 0.9 }),
  };
}

export class Structures {
  constructor(list, mats) {
    this.group = new THREE.Group(); this.rotors = []; this.lamps = [];
    const B = new Map(), c = new THREE.Color(), m = new THREE.Matrix4(), e = new THREE.Euler();
    const at = (mat, x, z) => { const k = `${mat}|${Math.round(x / 380)}|${Math.round(z / 380)}`; if (!B.has(k)) B.set(k, new Batch()); return B.get(k); };
    for (const s of list) {
      if (s.hidden) continue;
      const col = c.setHex(s.color ?? 0xffffff).toArray();
      if (s.k === 'box') at(s.m, s.x, s.z).box(m.makeRotationY(s.yaw || 0).setPosition(s.x, s.y, s.z), s.w, s.h, s.d, col);
      else if (s.k === 'slope') at(s.m, s.x, s.z).box(m.makeRotationFromEuler(e.set(s.pitch, 0, 0)).setPosition(s.x, s.y, s.z), s.w, s.h, s.d, col);
      else if (s.k === 'cyl') at(s.m, s.x, s.z).tube([s.x, s.y0, s.z], [s.x, s.y1, s.z], s.r, s.rTop, col, s.r > 1.5 ? 36 : s.r > 0.3 ? 14 : 8, true);
      else if (s.k === 'cap') at(s.m, s.a[0], s.a[2]).tube(s.a, s.b, s.r, s.r, col, s.r > 0.15 ? 8 : 5, false);
      else if (s.k === 'pipe') {
        const g = at('concrete', s.x, s.z), n = Math.sin(s.yaw), k = Math.cos(s.yaw), P = (l) => [s.x + l * n, s.y, s.z + l * k], a = P(-s.len / 2), b = P(s.len / 2);
        g.tube(a, b, s.r + 0.1, s.r + 0.1, col, 32, false); const o = g.I.length; g.tube(a, b, s.r - 0.08, s.r - 0.08, col.map((v) => v * 0.7), 32, false);
        for (let i = o; i < g.I.length; i += 3) [g.I.a[i], g.I.a[i + 1]] = [g.I.a[i + 1], g.I.a[i]];
        for (let i = g.N.length - 66 * 3; i < g.N.length; i++) g.N.a[i] *= -1;
      } else if (s.k === 'roof') {
        const g = at(s.m, s.x, s.z), k = Math.cos(s.yaw), n = Math.sin(s.yaw), P = (x, y, z) => [s.x + x * k + z * n, s.y + y, s.z - x * n + z * k], w = s.w / 2, d = s.d / 2, t = s.h;
        if (s.gable) { g.quad(P(-w, 0, d), P(w, 0, d), P(w, t, 0), P(-w, t, 0), P(0, d / Math.hypot(d, t), t / Math.hypot(d, t)).map((v, i) => v - [s.x, s.y, s.z][i]), s.w, Math.hypot(d, t), col); g.quad(P(w, 0, -d), P(-w, 0, -d), P(-w, t, 0), P(w, t, 0), P(0, d / Math.hypot(d, t), -t / Math.hypot(d, t)).map((v, i) => v - [s.x, s.y, s.z][i]), s.w, 4.5, col); const wd = c.setHex(s.end ?? 0x5d4029).toArray(), gw = at(s.end ? 'plaster' : 'fabric', s.x, s.z); gw.tri(P(w * 0.84, 0, d * 0.9), P(w * 0.84, 0, -d * 0.9), P(w * 0.84, t * 0.94, 0), wd); gw.tri(P(-w * 0.84, 0, -d * 0.9), P(-w * 0.84, 0, d * 0.9), P(-w * 0.84, t * 0.94, 0), wd); }
        else {
          const top = P(0, t, 0), q = [P(-w, 0, d), P(w, 0, d), P(w, 0, -d), P(-w, 0, -d)];
          for (let i = 0; i < 4; i++) { const a = q[i], b = q[(i + 1) % 4]; g.tri(a, b, top, col); const lo = (p) => [p[0], p[1] - 0.28, p[2]], nn = [(a[0] + b[0]) / 2 - s.x, 0, (a[2] + b[2]) / 2 - s.z], l = Math.hypot(...nn); g.quad(lo(a), lo(b), b, a, nn.map((v) => v / l), 4, 0.28, col); }
        }
      } else if (s.k === 'turbine') this.turbine(s, mats.paint);
      else if (s.k === 'lamp') this.lamps.push(s);
    }
    for (const [k, b] of B) { const mesh = new THREE.Mesh(b.build(), mats[k.split('|')[0]]); mesh.castShadow = mesh.receiveShadow = true; mesh.matrixAutoUpdate = false; this.group.add(mesh); }
    // Floodlight heads
    this.lampMat = new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false });
    const lg = new THREE.CircleGeometry(0.34, 16);
    this.spots = [];
    for (const l of this.lamps) {
      const g = new THREE.Group(); g.position.set(l.x, l.y, l.z); g.rotation.y = l.yaw + Math.PI;
      for (let i = 0; i < 4; i++) for (let j = 0; j < 2; j++) { const d = new THREE.Mesh(lg, this.lampMat); d.position.set(-1.6 + i * 1.07, -0.45 + j * 0.9, 0.17); g.add(d); }
      this.group.add(g);
      const s = new THREE.SpotLight(0xe6efff, 0, 230, 0.75, 0.7, 1.4); s.position.set(l.x, l.y, l.z); s.target.position.set(l.x * 0.15, 8, l.z * 0.15); this.spots.push(s); this.group.add(s, s.target);
    }
    this.mats = mats;
  }
  dispose() { for (const m of Object.values(this.mats)) { m.map?.dispose(); m.dispose(); } }

  turbine(s, mat) {
    const g = new Batch(), col = [0.88, 0.88, 0.86];
    g.box(new THREE.Matrix4().setPosition(0, 0, 0.6), 2.2, 2.4, 6.5, col);
    const nac = new THREE.Mesh(g.build(), mat), rot = new THREE.Group(), b = new Batch(); b.tube([0, 0, 0.2], [0, 0, -1.8], 1.25, 0.5, col, 16, true);
    for (let k = 0; k < 3; k++) {
      const a = k / 3 * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), P = (r, w, z) => [ca * r - sa * w, sa * r + ca * w, -1 + z], red = (r) => (r > s.len - 4 ? [0.75, 0.12, 0.06] : col);
      const pr = [[1, 0.5, 0.5], [5, 1.15, 0.9], [14, 0.75, 0.35], [s.len - 4, 0.45, 0.1], [s.len, 0.14, 0]];
      for (let i = 0; i < pr.length - 1; i++) { const [r0, w0, t0] = pr[i], [r1, w1, t1] = pr[i + 1]; for (const f of [1, -1]) { const q = [P(r0, -w0, t0 * 0.5), P(r1, -w1, t1 * 0.5), P(r1, w1, -t1 * 0.5), P(r0, w0, -t0 * 0.5)]; if (f < 0) q.reverse(); g.quad.call(b, ...q, [0, 0, f > 0 ? 1 : -1], 1, 1, red((r0 + r1) / 2)); } }
    }
    const blades = new THREE.Mesh(b.build(), mat); blades.castShadow = nac.castShadow = true; rot.add(blades);
    const T = new THREE.Group(); T.position.set(s.x, s.y, s.z); T.rotation.y = s.yaw; nac.add(rot); rot.position.z = -2.6; T.add(nac); this.group.add(T);
    rot.rotation.z = Math.random() * 6; this.rotors.push(rot);
  }

  setNight(on) { this.lampMat.color.setScalar(on ? 9 : 0.75); for (const s of this.spots) { s.intensity = on ? 900 : 0; s.visible = on; } this.mats.glass.emissiveIntensity = on ? 2.6 : 0.5; }
  update(dt) { for (const r of this.rotors) r.rotation.z += dt * 1.15; }
}

function label(text, sub, bg, fg) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 96; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 96); g.fillStyle = fg; g.textBaseline = 'middle';
  g.font = '800 62px "Archivo Variable", sans-serif'; g.fillText(text, 24, 52);
  g.font = '700 26px "Archivo Variable", sans-serif'; g.textAlign = 'right'; g.fillText(sub, 490, 52);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

const NEXT = new THREE.Color(1, 0.3, 0.06), IDLE = new THREE.Color(0.35, 0.6, 0.72);
export class Gates {
  constructor() { this.group = new THREE.Group(); this.items = []; }
  build(gates, noise) {
    this.group.traverse((o) => { o.geometry?.dispose(); for (const m of [o.material || []].flat()) { m.map?.dispose(); m.dispose(); } }); this.group.clear();
    this.items = gates.map((g) => {
      const G = new THREE.Group(); G.position.set(g.x, g.y, g.z); G.rotation.y = g.yaw;
      const led = new THREE.MeshBasicMaterial({ color: IDLE }), S = g.size;
      if (g.kind === 'ring') {
        const a = new THREE.Mesh(new THREE.TorusGeometry(S + 0.14, 0.12, 12, 72), new THREE.MeshStandardMaterial({ color: 0x23282a, roughness: 0.6 })); a.castShadow = true;
        const l = new THREE.Mesh(new THREE.TorusGeometry(S + 0.03, 0.035, 8, 96), led); l.scale.set(1, 1, 2.6); G.add(a, l);
        const h = Math.max(0, g.y - S - 0.14 - g.ground + 0.4); if (h > 0.4) { const p = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.08, h, 8), new THREE.MeshStandardMaterial({ color: 0x3a4143, roughness: 0.6 })); p.position.y = -S - 0.2 - h / 2; p.castShadow = true; G.add(p); }
      } else {
        const start = g.kind === 'start', body = new THREE.MeshStandardMaterial({ color: start ? 0xd9501e : g.i % 2 ? 0xece7da : 0x1e4a5a, roughness: 0.8 });
        const tex = label(start ? 'KESTREL' : `GATE ${g.i + 1}`, start ? 'START / FINISH' : 'KESTREL FPV', start ? '#d9501e' : '#f1ece0', start ? '#fff6ea' : '#17211f');
        gateSolids(g).forEach((s, k) => {
          const bx = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), k === 2 ? [body, body, body, body, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 }), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8 })] : body);
          bx.position.set((s.x - g.x) * Math.cos(g.yaw) - (s.z - g.z) * Math.sin(g.yaw), s.y - g.y, 0); bx.castShadow = bx.receiveShadow = true; G.add(bx);
        });
        const strip = (x, y, w, h) => { const l = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.22), led); l.position.set(x, y, 0); G.add(l); };
        const lo = g.kind === 'tower' ? -S : g.base - g.y, H = S - lo; strip(-S - 0.02, (S + lo) / 2, 0.05, H); strip(S + 0.02, (S + lo) / 2, 0.05, H); strip(0, S + 0.02, S * 2, 0.05); if (g.kind === 'tower') strip(0, -S - 0.02, S * 2, 0.05);
      }
      this.group.add(G); return { led, G };
    });
  }
  update(next, t, night) { this.items.forEach((it, i) => { const n = i === next; it.led.color.copy(n ? NEXT : IDLE).multiplyScalar(n ? 5 + 2.5 * Math.sin(t * 7) : night ? 2.2 : 0.7); }); }
}
