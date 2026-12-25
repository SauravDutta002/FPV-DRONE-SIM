import { clamp, fbm, lerp, noise2, ridged, smoothstep } from '../core/math.js';

export const CELLS = 700;
/** Every map is a 700 x 700 grid. scale: height units of the file. haze: air density against the valley map. */
export const MAPS = {
  valley: { id: 'valley', size: 2800, file: 'terrain.bin', mask: 1400, water: true, haze: 1, falloff: 0.0042 },
  mussoorie: { id: 'mussoorie', size: 5200, file: 'maps/mussoorie.bin', mask: 2048, town: true, haze: 0.13, falloff: 0.0011 },
  rishikesh: { id: 'rishikesh', size: 5200, file: 'maps/rishikesh.bin', mask: 2048, town: true, water: true, river: true, haze: 0.17, falloff: 0.0016 },
  raiwala: { id: 'raiwala', size: 6400, file: 'maps/raiwala.bin', mask: 2400, town: true, water: true, river: true, levels: true, photo: true, haze: 0.2, falloff: 0.0018 },
  shimla: { id: 'shimla', size: 5200, file: 'maps/shimla.bin', mask: 2048, town: true, haze: 0.13, falloff: 0.0011 },
};
// Live bindings: useMap() switches every importer to the new map's dimensions
export let MAP = MAPS.valley, SIZE = MAP.size, STEP = SIZE / CELLS, HALF = SIZE / 2;
export function useMap(id) { MAP = MAPS[id]; SIZE = MAP.size; STEP = SIZE / CELLS; HALF = SIZE / 2; return MAP; }
export const WATER = 0;
export const LAKE = { x: 380, z: -260, r: 150 };

/** Levelled ground: h = null keeps the natural height at the centre. */
export const PADS = [
  { x: 0, z: 0, r: 135, f: 90, h: 8 },          // race venue
  { x: -400, z: 300, r: 85, f: 70, h: 10 },     // concrete works
  { x: 380, z: -468, r: 16, f: 45, h: 13.4 },   // bridge abutments
  { x: 380, z: -52, r: 16, f: 45, h: 13.4 },
  { x: 128, z: -176, r: 14, f: 30, h: 6 },      // lakeside start
  { x: -760, z: -280, r: 15, f: 34, h: 194 },    // summit hut
];

function raw(x, z) {
  const r = Math.hypot(x, z);
  let h = 9 + fbm(x / 210, z / 210, 4, 3) * 13 + noise2(x / 38, z / 38, 9) * 0.9;
  const edge = r + fbm(x / 420, z / 420, 2, 21) * 260;
  const m = smoothstep(330, 1150, edge);
  if (m > 0) {
    // Domain warp gives the ridgelines a wandering, eroded look
    const wx = x + fbm(x / 260, z / 260, 3, 51) * 90, wz = z + fbm(x / 260, z / 260, 3, 77) * 90;
    const ridge = ridged(wx / 560, wz / 560, 6, 5);
    h += m * ((ridge - 0.12) * 470 + fbm(x / 60, z / 60, 4, 12) * 16) * (0.55 + 0.45 * m);
  }
  return h;
}

/** Lake bed, cut after erosion so sediment cannot fill it. */
function carveLake(x, z, h) {
  const d = Math.hypot(x - LAKE.x, (z - LAKE.z) * 0.82) + fbm(x / 90, z / 90, 3, 33) * 40;
  return lerp(h, -15, 1 - smoothstep(LAKE.r * 0.55, LAKE.r * 1.35, d));
}

/** Quantisation of terrain.bin: height = H0 + value * HS metres. */
export const H0 = -40, HS = 0.0085;
const N = CELLS + 1;

export function naturalHeights() {
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = raw(i * STEP - HALF, j * STEP - HALF);
  return H;
}
export function applyPads(H) {
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = carveLake(i * STEP - HALF, j * STEP - HALF, H[j * N + i]);
  for (const p of PADS) for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const d = Math.hypot(i * STEP - HALF - p.x, j * STEP - HALF - p.z);
    if (d < p.r + p.f) H[j * N + i] = lerp(p.h, H[j * N + i], smoothstep(p.r, p.r + p.f, d));
  }
}

export class Terrain {
  /** @param buffer contents of public/terrain.bin, or of a town map, which has land cover after the heights */
  constructor(buffer, h0 = H0, hs = HS) {
    const q = new Uint16Array(buffer, 0, N * N);
    this.H = Float32Array.from(q, (v) => h0 + v * hs);
    if (buffer.byteLength >= N * N * 3) this.cover = new Uint8Array(buffer, N * N * 2, N * N);
    this._n = [0, 1, 0];
  }

  /** Exact height of the rendered triangle at x,z. */
  height(x, z) {
    const n = CELLS + 1;
    const gx = clamp((x + HALF) / STEP, 0, CELLS - 0.001), gz = clamp((z + HALF) / STEP, 0, CELLS - 0.001);
    const i = Math.floor(gx), j = Math.floor(gz), u = gx - i, v = gz - j, k = j * n + i, H = this.H;
    const a = H[k], b = H[k + 1], c = H[k + n], d = H[k + n + 1];
    return u + v < 1 ? a + (b - a) * u + (c - a) * v : d + (c - d) * (1 - u) + (b - d) * (1 - v);
  }

  normal(x, z) {
    const e = 1.5, o = this._n;
    const nx = this.height(x - e, z) - this.height(x + e, z), nz = this.height(x, z - e) - this.height(x, z + e);
    const l = 1 / Math.hypot(nx, 2 * e, nz);
    o[0] = nx * l; o[1] = 2 * e * l; o[2] = nz * l;
    return o;
  }

  /** Where each channel has its own water level: heights in 2 cm steps from -20 m. */
  setLevels(buffer) { this.L = Float32Array.from(new Uint16Array(buffer), (v) => v * 0.02 - 20); }
  /** Height of the water surface here, whether or not the ground is below it. */
  waterAt(x, z) {
    const L = this.L; if (!L) return WATER; const g = clamp((x + HALF) / STEP, 0, CELLS - 0.001), q = clamp((z + HALF) / STEP, 0, CELLS - 0.001), i = Math.floor(g), j = Math.floor(q), u = g - i, v = q - j, k = j * N + i;
    return (L[k] * (1 - u) + L[k + 1] * u) * (1 - v) + (L[k + N] * (1 - u) + L[k + N + 1] * u) * v;
  }
  /** Depth of water, negative on land. */
  depth(x, z) { return this.waterAt(x, z) - this.height(x, z); }
  /** Surface height including water. */
  surface(x, z) { return Math.max(this.height(x, z), this.waterAt(x, z)); }
}
