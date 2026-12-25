/* Static world collision: heightfield + boxes (yawed), vertical cylinders and capsules in a hash grid. */
const CELL = 12;

export class CollisionWorld {
  constructor(terrain) {
    this.t = terrain; this.grid = new Map(); this.list = null; this.key = null; this.dynamic = [];
  }
  /** Tree trunks, kept as packed numbers: a town has well over a hundred thousand. */
  setTrees(trees) {
    const N = trees.length, W = 1024, T = (this.trees = { W, at: new Uint32Array(W * W + 1), d: new Float32Array(N * 5) }), cell = trees.map((p) => (Math.floor(p.x / CELL) + W / 2) * W + Math.floor(p.z / CELL) + W / 2);
    for (const c of cell) T.at[c + 1]++; for (let i = 0; i < W * W; i++) T.at[i + 1] += T.at[i]; const n = T.at.slice(); trees.forEach((p, i) => T.d.set([p.x, p.z, p.y - 1, p.y + p.h * 0.8, 0.018 * p.h], n[cell[i]]++ * 5)); this.key = null;
  }
  height(x, z) { return this.t.height(x, z); }

  add(s, tag) {
    s.tag = tag;
    let x0, x1, z0, z1;
    if (s.k === 'box') {
      s.c = Math.cos(s.yaw || 0); s.s = Math.sin(s.yaw || 0);
      const ex = Math.abs(s.c) * s.w / 2 + Math.abs(s.s) * s.d / 2, ez = Math.abs(s.s) * s.w / 2 + Math.abs(s.c) * s.d / 2;
      x0 = s.x - ex; x1 = s.x + ex; z0 = s.z - ez; z1 = s.z + ez;
      s.y0 = s.y - s.h / 2; s.y1 = s.y + s.h / 2;
    } else if (s.k === 'poly') {
      // Upright prism with any outline: p is a flat list x, z, x, z
      x0 = z0 = 1e9; x1 = z1 = -1e9; for (let i = 0; i < s.p.length; i += 2) { x0 = Math.min(x0, s.p[i]); x1 = Math.max(x1, s.p[i]); z0 = Math.min(z0, s.p[i + 1]); z1 = Math.max(z1, s.p[i + 1]); }
    } else if (s.k === 'cyl') {
      x0 = s.x - s.r; x1 = s.x + s.r; z0 = s.z - s.r; z1 = s.z + s.r;
    } else {
      x0 = Math.min(s.a[0], s.b[0]) - s.r; x1 = Math.max(s.a[0], s.b[0]) + s.r;
      z0 = Math.min(s.a[2], s.b[2]) - s.r; z1 = Math.max(s.a[2], s.b[2]) + s.r;
      s.y0 = Math.min(s.a[1], s.b[1]) - s.r; s.y1 = Math.max(s.a[1], s.b[1]) + s.r;
    }
    for (let i = Math.floor((x0 - 0.5) / CELL); i <= Math.floor((x1 + 0.5) / CELL); i++)
      for (let j = Math.floor((z0 - 0.5) / CELL); j <= Math.floor((z1 + 0.5) / CELL); j++) {
        const k = i * 4096 + j;
        let l = this.grid.get(k);
        if (!l) this.grid.set(k, (l = []));
        l.push(s);
      }
    this.key = null;
  }

  clear(tag) {
    for (const [k, l] of this.grid) this.grid.set(k, l.filter((s) => s.tag !== tag));
    this.key = null;
  }

  /** Broad phase: caches the candidate list for the drone's cell. */
  near(x, y, z) {
    const k = Math.floor(x / CELL) * 4096 + Math.floor(z / CELL);
    if (k !== this.key) { this.key = k; this.list = this.grid.get(k) || []; const T = this.trees;
      if (T) { const i = Math.floor(x / CELL) + T.W / 2, j = Math.floor(z / CELL) + T.W / 2; for (let a = i - 1; a <= i + 1; a++) for (let b = j - 1; b <= j + 1; b++) { if (a < 0 || b < 0 || a >= T.W || b >= T.W) continue; for (let q = T.at[a * T.W + b]; q < T.at[a * T.W + b + 1]; q++) { const o = q * 5, d = T.d; if (!this.list.own) { this.list = this.list.slice(); this.list.own = true; } this.list.push({ k: 'cyl', x: d[o], z: d[o + 1], y0: d[o + 2], y1: d[o + 3], r: d[o + 4] }); } } }
    }
    return this.list.length > 0 || y - this.t.height(x, z) < 1.2;
  }

