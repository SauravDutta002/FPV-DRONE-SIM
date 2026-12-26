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

/** Paint of the interceptor: white, so the pilot's colour can tint it, with panel lines, a dark collar and markings. */
function livery() {
  const c = document.createElement('canvas'); c.width = 512; c.height = 1024; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, 512, 1024);
  g.fillStyle = '#1b1c1e'; g.fillRect(0, 800, 512, 224); g.fillRect(0, 772, 512, 9); g.strokeStyle = 'rgba(0,0,0,.38)'; g.lineWidth = 2.5; for (const y of [236, 520, 742]) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); } for (const x of [64, 320]) { g.strokeRect(x, 560, 74, 120); for (const [a, b] of [[8, 8], [66, 8], [8, 112], [66, 112]]) { g.beginPath(); g.arc(x + a, 560 + b, 2.6, 0, 7); g.stroke(); } }
  g.fillStyle = 'rgba(0,0,0,.05)'; for (let i = 0; i < 260; i++) g.fillRect(Math.random() * 512, Math.random() * 790, 1 + Math.random() * 2, 6 + Math.random() * 40);
  g.fillStyle = '#fff'; g.font = '700 30px "Archivo Variable",sans-serif'; g.fillText('K-01', 90, 905); g.fillText('K-01', 346, 905);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
/**
 * Bullet-shaped interceptor. Its nose points along the thrust, so it stands on its tail to hover and lies down to go fast.
 * Same motor positions as the freestyle quad: only the looks differ, never the flight.
 */
let dart;
function interceptor() {
  if (dart) return dart;
  const V2 = (r, y) => new THREE.Vector2(r, y), prof = [V2(0.0005, -0.074), V2(0.016, -0.073), V2(0.025, -0.062), V2(0.0325, -0.035), V2(0.035, 0), V2(0.035, 0.1)]; for (let i = 1; i <= 16; i++) { const t = i / 16; prof.push(V2(0.035 * Math.sqrt(Math.max(0, 1 - t ** 2.1)) + 0.0002, 0.1 + 0.135 * t)); }
  const hull = new THREE.LatheGeometry(prof, 48), p = hull.attributes.position, uv = hull.attributes.uv; for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) + 0.074) / 0.309);
  const plain = (l) => mergeGeometries(l.map((g) => { const q = g.index ? g.toNonIndexed() : g; for (const k of ['uv', 'uv1']) q.deleteAttribute(k); return q; })), fins = [], pods = [], caps = [], metal = [];
  for (const m of MOTORS) {
    const R = Math.hypot(m.x, m.z), a = Math.atan2(-m.z, m.x), s = new THREE.Shape([V2(0.028, 0.07), V2(R - 0.004, 0.028), V2(R - 0.004, -0.028), V2(R * 0.72, -0.092), V2(R * 0.62, -0.092), V2(0.024, -0.056)]);
    const f = new THREE.ExtrudeGeometry(s, { depth: 0.0028, bevelEnabled: true, bevelSize: 0.0009, bevelThickness: 0.0009, bevelSegments: 1 }); f.translate(0, 0, -0.0014); f.rotateY(a); fins.push(f);
    const put = (g, y, l) => { g.translate(m.x, y, m.z); l.push(g); }; put(new THREE.CylinderGeometry(0.0145, 0.0145, 0.05, 24), 0.004, pods); const nose = new THREE.SphereGeometry(0.0145, 24, 10, 0, 6.2832, 0, Math.PI / 2); nose.scale(1, 1.7, 1); put(nose, 0.029, caps); put(new THREE.CylinderGeometry(0.0148, 0.0148, 0.006, 24), -0.012, caps); put(new THREE.CylinderGeometry(0.0125, 0.0105, 0.009, 24), -0.0255, metal); put(new THREE.CylinderGeometry(0.003, 0.003, 0.016, 10), -0.036, metal);
  }
  const eye = new THREE.SphereGeometry(0.0125, 20, 14); eye.translate(0, 0.176, -0.0215); const rim = new THREE.TorusGeometry(0.0125, 0.0022, 10, 28); rim.rotateX(-0.42); rim.translate(0, 0.177, -0.0285); const ant = new THREE.CylinderGeometry(0.0012, 0.0012, 0.05, 8); ant.translate(0, -0.05, 0.034); metal.push(ant);
  return (dart = { hull, map: livery(), fins: plain(fins), pods: plain(pods), caps: plain(caps), metal: plain([...metal, rim]), eye, dark: new THREE.MeshPhysicalMaterial({ color: 0x17191b, roughness: 0.42, clearcoat: 0.4, clearcoatRoughness: 0.35 }), steel: new THREE.MeshStandardMaterial({ color: 0x4a4e52, metalness: 0.9, roughness: 0.3 }), glass: new THREE.MeshPhysicalMaterial({ color: 0x0a1020, roughness: 0.03, clearcoat: 1 }) });
}

