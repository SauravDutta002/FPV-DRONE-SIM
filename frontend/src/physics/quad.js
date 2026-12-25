import { clamp } from '../core/math.js';

/*
 * Rigid-body model of a 5-inch freestyle/race quad.
 * Frame: X right, Y up, -Z forward (same as three.js). SI units throughout.
 * Motor order follows Betaflight: 0 rear-right, 1 front-right, 2 rear-left, 3 front-left.
 */
export const G = 9.80665;
const RHO = 1.225;

export const SPEC = {
  mass: 0.72,                      // kg, all-up with 6S pack
  I: [0.0031, 0.0052, 0.0026],     // kg m^2 about X (pitch), Y (yaw), Z (roll)
  arm: 0.08,                       // motor offset along X and Z
  kv: 1950,
  R: 0.13,                         // winding + ESC resistance per motor, ohm
  Jr: 8.2e-6,                      // bell + prop inertia
  kT: 1.62e-6,                     // N / (rad/s)^2, static
  kQ: 2.0e-8,                     // Nm / (rad/s)^2
  propR: 0.0648,
  pitch: 0.142,                    // effective zero-thrust advance per rev, m
  kH: 1.1e-5,                      // rotor in-plane drag, N per (rad/s)(m/s)
  cda: [0.013, 0.028, 0.0115],     // drag areas side / top / front, m^2
  cells: 6,
  capacity: 1.3,                   // Ah
  Rbat: 0.016,
  maxI: 48,
};

export const MOTORS = [
  { x: SPEC.arm, z: SPEC.arm, spin: 1 },     // spin = sign of the reaction torque about +Y
  { x: SPEC.arm, z: -SPEC.arm, spin: -1 },
  { x: -SPEC.arm, z: SPEC.arm, spin: -1 },
  { x: -SPEC.arm, z: -SPEC.arm, spin: 1 },
];

// Contact spheres: [x, y, z, radius, isProp]
const CONTACTS = [
  [0.125, 0.018, 0.125, 0.018, 1], [0.125, 0.018, -0.125, 0.018, 1],
  [-0.125, 0.018, 0.125, 0.018, 1], [-0.125, 0.018, -0.125, 0.018, 1],
  [0.08, -0.012, 0.08, 0.018, 0], [0.08, -0.012, -0.08, 0.018, 0],
  [-0.08, -0.012, 0.08, 0.018, 0], [-0.08, -0.012, -0.08, 0.018, 0],
  [0, 0.055, 0.04, 0.02, 0], [0, 0.045, -0.07, 0.02, 0],
];

const Ke = 60 / (2 * Math.PI * SPEC.kv);
const DISC = Math.PI * SPEC.propR ** 2;

/** Open-circuit LiPo cell voltage against state of charge. */
const OCV = [3.2, 3.55, 3.66, 3.72, 3.77, 3.82, 3.88, 3.95, 4.03, 4.11, 4.2];
export function cellOCV(soc) {
  const s = clamp(soc) * 10, i = Math.min(9, Math.floor(s));
  return OCV[i] + (OCV[i + 1] - OCV[i]) * (s - i);
}

export class Quad {
  constructor() {
    this.p = [0, 0, 0]; this.v = [0, 0, 0];
    this.q = [0, 0, 0, 1];           // x y z w
    this.w = [0, 0, 0];              // body rates, rad/s
    this.m = [0, 0, 0, 0];           // motor speed, rad/s
    this.r = new Float64Array(9);    // body->world, row major
    this.wash = [0, 0, 0, 0];
    this.gust = [0, 0, 0];
    this.c = { d: 0, nx: 0, ny: 0, nz: 0 };
    this.reset([0, 0, 0], 0);
  }

