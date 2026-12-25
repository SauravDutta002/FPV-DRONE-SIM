import test from 'node:test';
import assert from 'node:assert/strict';
import { CollisionWorld } from '../src/physics/colliders.js';

const flat = { height: () => 0, normal: () => [0, 1, 0] };
test('an L-shaped building is solid where it stands and open in its corner', () => {
  const w = new CollisionWorld(flat); w.add({ k: 'poly', p: [0, 0, 20, 0, 20, 8, 8, 8, 8, 20, 0, 20], y0: 0, y1: 9 }); const hit = (x, y, z) => { const o = {}; w.near(x, y, z); return w.contact(x, y, z, 0.3, o) ? o : null; };
  assert.equal(hit(14, 5, 14), null, 'the open corner of the L'); assert.equal(hit(30, 5, 4), null); assert.equal(hit(4, 9.5, 4), null, 'just above the roof');
  const e = hit(20.2, 5, 4); assert.ok(e && e.nx > 0.99, 'pushed out of the east wall'); const i = hit(8.2, 5, 14); assert.ok(i && i.nx > 0.99, 'pushed out of the inner wall'); const r = hit(4, 9.2, 4); assert.ok(r && r.ny === 1, 'rests on the roof'); assert.ok(hit(4, 5, 4), 'solid inside');
});
