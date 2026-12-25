import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ATM, LIT, TIME } from '../render/atmosphere.js';
import { Batch } from './structures.js';

/** Homes with roofs, balconies and tanks, plus everything in town that moves or glows. */
export class TownView {
  constructor(town, mats) {
    this.group = new THREE.Group(); this.town = town; this.t = 0; const B = new Map(), c = new THREE.Color(), M = new THREE.Matrix4();
    const at = (m, x, z) => { const k = `${m}|${Math.floor(x / 420)}|${Math.floor(z / 420)}`; if (!B.has(k)) B.set(k, new Batch()); return B.get(k); };
    for (const h of town.houses) {
      const k = Math.cos(h.yaw), n = Math.sin(h.yaw), P = (x, y, z) => [h.x + x * k + z * n, y, h.z - x * n + z * k], D = (x, y, z) => [x * k + z * n, y, -x * n + z * k];
      const w = h.w / 2, d = h.d / 2, wall = c.setHex(h.wall).toArray(), tin = c.setHex(h.tin).toArray(), g = at('house', h.x, h.z), H = h.y1 - h.y0;
      const side = (a, b, nn, len, i) => { const bays = Math.max(1, Math.round(len / (h.grand ? 3.6 : 2.7))); g.quad(P(a[0], h.y0, a[1]), P(b[0], h.y0, b[1]), P(b[0], h.y1, b[1]), P(a[0], h.y1, a[1]), D(...nn), 1, 1, wall); const o = ((h.seed * 7 + i * 61) % 256) * 64, v = -(H % 3), e = o + bays * 2.7; g.U.last(o, v, e, v, e, v + H, o, v + H); };
      side([-w, d], [w, d], [0, 0, 1], h.w, 0); side([w, -d], [-w, -d], [0, 0, -1], h.w, 1); side([w, d], [w, -d], [1, 0, 0], h.d, 2); side([-w, -d], [-w, d], [-1, 0, 0], h.d, 3);
      if (h.roof === 'flat') {
        const r = at('concrete', h.x, h.z), grey = [0.52, 0.5, 0.46]; r.quad(P(-w, h.y1 - 0.05, d), P(w, h.y1 - 0.05, d), P(w, h.y1 - 0.05, -d), P(-w, h.y1 - 0.05, -d), [0, 1, 0], h.w, h.d, grey);
        const wallBox = (x, z, a, b) => at('plaster', h.x, h.z).box(M.makeRotationY(h.yaw).setPosition(...P(x, h.y1 + 0.35, z)), a, 0.9, b, wall); wallBox(0, d, h.w + 0.2, 0.16); wallBox(0, -d, h.w + 0.2, 0.16); wallBox(w, 0, 0.16, h.d); wallBox(-w, 0, 0.16, h.d);
        const s = h.seed; if (s % 3) { const x = (s % 7 / 7 - 0.4) * h.w * 0.7, z = (s % 5 / 5 - 0.4) * h.d * 0.7, p = P(x, h.y1, z); at('paint', h.x, h.z).tube([p[0], p[1] + 0.3, p[2]], [p[0], p[1] + 1.7, p[2]], 0.62, 0.55, s % 2 ? [0.025, 0.026, 0.03] : [0.05, 0.12, 0.3], 10, true); }
        if (s % 4 === 1 && h.w > 7) at('plaster', h.x, h.z).box(M.makeRotationY(h.yaw).setPosition(...P(-w * 0.5, h.y1 + 1.2, -d * 0.4)), 2.6, 2.4, 2.4, wall);
      } else {
        const r = at('tin', h.x, h.z), o = 0.65, y = h.y1 - 0.12, t = y + h.rh, W = w + o, Z = d + o, rx = h.roof === 'gable' ? W : Math.max(0.05, w - d * 0.75), sl = Math.hypot(Z, h.rh), nn = D(0, Z / sl, h.rh / sl), nb = D(0, Z / sl, -h.rh / sl);
        for (const s of [-1, 1]) { const fb = at('wood', h.x, h.z), fc = [0.42, 0.36, 0.28]; fb.box(M.makeRotationY(h.yaw).setPosition(...P(0, y - 0.09, s * Z)), W * 2, 0.2, 0.05, fc); if (h.roof === 'hip') fb.box(M.makeRotationY(h.yaw).setPosition(...P(s * W, y - 0.09, 0)), 0.05, 0.2, Z * 2, fc); }
        r.quad(P(-W, y, Z), P(W, y, Z), P(rx, t, 0), P(-rx, t, 0), nn, h.w + 1.3, sl, tin); r.quad(P(W, y, -Z), P(-W, y, -Z), P(-rx, t, 0), P(rx, t, 0), nb, h.w + 1.3, sl, tin);
        if (h.roof === 'gable') { const e = at('plaster', h.x, h.z); e.tri(P(w, y, d), P(w, y, -d), P(w, t - 0.2, 0), wall); e.tri(P(-w, y, -d), P(-w, y, d), P(-w, t - 0.2, 0), wall); }
        else { r.tri(P(W, y, Z), P(W, y, -Z), P(rx, t, 0), tin); r.tri(P(-W, y, -Z), P(-W, y, Z), P(-rx, t, 0), tin); }
        if (h.seed % 3 === 0) at('stone', h.x, h.z).box(M.makeRotationY(h.yaw).setPosition(...P(w * 0.45, t + 0.1, d * 0.25)), 0.8, 1.9, 0.8, [0.42, 0.36, 0.32]);
      }
      const M4 = (x, y, z, turn = 0) => M.makeRotationY(h.yaw + turn).setPosition(...P(x, y, z)), S = h.seed;
      // Sunshade ledges over each row of windows
      if (h.ledge) { const pb = at('plaster', h.x, h.z), up = D(0, 1, 0), dn = D(0, -1, 0); for (let y = h.y1 - 0.62; y > h.y0 + 2.4; y -= 3) for (const s of [-1, 1]) { const z0 = s * d, z1 = s * (d + 0.42), e = w - 0.15, col = [wall[0] * 0.92, wall[1] * 0.92, wall[2] * 0.92]; const q = (a, b, c2, d2, nn, W, H2) => (s > 0 ? pb.quad(a, b, c2, d2, nn, W, H2, col) : pb.quad(b, a, d2, c2, nn, W, H2, col)); q(P(-e, y, z1), P(e, y, z1), P(e, y + 0.02, z0), P(-e, y + 0.02, z0), up, h.w, 0.4); q(P(-e, y - 0.09, z1), P(e, y - 0.09, z1), P(e, y, z1), P(-e, y, z1), D(0, 0, s), h.w, 0.1); q(P(-e, y - 0.09, z0), P(e, y - 0.09, z0), P(e, y - 0.09, z1), P(-e, y - 0.09, z1), dn, h.w, 0.4); } }
      if (h.shop) {
        const { s, y, n } = h.shop, g = at('shop', h.x, h.z), f = at('fabric', h.x, h.z), sw = h.w / n;
        for (let i = 0; i < n; i++) {
          const x = -w + (i + 0.5) * sw, a = sw * 0.45, z = s * (d + 0.05), v = (S * 3 + i * 5) % 8, q = (S * 7 + i * 3) % 16, face = (x0, x1, y0, y1, zz, U0, V0, U1, V1) => { const A = [P(x0 * s + x, y0, zz), P(x1 * s + x, y0, zz), P(x1 * s + x, y1, zz), P(x0 * s + x, y1, zz)]; g.quad(...A, D(0, 0, s), 1, 1, [1, 1, 1]); g.U.last(U0, V0, U1, V0, U1, V1, U0, V1); };
          face(-a, a, y, y + 2.5, z, (v % 4) / 4, 1 - (Math.floor(v / 4) + 1) / 4, (v % 4 + 1) / 4, 1 - Math.floor(v / 4) / 4);
          face(-a, a, y + 2.72, y + 3.36, s * (d + 0.16), (q % 2) / 2, 0.5 - (Math.floor(q / 2) + 1) / 16, (q % 2 + 1) / 2, 0.5 - Math.floor(q / 2) / 16);
          const ac = [[0.55, 0.05, 0.03], [0.03, 0.22, 0.12], [0.05, 0.13, 0.36], [0.62, 0.36, 0.05], [0.45, 0.42, 0.36]], m = 6; if ((S + i) % 4) for (let k2 = 0; k2 < m; k2++) { const x0 = x + (k2 / m * 2 - 1) * a, x1 = x + ((k2 + 1) / m * 2 - 1) * a, col = k2 % 2 ? [0.78, 0.74, 0.66] : ac[(S + i) % 5]; f.quad(P(x0, y + 2.12, s * (d + 1.35)), P(x1, y + 2.12, s * (d + 1.35)), P(x1, y + 2.66, s * (d + 0.1)), P(x0, y + 2.66, s * (d + 0.1)), D(0, 0.9, s * 0.42), 1, 1, col); f.quad(P(x0, y + 1.92, s * (d + 1.35)), P(x1, y + 1.92, s * (d + 1.35)), P(x1, y + 2.12, s * (d + 1.35)), P(x0, y + 2.12, s * (d + 1.35)), D(0, 0, s), 1, 1, col); }
        }
      }
      // Washing on the roof, a dish, a drainpipe
      if (h.roof === 'flat' && S % 3 === 1 && h.w > 6) { const lx = w * 0.7, z = d * 0.35, c2 = [[0.7, 0.68, 0.62], [0.5, 0.08, 0.06], [0.08, 0.2, 0.42], [0.7, 0.45, 0.08], [0.1, 0.32, 0.2]]; at('fabric', h.x, h.z); for (let i = 0; i < 6; i++) { const x = -lx + i * lx * 2 / 6; at('fabric', h.x, h.z).quad(P(x, h.y1 + 0.85, z), P(x + lx * 0.27, h.y1 + 0.85, z), P(x + lx * 0.27, h.y1 + 1.75, z), P(x, h.y1 + 1.75, z), D(0, 0, 1), 1, 1, c2[(S + i * 3) % 5]); } for (const x of [-lx, lx]) at('steel', h.x, h.z).box(M4(x, h.y1 + 0.9, z), 0.05, 1.8, 0.05, [0.2, 0.2, 0.2]); }
      if (S % 2) { const p = P(w * 0.62, h.y1 + (h.roof === 'flat' ? 1.3 : h.rh * 0.3 + 0.5), d * 0.55), q = D(0.3, 0.5, 0.8); at('paint', h.x, h.z).tube(p, [p[0] + q[0] * 0.14, p[1] + q[1] * 0.14, p[2] + q[2] * 0.14], 0.08, 0.42, [0.62, 0.62, 0.6], 10, true); }
      at('steel', h.x, h.z).box(M4(w - 0.25, (h.y0 + h.y1) / 2, d + 0.07), 0.1, H, 0.1, S % 2 ? [0.32, 0.3, 0.27] : [0.12, 0.2, 0.16]);
      if (h.balcony) for (let y = h.y1 - 3; y > h.y0 + 2.2; y -= 3) { const z = h.balcony * (d + 0.55); at('plaster', h.x, h.z).box(M.makeRotationY(h.yaw).setPosition(...P(0, y, z)), h.w * 0.92, 0.16, 1.15, wall); at('paint', h.x, h.z).box(M.makeRotationY(h.yaw).setPosition(...P(0, y + 0.62, z + h.balcony * 0.53)), h.w * 0.92, 0.85, 0.07, h.seed % 2 ? wall : tin); }
    }
    for (const [k, b] of B) { const m = new THREE.Mesh(b.build(), mats[k.split('|')[0]]); const fine = ['shop', 'fabric', 'steel', 'wood', 'paint'].includes(k.split('|')[0]); m.castShadow = !fine; m.receiveShadow = true; m.matrixAutoUpdate = false; m.geometry.computeBoundingSphere(); if (fine) (this.fine ||= []).push(m); else (this.solid ||= []).push(m); this.group.add(m); }
    if (town.marks.statue) this.statue(town.marks.statue, mats.paint);
    this.lamps(town.lamps); this.birds(); this.movers = []; this.trains(mats.paint); this.cabins(mats.paint);
  }

