import test from 'node:test';
import assert from 'node:assert/strict';
import { WebSocket } from 'ws';
import { createServer, originCheck } from '../server.js';

const { server, wss, rooms } = createServer({ grace: 80 });
await new Promise((r) => server.listen(0, r));
const port = server.address().port;
test.after(() => { wss.clients.forEach((c) => c.terminate()); server.close(); });

async function pilot() {
  const ws = new WebSocket(`ws://localhost:${port}/ws`), log = [], waits = [];
  ws.on('message', (d, bin) => { const m = bin ? { type: 'state', d } : JSON.parse(d); log.push(m); for (const w of waits.splice(0)) w(); });
  await new Promise((r) => ws.on('open', r));
  return {
    ws, log, send: (m) => ws.send(JSON.stringify(m)),
    async until(f) {
      const end = Date.now() + 2000;
      for (;;) {
        const m = log.find(f); if (m) return m;
        if (Date.now() > end) throw new Error('timeout, got ' + JSON.stringify(log.map((l) => l.type)));
        await new Promise((r) => { waits.push(r); setTimeout(r, 100); });
      }
    },
  };
}

test('four pilots join by code, a fifth is refused, state is relayed, host migrates', async () => {
  const p = await Promise.all([0, 1, 2, 3, 4].map(pilot));
  p[0].send({ type: 'create', name: ' <b>Asha</b> ', location: 'summit' });
  const { code } = await p[0].until((m) => m.type === 'joined');
  assert.match(code, /^[A-Z2-9]{5}$/);
  for (let i = 1; i < 4; i++) { p[i].send({ type: 'join', code: code.toLowerCase(), name: 'P' + i }); await p[i].until((m) => m.type === 'joined'); }
  const full = await p[0].until((m) => m.type === 'room' && m.pilots.length === 4);
  assert.deepEqual(full.pilots.map((x) => x.id), [0, 1, 2, 3]);
  assert.ok(!/[<>]/.test(full.pilots[0].name));
  p[4].send({ type: 'join', code }); assert.equal((await p[4].until((m) => m.type === 'error')).reason, 'full');
  p[4].send({ type: 'join', code: 'ZZZZZ' }); await p[4].until((m) => m.reason === 'no-room');

  p[2].ws.send(Buffer.alloc(32, 7));
  const s = await p[0].until((m) => m.type === 'state');
  assert.equal(s.d[0], 2); assert.equal(s.d.length, 33);
  assert.ok(!p[2].log.some((m) => m.type === 'state'), 'no echo');

  p[1].send({ type: 'settings', location: 'ridge' });   // not the host: ignored
  p[0].send({ type: 'settings', location: 'works' });
  const c = await p[3].until((m) => m.type === 'room' && m.location !== 'summit'); assert.equal(c.location, 'works');
  p[0].send({ type: 'race' }); await p[3].until((m) => m.type === 'race');

  p[0].ws.close();
  const after = await p[1].until((m) => m.type === 'room' && m.host === 1); assert.equal(after.pilots.length, 3);
  for (const x of p) x.ws.close();
  await new Promise((r) => setTimeout(r, 200)); assert.equal(rooms.size, 0);
});

test('garbage does not take the server down', async () => {
  const a = await pilot();
  a.ws.send('{'); a.ws.send('null'); a.ws.send('{"type":"__proto__"}'); a.ws.send('{"type":"join","code":{"a":1}}'); a.ws.send(Buffer.alloc(5));
  a.send({ type: 'ping', t: 5 }); assert.equal((await a.until((m) => m.type === 'pong')).t, 5);
  a.ws.close();
  assert.equal((await fetch(`http://localhost:${port}/health`)).status, 200);
  assert.notEqual((await fetch(`http://localhost:${port}/..%2f..%2fbackend%2fpackage.json`)).status, 200);
});

test('only listed sites may connect when ALLOWED_ORIGINS is set', async () => {
  const ok = originCheck('https://kestrel.vercel.app/, https://kestrel-*.vercel.app');
  assert.ok(ok('https://kestrel.vercel.app', 'x')); assert.ok(ok('https://kestrel-git-main.vercel.app', 'x')); assert.ok(ok('http://localhost:5173', 'x')); assert.ok(ok('https://self.onrender.com', 'self.onrender.com'));
  assert.ok(!ok('https://evil.com', 'x')); assert.ok(!ok('https://kestrel.vercel.app.evil.com', 'x')); assert.ok(!ok('https://kestrel-a.evil.vercel.app', 'x')); assert.ok(originCheck('')('https://any.site', 'x'));
  const s = createServer({ origins: 'https://kestrel.vercel.app' }); await new Promise((r) => s.server.listen(0, r)); const u = `ws://localhost:${s.server.address().port}/ws`;
  const go = (origin) => new Promise((r) => { const w = new WebSocket(u, { origin }); w.on('open', () => { w.terminate(); r(true); }); w.on('error', () => r(false)); });
  assert.deepEqual(await Promise.all([go('https://kestrel.vercel.app'), go('https://evil.com')]), [true, false]); s.server.close();
});

test('an empty room waits for a pilot who dropped, then closes', async () => {
  const s = createServer({ grace: 400 }); await new Promise((r) => s.server.listen(0, r)); const u = `ws://localhost:${s.server.address().port}/ws`, wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const pilot = (first) => new Promise((done) => { const w = new WebSocket(u); w.onopen = () => w.send(JSON.stringify(first)); w.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.type === 'room' || m.type === 'error') done([w, m]); }; });
  const [a, room] = await pilot({ type: 'create', name: 'A', location: 'shimla', time: 'night' }); a.close(); await wait(150);
  const [b, again] = await pilot({ type: 'join', code: room.code, name: 'A' }); assert.equal(again.type, 'room'); assert.equal(again.location, 'shimla'); assert.equal(again.host, again.pilots[0].id); await wait(450); assert.equal(s.rooms.size, 1);
  b.close(); await wait(650); assert.equal(s.rooms.size, 0); s.wss.close(); s.server.close();
});
