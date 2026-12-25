import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HALF, Terrain, useMap } from '../src/world/terrain.js';
import { LOCATIONS, addColliders } from '../src/world/layout.js';
import { buildTown, townColliders } from '../src/world/town.js';
import { CollisionWorld } from '../src/physics/colliders.js';
import { Quad } from '../src/physics/quad.js';

const read = (f) => new Uint8Array(readFileSync(new URL('../public/maps/' + f, import.meta.url)));
const ALT = { mussoorie: [['Lal Tibba', 2290, 25], ['Gun Hill', 2122, 40]], shimla: [['Jakhoo Temple and Hanuman statue', 2455, 25], ['The Ridge', 2205, 40]] };

for (const id of ['mussoorie', 'shimla']) {
  useMap(id);
  const D = JSON.parse(new TextDecoder().decode(read(id + '.json'))), t = new Terrain(read(id + '.bin').buffer, 0, D.hs), loc = LOCATIONS.find((l) => l.id === id), town = buildTown(id, D, t.cover, t, [loc.spawn]), size = HALF;
  console.log(id, 'homes', town.houses.length, 'trees', town.trees.length, 'structures', town.list.length, 'lamps', town.lamps.length, 'track', town.track.length * 2, 'm');
  test(`${id}: landmarks stand at their true altitude`, () => { for (const [n, m, tol] of ALT[id]) { const p = town.places.find((q) => q.name === n); assert.ok(p, n); assert.ok(Math.abs(p.y + D.base - m) < tol, `${n} ${(p.y + D.base).toFixed(0)} m, expected ${m}`); } });
  test(`${id}: launch pads are level and clear`, () => {
    useMap(id); const w = new CollisionWorld(t); addColliders(w, town.list, { trees: town.trees, rocks: [] }); townColliders(w, town); const { x, z, yaw } = loc.spawn;
    for (let i = 0; i < 4; i++) { const o = (i - 1.5) * 2.2, X = x + o * Math.cos(yaw), Z = z - o * Math.sin(yaw), q = new Quad(); q.reset([X, t.height(X, Z) + 0.4, Z], yaw); for (let k = 0; k < 2500; k++) q.step(0.001, null, w, { wind: [0, 0, 0], gust: 0, infiniteBattery: true }); assert.ok(q.r[4] > 0.97, `slot ${i} tilt ${q.r[4]}`); }
  });
  test(`${id}: nothing is placed off the map or with broken numbers`, () => { for (const h of town.houses) assert.ok(Math.abs(h.x) < size && Math.abs(h.z) < size && h.y1 > h.y0 + 2 && h.y1 - h.y0 < 60, JSON.stringify(h)); for (const s of town.list) for (const v of Object.values(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v), JSON.stringify(s)); });
}
