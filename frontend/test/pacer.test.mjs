import test from 'node:test';
import assert from 'node:assert/strict';
import { Pacer } from '../src/core/pacer.js';

/** Fly for a while on a machine whose frame time depends on the resolution scale. */
const run = (p, seconds, frame) => { for (let t = 0; t < seconds;) { const dt = frame(p.scale); p.step(dt); t += dt; } return p; };

test('a slow graphics card gets a lower resolution until it keeps up', () => {
  const p = run(new Pacer(), 30, (s) => Math.max(1 / 60, 0.026 * s * s));
  assert.ok(p.scale < 0.9 && p.scale >= 0.7, `scale ${p.scale}`); assert.ok(p.fps > 52);
});
test('a browser capped at 30 fps keeps full sharpness', () => {
  const p = run(new Pacer(), 40, () => 1 / 30);
  assert.equal(p.scale, 1); assert.ok(Math.abs(p.target - 30) < 1);
});
test('under a 30 fps cap a slow card still trades resolution to hold 30', () => {
  const p = run(new Pacer(), 60, (s) => Math.max(1 / 30, 0.055 * s * s));
  assert.ok(p.scale < 0.95 && p.fps > 25, `scale ${p.scale} fps ${p.fps}`);
});
test('aims for 60 again once the cap is lifted', () => {
  const p = run(new Pacer(), 40, () => 1 / 30); run(p, 5, () => 1 / 60);
  assert.equal(p.target, 60); assert.equal(p.scale, 1);
});
test('a fast machine is left alone', () => assert.equal(run(new Pacer(), 30, () => 1 / 60).scale, 1));
