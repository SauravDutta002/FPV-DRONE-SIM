import * as THREE from 'three';
import { BUMP } from '../render/glsl.js';
import { SCAN } from '../render/scans.js';
import { gateSolids } from './layout.js';

/** Collects primitives into one buffer per material and map region. UVs are in metres. */
class Batch {
  constructor() { this.P = []; this.N = []; this.U = []; this.C = []; this.I = []; }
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
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.N, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.U, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(this.C, 3)); g.setIndex(this.I);
    return g;
  }
}

/** Weathered surface: grime, streaks and relief computed from metres, so nothing tiles or stretches. */
function surface(noise, scans, o, body) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...o });
  m.defines = { ...m.defines, USE_UV: '' };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { nz: { value: noise }, dA: { value: scans.diff }, nA: { value: scans.nor } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec2 vM; varying vec3 vWN;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW = position; vM = uv; vWN = normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vW; varying vec2 vM; varying vec3 vWN; uniform sampler2D nz; float gH, gR; ${BUMP} ${SCAN}`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec2 wp = abs(vWN.y) > .6 ? vW.xz : vec2(vW.x+vW.z, vW.y); float up = max(vWN.y,0.); gH = 0.; gR = 0.;
        vec4 a = texture2D(nz, wp*.045), b = texture2D(nz, wp*.31), st = texture2D(nz, vec2(wp.x*.55, wp.y*.02)); float aa = 1.-smoothstep(.25,1.1,fwidth(vM.x)*8.);
        vec3 c = diffuseColor.rgb; ${body} diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness+gR, .08, 1.);')
      .replace('#include <normal_fragment_maps>', 'normal = bumpN(-vViewPosition, normal, gH);');
  };
  m.customProgramCacheKey = () => body;
  return m;
}

export function buildMaterials(noise, scans) {
  const S = (o, b) => surface(noise, scans, o, b);
  // Rust pattern from a scan: where the photographed paint has failed
  const RUST = 'vec4 gq = grad(wp); vec3 rs = scan(9,wp*.36,gq*.36); float rm = smoothstep(.55,1.5,rs.r-rs.b); vec3 rc2 = rs*vec3(.125,.075,.05);';
  return {
    concrete: S({ roughness: 0.9 }, `vec4 gq = grad(wp); vec3 t8 = scan(8,wp*.21,gq*.21), t3 = scan(3,wp*.11,gq*.11); c *= t8*mix(vec3(1.),t3,.45)*(.62+.4*a.r); float str = smoothstep(.5,.78,st.r)*(1.-up); c *= 1.-.5*str; c = mix(c, vec3(.17,.19,.10), .55*smoothstep(.55,.72,a.g)*up);
      float jl = smoothstep(.03,.0,abs(fract(vW.y/1.4)-.5)*1.4)*(1.-up)*aa; c *= 1.-.22*jl; c *= 1.-.35*smoothstep(.93,.99,b.b); gH = t8.g*.005*aa+t3.g*.012-jl*.006;`),
    metal: S({ roughness: 0.5, metalness: 0.45, side: THREE.DoubleSide }, `${RUST} float w = sin(vM.x*41.); gH = w*.011*aa; float rust = clamp(rm*.8*smoothstep(.36,.60,a.r)+smoothstep(.56,.74,a.r*.6+st.r*.45)*.8,0.,1.); c = mix(c*(.82+.3*b.g), rc2, rust*.9); c *= mix(1.,.86+.14*w,aa); gR = rust*.4;`),
    container: S({ roughness: 0.55, metalness: 0.2 }, `float w = smoothstep(-.35,.35,sin(vM.x*22.)); float rim = step(.12,vM.y)*(1.-step(2.47,vM.y))*(1.-up); w *= rim; gH = w*.034*aa; ${RUST} float rust = clamp(rm*smoothstep(.40,.62,a.g*.5+st.r*.5)+smoothstep(.60,.76,a.g*.5+st.r*.55)*.7,0.,1.); c = mix(c*(.78+.35*b.g)*(.7+.3*st.r), rc2, rust*.9); c *= mix(1.,.78+.22*w,aa*rim); gR = rust*.35;`),
    steel: S({ roughness: 0.55, metalness: 0.25 }, `${RUST} float rust = rm*smoothstep(.42,.64,a.r*.5+st.r*.5); c = mix(c*(.86+.24*b.g), rc2, rust*.85); gR = rust*.35;`),
    paint: S({ roughness: 0.4 }, 'c *= .88+.2*a.r-.12*smoothstep(.55,.8,st.r);'),
    rubber: S({ roughness: 0.88 }, 'c *= .75+.5*b.g; gH = b.a*.002;'),
    wood: S({ roughness: 0.82 }, 'float pl = fract(vM.y/.19); float gp = smoothstep(.06,.0,pl)*aa; float gr = texture2D(nz, vec2(vM.x*.12, vM.y*2.4)).g; c *= (.62+.75*gr)*(1.-.6*gp); gH = gr*.006-gp*.014;'),
    stone: S({ roughness: 0.92 }, 'float k = smoothstep(.8,.97,texture2D(nz, wp*.42).b); c *= (.6+.8*b.r)*(1.-.45*k); gH = b.g*.05-k*.04;'),
    brick: S({ roughness: 0.9 }, 'float ro = floor(vM.y/.24); vec2 bk = vec2(fract(vM.x/.5+.5*mod(ro,2.)), fract(vM.y/.24)); float mo = max(step(.94,bk.x),step(.86,bk.y))*aa; c = mix(c*(.62+.7*b.g), vec3(.33,.31,.28), mo*.6); float sb = smoothstep(45.,62.,vW.y); c = mix(c, vec3(.05), sb*.6); c *= 1.-.4*smoothstep(.55,.8,st.r); gH = -mo*.01;'),
    asphalt: S({ roughness: 0.93 }, 'c *= .3+.25*b.g+.15*a.r; float ln = up*step(abs(vW.x-380.),.08)*step(.45,fract(vW.z/6.)); c = mix(c, vec3(.75,.7,.55), ln*.8); gH = b.a*.004;'),
    fabric: S({ roughness: 0.85, side: THREE.DoubleSide }, 'c *= .93+.1*a.r;'),
    mat: S({ roughness: 0.8 }, 'vec2 e = min(vM, 1.5-vM); float bd = up*step(.05,min(e.x,e.y))*step(min(e.x,e.y),.085); vec2 rc = vM-.75; float rr = length(rc), ring = up*step(.40,rr)*step(rr,.43); float rib = smoothstep(-.3,.3,sin(vM.x*210.))*aa; c *= .95+.16*rib+.4*b.g; c = mix(c, vec3(.80,.19,.04), max(bd,ring)); c *= .8+.3*a.g; gH = rib*.0005*up;'),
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
        for (let i = o; i < g.I.length; i += 3) [g.I[i], g.I[i + 1]] = [g.I[i + 1], g.I[i]];
        for (let i = g.N.length - 66 * 3; i < g.N.length; i++) g.N[i] *= -1;
      } else if (s.k === 'roof') {
        const g = at(s.m, s.x, s.z), k = Math.cos(s.yaw), n = Math.sin(s.yaw), P = (x, y, z) => [s.x + x * k + z * n, s.y + y, s.z - x * n + z * k], w = s.w / 2, d = s.d / 2, t = s.h;
        if (s.gable) { g.quad(P(-w, 0, d), P(w, 0, d), P(w, t, 0), P(-w, t, 0), P(0, 1, 1).map((v, i) => v - [s.x, s.y, s.z][i]).map((v) => v / 1.414), s.w, 4.5, col); g.quad(P(w, 0, -d), P(-w, 0, -d), P(-w, t, 0), P(w, t, 0), P(0, 1, -1).map((v, i) => v - [s.x, s.y, s.z][i]).map((v) => v / 1.414), s.w, 4.5, col); const wd = c.setHex(0x5d4029).toArray(), gw = at('fabric', s.x, s.z); gw.tri(P(w * 0.84, 0, d * 0.9), P(w * 0.84, 0, -d * 0.9), P(w * 0.84, t * 0.94, 0), wd); gw.tri(P(-w * 0.84, 0, -d * 0.9), P(-w * 0.84, 0, d * 0.9), P(-w * 0.84, t * 0.94, 0), wd); }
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
