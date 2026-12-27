import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

const API = '/api/admin/', HOURS = 12, FRESH = 5 * 60000, WINDOW = 15 * 60000, TRIES = 10;
const LOCKED = { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex, nofollow', 'cross-origin-resource-policy': 'same-origin', 'strict-transport-security': 'max-age=31536000', 'content-security-policy': "default-src 'none'; frame-ancestors 'none'" };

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
 * What the game's admin screen asks for, for one Google account: ADMIN_EMAIL. There is no admin page, only this. When that
 * account signs in to the game, the same note from Google comes here: `check` verifies it, the address must be the one, and
 * the note must be minutes old and never used here before. It earns a random cookie that page scripts cannot read, good for
 * 12 hours from signing in, however much it is used. Without a valid ADMIN_EMAIL none of this exists.
 */
export function createAdmin({ email, site, check, store = memorySessions(), inbox, live, history }) {
  const owner = adminAddress(email); if (!owner) return null;
  const digest = (t) => createHash('sha256').update(t).digest('hex'), who = digest(owner), spent = new Map(), tries = new Map();
  const same = (a, b) => typeof a === 'string' && typeof b === 'string' && timingSafeEqual(Buffer.from(digest(a)), Buffer.from(digest(b)));
  const token = (req) => /(?:^|;\s*)kestrel_admin=([A-Za-z0-9_-]{43})(?:;|$)/.exec(req.headers.cookie || '')?.[1];
  const cookie = (req, v, age) => ({ 'set-cookie': `kestrel_admin=${v}; Path=/api/admin; HttpOnly; SameSite=Strict; Max-Age=${age}${req.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}` });
  const signedIn = async (req, now) => { const t = token(req), s = t && await store.find(digest(t)); return !!s && s.who === who && s.until > now; };
  const here = (req) => /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host || '') && req.headers.origin === `http://${req.headers.host}`;
  setInterval(() => { const now = Date.now(); for (const [k, l] of tries) if (now - l.at(-1) > WINDOW) tries.delete(k); for (const [k, end] of spent) if (end < now) spent.delete(k); }, 60000).unref();

  return async function admin(req, res, path) {
    if (!path.startsWith(API)) return false;
    const now = Date.now(), p = path.slice(API.length), json = (code, body, extra = {}) => { res.writeHead(code, { ...LOCKED, ...extra }).end(JSON.stringify(body)); return true; };
    const ask = async (f) => { try { return json(200, await f()); } catch (e) { console.error('admin', p, e.message); return json(503, { error: 'The database did not answer' }); } };
    if (req.method === 'POST') {
      // Only the game may post here: its own site, or this computer while developing
      if (req.headers.origin !== site && !here(req)) return json(403, { error: 'Not allowed' });
      if (p === 'logout') { const t = token(req); if (t) await store.remove(digest(t)); return json(200, { ok: true }, cookie(req, '', 0)); }
      if (p === 'feedback/delete') {
        if (!await signedIn(req, now)) return json(401, { error: 'Sign in first' });
        let id; try { id = (await readBody(req, 200))?.id; } catch { /* below */ } if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id)) return json(400, { error: 'Bad request' });
        return ask(async () => { await inbox.remove(id); return { ok: true }; });
      }
      if (p !== 'login') return json(404, { error: 'Not found' });
      const ip = caller(req), recent = (tries.get(ip) || []).filter((t) => now - t < WINDOW); if (recent.length >= TRIES) return json(429, { error: 'Too many tries. Wait 15 minutes.' });
      tries.set(ip, [...recent, now]);
      let given; try { given = (await readBody(req, 6000))?.credential; } catch { /* below */ } if (typeof given !== 'string') return json(400, { error: 'Bad request' });
      let g; try { g = await check(given); } catch (e) { return json(e.busy ? 503 : 401, { error: e.busy ? 'Google did not answer. Try again.' : 'Google sign-in failed. Try again.' }); }
      if (!same(adminAddress(g.email), owner)) { console.warn('admin: a different Google account was turned away'); return json(403, { error: 'This Google account does not have access.' }); }
      const used = digest(given.split('.').slice(0, 2).join('.')); if (!(g.at > now - FRESH) || spent.has(used)) return json(401, { error: 'That sign-in is too old. Sign in again.' }); spent.set(used, now + 2 * FRESH);
      const t = randomBytes(32).toString('base64url'); await store.add(digest(t), who, now + HOURS * 3600000); tries.delete(ip);
      return json(200, { ok: true }, cookie(req, t, HOURS * 3600));
    }
    if (req.method !== 'GET') return json(405, { error: 'Not allowed' });
    if (!await signedIn(req, now)) return json(401, { error: 'Sign in first' });
    if (p === 'live') return json(200, live());
    if (p === 'feedback') return ask(() => inbox.list());
    if (p === 'history') { const d = Number(new URL(req.url, 'http://x').searchParams.get('days')); return ask(() => history([1, 7, 30, 90].includes(d) ? d : 7)); }
    return json(404, { error: 'Not found' });
  };
}
