import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import http from 'node:http';
import { createServer } from '../server.js';
import { Presence } from '../presence.js';

const PASS = 'correct-horse-battery';
const start = async (o) => { const s = createServer(o); await new Promise((r) => s.server.listen(0, r)); const port = s.server.address().port, U = `http://localhost:${port}`;
  // node:http, because fetch refuses to set Origin and Cookie
  const call = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => { const q = http.request(U + path, { method, headers }, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, text: d, json: () => JSON.parse(d) })); }); q.on('error', no); q.end(body); });
  return { ...s, call, U, login: (password, headers = {}) => call('/admin/login', { method: 'POST', body: JSON.stringify({ password }), headers: { origin: U, ...headers } }) }; };
const beat = (o = {}) => ({ sid: randomUUID(), vid: randomUUID(), device: 'Phone', name: 'Asha', place: 'shimla', flying: true, ...o });

test('without a password the admin panel does not exist', async () => { const s = await start({}); assert.equal((await s.call('/admin/live')).status, 404); assert.notEqual((await s.login('x')).status, 200); s.server.close(); });
test('a short password is refused at startup', () => assert.throws(() => createServer({ password: 'short' })));

test('only the right password opens the panel', async () => {
  const s = await start({ password: PASS });
  for (const p of ['/admin/live', '/admin/history']) { assert.equal((await s.call(p)).status, 401); assert.equal((await s.call(p, { headers: { cookie: 'kestrel_admin=' + 'A'.repeat(43) } })).status, 401); }
  assert.equal((await s.login('wrong')).status, 401); assert.equal((await s.login({ a: 1 })).status, 400);
  assert.equal((await s.login(PASS, { origin: 'https://evil.example' })).status, 403); assert.equal((await s.login(PASS, { origin: '' })).status, 403);
  const r = await s.login(PASS, { 'x-forwarded-proto': 'https' }); assert.equal(r.status, 200); const c = r.headers['set-cookie'][0]; for (const w of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/admin']) assert.ok(c.includes(w), w);
  const cookie = c.split(';')[0], live = await s.call('/admin/live', { headers: { cookie } }); assert.equal(live.status, 200); assert.equal(live.headers['cache-control'], 'no-store'); assert.ok(!live.headers['access-control-allow-origin']);
  await s.call('/admin/logout', { method: 'POST', headers: { cookie, origin: s.U } }); assert.equal((await s.call('/admin/live', { headers: { cookie } })).status, 401, 'old cookie is dead after signing out');
  s.server.close();
});
test('guessing is cut off, even when guesses arrive together', async () => {
  const s = await start({ password: PASS }), h = { 'x-forwarded-for': '9.9.9.9' }; const codes = (await Promise.all(Array.from({ length: 12 }, () => s.login('nope', h)))).map((r) => r.status);
  assert.equal(codes.filter((c) => c === 401).length, 5); assert.equal((await s.login(PASS, h)).status, 429); assert.equal((await s.login(PASS, { 'x-forwarded-for': '8.8.8.8' })).status, 200); s.server.close();
});
test('the page is locked down and holds no data', async () => { const s = await start({ password: PASS }), r = await s.call('/admin'); assert.equal(r.status, 200); assert.match(r.headers['content-security-policy'], /default-src 'none'/); assert.equal(r.headers['x-frame-options'], 'DENY'); for (const p of ['/admin/../.env', '/admin/%2e%2e/.env', '/.env', '/admin/x']) assert.ok(![200].includes((await s.call(p)).status), p); s.server.close(); });

test('beats show up live, bad ones are refused, names are cleaned', async () => {
  const s = await start({ password: PASS }), post = (b) => s.call('/beat', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }); const cookie = (await s.login(PASS)).headers['set-cookie'][0].split(';')[0];
  const b = beat({ name: '<img src=x onerror=1>' }); assert.equal((await post(b)).status, 204); for (const x of ['{', 'null', beat({ place: 'moon' }), beat({ sid: 'x' }), 'x'.repeat(900)]) assert.ok((await post(x).catch(() => ({ status: 400 }))).status >= 400);
  let l = (await s.call('/admin/live', { headers: { cookie } })).json(); assert.equal(l.players.length, 1); assert.ok(!/[<>]/.test(l.players[0].name)); assert.ok(!JSON.stringify(l).includes(b.vid)); await post({ ...b, bye: true }); l = (await s.call('/admin/live', { headers: { cookie } })).json(); assert.equal(l.players.length, 0); s.server.close();
});
test('flying time goes to the right place and survives a database failure', async () => {
  const saved = []; let fail = true; const p = new Presence({ places: new Set(['shimla', 'works']), cleanName: String, db: { save: async (s) => { if (fail) throw new Error('down'); saved.push(...structuredClone(s)); } } }), b = beat(), t = 1e12;
  p.beat(b, t); p.beat({ ...b, place: 'works' }, t + 20000); p.beat({ ...b, place: 'works', flying: false }, t + 30000); p.beat({ ...b, flying: false }, t + 60000); await p.flush(); assert.equal(p.failed, 'down'); fail = false; await p.flush(); p.stop();
  assert.equal(saved.length, 1); assert.deepEqual(saved[0].places, [['shimla', 20], ['works', 10]]); assert.equal(saved[0].flown, 30);
});
