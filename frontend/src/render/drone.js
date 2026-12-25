import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MOTORS } from '../physics/quad.js';
import { DroneLights } from './lights.js';

function carbon() {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const d = (x + y) % 4 < 2, G = g.createLinearGradient(x * 8, y * 8, d ? x * 8 + 8 : x * 8, d ? y * 8 : y * 8 + 8);
    const a = d ? 46 : 26; G.addColorStop(0, `rgb(${a},${a},${a + 2})`); G.addColorStop(0.5, `rgb(${a + 16},${a + 16},${a + 19})`); G.addColorStop(1, `rgb(${a - 6},${a - 6},${a - 5})`);
    g.fillStyle = G; g.fillRect(x * 8, y * 8, 8, 8);
  }
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(60, 60); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function batteryLabel() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = '#15181a'; g.fillRect(0, 0, 256, 128); g.fillStyle = '#e9e4d6'; g.font = '800 46px "Archivo Variable",sans-serif'; g.fillText('6S 1300', 16, 58); g.font = '600 20px "Archivo Variable",sans-serif'; g.fillText('22.2 V   120C   28.9 Wh', 16, 92); g.fillStyle = '#d9501e'; g.fillRect(0, 108, 256, 20);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
function bladeGeo(dir) {
  const P = [], I = [], n = 9;
  for (let k = 0; k < 3; k++) {
    const a = k * 2.0944, c = Math.cos(a), s = Math.sin(a), o = P.length / 3;
    for (let i = 0; i <= n; i++) {
      const t = i / n, r = 0.005 + 0.0585 * t, ch = 0.0055 + 0.0062 * Math.sin(Math.min(1, t * 1.25) * 2.5) * (t > 0.92 ? 0.55 : 1), tw = (0.72 - 0.46 * t) * dir, sw = -0.004 * t * t * dir;
      for (const e of [-1, 0, 1]) { const w = e * ch * Math.cos(tw) + sw, y = e * ch * Math.sin(tw) + (e === 0 ? 0.0011 : 0); P.push(c * r - s * w, y, s * r + c * w); }
      if (i < n) for (const j of [0, 1]) { const q = o + i * 3 + j; I.push(q, q + 1, q + 3, q + 1, q + 4, q + 3); }
    }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals(); return g;
}
function discTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'), G = g.createRadialGradient(64, 64, 4, 64, 64, 63);
  G.addColorStop(0, 'rgba(255,255,255,.9)'); G.addColorStop(0.4, 'rgba(255,255,255,.4)'); G.addColorStop(0.9, 'rgba(255,255,255,.34)'); G.addColorStop(0.97, 'rgba(255,255,255,.65)'); G.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = G; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c);
}

