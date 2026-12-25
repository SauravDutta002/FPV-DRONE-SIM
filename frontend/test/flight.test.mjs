import test from 'node:test';
import assert from 'node:assert/strict';
import { Quad, SPEC, G } from '../src/physics/quad.js';
import { FlightController, rateCurve } from '../src/physics/fc.js';

const flat = (h = -1e6) => ({ height: () => h, near: (x, y) => y < h + 2, contact(x, y, z, r, o) { o.d = h - y + r; o.nx = 0; o.ny = 1; o.nz = 0; return o.d > 0; } });
const env = { wind: [0, 0, 0], gust: 0, infiniteBattery: false };
const DT = 0.001;
function fly(q, fc, sticks, sec, mode = 'acro', world = flat(), alt = false, cb) {
  for (let i = 0; i < sec / DT; i++) { q.step(DT, fc.update(DT, sticks, q, mode, alt), world, env); cb?.(i * DT); }
}
const S = (throttle, roll = 0, pitch = 0, yaw = 0) => ({ throttle, roll, pitch, yaw });

test('thrust, hover throttle and current are those of a 5-inch 6S quad', () => {
  const q = new Quad(), fc = new FlightController();
  let max = 0, amp = 0;
  fly(q, fc, S(1), 0.25); amp = max = 0;
  fly(q, fc, S(1), 0.15, 'acro', flat(), false, () => { max = Math.max(max, SPEC.kT * q.m.reduce((a, m) => a + m * m, 0)); amp = Math.max(amp, q.amps); });
  const twr = max / (SPEC.mass * G);
  console.log('TWR', twr.toFixed(1), 'peak A', amp.toFixed(0), 'sag V', q.vbat.toFixed(1), 'rpm', (q.m[0] * 9.55).toFixed(0));
  assert.ok(twr > 7 && twr < 12); assert.ok(amp > 90 && amp < 190);
  const h = new Quad(), f2 = new FlightController(); fly(h, f2, S(0.3), 0.1);
  fly(h, f2, S(0.5), 4, 'angle', flat(), true);
  console.log('hover throttle', f2.throttle.toFixed(3), 'A', h.amps.toFixed(1), 'vy', h.v[1].toFixed(3));
  assert.ok(f2.throttle > 0.12 && f2.throttle < 0.35); assert.ok(Math.abs(h.v[1]) < 0.15);
});

test('rate loop tracks a roll step like a tuned Betaflight quad', () => {
  const q = new Quad(), fc = new FlightController();
  fly(q, fc, S(0.3), 0.3);
  const target = rateCurve('betaflight', [1, 0.7, 0], 0.6) * Math.PI / 180;
  let t90 = null, peak = 0;
  fly(q, fc, S(0.3, 0.6), 0.5, 'acro', flat(), false, (t) => { const g = -q.w[2]; peak = Math.max(peak, g); if (t90 === null && g > 0.9 * target) t90 = t; });
  console.log('roll t90', t90, 'overshoot %', ((peak / target - 1) * 100).toFixed(1), 'final', (-q.w[2] / target).toFixed(3));
  assert.ok(t90 < 0.12); assert.ok(peak < target * 1.2); assert.ok(Math.abs(-q.w[2] / target - 1) < 0.06);
});

test('every axis turns the way the stick says', () => {
  for (const [st, f] of [[S(0.3, 0.3), (q) => q.r[3] < -0.1], [S(0.3, 0, 0.3), (q) => q.r[5] > 0.1], [S(0.3, 0, 0, 0.3), (q) => q.r[2] < -0.1]]) {
    const q = new Quad(), fc = new FlightController();
    fly(q, fc, S(0.3), 0.2); fly(q, fc, st, 0.3);
    assert.ok(f(q), JSON.stringify(st));
  }
});

test('full 670 deg/s flips stay stable and stop on command', () => {
  const q = new Quad(), fc = new FlightController();
  fly(q, fc, S(0.4), 0.3); fly(q, fc, S(0.4, 1), 0.8);
  console.log('max roll rate deg/s', (-q.w[2] * 57.3).toFixed(0));
  assert.ok(-q.w[2] * 57.3 > 600);
  fly(q, fc, S(0.4), 0.3);
  assert.ok(Math.hypot(...q.w) < 0.5, 'residual ' + q.w);
});

test('top speed and free fall are plausible', () => {
  const q = new Quad(), fc = new FlightController(); fc.maxAngle = 78;
  fly(q, fc, S(1, 0, 1), 7, 'angle');
  const kmh = Math.hypot(q.v[0], q.v[2]) * 3.6;
  console.log('top speed km/h', kmh.toFixed(0));
  assert.ok(kmh > 130 && kmh < 230);
  const d = new Quad();
  for (let i = 0; i < 1000; i++) d.step(DT, null, flat(), env);
  assert.ok(Math.abs(d.v[1] + G) < 1.2);
});

test('hands-off angle mode levels; flat-out battery lasts minutes, not hours', () => {
  const q = new Quad(), fc = new FlightController();
  fly(q, fc, S(0.25, 0.7), 0.5, 'angle'); fly(q, fc, S(0.25), 0.8, 'angle');
  assert.ok(q.r[4] > 0.995, 'level ' + q.r[4]);
  const b = new Quad(), f = new FlightController(); fly(b, f, S(0.3), 0.1); b.used = 0;
  fly(b, f, S(0.5), 5, 'angle', flat(), true);
  const min = SPEC.capacity / (b.used / 5) / 60;
  console.log('hover endurance min', min.toFixed(1));
  assert.ok(min > 3 && min < 16);
});

test('drop settles on the ground without jitter or sinking', () => {
  const w = flat(0), q = new Quad(); q.reset([0, 1, 0], 0);
  for (let i = 0; i < 3000; i++) q.step(DT, null, w, env);
  const p = q.p.slice(), r = q.r.slice();
  let drift = 0, turn = 0;
  for (let i = 0; i < 2000; i++) {
    q.step(DT, null, w, env);
    drift = Math.max(drift, Math.hypot(q.p[0] - p[0], q.p[1] - p[1], q.p[2] - p[2]));
    turn = Math.max(turn, ...q.r.map((v, k) => Math.abs(v - r[k])));
  }
  console.log('rest y', q.p[1].toFixed(4), 'drift over 2 s, mm', (drift * 1000).toFixed(2), 'attitude change', turn.toFixed(5));
  assert.ok(q.p[1] > 0.02 && q.p[1] < 0.035); assert.ok(drift < 0.003 && turn < 0.003);
});