  reset(p, yaw, keepBattery = false) {
    this.p[0] = p[0]; this.p[1] = p[1]; this.p[2] = p[2];
    this.v.fill(0); this.w.fill(0); this.m.fill(0); this.wash.fill(0);
    this.q[0] = 0; this.q[1] = Math.sin(yaw / 2); this.q[2] = 0; this.q[3] = Math.cos(yaw / 2);
    if (!keepBattery) { this.used = 0; this.vbat = 4.2 * SPEC.cells; }
    this.amps = 0; this.thrust = 0; this.impact = 0; this.touching = false; this.propHit = false;
    this.propwash = 0; this.accel = [0, 0, 0]; this.still = 0;
    this.updateR();
  }

  updateR() {
    const [x, y, z, w] = this.q, r = this.r;
    r[0] = 1 - 2 * (y * y + z * z); r[1] = 2 * (x * y - z * w); r[2] = 2 * (x * z + y * w);
    r[3] = 2 * (x * y + z * w); r[4] = 1 - 2 * (x * x + z * z); r[5] = 2 * (y * z - x * w);
    r[6] = 2 * (x * z - y * w); r[7] = 2 * (y * z + x * w); r[8] = 1 - 2 * (x * x + y * y);
  }

  get soc() { return 1 - this.used / SPEC.capacity; }