  /** Lord Hanuman at Jakhoo: standing, right hand raised in blessing, mace at the left shoulder. */
  statue({ x, y, z, h, yaw }, mat) {
    const parts = [], V = (...a) => new THREE.Vector3(...a), SKIN = [0.80, 0.20, 0.13], GOLD = [0.85, 0.55, 0.10], CLOTH = [0.75, 0.10, 0.05], add = (g, col) => { g = g.index ? g.toNonIndexed() : g; const n = g.attributes.position.count, a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a.set(col, i * 3); g.setAttribute('color', new THREE.BufferAttribute(a, 3)); parts.push(g); };
    const ball = (X, Y, Z, a, b, c, col = SKIN) => { const g = new THREE.SphereGeometry(1, 20, 14); g.scale(a, b, c); g.translate(X, Y, Z); add(g, col); };
    const limb = (a, b, r0, r1, col = SKIN) => { const A = V(...a), C = V(...b), L = A.distanceTo(C), g = new THREE.CylinderGeometry(r1, r0, L, 16, 1); g.translate(0, L / 2, 0); g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), C.sub(A).normalize())); g.translate(...a); add(g, col); ball(...b, r1 * 1.04, r1 * 1.04, r1 * 1.04, col); };
    for (const s of [-1, 1]) { ball(s * 0.085, 0.015, 0.03, 0.045, 0.022, 0.085); limb([s * 0.085, 0.02, 0], [s * 0.085, 0.24, 0.01], 0.034, 0.045); limb([s * 0.085, 0.24, 0.01], [s * 0.065, 0.46, 0], 0.046, 0.066); limb([s * 0.085, 0.05, 0], [s * 0.085, 0.07, 0], 0.045, 0.045, GOLD); }
    ball(0, 0.45, 0, 0.13, 0.085, 0.095, CLOTH); limb([0, 0.42, 0.075], [0, 0.22, 0.09], 0.05, 0.03, CLOTH); limb([0, 0.505, 0], [0, 0.52, 0], 0.115, 0.115, GOLD);
    ball(0, 0.6, 0, 0.118, 0.12, 0.085); ball(0, 0.69, 0.005, 0.15, 0.095, 0.095); ball(0, 0.69, 0.07, 0.07, 0.05, 0.04, GOLD);
    limb([-0.145, 0.73, 0], [-0.215, 0.61, 0.05], 0.05, 0.04); limb([-0.215, 0.61, 0.05], [-0.19, 0.76, 0.12], 0.04, 0.03); ball(-0.19, 0.80, 0.125, 0.032, 0.045, 0.014);
    limb([0.145, 0.73, 0], [0.225, 0.60, 0.02], 0.05, 0.04); limb([0.225, 0.60, 0.02], [0.17, 0.62, 0.14], 0.04, 0.03); limb([0.18, 0.5, 0.15], [0.21, 0.86, 0.02], 0.014, 0.014, GOLD); ball(0.213, 0.9, 0.005, 0.062, 0.068, 0.062, GOLD);
    limb([0, 0.76, 0], [0, 0.81, 0.01], 0.05, 0.045); ball(0, 0.855, 0.015, 0.066, 0.075, 0.07); ball(0, 0.835, 0.07, 0.038, 0.032, 0.035); limb([0, 0.9, 0.005], [0, 0.945, 0], 0.066, 0.05, GOLD); limb([0, 0.945, 0], [0, 1.0, 0], 0.045, 0.006, GOLD); for (const s of [-1, 1]) ball(s * 0.072, 0.85, 0, 0.016, 0.03, 0.02, GOLD);
    const tail = [[0, 0.44, -0.09], [0.1, 0.4, -0.17], [0.2, 0.46, -0.2], [0.23, 0.58, -0.2], [0.17, 0.66, -0.18]]; tail.slice(1).forEach((p, i) => limb(tail[i], p, 0.02, 0.019));
    const g = mergeGeometries(parts); g.scale(h, h, h); g.rotateY(yaw + Math.PI); g.translate(x, y, z); const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true; this.group.add(m);
  }

  lamps(list) {
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(list.flat(), 3));
    this.group.add(new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { uLit: LIT, uH: (this.px = { value: 800 }) },
      vertexShader: 'uniform float uH, uLit; varying float vA; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; float s = uH*3.2/max(-p.z,1.); gl_PointSize = clamp(s,2.2,90.)*step(.02,uLit); vA = uLit*min(1.,s/2.2+.25); }',
      fragmentShader: 'varying float vA; void main(){ float r = length(gl_PointCoord-.5)*2.; if (r > 1.) discard; gl_FragColor = vec4(vec3(1.,.60,.24)*(exp(-r*r*26.)*7.+exp(-r*3.2)*.55*(1.-r))*vA,1.); }',
    })));
  }

  /** Black kites riding the ridge lift. */
  birds() {
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, -0.28, 0.12, 0, 0.12, -0.12, 0, 0.12, 0.05, 0, -0.16, 0.85, 0, -0.04, 0.08, 0, 0.14, -0.05, 0, -0.16, -0.08, 0, 0.14, -0.85, 0, -0.04, 0, 0, 0.08, 0.13, 0, 0.42, -0.13, 0, 0.42], 3));
    const N = 30, o = new Float32Array(N * 4), s = this.town.places; for (let i = 0; i < N; i++) { const p = s[i % s.length]; o.set([p.x + (Math.random() - 0.5) * 420, p.y + 45 + Math.random() * 110, p.z + (Math.random() - 0.5) * 420, Math.random() * 6.28], i * 4); }
    g.setAttribute('o', new THREE.InstancedBufferAttribute(o, 4)); g.instanceCount = N;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { t: TIME, aFog: ATM.aFog }, vertexShader: `attribute vec4 o; uniform float t; varying float vD; void main(){ float R = 26.+18.*fract(o.w*7.), a = t*(9./R)+o.w; vec3 p = position*1.0; float fl = max(0.,sin(t*.23+o.w*5.)-.72)*3.4; p.y += abs(p.x)*(.22+.5*fl*sin(t*13.+o.w)); p.xy = mat2(.9,.42,-.42,.9)*p.xy; float c = cos(a), s = sin(a); p.xz = mat2(c,-s,s,c)*p.xz; vec4 v = viewMatrix*vec4(o.xyz+vec3(c*R, sin(t*.11+o.w)*9., -s*R)+p,1.); vD = -v.z; gl_Position = projectionMatrix*v; }`, fragmentShader: 'uniform vec3 aFog; varying float vD; void main(){ gl_FragColor = vec4(mix(vec3(.022,.017,.013), aFog, 1.-exp(-vD*.0006)),1.); }' })); m.frustumCulled = false; this.group.add(m);
  }

  /** Kalka to Shimla toy train on the real line. */
  trains(mat) {
    const T = this.town.track; if (T.length < 60) return; const W = 2.1, cars = []; this.dist = T.length * 0.55; this.dir = 1;
    for (let i = 0; i < 5; i++) {
      const b = new Batch(), m = new THREE.Matrix4(), L = i ? 8.4 : 7, body = i ? [0.05, 0.16, 0.36] : [0.48, 0.07, 0.04], at = (x, y, z) => m.identity().setPosition(x, y, z);
      b.box(at(0, 1.35, 0), W, 1.3, L, body); b.box(at(0, 2.35, 0), W, 0.75, L, i ? [0.78, 0.7, 0.5] : [0.75, 0.6, 0.2]); b.box(at(0, 2.85, 0), W + 0.2, 0.25, L + 0.15, [0.35, 0.36, 0.36]); b.box(at(0, 0.5, 0), 1.3, 0.45, L * 0.85, [0.04, 0.04, 0.045]);
      for (let k = 0; k < 6; k++) for (const s of [-1, 1]) b.box(at(s * W / 2, 2.32, (k - 2.5) * L / 6.4), 0.05, 0.6, L / 8.5, [0.05, 0.065, 0.075]);
      const g = new THREE.Mesh(b.build(), mat); g.castShadow = true; cars.push(g); this.group.add(g);
    }
    this.movers.push((dt) => {
      this.dist += dt * 3.2 * this.dir; if (this.dist > T.length - 6) this.dir = -1; if (this.dist < 28) this.dir = 1;        // points are 2 m apart: about 23 km/h
      cars.forEach((g, i) => { const s = Math.max(1, Math.min(T.length - 2.01, this.dist - i * 4.5)), k = Math.floor(s), f = s - k, a = T[k], b = T[k + 1], p = T[k - 1]; g.position.set(a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f); g.lookAt(g.position.x * 2 - p[0], g.position.y * 2 - p[1], g.position.z * 2 - p[2]); });
    });
  }

  cabins(mat) {
    for (const [a, b] of this.town.ropes) {
      const A = new THREE.Vector3(...a).add(new THREE.Vector3(0, 1.6, 0)), C = new THREE.Vector3(...b).add(new THREE.Vector3(0, 1.6, 0)), L = A.distanceTo(C), sag = L * 0.03, at = (u, s, v = new THREE.Vector3()) => { v.lerpVectors(A, C, u); v.y -= sag * 4 * u * (1 - u); const n = Math.hypot(C.x - A.x, C.z - A.z); v.x += -(C.z - A.z) / n * s; v.z += (C.x - A.x) / n * s; return v; };
      const w = new Batch(); for (const s of [-1.9, 1.9]) for (let i = 0; i < 24; i++) w.tube(at(i / 24, s).toArray(), at((i + 1) / 24, s).toArray(), 0.05, 0.05, [0.05, 0.05, 0.055], 5, false); this.group.add(new THREE.Mesh(w.build(), mat));
      const cab = [[0.75, 0.10, 0.05], [0.85, 0.55, 0.06]].map((col) => { const g = new Batch(), m = new THREE.Matrix4(), box = (y, W, H, D, c) => g.box(m.identity().setPosition(0, y, 0), W, H, D, c); box(-3.5, 2, 1, 2.9, col); box(-2.6, 1.94, 0.9, 2.84, [0.06, 0.09, 0.11]); box(-2.05, 2.05, 0.2, 2.95, [0.85, 0.84, 0.8]); box(-1, 0.12, 2, 0.12, [0.1, 0.1, 0.1]); const me = new THREE.Mesh(g.build(), mat); me.castShadow = true; this.group.add(me); return me; });
      const yaw = Math.atan2(C.x - A.x, C.z - A.z); this.movers.push(() => { const k = 0.5 - 0.5 * Math.cos(Math.min(Math.PI, Math.max(0, Math.abs((this.t / 95 % 2) - 1) * (Math.PI + 0.7) - 0.35))); cab.forEach((m, i) => { at(i ? 1 - k : k, i ? 1.9 : -1.9, m.position); m.rotation.y = yaw; }); });
    }
  }
  update(dt, height, cam) { this.t += dt; for (const m of this.solid) { const s = m.geometry.boundingSphere; m.renderOrder = Math.min(0.99, Math.max(0, s.center.distanceTo(cam) - s.radius) / 5000); }
    for (const m of this.fine || []) { const s = m.geometry.boundingSphere; m.visible = s.center.distanceTo(cam) < s.radius + 260; } this.px.value = height; for (const f of this.movers) f(dt); }
}
