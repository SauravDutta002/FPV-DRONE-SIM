import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { HALF, MAPS, Terrain, useMap } from '../src/world/terrain.js';
import { LOCATIONS, addColliders } from '../src/world/layout.js';
import { buildTown, townColliders } from '../src/world/town.js';
import { CollisionWorld } from '../src/physics/colliders.js';
import { Quad } from '../src/physics/quad.js';

const read = (f) => new Uint8Array(readFileSync(new URL('../public/maps/' + f, import.meta.url)));
const ALT = { mussoorie: [['Lal Tibba', 2290, 25], ['Gun Hill', 2122, 40]], shimla: [['Jakhoo Temple and Hanuman statue', 2455, 25], ['The Ridge', 2205, 40]] };

for (const id of ['mussoorie', 'shimla', 'rishikesh', 'raiwala']) {
  useMap(id);
  const D = JSON.parse(new TextDecoder().decode(read(id + '.json'))); if (D.bridges) D.flow = read(id + '-flow.bin'); const none = 0, t = new Terrain(read(id + '.bin').buffer, D.h0 || 0, D.hs), lev = MAPS[id].levels ? (D.levels = read(id + '-level.bin').buffer, t.setLevels(D.levels)) : 0, loc = LOCATIONS.find((l) => l.id === id), town = buildTown(id, D, t.cover, t, [loc.spawn]), size = HALF;
  console.log(id, 'homes', town.houses.length, 'trees', town.trees.length, 'structures', town.list.length, 'lamps', town.lamps.length, 'track', town.track.length * 2, 'm');
  if (ALT[id]) test(`${id}: landmarks stand at their true altitude`, () => { for (const [n, m, tol] of ALT[id]) { const p = town.places.find((q) => q.name === n); assert.ok(p, n); assert.ok(Math.abs(p.y + D.base - m) < tol, `${n} ${(p.y + D.base).toFixed(0)} m, expected ${m}`); } });
  test(`${id}: launch pads are level and clear`, () => {
    useMap(id); const w = new CollisionWorld(t); addColliders(w, town.list, { trees: town.trees, rocks: town.rocks }); townColliders(w, town); const { x, z, yaw } = loc.spawn;
    for (let i = 0; i < 4; i++) { const o = (i - 1.5) * 2.2, X = x + o * Math.cos(yaw), Z = z - o * Math.sin(yaw), q = new Quad(); q.reset([X, t.height(X, Z) + 0.4, Z], yaw); for (let k = 0; k < 2500; k++) q.step(0.001, null, w, { wind: [0, 0, 0], gust: 0, infiniteBattery: true }); assert.ok(q.r[4] > 0.97, `slot ${i} tilt ${q.r[4]}`); }
  });
  test(`${id}: nothing is placed off the map or with broken numbers`, () => { for (const h of town.houses) assert.ok(Math.abs(h.x) < size && Math.abs(h.z) < size && h.y1 > h.y0 + 2 && h.y1 - h.y0 < 60, JSON.stringify(h)); for (const s of town.list) for (const v of Object.values(s)) if (typeof v === 'number') assert.ok(Number.isFinite(v), JSON.stringify(s)); });
}

test('rishikesh: the three jhulas and the glass bridge span the Ganga, with room to fly under', () => {
  useMap('rishikesh'); const D = JSON.parse(new TextDecoder().decode(read('rishikesh.json'))); D.flow = read('rishikesh-flow.bin'); const t = new Terrain(read('rishikesh.bin').buffer, D.h0, D.hs), loc = LOCATIONS.find((l) => l.id === 'rishikesh'), town = buildTown('rishikesh', D, t.cover, t, [loc.spawn]), w = new CollisionWorld(t); addColliders(w, town.list, { trees: town.trees, rocks: town.rocks }); townColliders(w, town);
  const hit = (x, y, z) => { w.near(x, y, z); return w.contact(x, y, z, 0.4, {}); }; let n = 0;
  for (const b of D.bridges) { const a = [b[3], b[4]], z = b.slice(-2), L = Math.hypot(z[0] - a[0], z[1] - a[1]), m = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2]; if (L < 90 || t.height(...m) > -0.5) continue; n++; let deck = null; for (let y = 2; y < 30 && deck === null; y += 0.1) if (hit(m[0], y, m[1])) deck = y; console.log(b[0] || 'glass bridge', L.toFixed(0), 'm long, underside', deck?.toFixed(1), 'm above the water'); assert.ok(deck > 8, b[0]); for (const u of [0.3, 0.5, 0.7]) for (let y = 1.2; y < deck - 1; y += 0.5) assert.ok(!hit(a[0] + (z[0] - a[0]) * u, y, a[1] + (z[1] - a[1]) * u), 'blocked underneath'); }
  assert.equal(n, 4); assert.ok(town.course.length > 500, 'rafts have a river to run'); for (const [x, z] of town.course) assert.ok(t.height(x, z) < 0.3, `raft course leaves the water at ${x | 0},${z | 0}`);
});
