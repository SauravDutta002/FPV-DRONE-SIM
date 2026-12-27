import { randomUUID } from 'node:crypto';
import { caller, readBody } from './admin.js';

/*
 * Suggestions from players: a kind, up to 500 characters, and the name, place and device they came with. No address and no
 * account is kept. Anyone can send one, so it is limited per address and per day. Only the admin area can read them.
 */
const KINDS = new Set(['idea', 'map', 'problem']), DEVICES = new Set(['Phone', 'Tablet', 'Computer']), LONG = 500, MINE = 5, DAY = 400;
export const cleanText = (t) => (typeof t === 'string' ? t.replace(/\r\n?/g, '\n').replace(/[^\P{C}\n]/gu, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, LONG) : '');

/** Stands in for the database when there is none: the latest 200, until the server restarts. */
export function memoryFeedback() {
  let all = []; return { async add(f) { all = [{ ...f, at: new Date() }, ...all].slice(0, 200); }, async list() { return all; }, async remove(id) { all = all.filter((f) => f.id !== id); } };
}

export function createFeedback({ store = memoryFeedback(), allowed, cleanName, places }) {
  const hits = new Map(); let today = 0; setInterval(() => hits.clear(), 10 * 60000).unref(); setInterval(() => { today = 0; }, 86400000).unref();
  async function feedback(req, res, p) {
    if (p !== '/feedback') return false;
    const say = (code) => { if (!res.destroyed) res.writeHead(code, { 'access-control-allow-origin': '*', 'cache-control': 'no-store' }).end(); return true; };
    if (req.method !== 'POST') return say(405); if (!allowed(req.headers.origin, req.headers.host)) return say(403);
    const ip = caller(req); if ((hits.get(ip) || 0) >= MINE || today >= DAY) return say(429);
    let m; try { m = await readBody(req, 4000); } catch { return say(400); }
    const text = cleanText(m?.text); if (text.length < 3 || !KINDS.has(m.kind)) return say(400);
    const n = hits.get(ip) || 0; if (n >= MINE) return say(429); hits.set(ip, n + 1); today++;
    try { await store.add({ id: randomUUID(), kind: m.kind, text, name: cleanName(m.name), place: places.has(m.place) ? m.place : null, device: DEVICES.has(m.device) ? m.device : 'Computer' }); return say(204); } catch (e) { hits.set(ip, n); today--; console.error('feedback', e.message); return say(503); }
  }
  return { feedback, inbox: { list: () => store.list(), remove: (id) => store.remove(id) } };
}
