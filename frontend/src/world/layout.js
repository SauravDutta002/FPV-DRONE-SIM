import { fbm, rng, spline } from '../core/math.js';
import { HALF, LAKE, WATER } from './terrain.js';

/* Pure data for everything standing on the terrain. Rendering and collision both read from this. */

/** Spacing of launch mats, m. */
export const GRID = 2.2;
export const SUMMIT = { x: -760, z: -280, h: 194, yaw: -1.924 };

// Gate: [x, z, height above surface (centre of opening), kind, yaw override (deg)]
/** view: where the menu looks from, and what it looks at. */
export const LOCATIONS = [
  {
    id: 'mussoorie', view: [[-300, 985, -470], [-900, 900, 150]], map: 'mussoorie', name: 'Mussoorie', kind: 'free',
    blurb: 'Lift off from Gun Hill, over the Mall and the Doon valley.',
    spawn: { x: -345, z: -408, yaw: 2.9 }, gates: [],
  },
  {
    id: 'shimla', view: [[1366, 787, -196], [1480, 762, -90]], map: 'shimla', name: 'Shimla', kind: 'free',
    blurb: 'From the Ridge past Christ Church, up to Jakhoo and the toy train.',
    spawn: { x: 1392, z: -128, yaw: -2.0 }, gates: [],
  },
  {
    id: 'rishikesh', view: [[1470, 38, -1205], [1600, 14, -1296]], map: 'rishikesh', name: 'Rishikesh', kind: 'free',
    blurb: 'Dive under Lakshman Jhula and follow the Ganga past Ram Jhula to Triveni Ghat.',
    spawn: { x: 1240, z: -1115, yaw: -1.05 }, gates: [],
  },
  {
    id: 'raiwala', view: [[1180, 120, 900], [2000, 20, -500]], map: 'raiwala', name: 'Raiwala', kind: 'free',
    blurb: 'The real town, house by house, with the Ganga, the Song and the railway.',
    spawn: { x: 1645, z: 539, yaw: -0.5 }, gates: [],
  },
  {
    id: 'meadow', view: [[-26, 14, 62], [14, 6, -40]], map: 'valley', name: 'Meadow circuit', kind: 'race', laps: 3,
    blurb: 'Thirteen gates on a mown floor. Tight, flat, fast.',
    spawn: { x: 0, z: 52, yaw: 0 },
    gates: [
      [0, 25, 1.9, 'start'], [6, -42, 1.9, 'gate'], [40, -72, 1.9, 'gate'], [80, -55, 1.9, 'gate'], [97, -10, 5.4, 'tower'],
      [66, 28, 1.9, 'gate'], [32, 2, 1.9, 'gate'], [-36, -38, 4.2, 'ring'], [-76, -62, 1.9, 'gate'], [-100, -18, 5.4, 'tower'],
      [-86, 30, 1.9, 'gate'], [-54, 66, 1.9, 'gate'], [-15, 74, 3.4, 'ring'],
    ],
  },
  {
    id: 'ridge', view: [[330, 32, -20], [392, 10, -240]], map: 'valley', name: 'Lake and ridge run', kind: 'race', laps: 2,
    blurb: 'Nearly two kilometres. Under the bridge, up past the turbines.',
    spawn: { x: 122, z: -172, yaw: -0.85 },
    gates: [
      [143, -190, 2.6, 'start'], [250, -232, 3, 'ring'], [380, -262, 4.2, 'ring'], [505, -318, 5, 'ring'], [562, -291, 9, 'ring'], [612, -262, 10, 'ring'],
      [676, -120, 6, 'ring'], [668, 40, 8, 'ring'], [590, 170, 7, 'ring'], [450, 215, 5, 'ring'], [310, 165, 4, 'ring'],
      [205, 60, 3.6, 'ring'], [140, -80, 3.2, 'ring'], [100, -168, 3.2, 'ring'],
    ],
  },
  {
    id: 'works', view: [[-335, 36, 385], [-405, 16, 295]], map: 'valley', name: 'Concrete works', kind: 'free',
    blurb: 'An abandoned plant with gaps, stairwells and a crane to dive.',
    spawn: { x: -400, z: 372, yaw: 0 }, gates: [],
  },
  {
    id: 'summit', view: [[-744, 204, -256], [-900, 164, -420]], map: 'valley', name: 'Summit cruise', kind: 'free',
    blurb: 'Launch from a mountain hut and surf the ridgelines together.',
    spawn: { x: -757.2, z: -279, yaw: SUMMIT.yaw }, gates: [],
  },
];