  /** Deepest contact of a sphere against the world. */
  contact(x, y, z, r, o) {
    o.d = 0;
    const h = this.t.height(x, z);
    if (y - r < h) {
      const n = this.t.normal(x, z);
      o.d = (h - y + r) * n[1]; o.nx = n[0]; o.ny = n[1]; o.nz = n[2];
    }
    for (const s of this.list) {
      if (y + r < s.y0 || y - r > s.y1) continue;
      if (s.k === 'box') {
        const dx = x - s.x, dz = z - s.z;
        const lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c, ly = y - s.y;
        const hx = s.w / 2, hy = s.h / 2, hz = s.d / 2;
        const qx = Math.abs(lx) - hx, qy = Math.abs(ly) - hy, qz = Math.abs(lz) - hz;
        if (qx > r || qy > r || qz > r) continue;
        let nx = 0, ny = 0, nz = 0, d;
        if (qx < 0 && qy < 0 && qz < 0) {
          const m = Math.max(qx, qy, qz);
          if (m === qx) nx = Math.sign(lx) || 1; else if (m === qy) ny = Math.sign(ly) || 1; else nz = Math.sign(lz) || 1;
          d = r - m;
        } else {
          const ex = Math.max(qx, 0), ey = Math.max(qy, 0), ez = Math.max(qz, 0), l = Math.hypot(ex, ey, ez) || 1e-9;
          if (l > r) continue;
          nx = ex * Math.sign(lx) / l; ny = ey * Math.sign(ly) / l; nz = ez * Math.sign(lz) / l; d = r - l;
        }
        if (d > o.d) { o.d = d; o.nx = nx * s.c + nz * s.s; o.ny = ny; o.nz = -nx * s.s + nz * s.c; }
      } else if (s.k === 'poly') {
        const p = s.p, n = p.length; let inside = false, best = 1e18, ex = 0, ez = 0;
        for (let i = 0, j = n - 2; i < n; j = i, i += 2) {
          const ax = p[j], az = p[j + 1], bx = p[i], bz = p[i + 1]; if ((az > z) !== (bz > z) && x < (bx - ax) * (z - az) / (bz - az) + ax) inside = !inside;
          const vx = bx - ax, vz = bz - az, u = Math.max(0, Math.min(1, ((x - ax) * vx + (z - az) * vz) / (vx * vx + vz * vz || 1))), cx = ax + vx * u, cz = az + vz * u, q = (x - cx) ** 2 + (z - cz) ** 2; if (q < best) { best = q; ex = cx; ez = cz; }
        }
        const side = Math.sqrt(best), up = y - s.y1; if (!inside && side > r) continue;
        if (inside && up > -Math.max(0.6, side) && up < r) { if (r - up > o.d) { o.d = r - up; o.nx = 0; o.ny = 1; o.nz = 0; } }
        else if (up < 0) { const d = inside ? r + side : r - side, l = side || 1e-6, k = inside ? -1 : 1; if (d > o.d) { o.d = d; o.nx = k * (x - ex) / l; o.ny = 0; o.nz = k * (z - ez) / l; } }
      } else if (s.k === 'cyl') {
        const dx = x - s.x, dz = z - s.z, l = Math.hypot(dx, dz) || 1e-6;
        if (l > s.r + r) continue;
        const side = s.r + r - l, top = s.y1 + r - y;
        if (top < side && y > s.y1 - 0.5) { if (top > o.d) { o.d = top; o.nx = 0; o.ny = 1; o.nz = 0; } }
        else if (side > o.d) { o.d = side; o.nx = dx / l; o.ny = 0; o.nz = dz / l; }
      } else {
        const ax = s.b[0] - s.a[0], ay = s.b[1] - s.a[1], az = s.b[2] - s.a[2];
        const t = Math.max(0, Math.min(1, ((x - s.a[0]) * ax + (y - s.a[1]) * ay + (z - s.a[2]) * az) / (ax * ax + ay * ay + az * az)));
        const dx = x - s.a[0] - ax * t, dy = y - s.a[1] - ay * t, dz = z - s.a[2] - az * t, l = Math.hypot(dx, dy, dz) || 1e-6;
        const d = s.r + r - l;
        if (d > o.d) { o.d = d; o.nx = dx / l; o.ny = dy / l; o.nz = dz / l; }
      }
    }
    return o.d > 0;
  }
}
