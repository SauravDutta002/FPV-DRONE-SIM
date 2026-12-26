import * as THREE from 'three';
import { MOTORS } from '../physics/quad.js';

/** Order matters: the position in this list travels in the flight packet. */
export const PATTERNS = [['steady', 'Steady'], ['pulse', 'Pulse'], ['strobe', 'Strobe'], ['chase', 'Chase'], ['rainbow', 'Rainbow'], ['off', 'Off']];
const N = 6, TRAIL = 44, hue = new THREE.Color();

/** LEDs on a drone: a strip under each arm in the pilot's colour, white in front, red behind, and a fading light trail. */
export class DroneLights {
  constructor() {
    this.group = new THREE.Group(); this.pilot = new THREE.Color(); this.pattern = 'steady'; this.t = Math.random() * 9; const col = (this.col = Array.from({ length: N }, () => new THREE.Vector3()));
    const [g, q] = this.shape('freestyle');
    this.strip = new THREE.ShaderMaterial({ uniforms: { col: { value: col } }, vertexShader: `attribute float k; uniform vec3 col[${N}]; varying vec3 c; void main(){ c = col[int(k+.5)]; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`, fragmentShader: 'varying vec3 c; void main(){ gl_FragColor = vec4(c*5.+.02,1.); }' }); this.strips = new THREE.Mesh(g, this.strip); this.group.add(this.strips); this.px = { value: 800 }; this.dim = { value: 1 };
    this.halo = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { col: { value: col }, uH: this.px, uDim: this.dim }, vertexShader: `attribute float k; uniform vec3 col[${N}]; uniform float uH, uDim; varying vec3 c; void main(){ vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; float s = uH*.42/max(-p.z,.2); gl_PointSize = clamp(s,3.4,130.); c = col[int(k+.5)]*uDim*min(1.6,.35+3.4/max(s,2.)); }`, fragmentShader: 'varying vec3 c; void main(){ float r = length(gl_PointCoord-.5)*2.; if (r > 1.) discard; gl_FragColor = vec4(c*(exp(-r*r*22.)*2.2+exp(-r*3.6)*.5*(1.-r)),1.); }' });
    this.points = new THREE.Points(q, this.halo); this.points.frustumCulled = false; this.group.add(this.points);
    // The trail lives in world space, so it is added to the scene, not to the drone
    const tg = new THREE.BufferGeometry(), ix = []; this.pos = new THREE.BufferAttribute(new Float32Array(TRAIL * 6), 3).setUsage(THREE.DynamicDrawUsage); tg.setAttribute('position', this.pos); tg.setAttribute('a', new THREE.Float32BufferAttribute(Array.from({ length: TRAIL * 2 }, (_, i) => 1 - Math.floor(i / 2) / (TRAIL - 1)), 1)); tg.setAttribute('e', new THREE.Float32BufferAttribute(Array.from({ length: TRAIL * 2 }, (_, i) => (i % 2 ? 1 : -1)), 1)); for (let i = 0; i < TRAIL - 1; i++) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2); tg.setIndex(ix);
    this.ribbon = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Vector3() } }, vertexShader: 'attribute float a, e; varying float vA, vE; void main(){ vA = a; vE = e; gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }', fragmentShader: 'uniform vec3 c; varying float vA, vE; void main(){ float k = 1.-abs(vE); gl_FragColor = vec4(c*vA*vA*(k*k*1.6+k*.25),1.); }' });
    this.trail = new THREE.Mesh(tg, this.ribbon); this.trail.frustumCulled = false; this.path = []; this.tick = 0;
  }
  /** LED bars and the glow around them, placed for one airframe. */
  shape(kind) {
    const P = [], K = [], I = [], box = (w, h, d, x, y, z, ry, k) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(ry); g.translate(x, y, z); const o = P.length / 3; P.push(...g.attributes.position.array); for (let i = 0; i < 24; i++) K.push(k); I.push(...Array.from(g.index.array, (i) => i + o)); }, spots = [];
    if (kind === 'interceptor') { MOTORS.forEach((m, i) => { const a = Math.atan2(m.x, m.z); box(0.0062, 0.0035, 0.036, m.x * 0.66, 0.0545 - 0.028, m.z * 0.66, a, i); spots.push([m.x * 0.7, 0.028, m.z * 0.7]); }); box(0.012, 0.004, 0.003, 0, 0.142, -0.0345, 0, 4); box(0.013, 0.013, 0.003, 0, -0.03, 0.0335, 0, 5); spots.push([0, 0.142, -0.039], [0, -0.03, 0.039]); }
    else if (kind === 'cinewhoop') {
      // A ring of light inside the lower lip of every duct
      MOTORS.forEach((m, i) => { for (let j = 0; j < 20; j++) { const a = j / 20 * 6.2832; box(0.021, 0.0022, 0.0022, m.x + Math.sin(a) * 0.0675, -0.0125, m.z + Math.cos(a) * 0.0675, a, i); } spots.push([m.x, -0.016, m.z]); });
      box(0.03, 0.003, 0.003, 0, 0.0135, -0.0775, 0, 4); box(0.034, 0.006, 0.003, 0, 0.018, 0.0765, 0, 5); spots.push([0, 0.0135, -0.083], [0, 0.018, 0.082]);
    } else { MOTORS.forEach((m, i) => { box(0.0085, 0.0022, 0.062, m.x * 0.58, -0.0022, m.z * 0.58, Math.atan2(m.x, m.z), i); spots.push([m.x * 0.8, 0.012, m.z * 0.8]); }); box(0.03, 0.005, 0.003, 0, 0.006, -0.078, 0, 4); box(0.03, 0.006, 0.003, 0, 0.0145, 0.0862, 0, 5); spots.push([0, 0.012, -0.085], [0, 0.0145, 0.092]); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('k', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I);
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(spots.flat(), 3)); q.setAttribute('k', new THREE.Float32BufferAttribute([0, 1, 2, 3, 4, 5], 1)); return [g, q];
  }
  setKind(k) { const [g, q] = this.shape(k); this.strips.geometry.dispose(); this.points.geometry.dispose(); this.strips.geometry = g; this.points.geometry = q; }
  setColor(c) { this.pilot.set(c); }
  /** p: world position. dark: 0 by day to 1 at night, when the glow and trail are strongest. */
  update(dt, p, cam, height, dark, scale = 1, trail = true) {
    this.t += dt; const t = this.t, on = this.pattern !== 'off'; this.group.visible = on; this.px.value = height * scale; this.dim.value = 0.07 + 0.93 * dark;
    this.col.forEach((c, i) => {
      let k = 1; hue.copy(i === 4 ? hue.setRGB(1, 0.95, 0.85) : i === 5 ? hue.setRGB(1, 0.05, 0.03) : this.pilot);
      if (this.pattern === 'pulse') k = 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(t * 3.4)) ** 2; else if (this.pattern === 'strobe') k = i < 4 ? ((t * 1.6 + (i % 2) * 0.12) % 1 < 0.07 ? 2.4 : 0.22) : 1; else if (this.pattern === 'chase' && i < 4) k = 0.12 + 1.3 * Math.max(0, Math.cos(t * 7 - [0, 1, 3, 2][i] * Math.PI / 2)) ** 3; else if (this.pattern === 'rainbow' && i < 4) hue.setHSL((t * 0.22 + i * 0.13) % 1, 1, 0.5);
      c.set(hue.r * k, hue.g * k, hue.b * k);
    });
    this.trail.visible = on && trail; if (!on || !trail) { this.path.length = 0; return; }
    if (this.path[0]?.distanceToSquared(p) > 900) this.path.length = 0;       // a respawn is not a flight
    const h = this.path[0];
    if ((this.tick += dt) > 0.028 || !h) { this.tick = 0; this.path.unshift(p.clone()); if (this.path.length > TRAIL) this.path.pop(); } else h.copy(p);
    const a = this.pos.array, L = this.path, w = 0.05 * scale, d = (this._d ||= new THREE.Vector3()), v = (this._v ||= new THREE.Vector3());
    for (let i = 0; i < TRAIL; i++) { const q = L[Math.min(i, L.length - 1)], n = L[Math.min(i + 1, L.length - 1)], m = L[Math.max(0, Math.min(i, L.length - 1) - 1)]; d.subVectors(m, n); v.subVectors(cam, q); d.cross(v); const l = d.length(); d.multiplyScalar(l > 1e-6 ? w * (1 + v.length() * 0.012) / l : 0); a.set([q.x + d.x, q.y + d.y, q.z + d.z, q.x - d.x, q.y - d.y, q.z - d.z], i * 6); }
    this.pos.needsUpdate = true; const g = (0.025 + 0.875 * dark) * 0.9;   // by day only a hint of it
    this.ribbon.uniforms.c.value.set(this.col[0].x * g, this.col[0].y * g, this.col[0].z * g);
  }
  dispose() { this.group.traverse((o) => o.geometry?.dispose()); this.trail.geometry.dispose(); for (const m of [this.strip, this.halo, this.ribbon]) m.dispose(); }
}