/** Gravel roads between the locations. */
export const ROADS = [
  [[-400, 0, 385], [-345, 0, 398], [-270, 0, 330], [-205, 0, 235], [-120, 0, 165], [-20, 0, 150], [70, 0, 146], [160, 0, 110], [260, 0, 55], [340, 0, 0], [380, 0, -52]],
  [[-205, 0, 235], [-215, 0, 120], [-185, 0, 10], [-200, 0, -120], [-150, 0, -250], [-40, 0, -330], [90, 0, -420], [230, 0, -500], [380, 0, -505], [380, 0, -468]],
].map((r) => spline(r, false, 24));

export function buildGates(loc, terrain) {
  const g = loc.gates, n = g.length;
  return g.map(([x, z, h, kind, yawDeg], i) => {
    const a = g[(i + n - 1) % n], b = g[(i + 1) % n];
    // Face along the average of the incoming and outgoing directions
    const l1 = Math.hypot(x - a[0], z - a[1]), l2 = Math.hypot(b[0] - x, b[1] - z);
    const dx = (x - a[0]) / l1 + (b[0] - x) / l2, dz = (z - a[1]) / l1 + (b[1] - z) / l2;
    const yaw = yawDeg !== undefined ? yawDeg * Math.PI / 180 : Math.atan2(-dx, -dz);
    const base = terrain.surface(x, z);
    const size = kind === 'ring' ? 2.6 : kind === 'start' ? 3 : kind === 'tower' ? 1.5 : 1.6;
    return { i, x, z, y: base + h, base, ground: terrain.height(x, z), kind, yaw, size, fx: -Math.sin(yaw), fz: -Math.cos(yaw) };
  });
}

/** Solid parts of one gate. half = inner half-size. */
export function gateSolids(g) {
  const out = [], c = Math.cos(g.yaw), s = Math.sin(g.yaw);
  const box = (lx, y, w, h, d = 0.18) => out.push({ k: 'box', x: g.x + lx * c, y, z: g.z - lx * s, w, h, d, yaw: g.yaw });
  if (g.kind === 'ring') {
    const N = 20, R = g.size + 0.14;
    for (let i = 0; i < N; i++) {
      const p = (j) => { const a = j / N * Math.PI * 2; return [g.x + Math.cos(a) * R * c, g.y + Math.sin(a) * R, g.z - Math.cos(a) * R * s]; };
      out.push({ k: 'cap', a: p(i), b: p(i + 1), r: 0.12 });
    }
    const foot = g.y - R;
    if (foot > g.ground + 0.2) out.push({ k: 'cap', a: [g.x, Math.max(g.ground, WATER - 3) - 0.3, g.z], b: [g.x, foot, g.z], r: 0.07 });
    return out;
  }
  const S = g.size, W = 0.34, lo = g.y - S, hi = g.y + S;
  const tall = hi + W - g.base + 0.2;
  box(-S - W / 2, g.base - 0.2 + tall / 2, W, tall);
  box(S + W / 2, g.base - 0.2 + tall / 2, W, tall);
  box(0, hi + W / 2, S * 2, W * (g.kind === 'start' ? 2.4 : 1) * 1, 0.18);
  if (g.kind === 'start') out[out.length - 1].y = hi + W * 1.2;
  if (g.kind === 'tower') box(0, lo - W / 2, S * 2, W);
  return out;
}

export function trackLine(loc, gates) {
  return spline(gates.map((g) => [g.x, g.y, g.z]), true, 18);
}

