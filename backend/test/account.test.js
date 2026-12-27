import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { CLIENT_ID, googleCheck } from '../account.js';
import { createServer } from '../server.js';

const pair = generateKeyPairSync('rsa', { modulusLength: 2048 }), other = generateKeyPairSync('rsa', { modulusLength: 2048 });
const keys = [{ ...pair.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' }], b = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), sec = () => Math.floor(Date.now() / 1000);
const token = (o = {}, h = {}, key = pair.privateKey) => { const t = `${b({ alg: 'RS256', kid: 'k1', ...h })}.${b({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '1234', given_name: 'Asha', iat: sec(), exp: sec() + 3600, ...o })}`; return `${t}.${sign('RSA-SHA256', Buffer.from(t), key).toString('base64url')}`; };
const check = () => googleCheck({ getKeys: async () => keys });
const start = async (o = {}) => { const s = createServer({ check: check(), ...o }); await new Promise((r) => s.server.listen(0, r)); const U = `http://localhost:${s.server.address().port}`; return { ...s, post: async (p, body) => { const r = await fetch(U + '/account/' + p, { method: 'POST', body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; }, U }; };

test('a genuine Google token is accepted', async () => { const { at, ...g } = await check()(token()); assert.deepEqual(g, { email: null, sub: '1234', name: 'Asha' }); assert.ok(Math.abs(at - Date.now()) < 5000); });
test('an address only counts when Google vouches for it', async () => { const e = async (o) => (await check()(token(o))).email, v = { email_verified: true }; assert.equal(await e({ email: 'a@gmail.com', ...v }), 'a@gmail.com'); assert.equal(await e({ email: 'a@firm.com', hd: 'firm.com', ...v }), 'a@firm.com'); assert.equal(await e({ email: 'a@firm.com', ...v }), null); assert.equal(await e({ email: 'a@gmail.com' }), null); });
test('forged, foreign and old tokens are refused', async () => {
  const c = check(), [h, , s] = token().split('.');
  for (const t of [token({}, {}, other.privateKey), token({ aud: 'someone-else' }), token({ iss: 'https://evil.example' }), token({ exp: sec() - 100 }), token({ iat: sec() + 9999 }), token({}, { alg: 'none' }), token({}, { alg: 'HS256' }), token({}, { kid: 'k2' }), token({ sub: 5 }), `${h}.${b({ iss: 'accounts.google.com', aud: CLIENT_ID, sub: '9', iat: sec(), exp: sec() + 99 })}.${s}`, '', 'a.b', 'a.b.c', null, undefined, {}]) await assert.rejects(c(t));
});
test('settings follow the person, and only that person', async () => {
  const s = await start(), a = (await s.post('google', { credential: token() })).body, z = (await s.post('google', { credential: token({ sub: '77', given_name: 'Dev' }) })).body;
  assert.equal(a.name, 'Asha'); assert.equal(a.saved, null); assert.equal((await s.post('save', { token: a.token, name: 'Ace<b>', saved: { fov: 90 } })).status, 200);
  assert.deepEqual((await s.post('load', { token: a.token })).body, { name: 'Aceb', saved: { fov: 90 } }); assert.equal((await s.post('load', { token: z.token })).body.saved, null);
  assert.deepEqual((await s.post('google', { credential: token() })).body.saved, { fov: 90 }, 'a second device sees them');
  for (const saved of [null, [], 'x', { big: 'x'.repeat(12001) }]) assert.equal((await s.post('save', { token: a.token, saved })).status, 400);
  assert.equal((await s.post('out', { token: a.token })).status, 200); assert.equal((await s.post('load', { token: a.token })).status, 401);
  assert.equal((await s.post('forget', { token: z.token })).status, 200); assert.equal((await s.post('load', { token: z.token })).status, 401);
  for (const t of [undefined, 'x', 'A'.repeat(43), {}]) assert.equal((await s.post('load', { token: t })).status, 401); assert.equal((await s.post('google', { credential: 'a.b.c' })).status, 401); assert.equal((await fetch(s.U + '/account/load')).status, 405);
  s.server.close();
});
test('a pilot session never opens the admin area', async () => { const s = await start({ adminEmail: 'boss@gmail.com' }), { token: t, ...rest } = (await s.post('google', { credential: token({ email: 'boss@gmail.com', email_verified: true }) })).body; assert.ok(!JSON.stringify(rest).includes('boss')); assert.equal((await fetch(s.U + '/api/admin/live', { headers: { cookie: 'kestrel_admin=' + t, authorization: 'Bearer ' + t } })).status, 401); s.server.close(); });
test('sites that are not on the list cannot use it', async () => { const s = await start({ origins: 'https://good.example' }); assert.equal((await new Promise(async (ok) => { const http = await import('node:http'); const q = http.request(s.U + '/account/google', { method: 'POST', headers: { origin: 'https://bad.example' } }, (r) => { r.resume(); ok(r.statusCode); }); q.end('{}'); })), 403); s.server.close(); });
test('one address cannot hammer it', async () => { const s = await start(); let last; for (let i = 0; i < 62; i++) last = (await s.post('load', {})).status; assert.equal(last, 429); s.server.close(); });
