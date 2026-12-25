import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Terrain, useMap } from '../src/world/terrain.js';
import { LOCATIONS, addColliders, buildFlora, buildGates, buildStructures, gateSolids } from '../src/world/layout.js';
import { buildTown, townColliders } from '../src/world/town.js';
import { CollisionWorld } from '../src/physics/colliders.js';
import { Quad } from '../src/physics/quad.js';
import { FlightController } from '../src/physics/fc.js';
import { Follow } from '../src/game/follow.js';
import { Race } from '../src/game/race.js';
import { rng, spline } from '../src/core/math.js';
import { autopilot } from '../tools/lib/autopilot.mjs';

Math.random = rng(3); const read = (f) => new Uint8Array(readFileSync(new URL('../public/' + f, import.meta.url))).buffer, env = { wind: [1.2, 0, 0.8], gust: 0.5, infiniteBattery: true };

/** The leader moves along a line at a set speed; the follower flies real physics from `from`. */
function chase(world, t, line, speed, from, seconds, yaw = 0) {
  const s = [0]; for (let i = 1; i < line.length; i++) s.push(s[i - 1] + Math.hypot(...[0, 1, 2].map((k) => line[i][k] - line[i - 1][k])));
  const at = (d) => { d = Math.min(d, s.at(-1) - 0.01); let i = 0; while (s[i + 1] < d) i++; const u = (d - s[i]) / (s[i + 1] - s[i] || 1); return line[i].map((v, k) => v + (line[i + 1][k] - v) * u); };
  const q = new Quad(), fc = new FlightController(), f = new Follow((x, z) => t.surface(x, z), (x, y, z, r) => { world.near(x, y, z); return world.contact(x, y, z, r, {}); }); q.reset(from, yaw); let where = null, hit = 0, far = 0, near = 1e9, caught = null, tail = 0, d = 0, p = at(0), v = [0, 0, 0], sp = 0;
  for (let n = 0; n < seconds * 60; n++) {
    sp += (((n / 60 > 1.5 ? speed?.(n / 60) ?? 0 : 0)) - sp) * 0.014;     // a real quad needs a second or two to stop
    d += sp / 60; const o = p; p = speed ? at(d) : line[Math.min(line.length - 1, Math.floor(n / 60 / 0.08))].map((x, k) => { const u = (n / 60 / 0.08) % 1, y = line[Math.min(line.length - 1, Math.floor(n / 60 / 0.08) + 1)][k]; return x + (y - x) * u; });     // no speed given: replay at the recorded pace
    v = p.map((x, k) => v[k] + ((x - o[k]) * 60 - v[k]) * 0.15); f.record(p, Math.hypot(...v)); const st = f.steer(q, { p, v });
    for (let i = 0; i < 17; i++) q.step(0.001, fc.update(0.001, st, q, 'angle', true), world, env); if (n > 30 && q.impact > hit) { hit = q.impact; where = [n / 60, ...q.p].map((x) => +x.toFixed(1)); } q.impact = 0; const g = Math.hypot(...q.p.map((x, k) => x - p[k])); if (n > seconds * 36) tail = Math.max(tail, g); if (caught === null && g < 18) caught = n / 60; if (caught !== null && n / 60 > caught + 2) { far = Math.max(far, g); near = Math.min(near, g); }
  }
  return { hit, where, tail, far, near, caught, end: Math.hypot(...q.p.map((x, k) => x - p[k])), tilt: q.r[4], up: q.p[1] - t.surface(q.p[0], q.p[2]) };
}
const valley = () => { useMap('valley'); const t = new Terrain(read('terrain.bin')), w = new CollisionWorld(t); addColliders(w, buildStructures(t), buildFlora(t)); return [t, w]; };

test('follows a friend round the ridge course, through every ring, without touching anything', () => {
  const [t, w] = valley(), loc = LOCATIONS.find((l) => l.id === 'ridge'), g = buildGates(loc, t); g.forEach((x) => gateSolids(x).forEach((s) => w.add(s))); const line = [];
  // The leader is a real flight of the course, recorded first
  { const q = new Quad(), fc = new FlightController(), race = new Race(g, 1); q.reset([loc.spawn.x, t.surface(loc.spawn.x, loc.spawn.z) + 0.1, loc.spawn.z], loc.spawn.yaw); for (let n = 0; n < 240000 && !race.done; n++) { q.step(0.001, fc.update(0.001, autopilot(q, race, t, 14), q, 'angle', true), w, env); race.update(0.001, q.p); if (n > 2500 && n % 80 === 0) line.push([...q.p]); } assert.ok(race.done); }
  const r = chase(w, t, line, null, [loc.spawn.x + 2.2, t.surface(loc.spawn.x + 2.2, loc.spawn.z) + 0.1, loc.spawn.z], line.length * 0.08, loc.spawn.yaw); console.log('ridge', JSON.stringify(r)); assert.ok(r.hit < 3, `hit ${r.hit}`); assert.ok(r.far < 24 && r.near > 1.5, JSON.stringify(r));
});
test('catches up from far away over a town, then stops behind when the friend stops', () => {
  useMap('shimla'); const D = JSON.parse(new TextDecoder().decode(read('maps/shimla.json'))), t = new Terrain(read('maps/shimla.bin'), 0, D.hs), loc = LOCATIONS.find((l) => l.id === 'shimla'), town = buildTown('shimla', D, t.cover, t, [loc.spawn]), w = new CollisionWorld(t); addColliders(w, town.list, { trees: town.trees, rocks: [] }); townColliders(w, town);
  const y = (x, z, h) => [x, t.surface(x, z) + h, z], line = spline([y(1100, -120, 45), y(900, -200, 45), y(600, -230, 48), y(300, -120, 45), y(100, 60, 45), y(-60, 90, 40)], false, 20), s = loc.spawn, r = chase(w, t, line, (n) => (n < 45 ? 18 : 0), [s.x, t.surface(s.x, s.z) + 0.1, s.z], 75, s.yaw);
  console.log('town', JSON.stringify(r)); assert.ok(r.hit < 3, `hit ${r.hit}`); assert.ok(r.caught !== null && r.caught < 45, 'never caught up'); assert.ok(r.end < 9 && r.end > 1.2, `ends ${r.end} m away`); assert.ok(r.tilt > 0.95 && r.up > 0.5);
});
test('starting late from the ground, it takes a clear shortcut and catches up', () => { const [t, w] = valley(), g = t.surface(0, 52), line = [[2, g + 0.2, 52], [2, g + 30, 52], [2, g + 32, -250], [-160, g + 40, -300]], q0 = [-2, g + 0.1, 52], r = chase(w, t, line, () => 24, q0, 26); console.log('late', JSON.stringify(r)); assert.ok(r.hit < 3 && r.tail < 45 && r.end < 9, JSON.stringify(r)); });
test('a hard sprint and stop never rams the leader', () => { const [t, w] = valley(), line = [[-60, 40, 0], [60, 40, 0], [420, 44, 60]], r = chase(w, t, line, (n) => (Math.floor(n / 6) % 2 ? 0 : 26), [-64, 40, 3], 30, -1.57); console.log('sprint', JSON.stringify(r)); assert.ok(r.near > 1.2 && r.far < 45, JSON.stringify(r)); });