/** Buildings, bridge, props. m = render material, solid:false = visual only. */
export function buildStructures(t) {
  const out = [], R = rng(77);
  const box = (m, x, y, z, w, h, d, yaw = 0, color = 0xffffff, solid = true) => out.push({ k: 'box', m, x, y, z, w, h, d, yaw, color, solid });
  const cyl = (m, x, z, y0, y1, r, color = 0xffffff, solid = true, rTop = r) => out.push({ k: 'cyl', m, x, z, y0, y1, r, rTop, color, solid });
  const cap = (m, a, b, r, color = 0xffffff, solid = true) => out.push({ k: 'cap', m, a, b, r, color, solid });

  // ---------- Race venue ----------
  const V = 8;
  // Launch mats, four to a grid, at every location
  for (const { spawn: p, id } of LOCATIONS.filter((l) => l.map === 'valley')) for (let i = 0; i < 4; i++) {
    const o = (i - 1.5) * GRID, x = p.x + o * Math.cos(p.yaw), z = p.z - o * Math.sin(p.yaw);
    box('mat', x, (id === 'summit' ? SUMMIT.h : t.height(x, z)) + 0.03, z, 1.5, 0.07, 1.5, p.yaw, i % 2 ? 0x2b2f33 : 0x202427);
  }
  const tent = (x, z, w, d, yaw, col) => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const lx = a * w / 2, lz = b * d / 2;
      cyl('steel', x + lx * c + lz * s, z - lx * s + lz * c, V, V + 2.7, 0.05, 0xd8d8d8);
    }
    out.push({ k: 'roof', m: 'fabric', x, y: V + 2.7, z, w: w + 0.4, h: 1.3, d: d + 0.4, yaw, color: col });
    out.push({ k: 'box', x, y: V + 3.1, z, w, h: 0.8, d, yaw, solid: true, hidden: true });
  };
  tent(-9, 62, 5, 4, 0, 0xe9e4d6); tent(-3.5, 62, 5, 4, 0, 0xd9501e); tent(9, 62, 5, 4, 0, 0xe9e4d6);
  for (const x of [-10, -4.4, 8]) { box('wood', x, V + 0.75, 62.4, 2.4, 0.06, 0.8, 0, 0xb39367); box('wood', x - 1, V + 0.36, 62.4, 0.06, 0.72, 0.7, 0, 0x6e5a40); box('wood', x + 1, V + 0.36, 62.4, 0.06, 0.72, 0.7, 0, 0x6e5a40); }
  // Grandstand
  for (let i = 0; i < 7; i++) box('metal', 24, V + 0.25 + i * 0.45, 84 + i * 0.9, 34, 0.16, 0.9, 0, i % 2 ? 0xc6cac6 : 0xaeb4b1);
  for (let x = 8; x <= 40; x += 8) { cap('steel', [x, V, 90.5], [x, V + 7.2, 90.8], 0.12, 0x5a625f); cap('steel', [x, V, 84], [x, V + 3, 90], 0.08, 0x5a625f); cap('steel', [x, V + 7.2, 90.8], [x, V + 6.2, 83], 0.1, 0x5a625f); }
  box('metal', 24, V + 6.9, 87, 35, 0.12, 8.6, 0, 0xd9501e);
  // Floodlight masts
  for (const [x, z] of [[-122, -84], [122, -84], [122, 74], [-122, 74]]) {
    cyl('steel', x, z, V - 1, V + 22, 0.28, 0x9aa3a0, true, 0.16);
    box('steel', x, V + 22.4, z, 4.4, 1.9, 0.3, Math.atan2(x, z), 0x3b4240);
    out.push({ k: 'lamp', x, y: V + 22.4, z, yaw: Math.atan2(x, z) });
  }
  // Tyre stacks and barriers
  for (const [x, z] of [[52, -30], [52, -24], [-52, -8], [-60, 4], [14, -14], [-14, 32]]) for (let i = 0; i < 3; i++) cyl('rubber', x, z, V + i * 0.27, V + 0.25 + i * 0.27, 0.42, 0x1c1e1f, i === 0);

  // ---------- Suspension bridge ----------
  const bx = 380, z0 = -452, z1 = -68, deck = 13.4;
  for (let z = z0; z < z1; z += 16) box('asphalt', bx, deck - 0.4, z + 8, 9, 0.8, 16, 0, 0x8b8d8a);
  for (const sx of [-4.3, 4.3]) {
    box('steel', bx + sx, deck - 1.3, (z0 + z1) / 2, 0.4, 1.4, z1 - z0, 0, 0x9c3a22);
    box('steel', bx + sx, deck + 1.05, (z0 + z1) / 2, 0.1, 0.1, z1 - z0, 0, 0xb34a2c);
    for (let z = z0; z <= z1; z += 8) box('steel', bx + sx, deck + 0.5, z, 0.09, 1.1, 0.09, 0, 0xb34a2c, false);
  }
  const tw = [-345, -175], top = deck + 31;
  for (const z of tw) {
    for (const sx of [-5.4, 5.4]) box('steel', bx + sx, (top - 18) / 2, z, 1.5, top + 18, 2.4, 0, 0xb34a2c);
    for (const y of [deck - 3, deck + 9, deck + 19, top - 1.5]) box('steel', bx, y, z, 10, 1.4, 1.5, 0, 0xb34a2c);
    box('concrete', bx, -7, z, 18, 17, 9, 0, 0xc9c6bd);
  }
  const cable = (z) => {
    if (z < tw[0]) return deck + 1 + (top - deck - 1) * ((z - z0) / (tw[0] - z0)) ** 1.35;
    if (z > tw[1]) return deck + 1 + (top - deck - 1) * ((z1 - z) / (z1 - tw[1])) ** 1.35;
    const u = (z - (tw[0] + tw[1]) / 2) / ((tw[1] - tw[0]) / 2);
    return deck + 3 + (top - deck - 3) * u * u;
  };
  for (const sx of [-4.6, 4.6]) for (let z = z0; z < z1; z += 8) {
    cap('steel', [bx + sx, cable(z), z], [bx + sx, cable(Math.min(z + 8, z1)), Math.min(z + 8, z1)], 0.17, 0xb34a2c);
    if (cable(z) > deck + 2) cap('steel', [bx + sx, deck, z], [bx + sx, cable(z), z], 0.045, 0x7d3826);
  }

  // ---------- Wind turbines ----------
  for (const [x, z, h] of [[700, -20, 62], [735, 120, 66], [640, 235, 62], [560, 330, 60]]) {
    const y = t.height(x, z);
    cyl('paint', x, z, y - 3, y + h, 1.9, 0xe8e8e4, true, 1.1);
    out.push({ k: 'turbine', x, y: y + h + 1, z, yaw: -1.9, len: 27 });
    cyl('concrete', x, z, y - 3, y + 0.5, 4.2, 0xb8b5ad);
  }

  // ---------- Concrete works ----------
  const wx = -400, wz = 300, wy = 10, GR = [0xb9b4a8, 0xa9a59a, 0xc2bdb1];
  const g = () => GR[Math.floor(R() * 3)];
  // Frame building: 6 x 4 bays of 7 m, five storeys, with holes
  const bay = 7, fl = 4.2, nx = 6, nz = 4, ox = wx - 21, oz = wz - 50;
  const holes = new Set(['1:2:1', '1:2:2', '2:2:1', '2:2:2', '3:2:1', '3:2:2', '4:2:1', '4:2:2', '5:2:1', '2:5:0', '3:4:3', '4:0:0', '4:0:1', '5:5:3', '5:4:3', '5:0:0', '5:5:0']);
  for (let i = 0; i <= nx; i++) for (let j = 0; j <= nz; j++) {
    const hgt = (i === 0 && j < 2) || (i === nx && j === nz) ? fl * 3.6 : fl * 5;
    box('concrete', ox + i * bay, wy + hgt / 2 - 0.5, oz + j * bay, 0.55, hgt + 1, 0.55, 0, g());
  }
  for (let f = 1; f <= 5; f++) for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    if (holes.has(`${f}:${i}:${j}`)) continue;
    box('concrete', ox + (i + 0.5) * bay, wy + f * fl, oz + (j + 0.5) * bay, bay, 0.32, bay, 0, g());
  }
  for (let f = 0; f < 5; f++) {
    const y = wy + f * fl;
    for (let i = 0; i < nx; i++) for (const j of [0, nz]) {
      const q = R();
      if (q < 0.42) continue;
      const cx = ox + (i + 0.5) * bay, cz = oz + j * bay;
      if (q < 0.7) box('concrete', cx, y + 0.65, cz, bay - 0.55, 1, 0.22, 0, g());
      else { // wall with a window
        box('concrete', cx, y + 0.6, cz, bay - 0.55, 0.9, 0.22, 0, g()); box('concrete', cx, y + 3.65, cz, bay - 0.55, 0.8, 0.22, 0, g());
        box('concrete', cx - 2.45, y + 2.15, cz, 1.5, 2.3, 0.22, 0, g()); box('concrete', cx + 2.45, y + 2.15, cz, 1.5, 2.3, 0.22, 0, g());
      }
    }
    for (let j = 0; j < nz; j++) if (R() > 0.5) box('concrete', ox + nx * bay, y + 2.1, oz + (j + 0.5) * bay, 0.22, 3.9, bay - 0.55, 0, g());
  }
  // Silos with catwalk
  for (let i = 0; i < 3; i++) {
    cyl('concrete', wx + 46, wz - 40 + i * 12.5, wy - 1, wy + 27, 5.2, GR[i]);
    cyl('metal', wx + 46, wz - 40 + i * 12.5, wy + 27, wy + 29.4, 5.3, 0x8f9692, true, 1.2);
  }
  box('metal', wx + 40, wy + 24, wz - 27.5, 1.6, 0.14, 36, 0, 0x7a6248);
  // Shed: open ends, trusses, skylight gaps
  const sx = wx - 48, sz = wz + 22;
  for (let k = 0; k <= 6; k++) {
    const x = sx - 24 + k * 8;
    for (const s of [-1, 1]) { box('steel', x, wy + 3.6, sz + s * 9, 0.35, 8.2, 0.35, 0, 0x6b4a35); cap('steel', [x, wy + 7.7, sz + s * 9], [x, wy + 11, sz], 0.13, 0x6b4a35); }
    cap('steel', [x, wy + 7.7, sz - 9], [x, wy + 7.7, sz + 9], 0.1, 0x6b4a35);
  }
  for (let k = 0; k < 6; k++) for (const s of [-1, 1]) {
    if (k !== 2 && !(k === 4 && s > 0)) out.push({ k: 'slope', m: 'metal', x: sx - 20 + k * 8, y: wy + 9.5, z: sz + s * 4.6, w: 7.9, h: 0.1, d: 9.9, pitch: s * 0.351, color: R() > 0.5 ? 0x7f8f8c : 0x8d7a66 });
    if (R() > 0.3) box('metal', sx - 20 + k * 8, wy + 5.4, sz + s * 9.1, 7.7, 4, 0.1, 0, R() > 0.5 ? 0x7f8f8c : 0x99806a);
  }
  // Chimney and tower crane
  cyl('brick', wx - 62, wz - 34, wy - 2, wy + 52, 2.9, 0xa8614a, true, 1.9);
  const cx = wx + 14, cz = wz + 34, ch = 46;
  for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) cap('steel', [cx + a, wy, cz + b], [cx + a, wy + ch, cz + b], 0.13, 0xd9a520);
  for (let y = 0; y < ch; y += 2.5) {
    const f = (y / 2.5) % 2 ? 1 : -1;
    for (const s of [-1, 1]) { cap('steel', [cx - f, wy + y, cz + s], [cx + f, wy + y + 2.5, cz + s], 0.06, 0xd9a520); cap('steel', [cx + s, wy + y, cz - f], [cx + s, wy + y + 2.5, cz + f], 0.06, 0xd9a520); }
  }
  box('steel', cx + 1.8, wy + ch + 1, cz, 1.7, 2, 1.8, 0, 0xe8e2d0);
  for (const [dy, dz] of [[2.4, -0.7], [2.4, 0.7], [3.9, 0]]) cap('steel', [cx - 42, wy + ch + dy, cz + dz], [cx + 15, wy + ch + dy, cz + dz], 0.11, 0xd9a520);
  for (let x = -42; x < 15; x += 2.4) for (const s of [-0.7, 0.7]) cap('steel', [cx + x, wy + ch + 2.4, cz + s], [cx + x + 1.2, wy + ch + 3.9, cz], 0.045, 0xd9a520, false);
  box('concrete', cx + 13, wy + ch + 1.2, cz, 3, 2.4, 1.6, 0, 0x9d998f);
  cap('steel', [cx, wy + ch, cz], [cx, wy + ch + 9, cz], 0.2, 0xd9a520);
  cap('steel', [cx, wy + ch + 9, cz], [cx - 30, wy + ch + 3.9, cz], 0.05, 0x3a3a3a); cap('steel', [cx, wy + ch + 9, cz], [cx + 13, wy + ch + 3.9, cz], 0.05, 0x3a3a3a);
  cap('steel', [cx - 30, wy + ch + 2.4, cz], [cx - 30, wy + 24, cz], 0.04, 0x2a2a2a);
  box('steel', cx - 30, wy + 23.4, cz, 0.7, 1.2, 0.4, 0, 0xd9501e);
  // Containers
  const CC = [0x9b3b26, 0x2f5d6b, 0xb98a2e, 0x49604a, 0x7d7f7c, 0x274257];
  for (const [x, z, y, yaw] of [[-36, 52, 0, 0.2], [-29, 56, 0, 0.2], [-33, 54, 1, 0.5], [26, 58, 0, -0.3], [34, 48, 0, 1.2], [26, 57.5, 1, -0.22], [60, 20, 0, 1.5], [63.6, 20, 0, 1.55], [62, 20, 1, 1.4], [62, 20, 2, 1.62], [-5, 6, 0, 0.9]])
    box('container', wx + x, wy + 1.3 + y * 2.6, wz + z, 6.06, 2.59, 2.44, yaw, CC[Math.floor(R() * CC.length)]);
  // Concrete pipes to thread
  for (const [x, z, yaw] of [[6, 14, 0.4], [12, 17, 0.4], [-14, 50, 1.3]]) out.push({ k: 'pipe', m: 'concrete', x: wx + x, y: wy + 1.45, z: wz + z, r: 1.4, len: 5, yaw, color: 0xb9b4a8 });

  // ---------- Summit hut ----------
  const hy = SUMMIT.h, ya = SUMMIT.yaw, cs = Math.cos(ya), sn = Math.sin(ya);
  const L = (x, z) => [SUMMIT.x + x * cs + z * sn, SUMMIT.z - x * sn + z * cs];
  const hut = L(3, 9);
  box('stone', hut[0], hy + 0.3, hut[1], 8.6, 1.2, 6.2, ya, 0x8d8a83);
  box('wood', hut[0], hy + 2.2, hut[1], 8, 2.8, 5.6, ya, 0x6b4a30);
  for (const x of [0.6, 5.4]) { const w = L(x, 6.17); box('glass', w[0], hy + 2.3, w[1], 1.3, 1.1, 0.08, ya, 0xffd9a0, false); }
  { const d = L(3, 6.17); box('wood', d[0], hy + 1.85, d[1], 0.95, 2, 0.08, ya, 0x2f4a3c, false); }
  out.push({ k: 'roof', m: 'metal', x: hut[0], y: hy + 3.6, z: hut[1], w: 9.6, h: 2.6, d: 7.6, yaw: ya, color: 0x4a4f4e, gable: true });
  out.push({ k: 'box', x: hut[0], y: hy + 4.3, z: hut[1], w: 8.4, h: 1.4, d: 4, yaw: ya, solid: true, hidden: true });
  { const c = L(5.4, 10.6); box('stone', c[0], hy + 5.2, c[1], 0.9, 2.6, 0.9, ya, 0x7d7a74); }
  const mast = L(-9, 7);
  cyl('steel', mast[0], mast[1], hy - 1, hy + 15, 0.09, 0xb8bcb8);
  for (const y of [6, 10, 14]) box('steel', mast[0], hy + y, mast[1], 1.4, 0.05, 0.05, ya, 0xb8bcb8, false);

  // Collision proxies for shapes that are not a single primitive
  for (const s of out.slice()) {
    if (s.k === 'pipe') {
      const N = 14, c = Math.cos(s.yaw), n = Math.sin(s.yaw);
      for (let i = 0; i < N; i++) {
        const a = i / N * Math.PI * 2, ox2 = Math.cos(a) * s.r, y = s.y + Math.sin(a) * s.r;
        const P = (l) => [s.x + ox2 * c + l * n, y, s.z - ox2 * n + l * c];
        out.push({ k: 'cap', a: P(-s.len / 2), b: P(s.len / 2), r: 0.1, solid: true, hidden: true });
      }
    }
    if (s.k === 'slope') for (let i = -4; i <= 4; i++) {
      const u = i * 1.15, y = s.y - Math.sin(s.pitch) * u, z = s.z + Math.cos(s.pitch) * u;
      out.push({ k: 'box', x: s.x, y, z, w: s.w, h: 0.42, d: 1.16, yaw: 0, solid: true, hidden: true });
    }
  }
  return out;
}

