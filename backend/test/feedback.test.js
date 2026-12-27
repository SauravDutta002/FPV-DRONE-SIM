import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { cleanText } from '../feedback.js';
import { createServer } from '../server.js';

const start = async (o = {}) => { let nonce; const s = createServer({ adminEmail: 'boss@gmail.com', check: async (c) => ({ email: c, nonce }), ...o }); await new Promise((r) => s.server.listen(0, r)); const U = `http://localhost:${s.server.address().port}`;
  const call = (path, { method = 'GET', body, headers = {} } = {}) => new Promise((ok, no) => { const q = http.request(U + path, { method, headers }, (r) => { let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => ok({ status: r.statusCode, headers: r.headers, json: () => JSON.parse(d) })); }); q.on('error', no); q.end(body); });
  const admin = async () => { const a = await call('/admin/start'); nonce = a.json().nonce; const r = await call('/admin/login', { method: 'POST', body: JSON.stringify({ credential: 'boss@gmail.com' }), headers: { origin: U, cookie: a.headers['set-cookie'][0].split(';')[0] } }); return r.headers['set-cookie'][0].split(';')[0]; };
  return { ...s, U, call, admin, send: (b, headers = {}) => call('/feedback', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers }) }; };
const note = (o = {}) => ({ kind: 'map', text: 'Please add Manali', name: 'Asha', place: 'shimla', device: 'Phone', ...o });

test('a suggestion reaches the admin, and nobody else', async () => {
  const s = await start(); assert.equal((await s.send(note({ name: '<b>Asha', text: '  Add\u0000 Manali\r\n<script>x</script> ' }))).status, 204);
  assert.equal((await s.call('/admin/feedback')).status, 401); assert.equal((await s.call('/feedback')).status, 405);
  const cookie = await s.admin(), [f] = (await s.call('/admin/feedback', { headers: { cookie } })).json(); assert.equal(f.text, 'Add Manali\n<script>x</script>', 'kept as plain text'); assert.equal(f.name, 'bAsha'); assert.equal(f.place, 'shimla');
  const del = (headers, id = f.id) => s.call('/admin/feedback/delete', { method: 'POST', body: JSON.stringify({ id }), headers });
  assert.equal((await del({ origin: s.U })).status, 401); assert.equal((await del({ cookie, origin: 'https://evil.example' })).status, 403); assert.equal((await del({ cookie, origin: s.U }, "x' or 1=1")).status, 400);
  assert.equal((await s.call('/admin/feedback', { headers: { cookie } })).json().length, 1); assert.equal((await del({ cookie, origin: s.U })).status, 200); assert.equal((await s.call('/admin/feedback', { headers: { cookie } })).json().length, 0); s.server.close();
});
test('empty, odd and huge messages are refused', async () => { const s = await start({ origins: 'https://good.example' }); for (const b of ['{', 'null', note({ text: ' a ' }), note({ text: 5 }), note({ kind: 'x' }), 'x'.repeat(9000)]) assert.ok((await s.send(b).catch(() => ({ status: 400 }))).status >= 400); assert.equal((await s.send(note(), { origin: 'https://bad.example' })).status, 403); assert.equal((await s.send(note({ place: 'moon', device: 'Fridge' }))).status, 204); s.server.close(); assert.equal(cleanText('x'.repeat(900)).length, 500); });
test('one address can only send a few, even at once', async () => { const s = await start(), codes = (await Promise.all(Array.from({ length: 9 }, () => s.send(note(), { 'x-forwarded-for': '9.9.9.9' })))).map((r) => r.status); assert.equal(codes.filter((c) => c === 204).length, 5); assert.equal((await s.send(note(), { 'x-forwarded-for': '8.8.8.8' })).status, 204); s.server.close(); });
test('a database failure is reported, not swallowed', async () => { const s = await start({ db: { feedback: { add: async () => { throw new Error('down'); } }, save: async () => {} } }); assert.equal((await s.send(note())).status, 503); s.server.close(); });
