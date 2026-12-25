import { clamp, DEG } from '../core/math.js';

/*
 * Flight controller modelled on Betaflight: same rate curves, PID scale factors,
 * D-on-measurement, feedforward, I-term relax, TPA, airmode and X mixer.
 * Axis convention (pilot view): +roll = right, +pitch = nose down, +yaw = right.
 */
const PS = 0.032029e-3 / DEG, IS = 0.244381e-3 / DEG, DS = 0.000529e-3 / DEG, FS = 0.013754e-5 / DEG;

export const DEFAULT_PIDS = { roll: [45, 80, 30, 120], pitch: [47, 84, 34, 125], yaw: [45, 80, 0, 120] };
export const DEFAULT_RATES = {
  type: 'betaflight',
  betaflight: { roll: [1.0, 0.7, 0], pitch: [1.0, 0.7, 0], yaw: [1.0, 0.7, 0] },   // RC rate, super rate, expo
  actual: { roll: [70, 670, 0], pitch: [70, 670, 0], yaw: [70, 670, 0] },          // centre, max, expo
};

/** Stick deflection (-1..1) to commanded rate in deg/s. */
export function rateCurve(type, [a, b, c], x) {
  const ax = Math.abs(x);
  if (type === 'actual') {
    const expo = ax * (Math.pow(x, 5) * c + x * (1 - c));
    return x * a + Math.max(0, b - a) * expo;
  }
  const cmd = x * ax * ax * ax * c + x * (1 - c);
  const rc = a > 2 ? a + 14.54 * (a - 2) : a;
  let rate = 200 * rc * cmd;
  if (b) rate /= clamp(1 - ax * b, 0.01, 1);
  return clamp(rate, -1998, 1998);
}

const AX = ['roll', 'pitch', 'yaw'];
//               roll pitch yaw   (rear-right, front-right, rear-left, front-left)
const MIX = [[-1, 1, -1], [-1, -1, 1], [1, 1, 1], [1, -1, -1]];
const IDLE = 0.055;

export class FlightController {
  constructor() {
    this.pids = structuredClone(DEFAULT_PIDS);
    this.rates = structuredClone(DEFAULT_RATES);
    this.maxAngle = 55;
    this.duty = [0, 0, 0, 0];
    this.reset();
  }

  reset() {
    this.i = [0, 0, 0]; this.gy = [0, 0, 0]; this.d = [0, 0, 0]; this.sp = [0, 0, 0];
    this.slow = [0, 0, 0]; this.ff = [0, 0, 0]; this.rc = [0, 0, 0];
    this.airborne = false; this.altI = 0; this.throttle = 0;
    this.duty.fill(IDLE);
  }

  /** sticks: { throttle 0..1, roll, pitch, yaw -1..1 }  mode: acro | horizon | angle */
  update(dt, s, quad, mode, altHold = false) {
    const r = quad.r, w = quad.w;
    const gyro = [-w[2], -w[0], -w[1]];
    const kRc = 1 - Math.exp(-dt * 2 * Math.PI * 35);
    this.rc[0] += (s.roll - this.rc[0]) * kRc;
    this.rc[1] += (s.pitch - this.rc[1]) * kRc;
    this.rc[2] += (s.yaw - this.rc[2]) * kRc;

    const set = [0, 0, 0];
    for (let a = 0; a < 3; a++) set[a] = rateCurve(this.rates.type, this.rates[this.rates.type][AX[a]], this.rc[a]) * DEG;

    if (mode !== 'acro') {
      const roll = Math.atan2(-r[3], r[4]);
      const pitch = Math.atan2(r[5], Math.hypot(r[3], r[4]));
      const lim = this.maxAngle * DEG;
      const la = [clamp((this.rc[0] * lim - roll) * 9, -8, 8), clamp((this.rc[1] * lim - pitch) * 9, -8, 8)];
      const blend = mode === 'angle' ? 1 : clamp(1 - Math.max(Math.abs(this.rc[0]), Math.abs(this.rc[1])) / 0.75) * (r[4] > -0.2 ? 1 : 0);
      set[0] += (la[0] - set[0]) * blend;
      set[1] += (la[1] - set[1]) * blend;
    }

    // Collective
    let thr = clamp(s.throttle);
    if (altHold) {
      const want = (Math.abs(thr - 0.5) < 0.04 ? 0 : (thr - 0.5) * 2) * 9;
      const err = want - quad.v[1];
      if (this.airborne || want > 0.2) this.altI = clamp(this.altI + err * dt * 0.09, -0.1, 0.45);
      thr = clamp((0.2 + this.altI + err * 0.075) / clamp(r[4], 0.45, 1), 0, 0.95);
      if (!this.airborne && want <= 0.2) thr = 0;
    }
    this.throttle = thr;
    if (thr > 0.12) this.airborne = true;
    if (quad.touching && thr < 0.05) this.airborne = false;

    const tpa = 1 - 0.4 * clamp((thr - 0.6) / 0.4);
    const kG = 1 - Math.exp(-dt * 2 * Math.PI * 250), kD = 1 - Math.exp(-dt * 2 * Math.PI * 95);
    const kS = 1 - Math.exp(-dt * 2 * Math.PI * 15), kF = 1 - Math.exp(-dt * 2 * Math.PI * 30);
    const u = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const [P, I, D, F] = this.pids[AX[a]];
      const prev = this.gy[a];
      this.gy[a] += (gyro[a] - prev) * kG;
      this.d[a] += (-(this.gy[a] - prev) / dt - this.d[a]) * kD;
      this.ff[a] += ((set[a] - this.sp[a]) / dt - this.ff[a]) * kF;
      this.sp[a] = set[a];
      this.slow[a] += (set[a] - this.slow[a]) * kS;
      const err = set[a] - this.gy[a];
      const relax = clamp(1 - Math.abs(set[a] - this.slow[a]) / (40 * DEG));
      if (this.airborne) this.i[a] = clamp(this.i[a] + err * dt * I * IS * relax, -0.35, 0.35);
      else this.i[a] = 0;
      u[a] = P * PS * err * tpa + this.i[a] + D * DS * this.d[a] * tpa + F * FS * this.ff[a];
      u[a] = clamp(u[a], a === 2 ? -0.4 : -0.5, a === 2 ? 0.4 : 0.5);
    }

    // Airmode mixer: keep full authority by sliding collective
    let lo = Infinity, hi = -Infinity;
    const mix = this._mix ||= [0, 0, 0, 0];
    for (let i = 0; i < 4; i++) {
      mix[i] = MIX[i][0] * u[0] + MIX[i][1] * u[1] + MIX[i][2] * u[2];
      lo = Math.min(lo, mix[i]); hi = Math.max(hi, mix[i]);
    }
    const range = hi - lo, k = range > 1 ? 1 / range : 1;
    let base = clamp(thr, -lo * k, 1 - hi * k);
    if (!this.airborne) base = thr;
    for (let i = 0; i < 4; i++) this.duty[i] = IDLE + (1 - IDLE) * clamp(base + mix[i] * k * (this.airborne ? 1 : 0.3));
    return this.duty;
  }
}