/**
 * Ducted camera drone: a ring round every propeller, painted in the pilot's colour, and an action camera on the nose.
 * Same motor positions as the others, so it flies the same.
 */
let whoop;
function cinewhoop() {
  if (whoop) return whoop;
  const V2 = (r, y) => new THREE.Vector2(r, y), put = (g, x, y, z) => { g.translate(x, y, z); return g; }, box = (w, h, d, x, y, z, ry = 0, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); if (ry) g.rotateY(ry); return put(g, x, y, z); }, cyl = (a, b, h, x, y, z, n = 20) => put(new THREE.CylinderGeometry(a, b, h, n), x, y, z);
  const plate = (pts, h, y) => { const g = new THREE.ExtrudeGeometry(new THREE.Shape(pts.map(([x, z]) => V2(x, -z))), { depth: h, bevelEnabled: true, bevelSize: 0.0006, bevelThickness: 0.0006, bevelSegments: 1 }); g.rotateX(-Math.PI / 2); return put(g, 0, y, 0); };
  const plain = (l) => mergeGeometries(l.map((g) => { const q = g.index ? g.toNonIndexed() : g; q.deleteAttribute('uv1'); return q; })), shell = [], liner = [], dark = [], alu = [], carbonParts = [];
  // Outer skin with a rolled upper lip, then the smooth inside wall the air runs along
  const skin = [V2(0.0695, -0.013), V2(0.0728, -0.012), V2(0.074, -0.006), V2(0.0742, 0.012), V2(0.0752, 0.023), V2(0.0758, 0.0275)]; for (let i = 0; i <= 8; i++) { const a = i / 8 * Math.PI; skin.push(V2(0.0719 + 0.0039 * Math.cos(a), 0.029 + 0.0042 * Math.sin(a))); }
  for (const m of MOTORS) {
    const s = new THREE.LatheGeometry(skin, 56); shell.push(put(s, m.x, 0, m.z)); const l = new THREE.LatheGeometry([V2(0.068, 0.029), V2(0.0668, 0.018), V2(0.0668, -0.005), V2(0.0695, -0.013)], 56); liner.push(put(l, m.x, 0, m.z));
    for (let k = 0; k < 3; k++) { const a = k * 2.0944 + Math.atan2(-m.x, -m.z), L = 0.055; const g = new THREE.BoxGeometry(0.0035, 0.007, L); g.translate(0, 0, L / 2 + 0.012); g.rotateY(a); liner.push(put(g, m.x, -0.006, m.z)); }
    dark.push(cyl(0.0135, 0.0145, 0.005, m.x, -0.0055, m.z, 28)); alu.push(cyl(0.0125, 0.0125, 0.0105, m.x, 0.0022, m.z, 28), cyl(0.0022, 0.0022, 0.012, m.x, 0.0135, m.z, 10), cyl(0.0043, 0.0043, 0.0042, m.x, 0.02, m.z, 6));
    for (const [x, z] of [[1, 1], [-1, -1]]) dark.push(cyl(0.004, 0.0035, 0.009, m.x + x * 0.05 * Math.sign(m.x), -0.0165, m.z + z * 0.05 * Math.sign(m.z), 10));        // rubber feet
  }
  const deck = [[-0.02, -0.068], [0.02, -0.068], [0.026, -0.03], [0.016, 0], [0.026, 0.03], [0.02, 0.072], [-0.02, 0.072], [-0.026, 0.03], [-0.016, 0], [-0.026, -0.03]]; carbonParts.push(plate(deck, 0.0022, -0.003), plate(deck, 0.002, 0.034));
  for (const [x, z] of [[0.017, -0.06], [-0.017, -0.06], [0.017, 0.062], [-0.017, 0.062], [0.02, 0.028], [-0.02, 0.028]]) alu.push(cyl(0.0026, 0.0026, 0.036, x, 0.0165, z, 10)); dark.push(box(0.034, 0.004, 0.034, 0, 0.008, 0.012), box(0.034, 0.0035, 0.034, 0, 0.016, 0.012), box(0.02, 0.02, 0.018, 0, 0.0135, -0.062), box(0.028, 0.012, 0.014, 0, 0.012, 0.056));
  // Tilted soft mount and the camera that does the filming
  dark.push(box(0.05, 0.012, 0.032, 0, 0.042, -0.05, 0, 0.32), box(0.062, 0.044, 0.026, 0, 0.066, -0.055, 0, 0.32)); alu.push(box(0.0635, 0.003, 0.0265, 0, 0.0885, -0.0477, 0, 0.32)); const eye = [cyl(0.0135, 0.0145, 0.009, 0, 0, 0, 28)]; for (const g of eye) { g.rotateX(-Math.PI / 2 + 0.32); put(g, 0.0135, 0.0745, -0.0715); } dark.push(...eye);
  const lens = new THREE.SphereGeometry(0.0112, 22, 12); lens.scale(1, 1, 0.42); lens.rotateX(0.32); put(lens, 0.0135, 0.0757, -0.0757); const front = new THREE.SphereGeometry(0.0062, 16, 10); put(front, 0, 0.016, -0.0715); dark.push(box(0.02, 0.014, 0.001, -0.014, 0.0745, -0.0705, 0, 0.32));
  for (const s of [-1, 1]) { const a = cyl(0.0012, 0.0012, 0.052, 0, 0.026, 0, 8); a.rotateZ(-s * 0.42); dark.push(put(a, s * 0.012, 0.03, 0.074)); const t = cyl(0.0042, 0.0042, 0.012, 0, 0.056, 0, 12); t.rotateZ(-s * 0.42); shell.push(put(t, s * 0.012, 0.03, 0.074)); }
  return (whoop = { shell: plain(shell), liner: plain(liner), dark: plain(dark), alu: plain(alu), carbon: plain(carbonParts), glass: plain([lens, front]), pack: box(0.036, 0.03, 0.07, 0, 0.0525, 0.022), strap: plain([box(0.0385, 0.0325, 0.013, 0, 0.0525, 0.036), box(0.0385, 0.0325, 0.013, 0, 0.0525, 0.004)]), black: new THREE.MeshStandardMaterial({ color: 0x121416, roughness: 0.62, side: THREE.DoubleSide }) });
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
  constructor(color = '#f0402c') {
    const S = parts(), g = (this.group = new THREE.Group()), body = (this.quad = new THREE.Group()), D = interceptor(), dartBody = (this.dart = new THREE.Group()), W = cinewhoop(), duct = (this.duct = new THREE.Group()); g.add(body, dartBody, duct); this.bodies = { interceptor: dartBody, freestyle: body, cinewhoop: duct };
    for (const [geo, mat] of S.solid) { const m = new THREE.Mesh(geo, mat); m.castShadow = true; m.receiveShadow = true; body.add(m); }
    this.propMat = new THREE.MeshPhysicalMaterial({ color, roughness: 0.25, transparent: true, opacity: 0.93, side: THREE.DoubleSide, clearcoat: 0.5 });
    this.antMat = new THREE.MeshStandardMaterial({ color, roughness: 0.5 }); this.ledMat = new THREE.MeshBasicMaterial({ color }); this.discMat = new THREE.MeshBasicMaterial({ color, map: S.discTex, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false });
    body.add(new THREE.Mesh(S.ant, this.antMat), new THREE.Mesh(S.led, this.ledMat));
    this.props = MOTORS.map((m) => {
      const p = new THREE.Mesh(S.props[m.spin > 0 ? 1 : 0], this.propMat), d = new THREE.Mesh(S.disc, this.discMat); p.castShadow = true;
      p.position.set(m.x, 0.0275, m.z); d.position.copy(p.position); d.position.y += 0.001; p.rotation.y = Math.random() * 6; body.add(p, d); return { p, d, dir: -m.spin };
    });
    this.paint = new THREE.MeshPhysicalMaterial({ color, map: D.map, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.14, envMapIntensity: 0.75 }); this.trim = new THREE.MeshPhysicalMaterial({ color, roughness: 0.32, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    for (const [geo, mat] of [[D.hull, this.paint], [D.caps, this.trim], [D.fins, D.dark], [D.pods, D.dark], [D.metal, D.steel], [D.eye, D.glass]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; dartBody.add(m); }
    const [carbonMat, aluMat, , , , glassMat, packMat, strapMat] = S.solid.map((e) => e[1]); this.duct_ = new THREE.MeshPhysicalMaterial({ color, roughness: 0.34, clearcoat: 0.75, clearcoatRoughness: 0.18, envMapIntensity: 0.8 });
    for (const [geo, mat] of [[W.shell, this.duct_], [W.liner, W.black], [W.dark, W.black], [W.alu, aluMat], [W.carbon, carbonMat], [W.glass, glassMat], [W.pack, packMat], [W.strap, strapMat]]) { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; duct.add(m); }
    this.lights = new DroneLights(); g.add(this.lights.group); this.setKind('interceptor'); this.setColor(color);
  }
  /** interceptor, freestyle or cinewhoop. The propellers move across: behind the pods, on top of the arms, or inside the ducts. */
  setKind(k) {
    if (!this.bodies[k]) k = 'interceptor'; if (k === this.kind) return; this.kind = k; const dart = k === 'interceptor'; this.dart.position.y = this.lights.group.position.y = dart ? 0.058 : 0;   // stands on its fin tips
    for (const n in this.bodies) this.bodies[n].visible = n === k;
    for (const { p, d } of this.props) { this.bodies[k].add(p, d); p.position.y = { interceptor: -0.04, freestyle: 0.0275, cinewhoop: 0.0145 }[k]; d.position.y = p.position.y + 0.001; } this.lights.setKind(k); if (this.color) this.setColor(this.color);
  }
  setColor(c) { this.color = c; const plain = this.kind !== 'freestyle'; this.propMat.color.set(plain ? '#1d1f21' : c); this.discMat.color.set(plain ? '#8d8a86' : c).lerp(new THREE.Color(1, 1, 1), plain ? 0 : 0.35); this.duct_.color.set(c).multiplyScalar(0.55); this.antMat.color.set(c); this.paint.color.set(c).multiplyScalar(0.5); this.trim.color.set(c).multiplyScalar(0.5); this.ledMat.color.set(c).multiplyScalar(0.6); this.lights?.setColor(c); }
  /** speed: mean motor speed in rad/s */
  update(dt, speed) {
    const fast = Math.min(1, speed / 700);
    for (const { p, d, dir } of this.props) { p.rotation.y += dir * Math.min(speed, 260 + speed * 0.05) * dt; p.visible = fast < 0.95; d.visible = fast > 0.1; }
    this.propMat.opacity = 0.93 - fast * 0.55; this.discMat.opacity = fast * 0.27;
  }
  dispose() { this.propMat.dispose(); this.paint.dispose(); this.trim.dispose(); this.duct_.dispose(); this.antMat.dispose(); this.ledMat.dispose(); this.discMat.dispose(); this.lights.dispose(); this.lights.trail.removeFromParent(); }
}
