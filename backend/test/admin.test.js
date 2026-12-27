import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID, sign } from 'node:crypto';
import http from 'node:http';
import { createServer } from '../server.js';
import { Presence } from '../presence.js';
import { CLIENT_ID, googleCheck } from '../account.js';
import { adminAddress, memorySessions } from '../admin.js';

const EMAIL = 'boss.pilot@gmail.com', HOUR = 3600000, pair = generateKeyPairSync('rsa', { modulusLength: 2048 }), stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1' }], b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
/** A note as Google would sign it */
const note = (o = {}, key = pair.privateKey) => { const s = Math.floor(Date.now() / 1000), t = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1', email: EMAIL, email_verified: true, iat: s, exp: s + 3600, ...o })}`; return `${t}.${sign('RSA-SHA256', Buffer.from(t), key).toString('base64url')}`; };
const start = async (o = {}) => { const s = createServer({ check: googleCheck({ getKeys: async () => keys }), adminEmail: EMAIL, clientId: CLIENT_ID, ...o }); await new Promise((r) => s.server.listen(0, r)); const U = `http://localhost:${s.server.address().port}`;
  // node:http, because fetch refuses to set Origin and Cookie
  const call = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => { const q = http.request(U + path, { method, headers }, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, text: d, json: () => JSON.parse(d) })); }); q.on('error', no); q.end(body); });
  const code = async () => { const r = await call('/admin/start'); return { nonce: r.json().nonce, cookie: r.headers['set-cookie'][0].split(';')[0] }; }, send = (credential, headers = {}) => call('/admin/login', { method: 'POST', body: JSON.stringify({ credential }), headers: { origin: U, ...headers } });
  const login = async (o = {}, headers = {}, key) => { const c = await code(); return send(note({ nonce: c.nonce, ...o }, key), { cookie: c.cookie, ...headers }); };
  return { ...s, call, U, code, send, login, live: async (cookie) => (await call('/admin/live', { headers: { cookie } })).status }; };
const jar = (r) => r.headers['set-cookie'][0].split(';')[0];
const beat = (o = {}) => ({ sid: randomUUID(), vid: randomUUID(), device: 'Phone', name: 'Asha', place: 'shimla', flying: true, ...o });

test('without one valid address the admin panel does not exist', async () => { for (const adminEmail of [null, '', 'boss', 'a@gmail.com, b@gmail.com', '*@gmail.com x']) { const s = await start({ adminEmail }); for (const p of ['/admin', '/admin/start', '/admin/live']) assert.equal((await s.call(p)).status, 404, `${adminEmail} ${p}`); assert.notEqual((await s.send(note())).status, 200); s.server.close(); } });
test('addresses are compared the way Gmail does', () => { assert.equal(adminAddress(' Boss.Pilot@Gmail.com '), 'bosspilot@gmail.com'); assert.notEqual(adminAddress('a.b@firm.com'), adminAddress('ab@firm.com')); });

