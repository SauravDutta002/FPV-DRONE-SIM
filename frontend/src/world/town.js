import { fbm, rng } from '../core/math.js';
import { CELLS, HALF, STEP } from './terrain.js';
import { GRID } from './layout.js';
import { RIVER_PLACES, buildRiver } from './river.js';

/*
 * Mussoorie and Shimla, built from real footprints, roads and rail (see tools/bake-town.py).
 * Pure data like layout.js: rendering and collision both read from this. Positions are metres from
 * the map centre, x east and z south. Storeys, colours and roof types are not in the source data,
 * so they are chosen here from a seeded random mix that suits each town.
 */
const TREE = 10, BUILT = 50, SAND = 61, WET = 80;
const STYLE = {
  mussoorie: { tin: 0.62, roofs: [0x8e2f22, 0x9c3b2a, 0x3f6048, 0x7d8482, 0x8a5a44, 0x37618a, 0x5f6b68], conifer: 0.42 },
  shimla: { tin: 0.66, roofs: [0x2f5d43, 0x3c7050, 0x99301f, 0xa8402c, 0x7c8583, 0x4a6f96, 0x8c4a36], conifer: 0.82 },
};
const PLAINS = [0x8e4a34, 0x9c3b2a, 0x7d8482, 0x3f6f8a, 0x4a6b52];
STYLE.rishikesh = { tin: 0.16, roofs: PLAINS, conifer: 0.1 }; STYLE.raiwala = { tin: 0.12, roofs: PLAINS, conifer: -2 };
const WALLS = [0xe9e2cf, 0xf1ede2, 0xe6d3a0, 0xdcb9a4, 0xb9cdd3, 0xc9d6bd, 0xd9c08c, 0xcfc8ba, 0xe8c9b0, 0xa9b9c8, 0xb8755a, 0xefe3c4];

/** Places worth recognising: [name, x, z, radius within which the name shows]. */
export const PLACES = {
  ...RIVER_PLACES,
  mussoorie: [['Gun Hill', -345, -418, 90], ['Ropeway, lower station', -264, -124, 60], ['Mussoorie Library', -1315, -421, 60], ['The Savoy', -1493, -460, 80], ['Christ Church', -934, -414, 60], ['Kasmanda Palace', -862, -458, 50], ['Methodist Church, Kulri', 198, 73, 60], ['Union Church', 387, 74, 60], ['Picture Palace', 480, 270, 80], ['Landour clock tower', 872, 30, 70], ['Char Dukan and St Paul’s', 1681, -533, 80], ['Kellogg Memorial Church', 1926, -386, 70], ['Lal Tibba', 1707, -834, 90], ['Woodstock School', 2207, 222, 110], ['Company Garden', -2430, -535, 100], ['Happy Valley', -2400, -1470, 120]],
  shimla: [['The Ridge', 1392, -128, 60], ['Christ Church', 1476, -90, 60], ['State Library', 1444, -126, 30], ['Gaiety Theatre', 1258, -122, 45], ['Scandal Point', 1149, -191, 50], ['Town centre, Mall Road', 1100, -120, 80], ['Kali Bari Temple', 602, -282, 60], ['Gorton Castle', 211, -157, 70], ['Shimla railway station', -21, 105, 90], ['Oberoi Cecil', -548, 27, 70], ['Rashtrapati Niwas', -1814, -29, 130], ['Annadale', -205, -814, 140], ['Jakhoo Temple and Hanuman statue', 2200, 292, 110], ['Indira Gandhi Medical College', 2089, -382, 110], ['State Secretariat', 1920, 1762, 100]],
};

const pairs = (a, o = 1) => { const p = []; for (let i = o; i < a.length; i += 2) p.push([a[i], a[i + 1]]); return p; };
/** Points every `gap` metres along a polyline, each with its direction. */
export function walk(P, gap) {
  const out = []; let left = 0;
  for (let i = 0; i < P.length - 1; i++) {
    const [ax, az] = P[i], dx = P[i + 1][0] - ax, dz = P[i + 1][1] - az, L = Math.hypot(dx, dz); let s = left;
    for (; s < L; s += gap) out.push([ax + dx * s / L, az + dz * s / L, dx / L, dz / L]);
    left = s - L;
  }
  return out;
}

/** The line over the biggest bridge, extended both ways by whichever piece carries straight on. */
function overBridge(rail) {
  const len = (p) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q[0] - p[i][0], q[1] - p[i][1]), 0), parts = rail.map((r) => ({ p: pairs(r), bridge: r[0] === 2 })), seed = parts.filter((r) => r.bridge).sort((a, b) => len(b.p) - len(a.p))[0]; if (!seed) return mainLine(rail);
  parts.splice(parts.indexOf(seed), 1); let line = seed.p;
  for (let end = 0; end < 2; end++, line.reverse()) for (;;) {
    const e = line.at(-1), b = line.at(-2), d = Math.atan2(e[1] - b[1], e[0] - b[0]); let best = null;
    for (const r of parts) for (const q of [r.p, [...r.p].reverse()]) for (let i = 0; i < q.length - 1; i++) { if (Math.hypot(q[i][0] - e[0], q[i][1] - e[1]) > 4) continue; let t = Math.atan2(q[i + 1][1] - q[i][1], q[i + 1][0] - q[i][0]) - d; t = Math.abs(Math.atan2(Math.sin(t), Math.cos(t))); if (t < 0.5 && (!best || t < best.t)) best = { t, r, q: q.slice(i + 1) }; }
    if (!best) break; parts.splice(parts.indexOf(best.r), 1); line = [...line, ...best.q];
  }
  return line;
}

