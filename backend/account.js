import { createHash, createPublicKey, randomBytes, verify } from 'node:crypto';
import { caller, readBody } from './admin.js';

/*
 * Sign in with Google, for pilots. The browser gets a signed note from Google; this server checks the signature and
 * answers with a session of its own. What is kept: Google's number for the person, the name they fly under, and their
 * game settings and best laps. Not the email address, which only the admin area looks at. Nothing here opens that area.
 */
export const CLIENT_ID = '922142400989-1uak9q6ls7me3euehdp9cna3cjapotpc.apps.googleusercontent.com';   // public by design
const KEYS = 'https://www.googleapis.com/oauth2/v3/certs', ISSUERS = new Set(['accounts.google.com', 'https://accounts.google.com']), DAYS = 90, MAX = 12000;
const digest = (t) => createHash('sha256').update(t).digest('hex'), part = (s) => JSON.parse(Buffer.from(s, 'base64url').toString());

/** Checks a Google ID token and returns who it is for, or throws. */
export function googleCheck({ clientId = CLIENT_ID, getKeys = async () => { const r = await fetch(KEYS, { signal: AbortSignal.timeout(8000) }); if (!r.ok) throw new Error('Google did not answer'); return (await r.json()).keys; } } = {}) {
  let keys = [], at = 0, asked = 0;
  return async (token, now = Date.now()) => {
    const [h, p, s, extra] = String(token).split('.'); if (!s || extra !== undefined || token.length > 4096) throw new Error('not a token');
    const head = part(h), body = part(p); if (head.alg !== 'RS256') throw new Error('wrong algorithm');
    const find = () => keys.find((k) => k.kid === head.kid && k.kty === 'RSA');
    // Google changes its keys now and then: ask again for an unknown one, but not on every bad token
    if ((!find() || now - at > 6 * 3600000) && now - asked > 20000) { asked = now; try { keys = await getKeys(); at = now; } catch (e) { asked = 0; if (!find()) throw Object.assign(e, { busy: true }); } }
    const key = find(); if (!key || !verify('RSA-SHA256', Buffer.from(`${h}.${p}`), createPublicKey({ key, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw new Error('bad signature');
    if (body.aud !== clientId || !ISSUERS.has(body.iss)) throw new Error('meant for another site');
    if (!(body.exp * 1000 > now - 30000) || !(body.iat * 1000 < now + 300000)) throw new Error('out of date');
    if (typeof body.sub !== 'string' || !/^\d{1,40}$/.test(body.sub)) throw new Error('no person in it');
    // Google only vouches for an address it runs itself: Gmail, or a company's Workspace (hd)
    const email = typeof body.email === 'string' && body.email_verified === true && (/@(gmail|googlemail)\.com$/i.test(body.email) || !!body.hd) ? body.email : null;
    return { email, nonce: typeof body.nonce === 'string' ? body.nonce : null, sub: body.sub, name: typeof body.given_name === 'string' ? body.given_name : typeof body.name === 'string' ? body.name : '' };
  };
}

/** Stands in for the database when there is none: accounts last until the server restarts. */
export function memoryStore() {
  const people = new Map(), sessions = new Map();
  return {
    async signIn(sub, name, key, until) { if (!people.has(sub)) people.set(sub, { sub, name, saved: null }); sessions.set(key, { sub, until }); return people.get(sub); },
    async who(key) { const s = sessions.get(key); return s && s.until > Date.now() ? people.get(s.sub) || null : null; },
    async keep(sub, name, saved) { const p = people.get(sub); if (p) Object.assign(p, { name, saved }); },
    async signOut(key) { sessions.delete(key); },
    async forget(sub) { people.delete(sub); for (const [k, s] of sessions) if (s.sub === sub) sessions.delete(k); },
  };
}

/** Answers POST /account/google, load, save, out and forget. The session travels in the body, so no cookies are involved. */
export function createAccounts({ store = memoryStore(), check = googleCheck(), allowed, cleanName, isAdmin = () => false }) {
  const hits = new Map(); setInterval(() => hits.clear(), 60000).unref();
  return async function accounts(req, res, p) {
    if (!p.startsWith('/account/')) return false;
    const say = (code, body = {}) => { if (!res.destroyed) res.writeHead(code, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }).end(JSON.stringify(body)); return true; };
    if (req.method !== 'POST') return say(405);
    const ip = caller(req), n = (hits.get(ip) || 0) + 1; hits.set(ip, n); if (n > 60) return say(429); if (!allowed(req.headers.origin, req.headers.host)) return say(403);
    let m; try { m = await readBody(req, MAX + 5000); } catch { return say(400); } if (!m || typeof m !== 'object') return say(400);
    const out = (a) => ({ name: a.name, saved: a.saved });
    try {
      if (p === '/account/google') {
        let g; try { g = await check(m.credential); } catch (e) { return say(e.busy ? 503 : 401); }
        const token = randomBytes(32).toString('base64url'), a = await store.signIn(g.sub, cleanName(g.name), digest(token), Date.now() + DAYS * 86400000); return say(200, { token, ...out(a), ...(isAdmin(g.email) && { admin: true }) });      // only makes the menu show a link; the panel checks for itself
      }
      if (typeof m.token !== 'string' || !/^[\w-]{43}$/.test(m.token)) return say(401); const key = digest(m.token), a = await store.who(key); if (!a) return say(401);
      if (p === '/account/load') return say(200, out(a));
      if (p === '/account/save') { const s = m.saved; if (!s || typeof s !== 'object' || Array.isArray(s) || JSON.stringify(s).length > MAX) return say(400); await store.keep(a.sub, cleanName(m.name), s); return say(200); }
      if (p === '/account/out') { await store.signOut(key); return say(200); }
      if (p === '/account/forget') { await store.forget(a.sub); return say(200); }
      return say(404);
    } catch (e) { console.error('account', e.message); return say(503); }
  };
}
