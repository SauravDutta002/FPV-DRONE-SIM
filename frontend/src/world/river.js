/*
 * What stands on and beside the Ganga at Rishikesh and Raiwala. Bridges follow the mapped lines end to end; their
 * towers, cables and colours, and the temples and ghats, are modelled from photographs.
 */
const STONE = 0x9a948a, GREY = 0x8f9896, CREAM = 0xf0e6d0, ORANGE = 0xd9662a, YELLOW = 0xe8b84a, WHITE = 0xf2efe8, RED = 0xb5331f;

export const RIVER_PLACES = {
  rishikesh: [['Lakshman Jhula', 1536, -1290, 95], ['Trayambakeshwar Temple', 1644, -1309, 60], ['Ram Jhula', 46, -946, 120], ['Janki Setu', -512, -181, 150], ['Parmarth Niketan Ghat', -235, -505, 70], ['Swargashram clock tower', -232, -486, 25], ['Gita Bhawan', -134, -100, 90], ['Triveni Ghat', -1226, 1264, 120], ['Beatles Ashram', -172, 300, 110], ['Sivananda Ashram', -140, -1138, 70], ['Gurudwara Hemkunt Sahib', -971, 301, 70], ['Bharat Mandir', -1156, 962, 60], ['Tapovan', 778, -1649, 150], ['Neem Beach', 1704, -2055, 110], ['Muni Ki Reti', -746, -558, 110], ['Meditation Beach', 815, -1116, 70]],
raiwala: [['Raiwala Junction', -1752, -450, 120], ['Song river railway bridge', -735, -2502, 100], ['Song river road bridge', -690, -2920, 180], ['Raiwala', -1300, 720, 200], ['Pratitnagar', -612, -20, 160], ['Raiwala Cantonment', -1300, 1500, 260], ['Song meets the Ganga', 2080, -640, 180], ['Ganga gravel beds', 1750, 700, 260], ['Chilla power canal', 2650, 2200, 220], ['Rajaji forest', -2300, -1500, 300]],
};