let shared;
function parts() {
  if (shared) return shared;
  const box = (w, h, d, x, y, z, ry = 0) => { const g = new THREE.BoxGeometry(w, h, d); g.rotateY(ry); g.translate(x, y, z); return g; };
  const cyl = (r0, r1, h, x, y, z, seg = 20) => { const g = new THREE.CylinderGeometry(r0, r1, h, seg); g.translate(x, y, z); return g; };
  const plate = (pts, h, y) => { const s = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z))); const g = new THREE.ExtrudeGeometry(s, { depth: h, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1 }); g.rotateX(-Math.PI / 2); g.translate(0, y, 0); return g; };
  const deck = [[-0.016, -0.072], [0.016, -0.072], [0.021, -0.045], [0.017, 0], [0.021, 0.045], [0.016, 0.075], [-0.016, 0.075], [-0.021, 0.045], [-0.017, 0], [-0.021, -0.045]];
  const frame = [plate(deck, 0.0022, 0.0055), plate(deck, 0.002, 0.03)];
  for (const m of MOTORS) { const L = 0.102, g = new THREE.BoxGeometry(0.0125, 0.0055, L); g.translate(0, 0, L / 2 + 0.011); g.rotateY(Math.atan2(m.x, m.z)); g.translate(0, 0.002, 0); frame.push(g); }
  const sil = [], alu = [], blk = [];
  for (const [x, z] of [[0.014, -0.06], [-0.014, -0.06], [0.014, 0.062], [-0.014, 0.062], [0.016, 0.03], [-0.016, 0.03]]) alu.push(cyl(0.0025, 0.0025, 0.024, x, 0.019, z, 10));
  for (const m of MOTORS) {
    blk.push(cyl(0.0135, 0.014, 0.004, m.x, 0.0068, m.z, 28)); alu.push(cyl(0.0138, 0.0138, 0.0105, m.x, 0.0145, m.z, 28)); sil.push(cyl(0.0105, 0.0136, 0.0028, m.x, 0.0211, m.z, 28)); alu.push(cyl(0.0022, 0.0022, 0.012, m.x, 0.027, m.z, 10)); sil.push(cyl(0.0043, 0.0043, 0.0042, m.x, 0.031, m.z, 6));
    for (const k of [-0.0022, 0, 0.0022]) { const L = 0.066, g = new THREE.BoxGeometry(0.0014, 0.0012, L); g.translate(k, 0.0055, L / 2 + 0.02); g.rotateY(Math.atan2(m.x, m.z)); blk.push(g); }
  }
  blk.push(box(0.036, 0.004, 0.036, 0, 0.0125, 0), box(0.034, 0.0035, 0.034, 0, 0.0205, 0, 0.0), box(0.008, 0.003, 0.012, 0.008, 0.0238, 0.004), box(0.02, 0.005, 0.02, 0, 0.0145, 0.05), box(0.019, 0.019, 0.019, 0, 0.0195, -0.066), cyl(0.0015, 0.0015, 0.05, 0.006, 0.054, 0.078, 8), box(0.012, 0.014, 0.008, 0, 0.019, 0.079));
  const lens = new THREE.CylinderGeometry(0.007, 0.0075, 0.009, 20); lens.rotateX(Math.PI / 2 - 0.45); lens.translate(0, 0.0235, -0.0775);
  const glass = new THREE.SphereGeometry(0.0058, 16, 10); glass.translate(0, 0.0255, -0.0805);
  const ant = cyl(0.006, 0.006, 0.013, 0.006, 0.084, 0.078, 16); const strap = [box(0.0405, 0.0365, 0.014, 0, 0.0505, 0.018), box(0.0405, 0.0365, 0.014, 0, 0.0505, -0.022)];
  const M = (o) => new THREE.MeshStandardMaterial(o), N = (l) => mergeGeometries(l.map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv1'); return q; }));
  shared = {
    solid: [[N(frame), new THREE.MeshPhysicalMaterial({ map: carbon(), roughness: 0.5, clearcoat: 0.25, clearcoatRoughness: 0.4, specularIntensity: 0.35 })], [N(alu), M({ color: 0x2a2d30, metalness: 0.85, roughness: 0.32 })], [N(sil), M({ color: 0xc9ccd0, metalness: 0.95, roughness: 0.25 })], [N(blk), M({ color: 0x121416, roughness: 0.6 })], [lens, M({ color: 0x0c0d0e, roughness: 0.35, metalness: 0.4 })], [glass, new THREE.MeshPhysicalMaterial({ color: 0x0a1020, roughness: 0.03, clearcoat: 1 })], [box(0.038, 0.034, 0.076, 0, 0.0505, -0.002), M({ map: batteryLabel(), roughness: 0.55 })], [N(strap), M({ color: 0x1a1c1d, roughness: 0.95 })]],
    ant, props: [bladeGeo(1), bladeGeo(-1)], disc: new THREE.CircleGeometry(0.0645, 40).rotateX(-Math.PI / 2), discTex: discTexture(), led: box(0.026, 0.0045, 0.0015, 0, 0.0145, 0.0845),
  };
  return shared;
}

export class DroneModel {
  constructor(color = '#ff6a2b') {
    const S = parts(), g = (this.group = new THREE.Group()), body = new THREE.Group(); g.add(body);
    for (const [geo, mat] of S.solid) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; body.add(m); }
    this.propMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, transparent: true, opacity: 0.93, side: THREE.DoubleSide, clearcoat: 0.5 });
    this.antMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 }); this.ledMat = new THREE.MeshBasicMaterial({ color }); this.discMat = new THREE.MeshBasicMaterial({ color, map: S.discTex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    body.add(new THREE.Mesh(S.ant, this.antMat), new THREE.Mesh(S.led, this.ledMat));
    this.props = MOTORS.map((m) => {
      const p = new THREE.Mesh(S.props[m.spin > 0 ? 1 : 0], this.propMat), d = new THREE.Mesh(S.disc, this.discMat); p.castShadow = true;
      p.position.set(m.x, 0.0275, m.z); d.position.copy(p.position); d.position.y += 0.001; p.rotation.y = Math.random() * 6; body.add(p, d); return { p, d, dir: -m.spin };
    });
    this.lights = new DroneLights(); body.add(this.lights.group); this.setColor(color);
  }
  setColor(c) { this.propMat.color.set(c); this.antMat.color.set(c); this.discMat.color.set(c).lerp(new THREE.Color(1, 1, 1), 0.35); this.ledMat.color.set(c).multiplyScalar(0.6); this.lights?.setColor(c); }
  /** speed: mean motor speed in rad/s */
  update(dt, speed) {
    const fast = Math.min(1, speed / 700);
    for (const { p, d, dir } of this.props) { p.rotation.y += dir * Math.min(speed, 260 + speed * 0.05) * dt; p.visible = fast < 0.95; d.visible = fast > 0.1; }
    this.propMat.opacity = 0.93 - fast * 0.55; this.discMat.opacity = fast * 0.27;
  }
  dispose() { this.propMat.dispose(); this.antMat.dispose(); this.ledMat.dispose(); this.discMat.dispose(); this.lights.dispose(); this.lights.trail.removeFromParent(); }
}
