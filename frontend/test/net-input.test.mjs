import test from 'node:test';
import assert from 'node:assert/strict';
import { Track, encode, decode } from '../src/net/net.js';
import { readAxis, readSwitch, detectAxis } from '../src/input/input.js';
import { Race } from '../src/game/race.js';

test('state packet round-trips', () => {
  const q = { p: [123.456, -7.5, 900.25], v: [30, -12.5, 0], q: [0.5, -0.5, 0.5, 0.5] };
  const s = decode(new DataView(encode(new ArrayBuffer(32), 42.5, q, 0.6, 3)), 0);
  assert.equal(s.flags, 3); assert.ok(Math.abs(s.t - 42.5) < 1e-3); assert.ok(Math.abs(s.thr - 0.6) < 0.005);
  q.p.forEach((v, i) => assert.ok(Math.abs(s.p[i] - v) < 1e-3)); q.v.forEach((v, i) => assert.ok(Math.abs(s.v[i] - v) < 0.01));
});

test('remote playback is smooth under 40 ms of network jitter', () => {
  const tr = new Track(), R = 60, W = 0.8, pos = (t) => [R * Math.cos(W * t), 10, R * Math.sin(W * t)], pk = [];
  for (let t = 0; t < 10; t += 1 / 30) pk.push({ at: 100 + t + 0.03 + Math.random() * 0.04, s: { flags: 0, t, p: pos(t), v: [-R * W * Math.sin(W * t), 0, R * W * Math.cos(W * t)], q: [0, 0, 0, 1], thr: 0 } });
  pk.sort((a, b) => a.at - b.at);
  let worst = 0, i = 0;
  for (let now = 101; now < 109; now += 1 / 60) {
    while (i < pk.length && pk[i].at <= now) tr.push(pk[i].s, pk[i++].at);
    const o = tr.sample(now), want = pos(now - tr.offset - 0.1);
    worst = Math.max(worst, Math.hypot(o.p[0] - want[0], o.p[2] - want[2]));
  }
  console.log('worst playback error m', worst.toFixed(3)); assert.ok(worst < 0.15);
});

test('axis calibration handles offset centres, short travel and inversion', () => {
  const m = { index: 0, invert: false, min: -0.8, center: 0.1, max: 0.9 };
  assert.equal(readAxis(0.1, m), 0); assert.equal(readAxis(0.9, m), 1); assert.equal(readAxis(-0.8, m), -1); assert.equal(readAxis(1, m), 1);
  assert.equal(readAxis(0.9, { ...m, invert: true }), -1);
  assert.deepEqual(detectAxis([0, 0, -1, 0], [0.1, 0, 0.9, 0]), { index: 2, sign: 1 });
  assert.equal(readSwitch({ axes: [0, 1], buttons: [] }, { kind: 'axis', index: 1, from: -1, to: 1 }), 1);
});

test('gates only count in the right direction, order and opening', () => {
  const g = [{ i: 0, x: 0, y: 2, z: 0, fx: 0, fz: -1, size: 1.6, kind: 'gate' }, { i: 1, x: 0, y: 2, z: -20, fx: 0, fz: -1, size: 1.6, kind: 'gate' }];
  const r = new Race(g, 1), run = (a, b) => { let e = null; r.prev = null; for (let k = 0; k <= 20; k++) e = r.update(0.01, a.map((v, i) => v + (b[i] - v) * k / 20)) || e; return e; };
  assert.equal(run([0, 2, -1], [0, 2, 1]), null, 'backwards'); assert.equal(run([3, 2, 1], [3, 2, -1]), null, 'wide');
  assert.equal(run([0, 2, 1], [0, 2, -1]).type, 'start'); assert.equal(run([0, 2, 1], [0, 2, -1]), null, 'same gate twice');
  assert.equal(run([0, 2, -19], [0, 2, -21]).type, 'gate'); assert.equal(run([0, 2, 1], [0, 2, -1]).type, 'finish');
});
