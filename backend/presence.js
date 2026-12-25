import { randomUUID } from 'node:crypto';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const DEVICES = new Set(['Phone', 'Tablet', 'Computer']);
const GONE = 70000, MAX = 3000;

/**
 * Who is on the site right now. Each open game sends a short beat every 25 seconds. No addresses are kept:
 * a visitor is a random number their own browser made up. Totals go to the database in batches.
 */
export class Presence {
  constructor({ places, cleanName, db = null, every = 30000 }) {
    this.places = places; this.cleanName = cleanName; this.db = db; this.live = new Map(); this.dirty = new Map(); this.rooms = new Map(); this.ended = [];
    this.timer = setInterval(() => this.flush(), every); this.timer.unref();
  }
  beat(m, now = Date.now()) {
    if (!m || typeof m !== 'object' || !UUID.test(m.sid) || !UUID.test(m.vid) || !this.places.has(m.place)) return false;
    let s = this.live.get(m.sid);
    if (!s) { if (m.bye || this.live.size >= MAX) return !!m.bye; this.live.set(m.sid, (s = { id: m.sid, visitor: m.vid, since: now, at: now, flying: false, flown: 0, total: 0, places: new Map() })); }
    // Time counts toward the place they were flying in since the last beat
    const sec = s.flying ? Math.min(40, (now - s.at) / 1000) : 0; if (sec > 0) { s.flown += sec; s.total += sec; s.places.set(s.place, (s.places.get(s.place) || 0) + sec); }
    s.name = this.cleanName(m.name); s.device = DEVICES.has(m.device) ? m.device : 'Computer'; s.place = m.place; s.flying = m.flying === true; s.radio = m.radio === true; s.at = now; if (s.flying && !s.places.has(s.place)) s.places.set(s.place, 0);
    this.dirty.set(s.id, s); if (m.bye) this.live.delete(s.id); return true;
  }
  sweep(now = Date.now()) { for (const [k, s] of this.live) if (now - s.at > GONE) this.live.delete(k); }
  list() { this.sweep(); return [...this.live.values()].map((s) => ({ name: s.name, device: s.device, place: s.place, flying: s.flying, radio: s.radio, since: s.since, flown: Math.round(s.total) })).sort((a, b) => b.flying - a.flying || a.since - b.since); }

  roomOpened(room) { room.log = { uid: randomUUID(), code: room.code, opened: Date.now(), closed: null, peak: 0, names: [] }; this.roomChanged(room); }
  roomChanged(room) {
    const r = room.log; if (!r) return; const host = room.pilots.find((p) => p.id === room.host); r.host = host?.name || r.host || 'Pilot'; r.place = room.location; r.peak = Math.max(r.peak, room.pilots.length);
    for (const p of room.pilots) if (!r.names.includes(p.name) && r.names.length < 20) r.names.push(p.name); this.rooms.set(r.uid, r);
  }
  roomClosed(room) { if (room.log) { room.log.closed = Date.now(); this.rooms.set(room.log.uid, room.log); } }

  async flush() {
    this.sweep(); if (!this.db || this.busy || (!this.dirty.size && !this.rooms.size)) return; this.busy = true;
    const ss = [...this.dirty.values()], batch = ss.map((s) => ({ ...s, places: [...s.places] })), rooms = [...this.rooms.values()].map((r) => ({ ...r, names: [...r.names] }));
    this.dirty.clear(); this.rooms.clear(); for (const s of ss) { s.flown = 0; s.places = new Map(); }
    try { await this.db.save(batch, rooms); this.failed = null; } catch (e) {
      // Keep it for the next round
      this.failed = e.message; batch.forEach((b, i) => { const s = ss[i]; s.flown += b.flown; for (const [p, v] of b.places) s.places.set(p, (s.places.get(p) || 0) + v); if (this.dirty.size < MAX) this.dirty.set(s.id, s); }); for (const r of rooms) if (!this.rooms.has(r.uid)) this.rooms.set(r.uid, r);
    } finally { this.busy = false; }
  }
  stop() { clearInterval(this.timer); }
}
