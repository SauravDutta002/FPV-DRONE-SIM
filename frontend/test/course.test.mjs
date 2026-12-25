import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Terrain } from '../src/world/terrain.js';
import { CollisionWorld } from '../src/physics/colliders.js';
import { LOCATIONS, buildGates, gateSolids, buildStructures, buildFlora, addColliders } from '../src/world/layout.js';
import { Quad } from '../src/physics/quad.js';
import { FlightController } from '../src/physics/fc.js';
import { Race, fmt } from '../src/game/race.js';
import { rng } from '../src/core/math.js';
import { autopilot } from '../tools/lib/autopilot.mjs';

Math.random = rng(Number(process.env.SEED) || 1);   // repeatable gusts; set SEED to try others

const terrain = new Terrain(new Uint8Array(readFileSync(new URL('../public/terrain.bin', import.meta.url))).buffer), structures = buildStructures(terrain), flora = buildFlora(terrain);
console.log('trees', flora.trees.length, 'rocks', flora.rocks.length, 'structures', structures.length);
const env = { wind: [1.5, 0, 1], gust: 0.6, infiniteBattery: true };

for (const loc of LOCATIONS.filter((l) => l.map === 'valley')) test(`${loc.id}: spawn is clear and the drone rests upright`, () => {
  const w = new CollisionWorld(terrain); addColliders(w, structures, flora);
  const { x, z, yaw } = loc.spawn, q = new Quad();
  for (let slot = 0; slot < 4; slot++) {
    const o = (slot - 1.5) * 2.2;
    q.reset([x + o * Math.cos(yaw), terrain.surface(x, z) + 0.5, z - o * Math.sin(yaw)], yaw);
    for (let i = 0; i < 2500; i++) q.step(0.001, null, w, env);
    assert.ok(q.r[4] > 0.97, `slot ${slot} tilt ${q.r[4]}`);
    assert.ok(Math.hypot(...q.v) < 0.1);
  }
});

for (const loc of LOCATIONS.filter((l) => l.gates.length)) test(`${loc.id}: a full lap is flyable through every gate`, () => {
  const w = new CollisionWorld(terrain); addColliders(w, structures, flora);
  const gates = buildGates(loc, terrain); gates.forEach((g) => gateSolids(g).forEach((s) => w.add(s)));
  const race = new Race(gates, 1), q = new Quad(), fc = new FlightController();
  q.reset([loc.spawn.x, terrain.surface(loc.spawn.x, loc.spawn.z) + 0.1, loc.spawn.z], loc.spawn.yaw);
  let ev, t = 0;
  while (t < 260 && ev?.type !== 'finish') {
    q.step(0.001, fc.update(0.001, autopilot(q, race, terrain, loc.id === 'meadow' ? 9 : 14), q, 'angle', true), w, env);
    const e = race.update(0.001, q.p); if (e) ev = e;
    t += 0.001;
    if (q.impact > 3 && t > 1) assert.fail(`hit something at ${q.p.map((v) => v.toFixed(1))} before gate ${race.next}, impact ${q.impact.toFixed(1)}`);
  }
  assert.equal(ev?.type, 'finish', `stuck before gate ${race.next} at ${q.p.map((v) => v.toFixed(1))}`);
  console.log(loc.id, 'autopilot lap', fmt(ev.time));
});