  /**
   * @param duty  four ESC duty cycles 0..1, or null when disarmed (motors freewheel)
   * @param world { contact(x,y,z,r,out) -> bool, height(x,z) }
   * @param env   { wind:[x,y,z], gust: m/s, infiniteBattery }
   */
  step(dt, duty, world, env) {
    const { p, v, w, r, m } = this;
    const S = SPEC;
    // A disarmed quad at rest sleeps until its motors are commanded again
    if (duty) this.still = 0;
    else if (this.still > 0.25) {
      v.fill(0); w.fill(0); m.fill(0); this.thrust = this.propwash = 0; this.touching = true;
      this.amps += (0.9 - this.amps) * dt / 0.05;
      return;
    }

    // Gusts: first-order filtered noise riding on the mean wind
    let ax = p[0], az = p[2];
    const gk = Math.sqrt(2 * dt / 1.2) * env.gust;
    for (let i = 0; i < 3; i++) this.gust[i] += -this.gust[i] * dt / 1.2 + gk * (Math.random() * 2 - 1) * 1.73 * (i === 1 ? 0.5 : 1);
    const wx = v[0] - env.wind[0] - this.gust[0];
    const wy = v[1] - env.wind[1] - this.gust[1];
    const wz = v[2] - env.wind[2] - this.gust[2];
    // Air-relative velocity in the body frame
    const bx = r[0] * wx + r[3] * wy + r[6] * wz;
    const by = r[1] * wx + r[4] * wy + r[7] * wz;
    const bz = r[2] * wx + r[5] * wy + r[8] * wz;

    let Fx = -0.5 * RHO * S.cda[0] * Math.abs(bx) * bx;
    let Fy = -0.5 * RHO * S.cda[1] * Math.abs(by) * by;
    let Fz = -0.5 * RHO * S.cda[2] * Math.abs(bz) * bz;
    let Tx = -0.00035 * w[0] - 2.2e-5 * w[0] * Math.abs(w[0]);
    let Ty = -0.0005 * w[1] - 3.5e-5 * w[1] * Math.abs(w[1]);
    let Tz = -0.00035 * w[2] - 2.2e-5 * w[2] * Math.abs(w[2]);

    const ground = world.height(ax, az);
    let amps = 0.9, total = 0, wash = 0, Lr = 0;

    for (let i = 0; i < 4; i++) {
      const M = MOTORS[i], om = m[i];
      // Local air velocity at this rotor (body translation + rotation)
      const ux = bx + w[1] * M.z - w[2] * 0.015;
      const uy = by + w[2] * M.x - w[0] * M.z;
      const uz = bz + w[0] * 0.015 - w[1] * M.x;
      const lat2 = ux * ux + uz * uz;

      let T = 0;
      if (om > 30) {
        const v0 = om / (2 * Math.PI) * S.pitch;
        T = S.kT * om * om * clamp(1 - uy / v0, -0.35, 1.45);
        // Translational lift: clean air across the disc
        T *= 1 + 0.12 * Math.min(1, lat2 / 225);
        const vi = Math.sqrt(Math.max(T, 0.05) / (2 * RHO * DISC));
        // Descending into its own wake: lift loss and buffeting (prop wash / vortex ring)
        const sink = -uy / vi;
        let k = 0;
        if (sink > 0.25 && sink < 2.2) {
          k = Math.min((sink - 0.25) / 0.5, 1, (2.2 - sink) / 0.8) / (1 + lat2 / (vi * vi * 0.5));
        }
        this.wash[i] += -this.wash[i] * dt / 0.018 + Math.sqrt(2 * dt / 0.018) * (Math.random() * 2 - 1) * 1.4;
        T *= 1 - k * 0.16 + k * 0.17 * this.wash[i];
        wash += k * 0.25;
        // Ground effect (Cheeseman-Bennett)
        const h = Math.max(p[1] + r[3] * M.x + r[5] * M.z - ground, S.propR * 0.6);
        if (h < S.propR * 5 && r[4] > 0) {
          const g = S.propR / (4 * h);
          T *= 1 + Math.min(0.28, g * g / (1 - g * g)) * r[4];
        }
      }

      // In-plane rotor drag
      const kh = S.kH * om;
      Fx -= kh * ux; Fz -= kh * uz;
      Fy += T; total += T;
      Tx += -M.z * T; Tz += M.x * T;
      // Blade flapping tilts the disc away from the airflow
      Tx += kh * 0.018 * -uz; Tz += kh * 0.018 * ux;

      // Brushless motor + ESC: V = IR + Ke w
      const Q = S.kQ * om * om * clamp(1 - 0.35 * uy / Math.max(8, om / (2 * Math.PI) * S.pitch), 0.55, 1.3);
      let I = 0;
      if (duty) {
        I = clamp((duty[i] * this.vbat - Ke * om) / S.R, -28, S.maxI);
        amps += Math.max(-4, duty[i] * I);
      }
      const dom = (Ke * I - Q - (om > 0 ? 0.0035 + 1.6e-6 * om : 0)) / S.Jr;
      m[i] = Math.max(0, om + dom * dt);
      // Reaction: aero drag torque plus rotor spin-up torque
      Ty += M.spin * (Q + S.Jr * (m[i] - om) / dt);
      Lr += -M.spin * S.Jr * om;
    }

    this.amps += (amps - this.amps) * dt / 0.05;
    if (!env.infiniteBattery) this.used = Math.min(S.capacity, this.used + Math.max(0, amps) * dt / 3600);
    const vb = cellOCV(this.soc) * S.cells - amps * S.Rbat;
    this.vbat += (vb - this.vbat) * dt / 0.01;
    this.thrust = total; this.propwash = wash;

    // Rotor gyroscopic coupling + Euler's equations
    Tx += w[2] * Lr; Tz -= w[0] * Lr;
    const [Ix, Iy, Iz] = S.I;
    const wx0 = w[0], wy0 = w[1], wz0 = w[2];
    w[0] += dt * (Tx - (Iz - Iy) * wy0 * wz0) / Ix;
    w[1] += dt * (Ty - (Ix - Iz) * wz0 * wx0) / Iy;
    w[2] += dt * (Tz - (Iy - Ix) * wx0 * wy0) / Iz;

    const aX = (r[0] * Fx + r[1] * Fy + r[2] * Fz) / S.mass;
    const aY = (r[3] * Fx + r[4] * Fy + r[5] * Fz) / S.mass - G;
    const aZ = (r[6] * Fx + r[7] * Fy + r[8] * Fz) / S.mass;
    this.accel[0] = aX; this.accel[1] = aY; this.accel[2] = aZ;
    v[0] += aX * dt; v[1] += aY * dt; v[2] += aZ * dt;

    this.contacts(world);

    const calm = !duty && this.touching && m[0] + m[1] + m[2] + m[3] < 1 && Math.hypot(v[0], v[1], v[2]) < 0.08 && Math.hypot(w[0], w[1], w[2]) < 0.4;
    this.still = calm ? this.still + dt : 0;

    p[0] += v[0] * dt; p[1] += v[1] * dt; p[2] += v[2] * dt;
    const q = this.q, hx = w[0] * dt * 0.5, hy = w[1] * dt * 0.5, hz = w[2] * dt * 0.5;
    const [qx, qy, qz, qw] = q;
    q[0] += qw * hx + qy * hz - qz * hy;
    q[1] += qw * hy + qz * hx - qx * hz;
    q[2] += qw * hz + qx * hy - qy * hx;
    q[3] += -qx * hx - qy * hy - qz * hz;
    const n = 1 / Math.hypot(q[0], q[1], q[2], q[3]);
    q[0] *= n; q[1] *= n; q[2] *= n; q[3] *= n;
    this.updateR();
  }

