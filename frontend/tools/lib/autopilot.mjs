import { clamp } from '../../src/core/math.js';

/** Flies a course through the real physics using only stick inputs. */
export function autopilot(q, race, terrain, cruise) {
  const g = race.gates[race.next], along = (q.p[0] - g.x) * g.fx + (q.p[2] - g.z) * g.fz;
  const lat = (q.p[0] - g.x) * -g.fz + (q.p[2] - g.z) * g.fx, d = Math.hypot(g.x - q.p[0], g.z - q.p[2]);
  const back = along > 0.5 ? 14 : clamp(d * 0.55, 0, 16) * (Math.abs(lat) > 0.5 ? 1 : 0.2);
  const tx = g.x - g.fx * back + (back < 1 ? g.fx * 3 : 0), tz = g.z - g.fz * back + (back < 1 ? g.fz * 3 : 0);
  let ty = g.y;
  if (d > 9) for (let k = 0; k <= 4; k++) ty = Math.max(ty, terrain.surface(q.p[0] + (g.x - q.p[0]) * k * Math.min(1, 40 / d) / 4, q.p[2] + (g.z - q.p[2]) * k * Math.min(1, 40 / d) / 4) + 4);
  const dx = tx - q.p[0], dz = tz - q.p[2], l = Math.hypot(dx, dz) || 1, climb = Math.max(0, ty - q.p[1]), sp = Math.min(cruise, 3 + l * 0.7, 18 / (0.5 + climb * 0.4));
  const ax = clamp((dx / l * sp - q.v[0]) * 1.8, -9, 9), az = clamp((dz / l * sp - q.v[2]) * 1.8, -9, 9);
  const yaw = Math.atan2(q.r[2], q.r[8]), c = Math.cos(yaw), s = Math.sin(yaw);
  const fwd = -(ax * s + az * c), right = ax * c - az * s;
  let e = Math.atan2(-dx, -dz) - yaw; e = Math.atan2(Math.sin(e), Math.cos(e));
  const lim = 55 * Math.PI / 180;
  return { throttle: clamp(0.5 + clamp((ty - q.p[1]) * 1.8, -8, 8) / 18), pitch: clamp(Math.atan2(fwd, 9.8) / lim, -1, 1), roll: clamp(Math.atan2(right, 9.8) / lim, -1, 1), yaw: clamp(-e * 0.9, -0.6, 0.6) };
}