export function buildRiver(c) {
  const { id, D, t, box, cap, cyl, frame, claim, houses, lamps, list } = c, out = { shiva: null, rails: [], diyas: [], fires: [] }, ground = (x, z) => Math.max(t.height(x, z), -5.5);
  /** Walks a bridge line in local terms: s metres along, o metres to the side. */
  const line = (ax, az, bx, bz) => { const L = Math.hypot(bx - ax, bz - az), ux = (bx - ax) / L, uz = (bz - az) / L; return { L, yaw: Math.atan2(-uz, ux), at: (s, o = 0) => [ax + ux * s - uz * o, az + uz * s + ux * o] }; };
  const seg = (m, l, s0, s1, o0, o1, y0, y1, r, col, solid) => { const [a, b] = l.at(s0, o0), [d, e] = l.at(s1, o1); cap(m, [a, y0, b], [d, y1, e], r, col, solid); };
  /** Four corner irons with diagonal bracing between them. */
  const lattice = (x, z, yaw, y0, y1, w0, w1, r, col, alt = col) => {
    const k = Math.cos(yaw), n = Math.sin(yaw), P = (u, a, b) => { const w = (w0 + (w1 - w0) * u) / 2; return [x + a * w * k + b * w * n, y0 + (y1 - y0) * u, z - a * w * n + b * w * k]; }, C = [[-1, -1], [1, -1], [1, 1], [-1, 1]], N = Math.max(3, Math.round((y1 - y0) / (w0 * 1.15)));
    for (let i = 0; i < N; i++) { const a = i / N, b = (i + 1) / N, q = i % 2 ? alt : col; C.forEach(([p, s], j) => { const [p2, s2] = C[(j + 1) % 4]; cap('paint', P(a, p, s), P(b, p, s), r, q); cap('paint', P(i % 2 ? a : b, p, s), P(i % 2 ? b : a, p2, s2), r * 0.55, q, false); cap('paint', P(b, p, s), P(b, p2, s2), r * 0.6, q, false); }); }
    list.push({ k: 'box', x, y: (y0 + y1) / 2, z, w: w0, h: y1 - y0, d: w0, yaw, solid: true, hidden: true });
  };
  const steps = (l, s, o, w, y0, y1, dir) => { const n = Math.max(1, Math.ceil((y1 - y0) / 0.45)); for (let i = 0; i < n; i++) { const [x, z] = l.at(s + dir * (i + 0.5) * 0.75, o), y = y1 - (i + 1) * (y1 - y0) / n; box('stone', x, (y + ground(x, z) - 1) / 2, z, 0.8, Math.max(0.3, y - ground(x, z) + 1), w, l.yaw, 0xb5aea2); } };

  // ---------- Suspension bridges ----------
  const suspension = (p, o) => {
    const l = line(...p), { L } = l, i0 = o.inset, i1 = L - o.inset, ya = Math.max(o.deck, ground(...l.at(0)) + 0.6), yb = Math.max(o.deck, ground(...l.at(L)) + 0.6), deck = (s) => { const u = s / L; return ya + (yb - ya) * u + o.camber * 4 * u * (1 - u); }, W = o.wide / 2, top = [deck(i0) + o.tower, deck(i1) + o.tower], low = deck(L / 2) + 1.7;
    const main = (s) => { const u = (s - i0) / (i1 - i0) * 2 - 1, e = top[0] + (top[1] - top[0]) * (u + 1) / 2; return low + (e - low) * u * u; }, sec = o.seg || 3.5, n = Math.round(L / sec), cw = W + (o.spread || 0.25);
    for (let i = 0; i < n; i++) {
      const a = L * i / n, b = L * (i + 1) / n, m = (a + b) / 2, [x, z] = l.at(m), y = deck(m); box(o.deckMat || 'concrete', x, y - 0.14, z, b - a + 0.06, 0.28, o.wide, l.yaw, o.deckCol || 0xb9b2a6);
      for (const s of [-1, 1]) {
        seg('steel', l, a, b, s * W, s * W, deck(a) - 0.45, deck(b) - 0.45, 0.13, o.steel); seg('paint', l, a, b, s * W, s * W, deck(a) + 1.15, deck(b) + 1.15, 0.045, o.rail); seg('paint', l, a, b, s * W, s * W, deck(a) + 0.6, deck(b) + 0.6, 0.025, o.rail, false); seg('paint', l, a, a, s * W, s * W, deck(a), deck(a) + 1.15, 0.035, o.rail, false); if (o.cross) { seg('paint', l, a, b, s * W, s * W, deck(a), deck(b) + 1.1, 0.018, o.rail, false); seg('paint', l, a, b, s * W, s * W, deck(a) + 1.1, deck(b), 0.018, o.rail, false); }
        if (o.glass) { const [gx, gz] = l.at(m, s * (W - 0.75)); box('glass', gx, y + 0.03, gz, b - a, 0.05, 1.35, l.yaw, 0x9fd6da, false); }
        if (a >= i0 && b <= i1) { seg('steel', l, a, b, s * cw, s * cw, main(a), main(b), o.cable, 0x55595a); if (o.twin) seg('steel', l, a, b, s * cw, s * cw, main(a) + o.twin, main(b) + o.twin, o.cable * 0.8, 0x55595a, false); seg('steel', l, a, a, s * W, s * cw, deck(a) - 0.4, main(a), 0.022, 0x6d7272, false); }
        if (o.lamps && i % o.lamps === 0) { const [q, r] = l.at(a, s * W); cap('paint', [q, deck(a), r], [q, deck(a) + 3.4, r], 0.05, 0x3a4441, false); lamps.push([q, deck(a) + 3.5, r]); }
      }
    }
    for (const [s, h, d] of [[i0, top[0], -1], [i1, top[1], 1]]) {
      for (const q of [-1, 1]) {
        const [x, z] = l.at(s, q * cw), g = ground(x, z), y = deck(s), end = d < 0 ? 0 : L, back = end + d * o.back, [bx, bz] = l.at(back, q * cw), gb = ground(bx, bz); seg('steel', l, s, back, q * cw, q * cw, h, gb + 0.6, o.cable, 0x55595a); if (o.twin) seg('steel', l, s, back, q * cw, q * cw, h + o.twin, gb + 0.9, o.cable * 0.8, 0x55595a, false); box('stone', bx, gb + 0.4, bz, 3, 2.6, 2.4, l.yaw, STONE);
        if (o.style === 'posts') { cyl('plaster', x, z, g - 2, h + 0.9, 0.95, 0xd2d5d2, true, 0.5); box('plaster', x, h + 1, z, 1.3, 0.35, 1.3, l.yaw, 0xc3c7c4); box('stone', x, (g + y) / 2 - 1.4, z, 3.2, Math.max(1, y - g - 0.4), 2.6, l.yaw, STONE); }
        if (o.style === 'lattice') { lattice(x, z, l.yaw, y - 0.6, h + 0.5, 1.7, 1.15, 0.09, GREY); box('stone', x, (g + y) / 2 - 1.6, z, 3.4, Math.max(1, y - g + 1.6), 3, l.yaw, 0xa39b8d); }
        if (o.style === 'janki') { lattice(x, z, l.yaw, y - 0.4, h + 0.6, 2.5, 1.7, 0.15, WHITE, 0xc22f22); cyl('plaster', x, z, g - 3, y - 0.4, 3.9, d < 0 ? 0xe0a23c : 0x3f9aa0); cyl('plaster', x, z, y - 0.9, y - 0.4, 4.15, 0xc22f22); }
        if (o.style === 'shrine') { box('plaster', x, (g + h) / 2, z, 2.6, h - g + 3, 2.4, l.yaw, 0xcbb79a); for (const f of [0.35, 0.6, 0.85]) box('plaster', x, y + o.tower * f, z, 2.9, 0.4, 2.7, l.yaw, 0xb99f7c); for (let k = 0; k < 4; k++) box('plaster', x, h + 1.4 + k * 1.05, z, 2.5 - k * 0.5, 1.1, 2.3 - k * 0.46, l.yaw, 0xc6b08f); cyl('paint', x, z, h + 5.4, h + 7, 0.35, 0xd9a520, true, 0.05); }
      }
      // Beams across the pair of legs, X braces below the deck
      const rise = o.style === 'posts' ? [0.98] : o.style === 'janki' ? [0.42, 0.72, 1] : o.style === 'shrine' ? [0.55, 0.92] : [0.5, 0.97], y = deck(s), g = Math.max(ground(...l.at(s)), 0);
      for (const f of rise) if (y + o.tower * f > y + 3.2) { const [x, z] = l.at(s), H = o.style === 'shrine' ? 2.4 : o.style === 'janki' ? 1.5 : 0.7; box(o.style === 'shrine' ? 'plaster' : 'paint', x, y + o.tower * f, z, o.style === 'shrine' ? 1.8 : 0.5, H, cw * 2, l.yaw, o.style === 'janki' ? 0xc22f22 : o.style === 'shrine' ? 0xd98a4e : o.style === 'posts' ? 0xc9cdca : GREY); }
      if (o.style === 'posts') for (const q of [-1, 1]) seg('paint', l, s, s, q * cw, -q * cw, Math.min(y - 1, g + 1), y - 0.8, 0.14, 0xb9bdba);
      // Solid ground up to the deck, and steps down
      const e = d < 0 ? 0 : L, yd = deck(e), [x, z] = l.at((s + e) / 2), gg = Math.min(ground(x, z), ground(...l.at(e))); if (yd - gg > 0.8) box('stone', x, (yd - 0.3 + gg - 2) / 2, z, Math.abs(e - s) + 1, yd - 0.3 - gg + 2, o.wide + 0.8, l.yaw, 0xa8a094); const ge = ground(...l.at(e + d * 6)); if (yd - ge > 0.7) steps(l, e, 0, o.wide, ge, yd, d);
    }
    claim(...l.at(0), 11); claim(...l.at(L), 11); for (let s = 0; s <= L; s += 14) claim(...l.at(s), W + 5);
  };

  // ---------- Road and rail bridges ----------
  const beam = (P, w, kind) => {
    let L = 0; const s0 = [0]; for (let i = 1; i < P.length; i++) s0.push((L += Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))); if (L < 9) return; const rail = kind === 'rail', ya = ground(...P[0]) + 0.35, yb = ground(...P.at(-1)) + 0.35; let need = 0; const N = Math.max(2, Math.round(L / 6)), at = (s) => { let i = 0; while (i < P.length - 2 && s0[i + 1] < s) i++; const u = (s - s0[i]) / (s0[i + 1] - s0[i] || 1); return [P[i][0] + (P[i + 1][0] - P[i][0]) * u, P[i][1] + (P[i + 1][1] - P[i][1]) * u, Math.atan2(-(P[i + 1][1] - P[i][1]), P[i + 1][0] - P[i][0])]; };
    for (let i = 0; i <= N; i++) { const s = L * i / N, [x, z] = at(s); need = Math.max(need, (ground(x, z) + (L > 60 ? 2.6 : 1) - (ya + (yb - ya) * i / N)) * Math.min(1, 4 * (i / N) * (1 - i / N) + 0.3)); }
    const ramp = Math.min(0.28, 45 / L), deck = (s) => { const u = s / L, r = Math.min(1, u / ramp, (1 - u) / ramp); return ya + (yb - ya) * u + need * r * r * (3 - 2 * r); }, wide = rail ? 4.4 : w + 1.6;
    for (let i = 0; i < N; i++) {
      const a = L * i / N, b = L * (i + 1) / N, [x, z, yaw] = at((a + b) / 2), y = deck((a + b) / 2), k = Math.cos(yaw), n = Math.sin(yaw); box(rail ? 'steel' : 'concrete', x, y - 0.45, z, b - a + 0.1, 0.8, wide, yaw, rail ? 0x6a4a3a : 0xb4afa4); if (!rail) box('asphalt', x, y - 0.02, z, b - a + 0.1, 0.1, w, yaw, 0x9a9c99, false);
      for (const q of [-1, 1]) { const o = q * (wide / 2 - 0.12), px = x + o * n, pz = z + o * k; if (rail) { box('steel', px, y + 0.35, pz, b - a + 0.1, 2.3, 0.22, yaw, 0x7a4a38); box('steel', px, y + 1.5, pz, b - a + 0.1, 0.14, 0.6, yaw, 0x6a4030, false); } else { box('concrete', px, y + 0.4, pz, b - a + 0.1, 0.75, 0.2, yaw, 0xd2ccbf); box('paint', px, y + 0.95, pz, b - a + 0.1, 0.08, 0.08, yaw, YELLOW, false); } }
      if (i && i % (rail ? 4 : 5) === 0) { const [qx, qz, qy] = at(a), g = ground(qx, qz), h = deck(a) - 0.8; if (h - g > 1.4) { box('concrete', qx, (h + g - 2) / 2, qz, 1.5, h - g + 2, wide * 0.62, qy, 0xa9a498); box('concrete', qx, h - 0.35, qz, 1.9, 0.7, wide * 0.95, qy, 0xb4afa4); } }
    }
    for (let s = 0; s <= L; s += 9) claim(at(s)[0], at(s)[1], wide / 2 + 3); if (rail) out.rails.push((x, z) => { let best = 1e9, y = null; for (let i = 0; i <= N * 2; i++) { const s = L * i / N / 2, [a, b] = at(s), d = Math.hypot(a - x, b - z); if (d < best) { best = d; y = deck(s); } } return best < 5 ? y : null; });
  };
  const pts = (b) => { const p = []; for (let i = 3; i < b.length; i += 2) p.push([b[i], b[i + 1]]); return p; };
  for (const b of D.bridges || []) {
    const P = pts(b), a = P[0], z = P.at(-1), e = [...a, ...z], L = Math.hypot(z[0] - a[0], z[1] - a[1]), wet = [0.3, 0.5, 0.7].some((u) => t.height(a[0] + (z[0] - a[0]) * u, a[1] + (z[1] - a[1]) * u) < -0.5);
    if (/ram jhula/i.test(b[0])) suspension(e, { wide: 2.6, deck: 13.5, tower: 16, inset: 13, back: 24, camber: 1.4, cable: 0.13, twin: 0.55, style: 'posts', steel: 0x9aa09d, rail: 0xc9cfcb, cross: true });
    else if (/lakshman|laxman/i.test(b[0])) suspension(e, { wide: 2.1, deck: 18, tower: 14.5, inset: 7, back: 22, camber: 1.2, cable: 0.12, twin: 0.5, style: 'lattice', steel: 0x6f7a76, rail: 0x5f7f6c, cross: true });
    else if (/jan+a?ki/i.test(b[0])) suspension(e, { wide: 6.4, deck: 13, tower: 25, inset: 42, back: 6, camber: 2.6, cable: 0.2, twin: 0.7, spread: 0.5, seg: 5, style: 'janki', steel: 0xe4e0d4, rail: 0xe9e4d6, lamps: 3, cross: true });
    else if (wet && L > 90 && id === 'rishikesh') suspension(e, { wide: 7, deck: 20, tower: 17, inset: 20, back: 8, camber: 1.6, cable: 0.2, twin: 0.7, spread: 0.5, seg: 4, style: 'shrine', steel: 0xbfa98a, rail: 0xe6dcc6, lamps: 4, glass: true });
    else beam(P, Math.max(b[2], 4), b[1]);
  }

  // ---------- Helpers for the banks ----------
  /** Which way the river lies from a point on land, and how far: the average direction of the nearest water, so banks come out straight. */
  const toWater = (x, z) => { let near = 1e9; const hits = []; for (let a = 0; a < 6.283; a += 0.1) for (let r = 2; r < 160; r += 2) if (t.depth(x + Math.cos(a) * r, z + Math.sin(a) * r) > 0.2) { hits.push([r, Math.cos(a), Math.sin(a)]); near = Math.min(near, r); break; } let dx = 0, dz = 0; for (const [r, c2, s2] of hits) if (r < near + 14) { dx += c2; dz += s2; } const l = Math.hypot(dx, dz) || 1; return [near, dx / l, dz / l]; };
  /** The nearest dry ground, for places the map marks at the water's edge. */
  const ashore = (x, z) => { if (t.depth(x, z) < -0.5) return [x, z]; for (let r = 2; r < 160; r += 2) for (let a = 0; a < 6.283; a += 0.1) if (t.depth(x + Math.cos(a) * r, z + Math.sin(a) * r) < -0.5) return [x + Math.cos(a) * (r + 5), z + Math.sin(a) * (r + 5)]; return [x, z]; };
  /** Bathing steps running along the bank, from the promenade down into the water. */
  const ghat = (x0, z0, len, col = 0xd9c3a8, top = 3.6) => {
    const [x, z] = ashore(x0, z0), [r, dx, dz] = toWater(x, z), ex = x + dx * (r + 1.5), ez = z + dz * (r + 1.5), yaw = Math.atan2(-dx, -dz), n = Math.round((top + 0.9) / 0.38); let px = 0, pz = 0; claim(ex - dx * n * 0.45, ez - dz * n * 0.45, len * 0.55);
    for (let i = 0; i < n; i++) { const d = i * 0.95, y = -0.9 + i * 0.38, cx = ex - dx * d, cz = ez - dz * d; box('plaster', cx, y - 1.4, cz, len, 3.2, 1, yaw, i % 2 ? col : 0xcbb49c); px = cx; pz = cz; }
    box('plaster', px - dx * 5, top - 1.7, pz - dz * 5, len, 3.4, 10, yaw, 0xd8c6ae); for (let i = 0; i < 9; i++) { const o = ((i + 0.5) / 9 - 0.5) * len; box('plaster', px - dx * 2 + dz * -o, top + 0.02, pz - dz * 2 + dx * o, len / 20, 0.06, 5, yaw, i % 2 ? 0xe8b86a : 0xc9604a, false); } for (let i = 0; i <= 6; i++) { const o = (i / 6 - 0.5) * len * 0.92, a = px + dz * -o, b = pz + dx * o; cyl('paint', a, b, top - 0.2, top + 1, 0.16, RED); out.fires.push([a, top + 1.35, b]); lamps.push([a, top + 1.3, b]); }
    for (let i = 0; i < 46; i++) out.diyas.push([ex + dx * (3 + (i * 7.3 % 24)) - dz * ((i * 13.7 % len) - len / 2), ez + dz * (3 + (i * 7.3 % 24)) + dx * ((i * 13.7 % len) - len / 2)]); return { x: px, z: pz, y: top, dx, dz, yaw, ex, ez };
  };
  /** Temple with a curved spire. */
  const shikhara = (x, z, w, h, col = WHITE, trim = ORANGE) => { const g = t.height(x, z), F = frame(x, g, z, 0); claim(x, z, w * 0.9); F.box('stone', 0, 0.2, 0, w + 2, 1.8, w + 2, 0xbfb6a6); F.box('plaster', 0, 1 + h * 0.17, 0, w, h * 0.34, w, col); F.box('plaster', 0, 1 + h * 0.35, 0, w + 0.7, 0.4, w + 0.7, trim); const N = 22, cur = (u) => w * 0.84 * (1 - u ** 2.1) ** 0.9 + 0.5; for (let i = 0; i < N; i++) { const u = i / N, s = cur(u), y = 1 + h * (0.37 + u * 0.52), hh = h * 0.52 / N + 0.03; F.box('plaster', 0, y, 0, s, hh, s, i % 6 === 5 ? trim : col); F.box('plaster', 0, y, 0, s * 0.42, hh, s + 0.36, col); F.box('plaster', 0, y, 0, s + 0.36, hh, s * 0.42, col); }
    for (const a of [-1, 1]) for (const b of [-1, 1]) for (let i = 0; i < 6; i++) { const s = w * 0.2 * (1 - (i / 6) ** 2) + 0.12; F.box('plaster', a * w * 0.4, 1 + h * 0.36 + i * h * 0.03, b * w * 0.4, s, h * 0.032, s, i === 5 ? trim : col); }
    F.cyl('plaster', 0, 0, 1 + h * 0.885, 1 + h * 0.925, 0.95, trim); F.cyl('paint', 0, 0, 1 + h * 0.925, 1 + h * 1.05, 0.34, 0xd9a520, 0.04); F.cyl('paint', 0.3, 0, 1 + h * 0.92, 1 + h * 1.13, 0.04, 0x8a5a2a); F.box('fabric', 0.85, 1 + h * 1.09, 0, 1.1, 0.7, 0.04, RED, false); for (const s of [-1, 1]) F.box('glass', 0, 2.2, s * (w / 2 + 0.03), w * 0.34, 2.4, 0.08, 0x3a3f42, false); };
  const horse = (x, y, z, yaw) => { const k = Math.cos(yaw), n = Math.sin(yaw), P = (a, b, c2) => [x + a * k + c2 * n, y + b, z - a * n + c2 * k], C = (a, b, r, s = false) => cap('plaster', P(...a), P(...b), r, WHITE, s); C([-0.8, 1.55, 0], [0.7, 1.75, 0], 0.42, true); C([0.75, 1.85, 0], [1.35, 2.75, 0], 0.24); C([1.35, 2.75, 0], [1.85, 2.5, 0], 0.17); C([-1, 1.7, 0], [-1.45, 0.9, 0], 0.09); for (const s of [-1, 1]) { C([-0.75, 1.4, s * 0.2], [-0.85, 0, s * 0.22], 0.11); C([0.65, 1.5, s * 0.2], [1.25, 1.05, s * 0.2], 0.1); C([1.25, 1.05, s * 0.2], [1.1, 0.45, s * 0.2], 0.08); } cap('paint', P(0.9, 2, -0.26), P(0.9, 2, 0.26), 0.28, ORANGE, false); };

  if (id === 'rishikesh') {
    // Trayambakeshwar, the thirteen-storey temple by Lakshman Jhula: broad arcaded base, stepped tiers, spire
    {
      const x = 1650, z = -1305, [, dx, dz] = toWater(x, z), yaw = Math.atan2(dx, dz), g = t.height(x, z), F = frame(x, g, z, yaw); claim(x, z, 32); F.box('stone', 0, -2, 0, 54, 6, 26, 0xa69c8c);
      let y = 1; const tier = (w, d, h, body, band, arches) => { F.box('plaster', 0, y + h / 2, 0, w, h, d, body); F.box('plaster', 0, y + h, 0, w + 1.8, 0.45, d + 1.8, band); F.box('plaster', 0, y + 0.55, d / 2 + 0.72, w + 1.4, 0.8, 0.14, CREAM); for (let i = 0; i < arches; i++) { const lx = (i + 0.5) / arches * w - w / 2; for (const s of [-1, 1]) { F.box('glass', lx, y + h * 0.52, s * (d / 2 + 0.03), w / arches * 0.62, h * 0.62, 0.1, 0x4a4238, false); F.box('plaster', lx + w / arches / 2, y + h / 2, s * (d / 2 + 0.75), 0.28, h, 0.28, CREAM); } } y += h + 0.2; };
      for (let i = 0; i < 5; i++) tier(48 - i * 0.6, 19 - i * 0.4, 3.3, i % 2 ? 0xe9d9b0 : 0xd97a3c, i % 2 ? ORANGE : 0xd9482a, 16);
      const spire = (lx, lz, w, h) => { F.box('plaster', lx, y + 1.3, lz, w, 2.6, w, YELLOW); F.roof('plaster', lx, y + 2.6, lz, w * 1.15, h, w * 1.15, 0xe0562c); F.cyl('paint', lx, lz, y + 2.6 + h * 0.94, y + 3.9 + h, 0.12, 0xd9a520, 0.03); }; for (const s of [-1, 1]) for (const q of [-1, 1]) spire(s * 21, q * 6.4, 3.4, 5.2);
      tier(36, 15, 3.2, YELLOW, ORANGE, 11); tier(29, 13, 3.1, 0xd97a3c, 0xd9482a, 9); for (const s of [-1, 1]) spire(s * 11.5, 0, 3.8, 6.4); tier(18, 11, 3, YELLOW, ORANGE, 5);
      for (let i = 0; i < 7; i++) { const r = 4.3 - i * 0.24; F.cyl('plaster', 0, 0, y, y + 2.75, r, i % 2 ? YELLOW : 0xdf8040); F.cyl('plaster', 0, 0, y + 2.6, y + 2.95, r + 0.75, i % 2 ? 0xd9482a : ORANGE); for (let a = 0; a < 6; a++) { const q = a / 6 * 6.283; F.box('glass', Math.cos(q) * (r + 0.01), y + 1.4, -Math.sin(q) * (r + 0.01), 0.1, 1.5, r * 0.42, 0x3d352c, false, q); } y += 2.95; } F.cyl('plaster', 0, 0, y, y + 7, 3, 0xe0562c, 0.25); F.cyl('paint', 0, 0, y + 6.8, y + 9, 0.3, 0xd9a520, 0.04);
    }
    // Parmarth Niketan: ghat, and Shiva seated on a platform in the river
    { const h = ghat(-250, -497, 62, 0xe3c6b0), sx = h.ex + h.dx * 9, sz = h.ez + h.dz * 9; cyl('stone', sx, sz, -6, 1.5, 4.6, 0xcfc8ba); cyl('plaster', sx, sz, 1.5, 1.95, 4.9, ORANGE); box('stone', (sx + h.ex) / 2, 0.55, (sz + h.ez) / 2, 2, 0.5, 9, h.yaw, 0xcfc8ba); out.shiva = { x: sx, y: 1.95, z: sz, yaw: Math.atan2(h.dx, h.dz) + Math.PI }; const F = frame(h.x - h.dx * 13, h.y, h.z - h.dz * 13, h.yaw); for (const s of [-1, 1]) { F.box('plaster', s * 5, 3.6, 0, 2.4, 8, 3, 0xf0cfa0); F.box('plaster', s * 5, 7.7, 0, 3, 0.5, 3.6, ORANGE); F.cyl('plaster', s * 5, 0, 7.9, 10.6, 1.3, 0xe0562c, 0.2); F.cyl('paint', s * 5, 0, 10.5, 11.6, 0.18, 0xd9a520, 0.03); } for (let i = 0; i <= 8; i++) { const a = i / 8 * 3.1416; F.box('plaster', Math.cos(a) * 3.3, 4.6 + Math.sin(a) * 2.2, 0, 1.5, 0.9, 2.4, 0xe9b27a, true); } F.box('plaster', 0, 7.7, 0, 8.4, 1.4, 2.2, 0xf0cfa0); F.box('plaster', 0, 8.6, 0, 9.2, 0.4, 2.8, ORANGE); F.cyl('plaster', 0, 0, 8.7, 12.2, 1.7, 0xf2d9a8, 0.3); F.cyl('paint', 0, 0, 12.1, 13.4, 0.2, 0xd9a520, 0.03); }
    // Swargashram clock tower
    { const x = -205, z = -470, g = t.height(x, z), F = frame(x, g, z, 0.4); claim(x, z, 6); F.box('plaster', 0, 9, 0, 4.2, 20, 4.2, 0xefe2c4); for (const h of [6, 12, 18.6]) F.box('plaster', 0, h, 0, 4.9, 0.5, 4.9, 0xb5533a); for (const [a, b] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) { F.box('paint', a * 2.14, 15.4, b * 2.14, a ? 0.12 : 2.2, 2.2, a ? 2.2 : 0.12, 0xf6f3e8, false); F.box('paint', a * 2.2, 15.7, b * 2.2, 0.12, 0.8, 0.12, 0x15181a, false); F.box('paint', a * 2.2, 15.4, b * 2.2, a ? 0.12 : 0.6, 0.1, a ? 0.6 : 0.12, 0x15181a, false); } F.roof('plaster', 0, 19, 0, 5, 4.5, 5, 0xb5533a); }
    // Triveni Ghat: long steps and the chariot of the Gita
    { const h = ghat(-1215, 1290, 120, 0xdcc0ae, 4), bx = h.x - h.dx * 9, bz = h.z - h.dz * 9, F = frame(bx, h.y, bz, h.yaw); F.box('concrete', 0, 3.6, 0, 13, 0.5, 6, 0xb2472f); for (const s of [-1, 1]) for (const q of [-1, 0, 1]) F.box('plaster', q * 5.6, 1.7, s * 2.5, 0.6, 3.6, 0.6, 0x9c3b2a); const k = Math.cos(h.yaw), n = Math.sin(h.yaw), y = h.y + 3.85; for (let i = 0; i < 4; i++) { const lx = 2.6 + (i % 2) * 1.5, lz = (i - 1.5) * 1.05; horse(bx + lx * k + lz * n, y, bz - lx * n + lz * k, h.yaw); } F.box('paint', -2.6, 4.9, 0, 3, 1, 2.2, 0xd9a520); for (const s of [-1, 1]) F.cyl('paint', -2.6, s * 1.25, 3.95, 5.3, 0.7, 0xc98a1a); F.cyl('paint', -3.2, 0, 5.2, 8.4, 0.07, 0xd9a520); F.cyl('paint', -3.2, 0, 8.3, 9, 1.35, YELLOW, 0.15); F.cyl('plaster', -2.4, 0.4, 5.3, 6.9, 0.36, 0x3a78b0, 0.24); F.cyl('plaster', -3, -0.4, 5.3, 7, 0.38, 0xd8b08a, 0.24); shikhara(h.x - h.dx * 26 - h.dz * 34, h.z - h.dz * 26 + h.dx * 34, 7, 17); shikhara(h.x - h.dx * 28 + h.dz * 30, h.z - h.dz * 28 - h.dx * 30, 8, 20, 0xf0d9c0, RED); }
    ghat(-150, -65, 70, 0xd8c9b2); ghat(1512, -1462, 34); ghat(1600, -1205, 30);
    shikhara(165, -854, 7, 18); shikhara(1392, -1300, 8, 22, 0xf3ece0, RED); shikhara(1713, -1419, 7, 18, 0xf0d2b0); shikhara(1069, -1410, 6, 16); shikhara(-1156, 962, 9, 22); shikhara(-885, -303, 7, 17, 0xefe0c8, YELLOW); shikhara(1640, -1222, 5, 14, 0xe9b27a, RED);
    // Beatles Ashram: the river-stone meditation domes in the forest
    for (let i = 0; i < 12; i++) { const x = -196 + (i % 6) * 15 + (i > 5 ? 7 : 0), z = 268 + Math.floor(i / 6) * 17 + (i % 3) * 3, g = t.height(x, z); claim(x, z, 5); cyl('stone', x, z, g - 1.5, g + 2.3, 2.3, 0xa7a196, true, 2.1); cyl('stone', x, z, g + 2.3, g + 4.1, 2.1, 0x9c968b, true, 1.1); cyl('stone', x, z, g + 4.1, g + 4.8, 1.1, 0x918b80, true, 0.3); box('glass', x, g + 1.1, z + 2.28, 1, 1.9, 0.1, 0x2c2a26, false); }
  } else {
    // Raiwala Junction: two platforms with sheds, and the station house
    const x = -1752, z = -450, g = t.height(x, z), yaw = c.along(x, z); claim(x, z, 34); const F = frame(x, g, z, yaw); for (const s of [-1, 1]) { F.box('concrete', 0, 0.1, s * 11, 190, 1.5, 6, 0xb6afa2); F.box('paint', 0, 0.9, s * 8.05, 190, 0.08, 0.35, YELLOW, false); for (let i = -3; i <= 3; i++) { F.cyl('steel', i * 13, s * 11, 0.5, 5, 0.12, 0x3c6a8a); lamps.push([...F.at(i * 13 + 6, s * 11).slice(0, 1), g + 4.6, F.at(i * 13 + 6, s * 11)[1]]); } F.box('metal', 0, 5.1, s * 11, 84, 0.18, 7, 0x8a3a2c); } F.box('house', 0, 3.4, 22, 34, 6, 9, 0xe9d9b0); F.roof('tin', 0, 6.4, 22, 36, 3, 11, 0x9c3b2a, 0xe9d9b0); F.box('paint', 0, 4, 14.2, 7, 1.5, 0.15, YELLOW);
    for (const [a, b, w, h] of [[-1290, 742, 8, 20], [-612, 10, 6, 16]]) shikhara(a, b, w, h);
  }
  return out;
}
