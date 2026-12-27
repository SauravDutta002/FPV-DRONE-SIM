import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'admin'), HOURS = 12, START = 10 * 60000, WINDOW = 15 * 60000, TRIES = 10, G = 'https://accounts.google.com/gsi/';
const PAGES = { '/admin': ['index.html', 'text/html; charset=utf-8'], '/admin/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/admin/style.css': ['style.css', 'text/css; charset=utf-8'] };
// Google's button needs its own script, frame, pop-up and inline styles. Everything else stays shut, inline scripts above all.
const LOCKED = {
  'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'strict-origin-when-cross-origin', 'x-robots-tag': 'noindex, nofollow', 'cross-origin-opener-policy': 'same-origin-allow-popups', 'cross-origin-resource-policy': 'same-origin', 'strict-transport-security': 'max-age=31536000',
  'content-security-policy': `default-src 'none'; script-src 'self' ${G}client; style-src 'self' 'unsafe-inline' ${G}style; connect-src 'self' ${G}; frame-src ${G}; img-src data:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'`,
};

export async function readBody(req, limit) {
  let n = 0; const parts = []; for await (const c of req) { if ((n += c.length) > limit) throw new Error('too large'); parts.push(c); } return JSON.parse(Buffer.concat(parts).toString() || 'null');
}
/** The caller's address, used only to slow down repeated tries. Never stored or shown. */
export const caller = (req) => String(req.headers['cf-connecting-ip'] || req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();

/** One address, in the form it is compared in, or null. Gmail ignores dots, so they do not matter here either. */
export function adminAddress(v) {
  const m = /^([^\s@,;<>"']+)@([^\s@,;<>"']+\.[^\s@,;<>"']+)$/.exec(typeof v === 'string' ? v.trim().toLowerCase() : ''); if (!m) return null;
  return /^(gmail|googlemail)\.com$/.test(m[2]) ? `${m[1].replaceAll('.', '')}@gmail.com` : m[0];
}
/** Stands in for the database when there is none: sessions then end when the server restarts. */
export function memorySessions() {
  const m = new Map(); return { async add(key, who, until) { for (const [k, s] of m) if (s.until <= Date.now()) m.delete(k); m.set(key, { who, until }); }, async find(key) { return m.get(key) || null; }, async remove(key) { m.delete(key); } };
}

/**
 * The admin area, for one Google account: ADMIN_EMAIL. Google signs a note saying who is there, `check` verifies it, and the
 * verified address must be that one. The note must also carry a one-time code this page just asked for, so a note made for
 * the game's own sign-in is useless here. It earns a random cookie that page scripts cannot read, good for 12 hours from
 * signing in, however much it is used. Without a valid ADMIN_EMAIL none of this exists.
 */
export function createAdmin({ email, site, clientId, check, store = memorySessions(), inbox, live, history }) {
  const owner = adminAddress(email); if (!owner) return null;
  const digest = (t) => createHash('sha256').update(t).digest('hex'), who = digest(owner), secret = randomBytes(32), spent = new Map(), tries = new Map();
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length && timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
  const read = (req, name) => new RegExp(`(?:^|;\\s*)${name}=([A-Za-z0-9_.-]{43,120})(?:;|$)`).exec(req.headers.cookie || '')?.[1];
  const cookie = (req, name, v, age) => `${name}=${v}; Path=/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`;
  const json = (res, code, body, extra = {}) => { res.writeHead(code, { ...LOCKED, 'content-type': 'application/json', ...extra }).end(JSON.stringify(body)); return true; };
  // The one-time code carries its own expiry and seal, so handing them out costs no memory
  const seal = (s) => createHmac('sha256', secret).update(s).digest('base64url'), issue = (now) => { const s = `${randomBytes(24).toString('base64url')}.${now + START}`; return `${s}.${seal(s)}`; };
  const good = (code, now) => { const i = code.lastIndexOf('.'), s = code.slice(0, i); return same(seal(s), code.slice(i + 1)) && Number(s.split('.')[1]) > now && !spent.has(code); };
  const signedIn = async (req, now) => { const t = read(req, 'kestrel_admin'), s = t && await store.find(digest(t)); return !!s && s.who === who && s.until > now; };
  setInterval(() => { const now = Date.now(); for (const [k, l] of tries) if (now - l.at(-1) > WINDOW) tries.delete(k); for (const [k, end] of spent) if (end < now) spent.delete(k); }, 60000).unref();

  return async function admin(req, res, p) {
    // The game's site hands its /admin on to /site/admin. At this server's own address there is no panel, only the way to it
    const passed = p.startsWith('/site/'); if (passed) p = p.slice(5); if (p !== '/admin' && !p.startsWith('/admin/')) return false;
    if (!passed && !/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '')) { if (p === '/admin' && req.method === 'GET') { res.writeHead(302, { ...LOCKED, location: site + '/admin' }).end(); return true; } return json(res, 404, { error: 'Not found' }); }
    const now = Date.now();
    if (req.method === 'POST') {
      // Only this page may post here: on the game's site, or on this computer while developing
      if (req.headers.origin !== (passed ? site : `http://${req.headers.host}`)) return json(res, 403, { error: 'Not allowed' });
      if (p === '/admin/logout') { const t = read(req, 'kestrel_admin'); if (t) await store.remove(digest(t)); return json(res, 200, { ok: true }, { 'set-cookie': cookie(req, 'kestrel_admin', '', 0) }); }
      if (p === '/admin/feedback/delete') {
        if (!await signedIn(req, now)) return json(res, 401, { error: 'Sign in first' });
        let gone; try { gone = (await readBody(req, 200))?.id; } catch { /* below */ } if (typeof gone !== 'string' || !/^[0-9a-f-]{36}$/.test(gone)) return json(res, 400, { error: 'Bad request' });
        try { await inbox.remove(gone); return json(res, 200, { ok: true }); } catch (e) { console.error('feedback', e.message); return json(res, 503, { error: 'The database did not answer' }); }
      }
      if (p !== '/admin/login') return json(res, 404, { error: 'Not found' });
      const ip = caller(req), recent = (tries.get(ip) || []).filter((t) => now - t < WINDOW); if (recent.length >= TRIES) return json(res, 429, { error: 'Too many tries. Wait 15 minutes.' });
      tries.set(ip, [...recent, now]);
      let given; try { given = (await readBody(req, 6000))?.credential; } catch { /* below */ } if (typeof given !== 'string') return json(res, 400, { error: 'Bad request' });
      const code = read(req, 'kestrel_start'); if (!code || !good(code, now)) return json(res, 401, { error: 'That took too long. Try again.' });
      let g; try { g = await check(given); } catch (e) { return json(res, e.busy ? 503 : 401, { error: e.busy ? 'Google did not answer. Try again.' : 'Google sign-in failed. Try again.' }); }
      if (!same(g.nonce, code) || spent.has(code)) return json(res, 401, { error: 'Google sign-in failed. Try again.' }); spent.set(code, now + START);
      if (!same(adminAddress(g.email), owner)) { console.warn('admin: a different Google account was turned away'); return json(res, 403, { error: 'This Google account does not have access.' }); }
      const t = randomBytes(32).toString('base64url'); await store.add(digest(t), who, now + HOURS * 3600000); tries.delete(ip);
      return json(res, 200, { ok: true }, { 'set-cookie': [cookie(req, 'kestrel_admin', t, HOURS * 3600), cookie(req, 'kestrel_start', '', 0)] });
    }
    if (req.method !== 'GET') return json(res, 405, { error: 'Not allowed' });
    if (Object.hasOwn(PAGES, p)) { const [f, type] = PAGES[p]; res.writeHead(200, { ...LOCKED, 'content-type': type }).end(await readFile(path.join(DIR, f))); return true; }
    if (p === '/admin/start') { const code = issue(now); return json(res, 200, { clientId, nonce: code }, { 'set-cookie': cookie(req, 'kestrel_start', code, START / 1000) }); }
    if (!await signedIn(req, now)) return json(res, 401, { error: 'Sign in first' });
    if (p === '/admin/live') return json(res, 200, live());
    if (p === '/admin/feedback') { try { return json(res, 200, await inbox.list()); } catch (e) { console.error('feedback', e.message); return json(res, 503, { error: 'The database did not answer' }); } }
    if (p === '/admin/history') { const d = Number(new URL(req.url, 'http://x').searchParams.get('days')); try { return json(res, 200, await history([1, 7, 30, 90].includes(d) ? d : 7)); } catch (e) { console.error('history', e.message); return json(res, 503, { error: 'The database did not answer' }); } }
    return json(res, 404, { error: 'Not found' });
  };
}
