import test from 'node:test';
import assert from 'node:assert/strict';
import { quickest, take } from '../src/net/account.js';

test('settings from the account only fill what the game knows, with the right kind of value', () => {
  const shape = { fov: 84, calm: false, led: 'steady', pids: { roll: [1, 2] } }, a = structuredClone(shape);
  take(a, { fov: 90, calm: 'yes', led: null, pids: { roll: [5, 'x', 9], evil: 1 }, extra: 1, __proto__: { bad: 1 } }, shape); assert.deepEqual(a, { fov: 90, calm: false, led: 'steady', pids: { roll: [5, 2] } });
  take(a, { fov: Infinity, pids: [] }, shape); assert.equal(a.fov, 90); take(a, null, shape); take(a, 'x', shape); assert.equal(({}).bad, undefined);
});
test('the quicker lap counts', () => { assert.deepEqual(quickest({ meadow: 30, ridge: 50 }, { meadow: 25, ridge: 60, works: 10, 'a b': 1, x: -1, y: 'z' }), { meadow: 25, ridge: 50, works: 10 }); assert.deepEqual(quickest({}, null), {}); });
