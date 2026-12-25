import test from 'node:test';
import assert from 'node:assert/strict';
import { stick } from '../src/input/touch.js';

test('thumb stick: centre is still, the rim is full, up is positive', () => {
  assert.deepEqual(stick(0, 0, 64), [0, 0]); assert.deepEqual(stick(3, -3, 64), [0, 0]);
  assert.ok(Math.abs(stick(64, 0, 64)[0] - 1) < 1e-9); assert.ok(Math.abs(stick(0, -64, 64)[1] - 1) < 1e-9);
  assert.ok(Math.abs(stick(500, 0, 64)[0] - 1) < 1e-9); const [x, y] = stick(300, -300, 64); assert.ok(x > 0 && x < 1 && Math.abs(x - y) < 1e-9);
});
test('thumb stick: gentle near the centre and always increasing', () => { let p = 0; for (let d = 5; d <= 64; d++) { const v = stick(d, 0, 64)[0]; assert.ok(v > p); p = v; } assert.ok(stick(32, 0, 64)[0] < 0.4); });
