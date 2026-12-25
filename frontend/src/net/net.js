/* Room client: JSON for control, 32-byte packets for flight state at 30 Hz, interpolated playback. */
const DELAY = 0.1;    // seconds of playback buffer

export const PILOT_COLORS = ['#ff6a2b', '#4cc3ff', '#ffd23f', '#e66bff'];

export function encode(buf, t, quad, throttle, flags) {
  const d = new DataView(buf);
  d.setUint8(0, flags); d.setFloat32(1, t);
  for (let i = 0; i < 3; i++) { d.setFloat32(5 + i * 4, quad.p[i]); d.setInt16(25 + i * 2, Math.max(-32767, Math.min(32767, quad.v[i] * 200))); }
  for (let i = 0; i < 4; i++) d.setInt16(17 + i * 2, quad.q[i] * 32767);
  d.setUint8(31, throttle * 255);
  return buf;
}
export function decode(d, o) {
  return {
    flags: d.getUint8(o), t: d.getFloat32(o + 1),
    p: [0, 1, 2].map((i) => d.getFloat32(o + 5 + i * 4)), q: [0, 1, 2, 3].map((i) => d.getInt16(o + 17 + i * 2) / 32767),
    v: [0, 1, 2].map((i) => d.getInt16(o + 25 + i * 2) / 200), thr: d.getUint8(o + 31) / 255,
  };
}

/** Jitter buffer for one remote pilot. */
export class Track {
  constructor() { this.buf = []; this.offset = null; this.out = { p: [0, 0, 0], q: [0, 0, 0, 1], thr: 0, flags: 0 }; }

  push(s, now) {
    const last = this.buf[this.buf.length - 1];
    if (last && s.t <= last.t) { if (last.t - s.t < 5) return; this.buf.length = 0; this.offset = null; }
    if (![...s.p, ...s.q, ...s.v, s.t].every(Number.isFinite)) return;
    const o = now - s.t;
    // Follow the fastest arrival; relax slowly so clock drift is absorbed
    this.offset = this.offset === null || o < this.offset ? o : this.offset + (o - this.offset) * 0.01;
    this.buf.push(s);
    if (this.buf.length > 40) this.buf.shift();
  }

  sample(now) {
    const b = this.buf, o = this.out;
    if (!b.length) return null;
    const t = now - this.offset - DELAY;
    while (b.length > 2 && b[1].t <= t) b.shift();
    const A = b[0], B = b[1];
    o.flags = A.flags; o.thr = A.thr;
    if (!B || t >= B.t || t <= A.t) {
      const S = B && t >= B.t ? B : A, e = Math.max(0, Math.min(0.2, t - S.t));
      for (let i = 0; i < 3; i++) o.p[i] = S.p[i] + S.v[i] * e;
      for (let i = 0; i < 4; i++) o.q[i] = S.q[i];
      return o;
    }
    const h = B.t - A.t, u = (t - A.t) / h, u2 = u * u, u3 = u2 * u;
    const jump = Math.hypot(B.p[0] - A.p[0], B.p[1] - A.p[1], B.p[2] - A.p[2]) > 12 + h * 80;   // respawn
    for (let i = 0; i < 3; i++) o.p[i] = jump ? B.p[i] : (2 * u3 - 3 * u2 + 1) * A.p[i] + (u3 - 2 * u2 + u) * h * A.v[i] + (3 * u2 - 2 * u3) * B.p[i] + (u3 - u2) * h * B.v[i];
    const sg = A.q[0] * B.q[0] + A.q[1] * B.q[1] + A.q[2] * B.q[2] + A.q[3] * B.q[3] < 0 ? -1 : 1;
    let l = 0;
    for (let i = 0; i < 4; i++) { o.q[i] = A.q[i] + (B.q[i] * sg - A.q[i]) * u; l += o.q[i] ** 2; }
    l = 1 / Math.sqrt(l || 1);
    for (let i = 0; i < 4; i++) o.q[i] *= l;
    return o;
  }
}

export class Net extends EventTarget {
  constructor() {
    super();
    this.ws = null; this.id = null; this.room = null; this.tracks = new Map(); this.ping = null;
    this.tx = new ArrayBuffer(32); this.acc = 0; this.pingAt = 0;
  }
  get online() { return !!this.room; }
  get isHost() { return this.room && this.room.host === this.id; }
  emit(type, detail) { this.dispatchEvent(new CustomEvent(type, { detail })); }

  connect(url, first) {
    this.close();
    const ws = (this.ws = new WebSocket(url));
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => ws.close(), 75000);
    ws.onopen = () => { clearTimeout(timer); ws.send(JSON.stringify(first)); };
    ws.onclose = () => {
      clearTimeout(timer);
      if (this.ws !== ws) return;
      const was = this.room; this.ws = null; this.room = null; this.tracks.clear();
      this.emit('closed', { was });
    };
    ws.onmessage = ({ data }) => {
      if (this.ws !== ws) return;
      const now = performance.now() / 1000;
      if (typeof data !== 'string') {
        if (data.byteLength !== 33) return;
        const d = new DataView(data), id = d.getUint8(0);
        let tr = this.tracks.get(id);
        if (!tr) this.tracks.set(id, (tr = new Track()));
        tr.push(decode(d, 1), now);
        return;
      }
      const m = JSON.parse(data);
      if (m.type === 'joined') this.id = m.id;
      if (m.type === 'pong') { this.ping = Math.round(performance.now() - m.t); return; }
      if (m.type === 'room') {
        this.room = m;
        for (const id of this.tracks.keys()) if (!m.pilots.some((p) => p.id === id)) this.tracks.delete(id);
      }
      this.emit(m.type, m);
    };
  }
  send(m) { if (this.ws?.readyState === 1) this.ws.send(JSON.stringify(m)); }
  close() { const ws = this.ws; this.ws = null; this.room = null; this.id = null; this.tracks.clear(); ws?.close(); }

  update(dt, quad, throttle, flags) {
    if (!this.room || this.ws?.readyState !== 1) return;
    const now = performance.now();
    if (now - this.pingAt > 2000) { this.pingAt = now; this.send({ type: 'ping', t: now }); }
    this.acc += dt;
    if (this.acc < 1 / 30) return;
    this.acc = Math.min(this.acc - 1 / 30, 1 / 30);
    if (this.room.pilots.length > 1 && this.ws.bufferedAmount < 4096) this.ws.send(encode(this.tx, now / 1000, quad, throttle, flags));
  }
}