/** Pines, larches and boulders, kept clear of courses and buildings. */
export function buildFlora(t, density = 1) {
  const R = rng(4242), trees = [], rocks = [];
  const lines = LOCATIONS.filter((l) => l.gates.length && l.id !== 'meadow').map((l) => {
    // Keep both the racing line and the straight line between gates open
    const g = buildGates(l, t), out = trackLine(l, g).filter((_, i) => i % 4 === 0);
    g.forEach((a, i) => { const b = g[(i + 1) % g.length]; for (let k = 0; k < 1; k += 0.06) out.push([a.x + (b.x - a.x) * k, 0, a.z + (b.z - a.z) * k]); });
    return out;
  });
  lines.push(...ROADS);
  const clear = (x, z, d) => {
    if (Math.hypot(x, z) < 138) return false;
    if (Math.abs(x + 400) < 82 && Math.abs(z - 300) < 88) return false;
    if (Math.hypot(x - SUMMIT.x, z - SUMMIT.z) < 24) return false;
    if (Math.abs(x - 380) < 13 && z > -500 && z < -20) return false;
    for (const l of lines) for (const p of l) if ((p[0] - x) ** 2 + (p[2] - z) ** 2 < d * d) return false;
    return true;
  };
  const M = Math.round(230000 * density);
  for (let i = 0; i < M; i++) {
    const x = (R() * 2 - 1) * (HALF - 60), z = (R() * 2 - 1) * (HALF - 60), s = R(), c = R(), yaw = R() * 6.28;
    const grove = fbm(x / 130, z / 130, 3, 61);
    if (grove < 0.03 + (s - 0.5) * 0.26) continue;
    const h = t.height(x, z);
    if (h < 2.2 || h > 205 + grove * 90) continue;
    if (t.normal(x, z)[1] < 0.77 || !clear(x, z, 10)) continue;
    const larch = fbm(x / 85, z / 85, 2, 99) + (c - 0.5) * 0.3 > 0.12;
    const high = 1 - 0.45 * Math.max(0, h - 90) / 130;
    trees.push({ x, y: h - 0.25, z, h: (4 + 17 * (c * 0.4 + s * 0.6) ** 1.25) * high, yaw, larch, c });
  }
  for (let i = 0; i < 2600 * density; i++) {
    const x = (R() * 2 - 1) * (HALF - 60), z = (R() * 2 - 1) * (HALF - 60), s = R() ** 3, yaw = R() * 6.28;
    const h = t.height(x, z), n = t.normal(x, z)[1];
    const shore = h > -2 && h < 3;
    if (h < -2 || (n > 0.9 && !shore && R() > 0.18) || !clear(x, z, 9)) continue;
    rocks.push({ x, y: h, z, r: 0.4 + s * 2.8, yaw, v: i % 3 });
  }
  return { trees, rocks };
}

export const nearLake = (x, z) => Math.hypot(x - LAKE.x, z - LAKE.z) < 320;

export function addColliders(world, structures, flora) {
  for (const s of structures) if (s.solid !== false && (s.k === 'box' || s.k === 'cyl' || s.k === 'cap')) world.add({ ...s });
  world.setTrees(flora.trees);
  for (const p of flora.rocks) if (p.r > 0.7) world.add({ k: 'cap', a: [p.x, p.y, p.z], b: [p.x, p.y + 0.05, p.z], r: p.r * 0.72 });
}
