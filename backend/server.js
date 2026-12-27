import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { randomInt } from 'node:crypto';
import { WebSocketServer } from 'ws';
import { adminAddress, caller, createAdmin, readBody } from './admin.js';
import { Presence } from './presence.js';
import { createFeedback } from './feedback.js';
import { CLIENT_ID, createAccounts, googleCheck } from './account.js';

const DIST = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../frontend/dist');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2', '.woff': 'font/woff', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.webmanifest': 'application/manifest+json' };

export const MAX_PILOTS = 4;
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // no 0/O, 1/I/L
const STATE_BYTES = 32;                              // one packed flight-state packet
const LOCATIONS = new Set(['meadow', 'ridge', 'works', 'summit', 'mussoorie', 'shimla', 'rishikesh', 'raiwala']);
const TIMES = new Set(['autumn', 'golden', 'midday', 'overcast', 'winterline', 'night']);

const cleanName = (n) => (typeof n === 'string' ? n.replace(/[\p{C}<>&"'`]/gu, '').trim().slice(0, 16) : '') || 'Pilot';

/**
 * ALLOWED_ORIGINS: comma-separated sites that may open rooms, e.g. "https://kestrel.vercel.app,https://kestrel-*.vercel.app".
 * Unset means any site. The server's own address and localhost always work.
 */
export function originCheck(list = '') {
  const rules = list.split(',').map((s) => s.trim().replace(/\/+$/, '').toLowerCase()).filter(Boolean)
    .map((s) => new RegExp('^' + s.split('*').map((p) => p.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('[a-z0-9-]+') + '$'));
  return (origin, host) => {
    if (!rules.length || !origin) return true;
    let u; try { u = new URL(origin); } catch { return false; }
    return u.host === host || u.hostname === 'localhost' || rules.some((r) => r.test(origin.toLowerCase()));
  };
}

export function createServer({ origins = process.env.ALLOWED_ORIGINS, grace = 60000, db = null, adminEmail = null, adminSite = process.env.ADMIN_SITE || 'https://kestrelfpv.vercel.app', clientId = process.env.GOOGLE_CLIENT_ID || CLIENT_ID, check = googleCheck({ clientId }) } = {}) {
  const rooms = new Map(), allowed = originCheck(origins), presence = new Presence({ places: LOCATIONS, cleanName, db });
  const { feedback, inbox } = createFeedback({ store: db?.feedback, allowed, cleanName, places: LOCATIONS });
  const admin = createAdmin({ inbox, site: adminSite, email: adminEmail, clientId, check, store: db?.admins, history: async (days) => (db ? db.history(days) : {}), live: () => ({ players: presence.list(), saving: !!db && !presence.failed, problem: presence.failed ? 'the database did not answer' : null, rooms: [...rooms.values()].map((r) => ({ code: r.code, place: r.location, time: r.time, opened: r.log.opened, pilots: r.pilots.map((p) => ({ id: p.id, name: p.name, host: p.id === r.host, joined: p.joined })) })) }) });
  const accounts = createAccounts({ store: db?.accounts, check, allowed, cleanName, isAdmin: (e) => !!adminAddress(adminEmail) && adminAddress(e) === adminAddress(adminEmail) });
  // Beats per address per minute, so nobody can flood the list
  const beats = new Map(); setInterval(() => beats.clear(), 60000).unref();

  const server = http.createServer(async (req, res) => {
    let p;
    try { p = decodeURIComponent(new URL(req.url, 'http://x').pathname); } catch { res.writeHead(400).end(); return; }
    if (p === '/beat' && req.method === 'POST') {
      const ip = caller(req), n = (beats.get(ip) || 0) + 1; beats.set(ip, n); if (n > 90 || !allowed(req.headers.origin, req.headers.host)) { res.writeHead(n > 90 ? 429 : 403).end(); return; }
      let ok = false; try { ok = presence.beat(await readBody(req, 600)); } catch { /* not ours */ }
      if (!res.destroyed) res.writeHead(ok ? 204 : 400, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }).end(); return;
    }
    try { if (admin && await admin(req, res, p)) return; } catch (e) { console.error('admin', e.message); if (!res.headersSent) res.writeHead(500); res.end(); return; }
    if (await accounts(req, res, p) || await feedback(req, res, p)) return;
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    if (p === '/health') { res.writeHead(200, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'cache-control': 'no-store' }).end(JSON.stringify({ ok: true, rooms: rooms.size })); return; }
    const file = path.resolve(DIST, '.' + (p === '/' ? '/index.html' : p));
    if (file !== DIST && !file.startsWith(DIST + path.sep)) { res.writeHead(403).end(); return; }
    try {
      const s = await stat(file);
      if (!s.isFile()) throw 0;
      res.writeHead(200, {
        'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'content-length': s.size,
        'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'x-content-type-options': 'nosniff',
      });
      if (req.method === 'HEAD') res.end(); else createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end(p === '/' ? 'Kestrel FPV room server is running.' : 'Not found');
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024, perMessageDeflate: false, verifyClient: ({ origin, req }) => allowed(origin, req.headers.host) });
  const send = (ws, m) => ws.readyState === 1 && ws.send(JSON.stringify(m));
  const cast = (room, m, except) => { const s = JSON.stringify(m); for (const p of room.pilots) if (p !== except && p.ws.readyState === 1) p.ws.send(s); };
  const roster = (room) => ({ type: 'room', code: room.code, host: room.host, location: room.location, time: room.time, pilots: room.pilots.map(({ id, name }) => ({ id, name })) });

  function leave(me) {
    const room = me.room;
    if (!room) return;
    me.room = null;
    room.pilots = room.pilots.filter((p) => p !== me);
    // An empty room waits a minute, so a pilot who only lost the connection can come back to it
    if (!room.pilots.length) { room.closing = setTimeout(() => { rooms.delete(room.code); presence.roomClosed(room); }, grace); room.closing.unref(); return; }
    if (room.host === me.id) room.host = room.pilots[0].id;
    presence.roomChanged(room);
    cast(room, roster(room));
  }

  function enter(me, room, name) {
    leave(me);
    clearTimeout(room.closing);
    const used = new Set(room.pilots.map((p) => p.id));
    me.id = [0, 1, 2, 3].find((i) => !used.has(i));    // doubles as grid slot and colour
    me.name = cleanName(name); me.room = room; me.joined = Date.now();
    room.pilots.push(me);
    if (room.pilots.length === 1) room.host = me.id;
    presence.roomChanged(room);
    send(me.ws, { type: 'joined', id: me.id, code: room.code });
    cast(room, roster(room));
  }

  const handlers = {
    create(me, m) {
      let code;
      do code = Array.from({ length: 5 }, () => ALPHABET[randomInt(ALPHABET.length)]).join(''); while (rooms.has(code));
      const room = { code, pilots: [], host: 0, location: LOCATIONS.has(m.location) ? m.location : 'summit', time: TIMES.has(m.time) ? m.time : 'golden' };
      rooms.set(code, room); presence.roomOpened(room);
      enter(me, room, m.name);
    },
    join(me, m) {
      const room = rooms.get(String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''));
      if (!room) return send(me.ws, { type: 'error', reason: 'no-room' });
      if (room === me.room) return;
      if (room.pilots.length >= MAX_PILOTS) return send(me.ws, { type: 'error', reason: 'full' });
      enter(me, room, m.name);
    },
    leave,
    settings(me, m) {
      const r = me.room;
      if (!r || r.host !== me.id) return;
      if (LOCATIONS.has(m.location)) r.location = m.location;
      if (TIMES.has(m.time)) r.time = m.time;
      presence.roomChanged(r);
      cast(r, roster(r));
    },
    race(me) { if (me.room && me.room.host === me.id) cast(me.room, { type: 'race', delay: 4000 }); },
    lap(me, m) {
      if (me.room && Number.isFinite(m.time) && m.time > 1 && m.time < 3600) cast(me.room, { type: 'lap', id: me.id, lap: m.lap | 0, time: m.time, total: Number.isFinite(m.total) ? m.total : null });
    },
    ping(me, m) { send(me.ws, { type: 'pong', t: m.t }); },
  };

  wss.on('connection', (ws) => {
    const me = { ws, id: 0, name: 'Pilot', room: null, tokens: 120, stamp: Date.now() };
    ws.missed = 0;
    ws.on('pong', () => { ws.missed = 0; });
    ws.on('error', () => {});
    ws.on('close', () => leave(me));
    ws.on('message', (data, binary) => {
      // Token bucket: 90 messages a second sustained, 120 burst
      const now = Date.now();
      me.tokens = Math.min(120, me.tokens + (now - me.stamp) * 0.09); me.stamp = now;
      if (me.tokens < 1) return;
      me.tokens--;
      if (binary) {
        if (!me.room || data.length !== STATE_BYTES) return;
        const out = Buffer.allocUnsafe(STATE_BYTES + 1);
        out[0] = me.id; data.copy(out, 1);
        for (const p of me.room.pilots) {
          // Skip a stale update for anyone whose link is backed up; a fresher one follows in 33 ms
          if (p !== me && p.ws.readyState === 1 && p.ws.bufferedAmount < 8192) p.ws.send(out);
        }
        return;
      }
      let m;
      try { m = JSON.parse(data); } catch { return; }
      if (m && typeof m === 'object' && Object.hasOwn(handlers, m.type)) handlers[m.type](me, m);
    });
  });

  const beat = setInterval(() => {
    // Loading a town can keep a slow phone busy for a while: give it about a minute before letting go
    for (const ws of wss.clients) { if (++ws.missed > 4) { ws.terminate(); continue; } ws.ping(); }
  }, 15000);
  beat.unref(); server.on('close', () => { clearInterval(beat); presence.stop(); });
  return { server, wss, rooms, presence };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  // Secrets: backend/.env on this computer, environment variables on the host. Never in the repository.
  try { process.loadEnvFile(path.join(path.dirname(fileURLToPath(import.meta.url)), '.env')); } catch { /* none here */ }
  const port = Number(process.env.PORT) || 8787, adminEmail = process.env.ADMIN_EMAIL || null;
  // The game runs without the database: a failure here only means history is not kept
  let db = null; if (process.env.DATABASE_URL) try { const { openDb } = await import('./db.js'); db = await openDb(process.env.DATABASE_URL); } catch (e) { console.error('Database not available:', e.message); }
  const { server, wss, presence } = createServer({ db, adminEmail }); console.log(`Admin panel ${adminAddress(adminEmail) ? 'on at /admin' : adminEmail ? 'off (ADMIN_EMAIL is not one email address)' : 'off (no ADMIN_EMAIL)'}, history ${db ? 'on' : 'off'}`);
  // Hosts send SIGTERM on every deploy: tell pilots, then exit
  process.on('SIGTERM', () => { for (const c of wss.clients) c.close(1012, 'restarting'); presence.flush().finally(() => server.close(() => process.exit(0))); setTimeout(() => process.exit(0), 8000).unref(); });
  server.listen(port, () => {
    console.log(`Kestrel FPV server\n  this computer   http://localhost:${port}`);
    for (const l of Object.values(networkInterfaces()).flat()) if (l.family === 'IPv4' && !l.internal) console.log(`  same network    http://${l.address}:${port}`);
  });
}