/** Chains the mapped pieces of track into the longest single run. */
function mainLine(rail) {
  const parts = rail.filter((r) => !r[0]).concat(rail.filter((r) => r[0])).map((r) => pairs(r)), D = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  let line = parts.sort((a, b) => b.length - a.length).shift() || [];
  for (let found = line.length > 0; found;) {
    found = false;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i], a = p[0], b = p.at(-1), s = line[0], e = line.at(-1);
      const next = D(e, a) < 3 ? [...line, ...p.slice(1)] : D(e, b) < 3 ? [...line, ...p.slice(0, -1).reverse()] : D(s, b) < 3 ? [...p, ...line.slice(1)] : D(s, a) < 3 ? [...p.slice(1).reverse(), ...line] : null;
      if (next) { line = next; parts.splice(i, 1); found = true; break; }
    }
  }
  return line;
}

export function buildTown(id, D, cover, t, spawns) {
  const R = rng({ shimla: 1864, rishikesh: 1889, raiwala: 1901 }[id] || 1823), style = STYLE[id], list = [], houses = [], pick = (a) => a[Math.floor(R() * a.length)];
  const roads = D.roads.map((r) => ({ w: r[0], p: pairs(r) }));
  const box = (m, x, y, z, w, h, d, yaw = 0, color = 0xffffff, solid = true) => list.push({ k: 'box', m, x, y, z, w, h, d, yaw, color, solid });
  const cap = (m, a, b, r, color = 0xffffff, solid = true) => list.push({ k: 'cap', m, a, b, r, color, solid });
  const cyl = (m, x, z, y0, y1, r, color = 0xffffff, solid = true, rTop = r) => list.push({ k: 'cyl', m, x, z, y0, y1, r, rTop, color, solid });
  /** Drawing helpers in the local frame of a building at x, y, z turned by yaw. */
  const frame = (x, y, z, yaw) => {
    const k = Math.cos(yaw), n = Math.sin(yaw), at = (lx, lz) => [x + lx * k + lz * n, z - lx * n + lz * k];
    return {
      at, box: (m, lx, ly, lz, w, h, d, c, solid, turn = 0) => { const [a, b] = at(lx, lz); box(m, a, y + ly, b, w, h, d, yaw + turn, c, solid); },
      roof: (m, lx, ly, lz, w, h, d, c, end, turn = 0) => { const [a, b] = at(lx, lz); list.push({ k: 'roof', m, x: a, y: y + ly, z: b, w, h, d, yaw: yaw + turn, color: c, end, gable: end !== undefined }, { k: 'box', x: a, y: y + ly + h * 0.25, z: b, w: w * 0.9, h: h * 0.5, d: d * 0.6, yaw: yaw + turn, solid: true, hidden: true }); },
      cyl: (m, lx, lz, y0, y1, r, c, rTop) => { const [a, b] = at(lx, lz); cyl(m, a, b, y + y0, y + y1, r, c, true, rTop); },
    };
  };
  const ground = (x, z, w, d, yaw) => { const F = frame(x, 0, z, yaw), h = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => { const [p, q] = F.at(a * w / 2, b * d / 2); return t.height(p, q); }); return [Math.min(...h), Math.max(...h)]; };

  // ---------- Landmarks ----------
  const taken = [];                                  // circles that replace mapped buildings
  const claim = (x, z, r) => { taken.push([x, z, r]); };
  const footprint = (x, z) => D.buildings.reduce((a, b) => (Math.hypot(b[0] - x, b[1] - z) < Math.hypot(a[0] - x, a[1] - z) ? b : a));
  const DARK = 0x20262a;
  /** Gothic church with its tower at the -x end. */
  const church = (x, z, yaw, { wall, roof, len = 20, wide = 9, high = 6.5, tower = 17, spire = 0, m = 'plaster', trim = wall }) => {
    const [lo, hi] = ground(x, z, len + 8, wide, yaw), y = hi, F = frame(x, y, z, yaw), T = Math.max(4, wide * 0.5), tx = -len / 2 - T / 2 + 0.6, base = lo - y - 1; claim(x, z, len * 0.62);
    F.box('stone', -T / 2, base / 2, 0, len + T, -base + 0.8, wide + 0.8, 0x8f8a80);
    F.box(m, 0, high / 2, 0, len, high, wide, wall); F.roof('slate', 0, high, 0, len + 0.8, wide * 0.62, wide + 1.1, roof, wall);
    for (let i = 0; i < 5; i++) for (const s of [-1, 1]) {
      const lx = -len / 2 + (i + 0.5) * len / 5;
      F.box('glass', lx, high * 0.5, s * wide / 2, 0.9, high * 0.5, 0.12, 0x54606a, false); F.roof('glass', lx, high * 0.75, s * (wide / 2 + 0.02), 0.9, 0.9, 0.12, 0x54606a);
      F.box(m, lx + len / 10, high * 0.36, s * (wide / 2 + 0.35), 0.6, high * 0.72, 0.8, trim);
    }
    F.box('glass', len / 2, high * 0.62, 0, 0.12, high * 0.62, wide * 0.34, 0x5a6670, false);
    F.box(m, tx, tower / 2, 0, T, tower, T, wall);
    for (const q of [0.45, 0.72]) F.box(m, tx, tower * q, 0, T + 0.3, 0.3, T + 0.3, trim);
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { F.box(m, tx + a * T / 2, tower * 0.5, b * T / 2, 0.8, tower, 0.8, trim); F.box(m, tx + a * T / 2, tower + 0.9, b * T / 2, 0.62, 1.8, 0.62, trim); F.roof('slate', tx + a * T / 2, tower + 1.8, b * T / 2, 0.8, 1.7, 0.8, trim); }
    for (let i = -1; i <= 1; i++) for (const s of [-1, 1]) { F.box(m, tx + i * T * 0.27, tower + 0.45, s * T / 2, 0.6, 0.9, 0.35, trim, false); F.box(m, tx + s * T / 2, tower + 0.45, i * T * 0.27, 0.35, 0.9, 0.6, trim, false); }
    for (const [a, b, w, d] of [[0, 1, 1, 0.12], [0, -1, 1, 0.12], [-1, 0, 0.12, 1]]) { F.box('glass', tx + a * T / 2, tower * 0.84, b * T / 2, w, tower * 0.13, d, DARK, false); F.box('glass', tx + a * T / 2, tower * 0.3, b * T / 2, w, tower * 0.18, d, 0x54606a, false); }
    if (spire) F.roof('slate', tx, tower + 0.3, 0, T, spire, T, roof);
    return { F, tx, T, y };
  };
  const clock = (F, tx, T, h, r = 1) => { for (const [a, b, turn] of [[0, 1, 0], [0, -1, 0], [-1, 0, 1], [1, 0, 1]]) { F.box('paint', tx + a * (T / 2 + 0.05), h, b * (T / 2 + 0.05), turn ? 0.16 : r * 1.7, r * 1.7, turn ? r * 1.7 : 0.16, 0xf4f1e6, false); F.box('paint', tx + a * (T / 2 + 0.12), h + r * 0.28, b * (T / 2 + 0.12), turn ? 0.12 : 0.12, r * 0.62, turn ? 0.12 : 0.12, 0x15181a, false); F.box('paint', tx + a * (T / 2 + 0.12), h, b * (T / 2 + 0.12), turn ? 0.12 : r * 0.9, 0.1, turn ? r * 0.9 : 0.12, 0x15181a, false); } };
  /** Large formal building: storeys of windows, hipped wings, corner turrets. */
  const mansion = (x, z, yaw, w, d, { wall, roof, floors = 3, tower = 0, turret = 0, m = 'house', gables = 0 }) => {
    const [lo, hi] = ground(x, z, w, d, yaw), y = hi, H = floors * 4, F = frame(x, y, z, yaw); claim(x, z, Math.max(w, d) * 0.62);
    F.box('stone', 0, (lo - hi) / 2 - 0.5, 0, w + 1, hi - lo + 2, d + 1, 0x8b8880); houses.push({ x, z, w, d, yaw, y0: y + 0.4, y1: y + H, roof: 'hip', rh: d * 0.24, wall, tin: roof, seed: 7, balcony: 0, grand: true });
    F.box('stone', 0, H * 0.34, 0, w + 0.4, 0.35, d + 0.4, 0xb8b3a6, false); F.box('stone', 0, H, 0, w + 0.7, 0.4, d + 0.7, 0xb8b3a6, false);
    for (let i = 0; i < gables; i++) for (const s of [-1, 1]) { const lx = (i + 0.5) / gables * w - w / 2; F.box('stone', lx, H / 2 + 0.6, s * (d / 2 + 0.5), w / gables * 0.42, H + 1.2, 1.4, wall); F.roof('slate', lx, H + 1.2, s * (d / 2 - 1.2), d * 0.32, w / gables * 0.24, w / gables * 0.5, roof, wall, Math.PI / 2); for (let f = 0; f < floors; f++) F.box('glass', lx, f * 4 + 2.4, s * (d / 2 + 1.22), w / gables * 0.24, 2, 0.1, 0x59656d, false); }
    if (tower) { F.box('stone', 0, tower / 2, 0, 9, tower, 9, wall); clockless(F, tower); }
    if (turret) for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { F.cyl('stone', a * w / 2, b * d / 2, lo - hi - 1, H + 3, turret, wall); F.cyl('slate', a * w / 2, b * d / 2, H + 3, H + 3 + turret * 2.2, turret * 1.12, roof, 0.1); }
    return { F, y, H };
  };
  const clockless = (F, h) => { for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { F.cyl('stone', a * 4.3, b * 4.3, h * 0.45, h + 2.2, 1.1, 0x9a9b98); F.cyl('slate', a * 4.3, b * 4.3, h + 2.2, h + 5, 1.25, 0x4d5558, 0.1); } for (const s of [-1, 1]) for (const f of [0.62, 0.8]) { F.box('glass', 0, h * f, s * 4.52, 3.4, 3, 0.1, 0x59656d, false); F.box('glass', s * 4.52, h * f, 0, 0.1, 3, 3.4, 0x59656d, false); } };

  // Open ground around the launch pads and summits
  for (const p of spawns) claim(p.x, p.z, 17);
  if (id === 'shimla') claim(1418, -122, 22);
  if (id === 'mussoorie') { claim(-345, -418, 23); claim(1707, -834, 15); }
  const marks = { statue: null }, lamps = []; let river = null;
  if (id === 'rishikesh' || id === 'raiwala') {
    // Direction of the nearest road or track, for things that line up with it
    const along = (x, z) => { let b = 1e9, yaw = 0; for (const r of D.rail) for (const [px, pz, dx, dz] of walk(pairs(r), 8)) { const d = Math.hypot(px - x, pz - z); if (d < b) { b = d; yaw = Math.atan2(-dz, dx); } } return yaw; };
    river = buildRiver({ id, D, t, box, cap, cyl, frame, claim, houses, lamps, list, along });
  } else if (id === 'shimla') {
    // Christ Church: cream-yellow, tower with clock facing the Ridge
    const cc = footprint(1476, -90), yaw = Math.abs(Math.cos(cc[4])) > 0.5 && Math.cos(cc[4]) < 0 ? cc[4] + Math.PI : cc[4];
    const c = church(1476, -90, yaw, { wall: 0xe9cf86, roof: 0x5b5f60, len: 28, wide: 12, high: 8.5, tower: 25, trim: 0xf3e3b4 }); clock(c.F, c.tx, c.T, 18.4, 1.15);
    // State library beside it: mock-Tudor gables
    { const [lo, hi] = ground(1444, -126, 16, 9, 0), F = frame(1444, hi, -126, yaw); claim(1444, -126, 11); F.box('plaster', 0, 3 + (lo - hi) / 2, 0, 16, 6.4 + hi - lo, 9, 0xf0e8d2); F.roof('slate', 0, 6.2, 0, 17.4, 4.4, 10.6, 0x7a2d22, 0xf0e8d2); for (const s of [-1, 1]) for (let i = 0; i < 9; i++) F.box('wood', -7.8 + i * 1.95, 3.1, s * 4.53, 0.2, 6, 0.1, 0x4b3021, false); for (const s of [-1, 1]) { for (const h of [0.4, 3.1, 6]) F.box('wood', 0, h, s * 4.53, 16, 0.2, 0.1, 0x4b3021, false); for (let i = 0; i < 8; i += 2) F.box('glass', -6.8 + i * 1.95, 1.8, s * 4.52, 1.3, 1.6, 0.1, 0x59656d, false); } }
    // Rashtrapati Niwas, the former Viceregal Lodge
    { const r = mansion(-1814, -29, 0.12, 78, 30, { wall: 0xa3a5a1, roof: 0x565d60, floors: 3, tower: 33, turret: 3, gables: 5 }); for (let i = 0; i < 16; i++) r.F.box('stone', -37.5 + i * 5, 1.9, 19.5, 0.8, 4.2, 0.8, 0xb7b7b1); r.F.box('stone', 0, 4.2, 18, 78, 0.5, 5, 0xb0b0aa); r.F.cyl('stone', 0, 0, 33, 37, 2.6, 0xa3a5a1); r.F.cyl('slate', 0, 0, 37, 42, 3, 0x4d5558, 0.1); }
    { const g = footprint(211, -157); mansion(211, -157, g[4], 52, 20, { wall: 0xb9ab94, roof: 0x8b3324, floors: 4, turret: 2.2, gables: 3 }); }
    { const g = footprint(1258, -122); mansion(1258, -122, g[4], 26, 15, { wall: 0x9d958a, roof: 0x4b5254, floors: 3, gables: 2 }); }
    { const g = footprint(-548, 27); mansion(-548, 27, g[4], 58, 17, { wall: 0xece6d8, roof: 0x31604a, floors: 5, gables: 4 }); }
    // Kali Bari and Jakhoo temples
    for (const [x, z, col] of [[602, -282, 0xe4d3a4], [2238, 264, 0xd98a4e]]) { const [lo, hi] = ground(x, z, 14, 12, 0), F = frame(x, hi, z, 0); claim(x, z, 12); F.box('stone', 0, (lo - hi) / 2, 0, 15, hi - lo + 1.2, 13, 0x9a948a); F.box('plaster', 0, 2.8, 0, 13, 5.4, 11, col); F.box('plaster', 0, 5.7, 0, 14, 0.4, 12, 0xb5331f); F.cyl('plaster', 0, 0, 5.8, 9, 3, col, 2.6); F.cyl('plaster', 0, 0, 9, 14, 2.6, col, 0.5); F.cyl('paint', 0, 0, 14, 16, 0.4, 0xd9a520, 0.05); }
    // Hanuman statue, 33 m (108 ft) on its plinth
    { const x = 2200, z = 292, y = t.height(x, z); claim(x, z, 22); marks.statue = { x, y: y + 1.5, z, h: 31.5, yaw: -1.95 }; cyl('stone', x, z, y - 5, y + 1.5, 8, 0xc9b9a0); for (const [r, a, b] of [[4, 1.5, 16], [5.2, 14, 25], [2.6, 24, 33]]) list.push({ k: 'cyl', x, z, y0: y + a, y1: y + b, r, solid: true, hidden: true }); }
    cyl('steel', -905, 40, t.height(-905, 40) - 2, t.height(-905, 40) + 62, 0.9, 0xc8402a, true, 0.3); claim(-905, 40, 8);
  } else {
    church(-934, -414, 0.15, { wall: 0x9b958a, roof: 0x8a3324, m: 'stone', len: 22, wide: 9, tower: 15, spire: 7, trim: 0xb5afa2 });
    church(198, 73, 0.6, { wall: 0xb0513a, roof: 0x7c2c20, len: 17, wide: 8, tower: 12, spire: 5, trim: 0xeee4cc });
    church(387, 74, -0.4, { wall: 0xddd4bd, roof: 0x8a3a2b, len: 16, wide: 8, tower: 11, spire: 4 });
    church(1681, -533, 0.35, { wall: 0xefe6bd, roof: 0x3d6a4a, len: 20, wide: 9, tower: 13, trim: 0xffffff });
    church(1926, -386, -0.25, { wall: 0x98938a, roof: 0x4c5a55, m: 'stone', len: 24, wide: 10, tower: 16, spire: 8, trim: 0xb2ada2 });
    mansion(-1493, -460, 0.12, 66, 18, { wall: 0xdfd8c6, roof: 0x64706c, floors: 3, turret: 2.8, gables: 5 });
    mansion(-862, -458, 0.5, 28, 14, { wall: 0xf1ece0, roof: 0x9c3324, floors: 2, turret: 2, gables: 2 });
    // Library: upper floor carried on iron pillars above the bazaar
    { const [lo, hi] = ground(-1315, -421, 20, 11, 0.2), F = frame(-1315, hi, -421, 0.2); claim(-1315, -421, 13); F.box('stone', 0, (lo - hi) / 2 - 0.2, 0, 21, hi - lo + 1, 12, 0x9a948a); F.box('plaster', 0, 2, -1.5, 18, 4, 7, 0xe9dcc0); F.box('plaster', 0, 6, 0, 20, 4, 11, 0xf0e6cc); for (let i = 0; i < 8; i++) { F.cyl('paint', -9.6 + i * 2.74, 5.2, 0, 4, 0.13, 0x24503c); F.box('glass', -9.6 + i * 2.74, 6.1, 5.54, 1.5, 2.2, 0.1, 0x59656d, false); } F.roof('metal', 0, 8, 0, 21.6, 3.6, 12.8, 0x9c3324, 0xf0e6cc); }
    // Landour clock tower
    { const x = 872, z = 30, y = t.height(x, z), F = frame(x, y, z, 0.3); claim(x, z, 6); F.box('plaster', 0, 8, 0, 4.4, 20, 4.4, 0xc7563a); for (const h of [6, 11, 17.8]) F.box('plaster', 0, h, 0, 5, 0.45, 5, 0xf1e9d6); clock(F, 0, 4.4, 14.6, 1.1); F.roof('slate', 0, 18, 0, 5, 4.6, 5, 0x7c2c20); }
    // Gun Hill: viewing deck, stalls and tanks. Lal Tibba: lookout and mast
    { const x = -345, z = -418, y = t.height(x, z), F = frame(x, y, z, 0.1); for (let i = 0; i < 7; i++) { const a = 0.5 + i * 0.52; const lx = Math.cos(a) * 17, lz = -Math.sin(a) * 17; F.box('plaster', lx, 1.4, lz, 4, 3, 3, WALLS[i], true, a); F.roof('metal', lx, 2.9, lz, 4.8, 1.1, 4, style.roofs[i], 0xe9e2cf, a); } F.cyl('concrete', 13, -16, -1, 9, 4.2, 0xd8d4c8); for (let i = 0; i < 30; i++) { const a = i / 30 * 6.283; for (const h of [0.35, 0.75, 1.15]) F.box('paint', Math.cos(a) * 21, h, Math.sin(a) * 21, 0.06, 0.06, 4.42, 0x3c5c4c, false, -a); const e = a + 0.1047; F.box('paint', Math.cos(e) * 21.1, 0.55, Math.sin(e) * 21.1, 0.1, 1.4, 0.1, 0x3c5c4c, false, -e); } }
    { const x = 1707, z = -834, y = t.height(x, z), F = frame(x, y, z, 0); F.box('plaster', -7, 2.7, 6, 8, 6, 6, 0xe6d3a0); F.box('concrete', -7, 5.9, 6, 9.4, 0.3, 7.4, 0xc9c4b8); F.cyl('steel', 11, 9, -1, 58, 0.75, 0xc8402a, 0.25); for (const h of [20, 34, 46]) F.box('paint', 11, h, 9, 1.8, 1.2, 1.8, 0xf0efe9, false); }
  }

  // ---------- Homes ----------
  const G = 40, n = Math.ceil(2 * HALF / G), crowd = new Uint8Array(n * n), key = (x, z) => Math.floor((z + HALF) / G) * n + Math.floor((x + HALF) / G);
  for (const b of D.homes || D.buildings) crowd[key(b[0], b[1])]++;
  // Long footprints are rows that share walls: break them into houses that step with the slope
  // With exact outlines (D.homes) every building keeps its own shape and place
  const plots = D.homes ? D.homes.map(([x, z, w, d, yaw, roof, ...p]) => [x, z, w, d, yaw, p, roof]) : D.buildings.flatMap(([x, z, w, d, yaw]) => {
    const a = w > 24 ? Math.round(w / 14) : 1, b = d > 24 ? Math.round(d / 14) : 1; if (a * b === 1) return [[x, z, w, d, yaw]];
    const F = frame(x, 0, z, yaw), out = []; for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const s = R(), [px, pz] = F.at(((i + 0.5) / a - 0.5) * w, ((j + 0.5) / b - 0.5) * d + (b === 1 ? (s - 0.5) * 1.6 : 0)); if (b > 1 && s < 0.2) continue; out.push([px, pz, w / a - (b > 1 ? 1.6 : 0.1), d / b * (b > 1 ? 0.85 : 0.86 + s * 0.14), yaw]); } return out;
  });
  for (const [x, z, w, d, yaw, p, seen] of plots) {
    if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 25) continue;
    if (taken.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2] + Math.min(d, 8) / 2)) continue;
    const [lo, hi] = ground(x, z, w, d, yaw), area = w * d, dense = crowd[key(x, z)], tin = seen !== undefined ? seen > 0 || R() < 0.06 : R() < style.tin - (dense > 9 ? 0.2 : 0);
    const poly = p?.length ? p : null, q = R(), floors = id === 'raiwala' ? (q < 0.5 ? 1 : q < 0.88 ? 2 : 3) + (area > 320 ? 1 : 0) : Math.max(1, Math.min(6, Math.round(0.7 + R() * 1.6 + (area > 160 ? 0.7 : 0) + Math.min(dense, 14) * 0.11))), H = floors * 3, F = frame(x, 0, z, yaw);
    const down = t.height(...F.at(0, d / 2 + 5)) < t.height(...F.at(0, -d / 2 - 5)) ? 1 : -1;     // balconies look out over the valley
    houses.push({ x, z, w, d, yaw, poly, y0: lo - 0.6, y1: Math.max(hi, lo) + H + (hi - lo > 5 ? -1.5 : 0), roof: !tin || poly ? 'flat' : w / d > 1.25 && R() < 0.62 ? 'gable' : 'hip', rh: Math.min(4.2, d * (0.24 + R() * 0.14)), wall: pick(WALLS), tin: seen === 1 ? 0x2f5f96 : seen === 2 ? 0x9c2f22 : pick(style.roofs), small: area < 48, seed: Math.floor(R() * 256), ledge: R() < 0.5 && area >= 48, balcony: area > 55 && R() < 0.4 ? down : 0 });
  }

  // ---------- Along the roads ----------
  // Shops open onto the busier streets: which wall faces the road, and how high the road is there
  const street = new Map(), sk = (x, z) => Math.floor(x / 12) * 4096 + Math.floor(z / 12); for (const { w, p } of roads) if (w >= 4) for (const [x, z] of walk(p, 5)) if (crowd[key(Math.max(-HALF, Math.min(HALF - 1, x)), Math.max(-HALF, Math.min(HALF - 1, z)))] > 3) street.set(sk(x, z), [x, z, w]);
  for (const h of houses) {
    if (h.grand || h.poly || h.w < 4.5) continue; const F = frame(h.x, 0, h.z, h.yaw);
    for (const s of [1, -1]) { const [x, z] = F.at(0, s * (h.d / 2 + 4)), r = street.get(sk(x, z)); if (!r || R() > 0.8) continue; const y = Math.max(t.height(...F.at(0, s * (h.d / 2 + 1.2))), t.height(...F.at(h.w * 0.35, s * (h.d / 2 + 1.2))), t.height(...F.at(-h.w * 0.35, s * (h.d / 2 + 1.2)))); if (y < h.y0 || y + 3.6 > h.y1) continue; h.shop = { s, y: y + 0.1, n: Math.max(1, Math.round(h.w / 4.2)) }; if (h.balcony === s) h.balcony = 0; break; }
  }
  const M = 1300, busy = new Uint8Array(M * M), stamp = (x, z, r) => { const c = 2 * HALF / M; for (let j = Math.max(0, Math.floor((z - r + HALF) / c)); j <= Math.min(M - 1, (z + r + HALF) / c); j++) for (let i = Math.max(0, Math.floor((x - r + HALF) / c)); i <= Math.min(M - 1, (x + r + HALF) / c); i++) busy[j * M + i] = 1; };
  // Claimed circles filed by 40 m square, so each lookup reads only its neighbours (r up to 8 m)
  const shelf = new Map(), slot = (x, z) => Math.floor(x / 40) * 4096 + Math.floor(z / 40); let filed = 0;
  const file = () => { for (; filed < taken.length; filed++) { const c = taken[filed], m = c[2] + 8, f = (v) => Math.floor(v / 40); for (let i = f(c[0] - m); i <= f(c[0] + m); i++) for (let j = f(c[1] - m); j <= f(c[1] + m); j++) { const k = i * 4096 + j; if (shelf.has(k)) shelf.get(k).push(c); else shelf.set(k, [c]); } } };
  const inside = (x, z) => Math.abs(x) < HALF - 30 && Math.abs(z) < HALF - 30, clearOf = (x, z, r) => { file(); return !shelf.get(slot(x, z))?.some((c) => Math.hypot(c[0] - x, c[1] - z) < c[2] + r) && !spawns.some((s) => Math.hypot(s.x - x, s.z - z) < 16); };
  for (const h of houses) { const F = frame(h.x, 0, h.z, h.yaw); for (let a = -h.w / 2; a <= h.w / 2 + 3; a += 4) for (let b = -h.d / 2; b <= h.d / 2 + 3; b += 4) { const [x, z] = F.at(Math.min(a, h.w / 2), Math.min(b, h.d / 2)); stamp(x, z, 4.5); } }
  const free = (x, z) => !busy[Math.floor((z + HALF) / (2 * HALF) * M) * M + Math.floor((x + HALF) / (2 * HALF) * M)];
  for (const { w, p } of roads) {
    const town = (x, z) => crowd[key(x, z)] > 1;
    if (w >= 5) {
      for (const [x, z, dx, dz] of walk(p, 34)) { if (!inside(x, z) || !town(x, z)) continue; const lx = x - dz * (w / 2 + 0.7), lz = z + dx * (w / 2 + 0.7); if (!clearOf(lx, lz, 1)) continue; const y = t.height(lx, lz); cap('steel', [lx, y - 0.5, lz], [lx, y + 5.4, lz], 0.07, 0x2c4438); lamps.push([lx + dz * 0.8, y + 5.5, lz - dx * 0.8]); cap('steel', [lx, y + 5.4, lz], [lx + dz * 0.8, y + 5.6, lz - dx * 0.8], 0.05, 0x2c4438, false); }
      // Railing on the valley side
      for (const [x, z, dx, dz] of walk(p, 5)) {
        if (!inside(x, z) || !town(x, z)) continue; const s = t.height(x - dz * 9, z + dx * 9) < t.height(x + dz * 9, z - dx * 9) ? 1 : -1, rx = x - dz * (w / 2 + 0.3) * s, rz = z + dx * (w / 2 + 0.3) * s; if (!free(rx, rz) || !clearOf(rx, rz, 2)) continue;
        const y = t.height(rx, rz), yaw = Math.atan2(-dz, dx); box('paint', rx, y + 0.35, rz, 5, 0.9, 0.28, yaw, 0xd6cfbd); box('paint', rx, y + 1.1, rz, 5, 0.07, 0.07, yaw, 0x2f6a4a, false);
      }
      for (const [x, z, dx, dz] of walk(p, 47)) {
        if (!inside(x, z) || !town(x, z) || R() > 0.4) continue; const cx = x - dz * (w / 2 - 1), cz = z + dx * (w / 2 - 1), y = t.height(cx, cz), yaw = Math.atan2(-dz, dx); if (!free(cx, cz) || !clearOf(cx, cz, 3)) continue;
        box('paint', cx, y + 0.72, cz, 3.7, 0.75, 1.6, yaw, pick([0xe9e9e6, 0xe9e9e6, 0xb9bdc0, 0x9a2b20, 0x2b3a55, 0x3c3f42])); box('glass', cx, y + 1.3, cz, 2, 0.55, 1.45, yaw, 0x2a3136, false); box('rubber', cx, y + 0.28, cz, 2.9, 0.5, 1.5, yaw, 0x17191a, false);
      }
    }
  }
  for (const { w, p } of roads) for (const [x, z] of walk(p, 4)) if (inside(x, z)) stamp(x, z, w / 2 + 2);
  const line = (river ? overBridge : mainLine)(D.rail || []).filter(([x, z]) => inside(x, z)), over = (x, z) => { for (const f of river?.rails || []) { const y = f(x, z); if (y !== null) return y; } return null; }, track = walk(line, 2).map(([x, z]) => [x, (over(x, z) ?? t.height(x, z)) + 0.25, z]);
  // Ease the rails onto and off the bridges
  if (river) { const Y = track.map((p) => p[1]); for (let i = 0; i < Y.length; i++) { let s = 0, n = 0; for (let k = Math.max(0, i - 14); k <= Math.min(Y.length - 1, i + 14); k++) { s += Y[k]; n++; } track[i][1] = Math.max(s / n, over(track[i][0], track[i][2]) !== null ? Y[i] : -9); } }
  const half = river ? 0.84 : 0.38;
  for (const r of D.rail || []) if (!r[0]) for (const [x, z] of walk(pairs(r), 4)) if (inside(x, z)) stamp(x, z, 4);
  for (let i = 0; i + 4 < track.length; i += 4) { const a = track[i], b = track[i + 4], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, ox = -(b[2] - a[2]) / l * half, oz = (b[0] - a[0]) / l * half; for (const s of [-1, 1]) cap('steel', [a[0] + ox * s, a[1], a[2] + oz * s], [b[0] + ox * s, b[1], b[2] + oz * s], 0.045, 0x8d8983, false); }
  const ropes = (D.ropes || []).map((r) => { const p = pairs(r, 0), a = p[0], b = p.at(-1), e = ([x, z]) => [x, t.height(x, z) + 7, z]; return [e(a), e(b)]; });
  for (const r of ropes) for (const p of r) { const g = t.height(p[0], p[2]); claim(p[0], p[2], 9); const yaw = Math.atan2(-(r[1][2] - r[0][2]), r[1][0] - r[0][0]); box('house', p[0], g + 1.5, p[2], 9, 5, 7, yaw, 0xe9e2cf); box('metal', p[0], g + 9.4, p[2], 11, 0.3, 8, yaw, 0x2f6a8a); for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) { const x = p[0] + a * 4 * Math.cos(yaw) + b * 3 * Math.sin(yaw), z = p[2] - a * 4 * Math.sin(yaw) + b * 3 * Math.cos(yaw); cyl('steel', x, z, g, g + 9.3, 0.16, 0x4a5550); } }

  // Launch mats
  for (const s of spawns) for (let i = 0; i < 4; i++) { const o = (i - 1.5) * GRID, x = s.x + o * Math.cos(s.yaw), z = s.z - o * Math.sin(s.yaw); box('mat', x, t.height(x, z) + 0.03, z, 1.5, 0.07, 1.5, s.yaw, i % 2 ? 0x2b2f33 : 0x202427); }

  // ---------- Forest, from satellite tree cover ----------
  const trees = [], gap = 10.4, cells = Math.floor(2 * (HALF - 30) / gap);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) {
    const x = (i + R()) * gap - HALF + 30, z = (j + R()) * gap - HALF + 30, c = R(), s = R(), yaw = R() * 6.28, k = cover[Math.round((z + HALF) / STEP) * (CELLS + 1) + Math.round((x + HALF) / STEP)];
    if (k === WET || k === SAND) continue;
    if (c > (k === TREE ? 0.97 : k === BUILT ? 0.3 : k === 40 ? 0.02 : 0.12) || !free(x, z) || !clearOf(x, z, 4)) continue;
    const conifer = fbm(x / 240, z / 240, 2, 5) * 1.4 + 0.5 + (s - 0.5) * 0.5 < style.conifer + 0.12, h = t.height(x, z);
    trees.push({ x, y: h - 0.4, z, h: conifer ? 13 + 15 * s ** 1.2 : 9 + 8 * s, yaw, larch: !conifer, c });
  }
  // Boulders along the river, and the line the rafts take
  const rocks = [], course = [];
  if (river) {
    const S = 2 * HALF, n = CELLS + 1, near = (i, j) => { for (const [a, b] of [[2, 0], [-2, 0], [0, 2], [0, -2], [3, 3], [-3, -3], [3, -3], [-3, 3]]) if (cover[Math.max(0, Math.min(CELLS, j + b)) * n + Math.max(0, Math.min(CELLS, i + a))] === WET) return true; return false; };
    for (let k = 0; k < 400000 && rocks.length < 3400; k++) { const x = (R() - 0.5) * (S - 80), z = (R() - 0.5) * (S - 80), i = Math.round((x + HALF) / STEP), j = Math.round((z + HALF) / STEP), s = R() ** 3; if (cover[j * n + i] !== SAND || !near(i, j) || fbm(x / 70, z / 70, 2, 8) < -0.06 || !free(x, z) || !clearOf(x, z, 4)) continue; rocks.push({ x, y: t.height(x, z), z, r: (id === 'rishikesh' ? 0.45 : 0.3) + s * (id === 'rishikesh' ? 2.6 : 0.9), yaw: R() * 6.28, v: k % 3, pale: true }); }
    // Step down the current from the top of the map, keeping to deep water
    const F = D.flow, fl = (x, z) => { const i = Math.max(0, Math.min(175, Math.floor((x + HALF) / S * 176))), j = Math.max(0, Math.min(175, Math.floor((z + HALF) / S * 176))), o = (j * 176 + i) * 3; return [F[o] / 127.5 - 1, F[o + 1] / 127.5 - 1]; };
    let x = 0, z = 0, best = -1e9; if (F) { for (let k = -HALF + 60; k < HALF - 60; k += 8) for (const [a, b] of [[HALF - 70, k], [k, -HALF + 70]]) if (t.depth(a, b) > (D.levels ? 1.3 : 3) && a - b > best) { best = a - b; x = a; z = b; }
      for (let k = 0; k < 1600; k++) { course.push([x, z]); const [dx, dz] = fl(x, z), l = Math.hypot(dx, dz) || 1; let nx = x + dx / l * 6, nz = z + dz / l * 6, d0 = -t.depth(nx, nz); for (const o of [-9, -4, 4, 9]) { const a = nx - dz / l * o * 0.4, b = nz + dx / l * o * 0.4, d = -t.depth(nx - dz / l * o, nz + dx / l * o); if (d < d0 - 0.05) { d0 = d; nx = a; nz = b; } } if (Math.abs(nx) > HALF - 50 || Math.abs(nz) > HALF - 50) break; x = nx; z = nz; } }
  }
  return { waterAt: (x, z) => t.waterAt(x, z), rocks, course, river, id, houses, list, trees, roads, rail: (D.rail || []).map((r) => pairs(r)), track, ropes, lamps, marks, cover, places: PLACES[id].map(([name, x, z, r]) => ({ name, x, z, r, y: t.height(x, z) })) };
}

export function townColliders(world, town) {
  for (const h of town.houses) { if (h.poly) { world.add({ k: 'poly', p: h.poly, y0: h.y0, y1: h.y1 }); continue; } world.add({ k: 'box', x: h.x, y: (h.y0 + h.y1) / 2, z: h.z, w: h.w, h: h.y1 - h.y0, d: h.d, yaw: h.yaw }); if (h.roof !== 'flat') world.add({ k: 'box', x: h.x, y: h.y1 + h.rh * 0.3, z: h.z, w: h.w * 0.92, h: h.rh * 0.6, d: h.d * 0.5, yaw: h.yaw }); }
}