test('only the one Google account opens the panel', async () => {
  const s = await start(), from = (n) => ({ 'x-forwarded-for': '7.7.7.' + n }); let n = 0;
  for (const p of ['/admin/live', '/admin/history']) { assert.equal((await s.call(p)).status, 401); assert.equal((await s.call(p, { headers: { cookie: 'kestrel_admin=' + 'A'.repeat(43) } })).status, 401); }
  for (const o of [{ email: 'someone@gmail.com' }, { email: 'bosspilot@gmail.com.evil.example', hd: 'x' }, { email: undefined }, { email_verified: false }, { email_verified: 'true' }, { email: [EMAIL] }]) assert.equal((await s.login(o, from(n++))).status, 403, JSON.stringify(o));
  for (const o of [{ aud: 'another-app' }, { iss: 'https://evil.example' }, { exp: 1 }]) assert.equal((await s.login(o, from(n++))).status, 401, JSON.stringify(o));
  assert.equal((await s.login({}, from(n++), stranger.privateKey)).status, 401, 'signed by someone else');
  for (const origin of ['https://evil.example', '', 'null']) assert.equal((await s.login({}, { origin, ...from(n++) })).status, 403);
  assert.equal((await s.call('/admin/login', { method: 'POST', body: JSON.stringify({ password: 'correct-horse-battery' }), headers: { origin: s.U } })).status, 400, 'passwords are gone');
  const r = await s.login({}, { 'x-forwarded-proto': 'https' }); assert.equal(r.status, 200); const c = r.headers['set-cookie'][0]; for (const w of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/admin', 'Max-Age=43200']) assert.ok(c.includes(w), w);
  const cookie = jar(r), live = await s.call('/admin/live', { headers: { cookie } }); assert.equal(live.status, 200); assert.equal(live.headers['cache-control'], 'no-store'); assert.ok(!live.headers['access-control-allow-origin']);
  await s.call('/admin/logout', { method: 'POST', headers: { cookie, origin: s.U } }); assert.equal(await s.live(cookie), 401, 'old cookie is dead after signing out'); s.server.close();
});
test('a Google note works once, here, and only with its own code', async () => {
  const s = await start(), c = await s.code(), other = await s.code(), good = note({ nonce: c.nonce });
  assert.equal((await s.send(note(), { cookie: c.cookie })).status, 401, 'a note from the game sign-in'); assert.equal((await s.send(good, { cookie: other.cookie })).status, 401, 'another browser'); assert.equal((await s.send(good)).status, 401, 'no code');
  const fake = 'A'.repeat(32) + '.' + (Date.now() + 9e6) + '.' + 'A'.repeat(43); assert.equal((await s.send(note({ nonce: fake }), { cookie: 'kestrel_start=' + fake })).status, 401, 'made-up code');
  const two = await Promise.all([s.send(good, { cookie: c.cookie }), s.send(good, { cookie: c.cookie })]); assert.deepEqual(two.map((r) => r.status).sort(), [200, 401], 'the same note twice at once'); s.server.close();
});
test('signing in lasts 12 hours, even in constant use, and survives a restart but not a change of admin', async (t) => {
  const store = memorySessions(), db = { admins: store, save: async () => {} }; let s = await start({ db }); const cookie = jar(await s.login()), real = Date.now, t0 = real(); let shift = 0; t.mock.method(Date, 'now', () => real() + shift);
  for (const h of [1, 6, 11.9]) { shift = h * HOUR; assert.equal(await s.live(cookie), 200, h + ' h'); } shift = 12 * HOUR + 1000; assert.equal(await s.live(cookie), 401); shift = HOUR; assert.ok(t0); s.server.close();
  s = await start({ db }); assert.equal(await s.live(cookie), 200, 'after a restart'); s.server.close(); s = await start({ db, adminEmail: 'new.boss@gmail.com' }); assert.equal(await s.live(cookie), 401, 'after ADMIN_EMAIL changed'); s.server.close();
});
test('online, the panel lives on the game site and not at the server address', async () => {
  const site = 'https://game.example', s = await start({ adminSite: site }), host = 'api.example', c = await s.code(), post = (path, headers) => s.call(path, { method: 'POST', body: JSON.stringify({ credential: note({ nonce: c.nonce }) }), headers: { cookie: c.cookie, ...headers } });
  const r = await s.call('/admin', { headers: { host } }); assert.equal(r.status, 302); assert.equal(r.headers.location, site + '/admin'); for (const p of ['/admin/app.js', '/admin/start', '/admin/live']) assert.equal((await s.call(p, { headers: { host } })).status, 404, p);
  assert.equal((await post('/admin/login', { host, origin: 'https://api.example' })).status, 404); for (const origin of ['https://api.example', 'https://game.example.evil.example', 'http://game.example', '']) assert.equal((await post('/site/admin/login', { host, origin })).status, 403, origin);
  assert.equal((await s.call('/site/admin', { headers: { host } })).status, 200); assert.equal((await s.call('/site/admin/live', { headers: { host } })).status, 401); const ok = await post('/site/admin/login', { host, origin: site }); assert.equal(ok.status, 200); assert.equal((await s.call('/site/admin/live', { headers: { host, cookie: jar(ok) } })).status, 200); s.server.close();
});
test('only the admin is told where the panel is', async () => { const s = await start(), who = async (o) => (await s.call('/account/google', { method: 'POST', body: JSON.stringify({ credential: note(o) }) })).json(); assert.equal((await who()).admin, true); for (const o of [{ email: 'x@gmail.com' }, { email_verified: false }, { email: undefined }]) assert.ok(!('admin' in await who(o))); s.server.close(); const off = await start({ adminEmail: null }); assert.ok(!('admin' in (await off.call('/account/google', { method: 'POST', body: JSON.stringify({ credential: note({ email: undefined }) }) })).json())); off.server.close(); });
test('a sign-in left waiting runs out', async (t) => { const s = await start(), c = await s.code(), real = Date.now; t.mock.method(Date, 'now', () => real() + 11 * 60000); assert.equal((await s.send(note({ nonce: c.nonce }), { cookie: c.cookie })).status, 401); s.server.close(); });
test('one address cannot hammer it, and cannot lock the admin out', async () => {
  const s = await start(), h = { 'x-forwarded-for': '9.9.9.9' }, codes = (await Promise.all(Array.from({ length: 14 }, () => s.login({ email: 'x@gmail.com' }, h)))).map((r) => r.status);
  assert.equal(codes.filter((c) => c === 429).length, 4); assert.equal((await s.login({}, h)).status, 429); assert.equal((await s.login({}, { 'x-forwarded-for': '8.8.8.8' })).status, 200); s.server.close();
});
test('the page is locked down and holds no data', async () => { const s = await start(), r = await s.call('/admin'); assert.equal(r.status, 200); assert.match(r.headers['content-security-policy'], /default-src 'none'/); assert.match(r.headers['content-security-policy'], /script-src 'self' https:\/\/accounts\.google\.com\/gsi\/client;/); assert.equal(r.headers['x-frame-options'], 'DENY'); for (const p of ['/admin', '/admin/app.js', '/admin/start']) assert.ok(!(await s.call(p)).text.toLowerCase().includes('boss'), 'the address is never sent out'); for (const p of ['/admin/../.env', '/admin/%2e%2e/.env', '/.env', '/admin/x', '/admin/constructor']) assert.ok(![200].includes((await s.call(p)).status), p); s.server.close(); });

test('beats show up live, bad ones are refused, names are cleaned', async () => {
  const s = await start(), post = (b) => s.call('/beat', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) }); const cookie = jar(await s.login());
  const b = beat({ name: '<img src=x onerror=1>' }); assert.equal((await post(b)).status, 204); for (const x of ['{', 'null', beat({ place: 'moon' }), beat({ sid: 'x' }), 'x'.repeat(900)]) assert.ok((await post(x).catch(() => ({ status: 400 }))).status >= 400);
  let l = (await s.call('/admin/live', { headers: { cookie } })).json(); assert.equal(l.players.length, 1); assert.ok(!/[<>]/.test(l.players[0].name)); assert.ok(!JSON.stringify(l).includes(b.vid)); await post({ ...b, bye: true }); l = (await s.call('/admin/live', { headers: { cookie } })).json(); assert.equal(l.players.length, 0); s.server.close();
});
test('flying time goes to the right place and survives a database failure', async () => {
  const saved = []; let fail = true; const p = new Presence({ places: new Set(['shimla', 'works']), cleanName: String, db: { save: async (s) => { if (fail) throw new Error('down'); saved.push(...structuredClone(s)); } } }), b = beat(), t = 1e12;
  p.beat(b, t); p.beat({ ...b, place: 'works' }, t + 20000); p.beat({ ...b, place: 'works', flying: false }, t + 30000); p.beat({ ...b, flying: false }, t + 60000); await p.flush(); assert.equal(p.failed, 'down'); fail = false; await p.flush(); p.stop();
  assert.equal(saved.length, 1); assert.deepEqual(saved[0].places, [['shimla', 20], ['works', 10]]); assert.equal(saved[0].flown, 30);
});
