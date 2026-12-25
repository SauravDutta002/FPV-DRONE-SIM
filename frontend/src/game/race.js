/* Lap timing. Pure logic: feed it positions, it reports gate events. */
export class Race {
  constructor(gates, laps) { this.gates = gates; this.laps = laps; this.reset(); }

  reset() {
    this.next = 0; this.lap = 0; this.t = 0; this.running = false; this.done = false;
    this.lapStart = 0; this.times = []; this.splits = []; this.last = null; this.prev = null; this.missed = false;
  }

  /** @returns null | {type:'start'|'gate'|'lap'|'finish', ...} */
  update(dt, p) {
    if (!this.gates.length) return null;
    if (this.running) this.t += dt;
    const a = this.prev;
    this.prev = [p[0], p[1], p[2]];
    if (!a || this.done) return null;
    const g = this.gates[this.next];
    const da = (a[0] - g.x) * g.fx + (a[2] - g.z) * g.fz, db = (p[0] - g.x) * g.fx + (p[2] - g.z) * g.fz;
    if (!(da < 0 && db >= 0) || db - da > 5) return null;
    const k = da / (da - db);
    const x = a[0] + (p[0] - a[0]) * k - g.x, y = a[1] + (p[1] - a[1]) * k - g.y, z = a[2] + (p[2] - a[2]) * k - g.z;
    const side = x * -g.fz + z * g.fx, s = g.size + 0.12;
    const inside = g.kind === 'ring' ? Math.hypot(side, y) < s : Math.abs(side) < s && Math.abs(y) < s;
    if (!inside) { this.missed = Math.hypot(side, y) < 12; return null; }
    this.missed = false;
    const at = this.t - dt * (1 - k), first = this.next === 0;
    this.next = (this.next + 1) % this.gates.length;
    if (!first) { this.splits.push(at - this.lapStart); return { type: 'gate', index: g.i, split: at - this.lapStart }; }
    if (!this.running) { this.running = true; this.t = dt * (1 - k); this.lapStart = 0; this.lap = 1; return { type: 'start' }; }
    const time = at - this.lapStart;
    this.times.push(time); this.last = time; this.lapStart = at; this.splits = [];
    if (this.times.length >= this.laps) { this.done = true; this.running = false; return { type: 'finish', time, total: at, lap: this.lap }; }
    this.lap++;
    return { type: 'lap', time, lap: this.lap - 1 };
  }

  get lapTime() { return this.running ? this.t - this.lapStart : 0; }
  get best() { return this.times.length ? Math.min(...this.times) : null; }
}

export const fmt = (t) => {
  if (t == null) return '--:--.---';
  const m = Math.floor(t / 60);
  return `${m}:${(t - m * 60).toFixed(3).padStart(6, '0')}`;
};