  contacts(world) {
    const { p, v, w, r, c } = this, S = SPEC, [Ix, Iy, Iz] = S.I;
    this.touching = false;
    if (!world.near(p[0], p[1], p[2])) return;
    for (const C of CONTACTS) {
      // Arm vector in world space
      const rx = r[0] * C[0] + r[1] * C[1] + r[2] * C[2];
      const ry = r[3] * C[0] + r[4] * C[1] + r[5] * C[2];
      const rz = r[6] * C[0] + r[7] * C[1] + r[8] * C[2];
      if (!world.contact(p[0] + rx, p[1] + ry, p[2] + rz, C[3], c)) continue;
      this.touching = true;
      const { nx, ny, nz, d } = c;
      // Angular velocity in world space
      const ox = r[0] * w[0] + r[1] * w[1] + r[2] * w[2];
      const oy = r[3] * w[0] + r[4] * w[1] + r[5] * w[2];
      const oz = r[6] * w[0] + r[7] * w[1] + r[8] * w[2];
      const ux = v[0] + oy * rz - oz * ry, uy = v[1] + oz * rx - ox * rz, uz = v[2] + ox * ry - oy * rx;
      const vn = ux * nx + uy * ny + uz * nz;
      p[0] += nx * d * 0.35; p[1] += ny * d * 0.35; p[2] += nz * d * 0.35;
      if (vn >= 0) continue;
      if (-vn > this.impact) this.impact = -vn;
      if (C[4] && -vn > 1) this.propHit = true;

      const inv = (dx, dy, dz) => {      // effective inverse mass along a world direction
        const cx = ry * dz - rz * dy, cy = rz * dx - rx * dz, cz = rx * dy - ry * dx;
        const lx = r[0] * cx + r[3] * cy + r[6] * cz, ly = r[1] * cx + r[4] * cy + r[7] * cz, lz = r[2] * cx + r[5] * cy + r[8] * cz;
        return 1 / S.mass + lx * lx / Ix + ly * ly / Iy + lz * lz / Iz;
      };
      const e = vn < -0.6 ? 0.32 : 0;
      const jn = -(1 + e) * vn / inv(nx, ny, nz);
      let tx = ux - vn * nx, ty = uy - vn * ny, tz = uz - vn * nz;
      const vt = Math.hypot(tx, ty, tz);
      let Jx = nx * jn, Jy = ny * jn, Jz = nz * jn;
      if (vt > 1e-5) {
        tx /= vt; ty /= vt; tz /= vt;
        const jt = Math.min(0.55 * jn, vt / inv(tx, ty, tz));
        Jx -= tx * jt; Jy -= ty * jt; Jz -= tz * jt;
      }
      v[0] += Jx / S.mass; v[1] += Jy / S.mass; v[2] += Jz / S.mass;
      const cx = ry * Jz - rz * Jy, cy = rz * Jx - rx * Jz, cz = rx * Jy - ry * Jx;
      w[0] += (r[0] * cx + r[3] * cy + r[6] * cz) / Ix;
      w[1] += (r[1] * cx + r[4] * cy + r[7] * cz) / Iy;
      w[2] += (r[2] * cx + r[5] * cy + r[8] * cz) / Iz;
    }
  }
}
