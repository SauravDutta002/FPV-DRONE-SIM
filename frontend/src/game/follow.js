import { clamp } from '../core/math.js';

const LIM = 55 * Math.PI / 180, STEP = 0.7;

/**
 * Flies one drone behind another. It keeps to the exact path the leader took, which is known to be clear, cuts across
 * only where it has checked the straight line, and stays a few metres back: further at speed. Output is ordinary stick positions for
 * Angle mode with altitude hold, so the follower obeys the same physics as everyone else.
 */
export class Follow {
  /** surface(x, z): height of the ground. solid(x, y, z, r): is anything within r of this point? */
  constructor(surface, solid = () => true) { this.surface = surface; this.solid = solid; this.reset(); }
  reset() { this.trail = []; this.at = 0; this.joined = false; this.gap = 5; this.look = 0; this.out = { throttle: 0.5, roll: 0, pitch: 0, yaw: 0 }; }

  /** Remember where the leader has been. Call every frame, whether or not anyone is following. */
  record(p, speed = 40) {
    const T = this.trail, l = T[T.length - 1]; if (l) { const d = Math.hypot(p[0] - l[0], p[1] - l[1], p[2] - l[2]); if (d < STEP) return; if (d > 45) { this.trail = [[...p, 0, speed]]; this.at = 0; this.joined = false; this.cut = undefined; return; } T.push([p[0], p[1], p[2], l[3] + d, speed]); } else T.push([p[0], p[1], p[2], 0, speed]);
    if (T.length > 900) { T.splice(0, 200); this.at = Math.max(0, this.at - 200); if (this.cut !== undefined) this.cut = Math.max(0, this.cut - 200); }
  }
  dist(i, p) { const c = this.trail[i]; return Math.hypot(c[0] - p[0], c[1] - p[1], c[2] - p[2]); }

  /** Is the straight line from p to trail point i open air, with room to spare? */
  open(p, i) {
    const g = this.trail[i], d = Math.hypot(g[0] - p[0], g[1] - p[1], g[2] - p[2]); if (d > 220) return false; const n = Math.ceil(d / 1.3);
    for (let k = 1; k <= n; k++) { const u = k / n, x = p[0] + (g[0] - p[0]) * u, y = p[1] + (g[1] - p[1]) * u, z = p[2] + (g[2] - p[2]) * u; if (y < this.surface(x, z) + 1.6 || this.solid(x, y, z, 1.5)) return false; } return true;
  }

