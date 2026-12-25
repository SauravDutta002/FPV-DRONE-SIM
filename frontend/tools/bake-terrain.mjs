// Erodes the procedural mountains with simulated rain and writes public/terrain.bin.
// Run after changing the shape or PADS in src/world/terrain.js:  node tools/bake-terrain.mjs
import { writeFileSync } from 'node:fs';
import { CELLS, H0, HS, applyPads, naturalHeights } from '../src/world/terrain.js';
import { rng } from '../src/core/math.js';

const n = CELLS + 1, H = naturalHeights(), R = rng(11), t0 = performance.now();
const K = 3, brush = []; let bs = 0;
for (let j = -K; j <= K; j++) for (let i = -K; i <= K; i++) { const w = Math.max(0, K - Math.hypot(i, j)); if (w > 0) { brush.push([j * n + i, w]); bs += w; } }
for (const b of brush) b[1] /= bs;
const S = Float64Array.from(H, (h) => h / 4), floor = S.map((h) => h - 6);              // work in cell units so slopes are true
for (let d = 0; d < 200000; d++) {
  let x = K + 1 + R() * (n - 2 * K - 4), y = K + 1 + R() * (n - 2 * K - 4), dx = 0, dy = 0, v = 1, w = 1, sed = 0;
  for (let k = 0; k < 64; k++) {
    const i = Math.floor(x), j = Math.floor(y), u = x - i, q = y - j, c = j * n + i, a = S[c], b = S[c + 1], e = S[c + n], f = S[c + n + 1];
    const gx = (b - a) * (1 - q) + (f - e) * q, gy = (e - a) * (1 - u) + (f - b) * u, h = a * (1 - u) * (1 - q) + b * u * (1 - q) + e * (1 - u) * q + f * u * q;
    dx = dx * 0.08 - gx * 0.92; dy = dy * 0.08 - gy * 0.92; const l = Math.hypot(dx, dy); if (l < 1e-6) break; dx /= l; dy /= l; x += dx; y += dy;
    if (x < K + 1 || y < K + 1 || x > n - K - 3 || y > n - K - 3) break;
    const i2 = Math.floor(x), j2 = Math.floor(y), u2 = x - i2, q2 = y - j2, c2 = j2 * n + i2, h2 = S[c2] * (1 - u2) * (1 - q2) + S[c2 + 1] * u2 * (1 - q2) + S[c2 + n] * (1 - u2) * q2 + S[c2 + n + 1] * u2 * q2, dh = h2 - h;
    const cap = Math.max(-dh, 0.012) * v * w * 5;
    if (sed > cap || dh > 0) { const m = dh > 0 ? Math.min(dh, sed) : (sed - cap) * 0.28; sed -= m; S[c] += m * (1 - u) * (1 - q); S[c + 1] += m * u * (1 - q); S[c + n] += m * (1 - u) * q; S[c + n + 1] += m * u * q; }
    else { const m = Math.min((cap - sed) * 0.3, -dh * 0.45); for (const [o, bw] of brush) { const e2 = Math.min(m * bw, Math.max(0, S[c + o] - floor[c + o])); S[c + o] -= e2; sed += e2; } }
    v = Math.min(3, Math.sqrt(Math.max(0.01, v * v - dh * 4))); w *= 0.982;
  }
}
for (let i = 0; i < H.length; i++) H[i] = S[i] * 4;
for (let j = 1; j < n - 1; j++) for (let i = 1; i < n - 1; i++) {   // settle single-droplet pits
  const c = j * n + i; H[c] = S[c] * 2 + (S[c - 1] + S[c + 1] + S[c - n] + S[c + n]) * 0.5;
}
applyPads(H);
const out = new Uint16Array(H.length); 
if (H.some((h) => !(h > H0 && h < 500))) throw new Error('erosion went unstable');
let lo = 1e9, hi = -1e9;
for (let i = 0; i < H.length; i++) { lo = Math.min(lo, H[i]); hi = Math.max(hi, H[i]); out[i] = Math.max(0, Math.min(65535, Math.round((H[i] - H0) / HS))); }
writeFileSync(new URL('../public/terrain.bin', import.meta.url), Buffer.from(out.buffer));
console.log('baked', lo.toFixed(1), hi.toFixed(1), Math.round(performance.now() - t0), 'ms');
