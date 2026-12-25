import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'admin'), derive = promisify(scrypt), HOURS = 8;
const PAGES = { '/admin': ['index.html', 'text/html; charset=utf-8'], '/admin/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/admin/style.css': ['style.css', 'text/css; charset=utf-8'] };
const LOCKED = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-resource-policy': 'same-origin',
  'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'",
};

export async function readBody(req, limit) {
  let n = 0; const parts = []; for await (const c of req) { if ((n += c.length) > limit) throw new Error('too large'); parts.push(c); } return JSON.parse(Buffer.concat(parts).toString() || 'null');
}
/** The caller's address, used only to slow down guessing. Never stored or shown. */
export const caller = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

/**
 * The admin area. One password, checked with scrypt in constant time. A correct one earns a random session cookie the
 * page's own script cannot read, valid for 8 hours on this server only. Without ADMIN_PASSWORD none of this exists.
 */
export function createAdmin({ password, live, history }) {
  if (!password) return null;
  if (password.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters');
  const salt = randomBytes(16), want = derive(password, salt, 32), sessions = new Map(), tries = new Map(); let all = [];
  const id = (t) => createHash('sha256').update(t).digest('hex');
  const token = (req) => /(?:^|;\s*)kestrel_admin=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const signedIn = (req) => { const t = token(req), k = t && id(t), end = k && sessions.get(k); if (!end) return false; if (end < Date.now()) { sessions.delete(k); return false; } return true; };
  const waiting = (ip, now) => { const w = 15 * 60000, l = (tries.get(ip) || []).filter((t) => now - t < w); if (l.length) tries.set(ip, l); else tries.delete(ip); all = all.filter((t) => now - t < w); return l.length >= 5 || all.length >= 60; };
  const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...LOCKED, 'content-type': 'application/json', ...extra }).end(JSON.stringify(body)); return true; };
  const cookie = (req, v, age) => `kestrel_admin=${v}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;

  return async function admin(req, res, p) {
    if (p !== '/admin' && !p.startsWith('/admin/')) return false;
    if (req.method === 'POST') {
      // Only this page may post here
      let from = null; try { from = new URL(req.headers.origin).host; } catch { /* no origin */ } if (from !== req.headers.host) return json(res, 403, { error: 'Not allowed' });
      if (p === '/admin/logout') { const t = token(req); if (t) sessions.delete(id(t)); return json(res, 200, { ok: true }, { 'set-cookie': cookie(req, '', 0) }); }
      if (p !== '/admin/login') return json(res, 404, { error: 'Not found' });
      const ip = caller(req), now = Date.now(); if (waiting(ip, now)) return json(res, 429, { error: 'Too many tries. Wait 15 minutes.' });
      let given; try { given = (await readBody(req, 1024))?.password; } catch { return json(res, 400, { error: 'Bad request' }); }
      if (typeof given !== 'string' || given.length > 200) return json(res, 400, { error: 'Bad request' });
      tries.set(ip, [...(tries.get(ip) || []), now]); all.push(now);           // counted before checking, so parallel guesses do not slip through
      if (!timingSafeEqual(await derive(given, salt, 32), await want)) return json(res, 401, { error: 'Wrong password' });
      tries.delete(ip); for (const [k, end] of sessions) if (end < now) sessions.delete(k); const t = randomBytes(32).toString('base64url'); sessions.set(id(t), now + HOURS * 3600000);
      return json(res, 200, { ok: true }, { 'set-cookie': cookie(req, t, HOURS * 3600) });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed' });
    if (PAGES[p]) { const [f, type] = PAGES[p]; res.writeHead(200, { ...LOCKED, 'content-type': type }).end(await readFile(path.join(DIR, f))); return true; }
    if (!signedIn(req)) return json(res, 401, { error: 'Sign in first' });
    if (p === '/admin/live') return json(res, 200, live());
    if (p === '/admin/history') { const d = Number(new URL(req.url, 'http://x').searchParams.get('days')); try { return json(res, 200, await history([1, 7, 30, 90].includes(d) ? d : 7)); } catch (e) { console.error('history', e.message); return json(res, 503, { error: 'The database did not answer' }); } }
    return json(res, 404, { error: 'Not found' });
  };
}