  /** q: the follower's quad. leader: { p, v }. Returns stick positions. */
  steer(q, leader) {
    const T = this.trail, p = q.p, L = leader.p, vl = Math.hypot(...leader.v), last = T[T.length - 1]; if (!last) this.record(L);
    this.gap += (clamp(3.8 + vl * 0.24, 3.8, 10) - this.gap) * 0.02; const end = T.length - 1;
    // Find our place on the trail, moving forward along it. Far off it, start by catching it up from above
    if (!this.joined) { let b = 1e9; for (let i = 0; i <= end; i++) { const d = this.dist(i, p) - i * 0.02; if (d < b) { b = d; this.at = i; } } this.joined = this.dist(this.at, p) < 9; }
    else { while (this.at < end && this.dist(this.at + 1, p) <= this.dist(this.at, p) + 0.05) this.at++; if (this.cut === undefined && this.dist(this.at, p) > 26) this.joined = false; }
    let vx, vy, vz, goal = end; while (goal > 0 && T[end][3] - T[goal][3] < this.gap - Math.hypot(L[0] - T[end][0], L[1] - T[end][1], L[2] - T[end][2])) goal--;     // the spot to sit in: one gap behind, along the trail
    // A few times a second, look for a shortcut to a later part of the trail
    if (++this.look % 10 === 0 && (!this.joined || T[goal][3] - T[this.at][3] > 7)) { const a = this.joined ? this.at : 0; for (const i of [goal, a + Math.round((goal - a) * 0.6), a + Math.round((goal - a) * 0.3)]) if (i > a + 3 && this.dist(i, p) > 3 && this.open(p, i)) { this.at = i; this.joined = true; this.cut = i; break; } }
    if (this.joined && this.cut !== undefined && this.dist(this.cut, p) < 5) this.cut = undefined;
    if (this.joined && this.cut !== undefined && this.at <= this.cut) {
      // Taking a shortcut: straight at that point, at full pace
      const g = T[Math.min(this.cut, end)], dx = g[0] - p[0], dy = g[1] - p[1], dz = g[2] - p[2], d = Math.hypot(dx, dy, dz) || 1, rest = d + T[goal][3] - T[this.cut][3], sp = Math.min(36, Math.sqrt(11 * Math.max(0, rest) + vl * vl), vl + rest * 1.3); vx = dx / d * sp; vz = dz / d * sp; vy = clamp(dy / d * sp + dy * 0.8, -8.5, 8.5); if (this.dist(this.cut, p) > 240) { this.cut = undefined; this.joined = false; }
    } else if (!this.joined) {
      // Aim for that spot, crossing everything between at a safe height
      const g = T[goal], dx = g[0] - p[0], dz = g[2] - p[2], d = Math.hypot(dx, dz); let safe = g[1]; if (d > 5) for (let k = 0; k <= 12; k++) safe = Math.max(safe, this.surface(p[0] + dx * k / 12, p[2] + dz * k / 12) + 32);
      const low = p[1] < safe - 4 && d > 8, sp = low ? 0 : Math.min(36, Math.sqrt(9 * d)); vx = d > 0.1 ? dx / d * sp : 0; vz = d > 0.1 ? dz / d * sp : 0; if (!low) { vx += leader.v[0] * 0.8; vz += leader.v[2] * 0.8; } vy = clamp((safe - p[1]) * 1.3, -7, 8.5); if (d < 4 && Math.abs(g[1] - p[1]) < 4) { this.joined = true; this.at = goal; }
    } else {
      // Along the trail as fast as the leader, plus enough to close the gap, but never faster than we can brake from
      let bend = 40; for (let j = this.at; j <= goal && T[j][3] - T[this.at][3] < 14; j++) bend = Math.min(bend, T[j][4]);      // bends are taken no faster than the leader took them, give or take
      const run = T[goal][3] - T[this.at][3], fwd = run > 0.5, sp = fwd ? Math.min(36, bend * 1.12 + 1.5, vl + Math.min(run * 1.3, Math.sqrt(9 * run) * 0.9), Math.sqrt(11 * run + vl * vl)) : 0, ahead = clamp(Math.hypot(...q.v) * 0.3, 1.2, 8); let i = this.at; if (fwd) while (i < goal && T[i][3] - T[this.at][3] < ahead) i++; else i = goal;
      const g = T[i], h = T[this.at], n = T[Math.min(end, this.at + 1)], dx = g[0] - p[0], dy = g[1] - p[1], dz = g[2] - p[2], d = Math.hypot(dx, dy, dz) || 1, k = fwd ? Math.max(sp, 1.2) / Math.max(d, 0.8) : 1.2; vx = dx * k; vz = dz * k; vy = dy * Math.max(1.6, k);
      if (fwd) { let tx = n[0] - h[0], tz = n[2] - h[2]; const l = Math.hypot(tx, tz); if (l > 0.05) { tx /= l; tz /= l; const c = (p[0] - h[0]) * -tz + (p[2] - h[2]) * tx; vx += tz * c * 1.8; vz -= tx * c * 1.8; } }      // pull back onto the line where the leader curved
      vy = clamp(vy, -8.5, 8.5);
    }
    // Personal space, whatever else is going on
    const ox = p[0] - L[0], oy = p[1] - L[1], oz = p[2] - L[2], near = Math.hypot(ox, oy, oz); if (near < 3.2) { const k = (3.2 - near) * 3 / Math.max(near, 0.2); vx += ox * k; vz += oz * k; vy += (oy + 0.4) * k * 0.6; }
    // Never sink into the ground, even where the leader has landed
    const floor = this.surface(p[0], p[2]) + 0.9; if (p[1] < floor) vy = Math.max(vy, (floor - p[1]) * 3 + 0.4);
    const ax = clamp((vx - q.v[0]) * 2.6, -13, 13), az = clamp((vz - q.v[2]) * 2.6, -13, 13), r = q.r, yaw = Math.atan2(r[2], r[8]), c = Math.cos(yaw), s = Math.sin(yaw), fx = L[0] - p[0], fz = L[2] - p[2];
    let e = Math.hypot(fx, fz) > 1.2 ? Math.atan2(-fx, -fz) - yaw : 0; e = Math.atan2(Math.sin(e), Math.cos(e)); const o = this.out;
    o.pitch = clamp(Math.atan2(-(ax * s + az * c), 9.81) / LIM, -0.95, 0.95); o.roll = clamp(Math.atan2(ax * c - az * s, 9.81) / LIM, -0.95, 0.95); o.yaw = clamp(-e * 0.9, -0.55, 0.55); o.throttle = clamp(0.5 + vy / 18, 0.02, 0.98); return o;
  }
}
