import * as THREE from 'three';
import { fmt } from '../game/race.js';
import { PILOT_COLORS } from '../net/net.js';
import { settings } from '../settings.js';
import { SPEC } from '../physics/quad.js';
import { TOUCH } from '../input/touch.js';

/** Drives the markup in Osd.jsx every frame, outside React. Text nodes are only written when their value changes. */
export class OSD {
  constructor({ root: el, sticks }, app) {
    this.el = el; this.sticks = sticks; this.app = app; this.v = new THREE.Vector3(); this.tags = new Map(); this.cache = new Map();
    this.t = {}; el.querySelectorAll('[data-t]').forEach((n) => (this.t[n.dataset.t] = n));
    this.hz = el.querySelector('.hz'); this.hzl = el.querySelector('.hzl'); this.bar = el.querySelector('.bar i'); this.st = el.querySelector('.br'); this.ptr = el.querySelector('.ptr'); this.tagBox = el.querySelector('.tags'); this.raceEl = el.querySelector('.race'); this.bigT = 0; this.slowT = 0; this.placeEl = el.querySelector('.place');
  }
  show(on) { this.el.hidden = !on; }
  toggle() { this.el.classList.toggle('off'); }
  set(k, v) { if (this.cache.get(k) !== v) { this.cache.set(k, v); this.t[k].textContent = v; } }
  flash(s, t = 1.1, cls = '') { this.set('big', s); this.t.big.className = cls; this.bigT = t; }
  split(e) { const G = this.app.ghost, p = this.app.race; if (!G?.length) return; this.note = null; const g = p.gates[e.index]; let b = null; for (const r of G) { const d = Math.hypot(r[1] - g.x, r[3] - g.z); if (d < 6 && (!b || d < b.d)) b = { d, t: r[0] }; } if (b) { const x = e.split - b.t; this.flash(`${x < 0 ? '−' : '+'}${Math.abs(x).toFixed(2)}`, 1, x < 0 ? 'good' : 'bad'); } }
  lap(e, old) { this.flash(e.type === 'finish' ? 'Finish  ' + fmt(e.total) : fmt(e.time), e.type === 'finish' ? 6 : 2.4, !old || e.time < old ? 'good' : ''); }
  /** Name the landmark below, once, when it comes close. */
  place(town, p) {
    let best = null, d = 1; for (const m of town?.places || []) { const k = Math.hypot(m.x - p[0], m.z - p[2], Math.max(0, p[1] - m.y - 60)) / (m.r + 25); if (k < d) { d = k; best = m; } }
    if (best !== this.here) { this.here = best; clearTimeout(this.placeT); if (best) { this.placeEl.textContent = best.name; this.placeEl.classList.add('on'); this.placeT = setTimeout(() => this.placeEl.classList.remove('on'), 4200); } else this.placeEl.classList.remove('on'); }
  }
  dropTag(id) { this.tags.get(id)?.remove(); this.tags.delete(id); }

  update(dt) {
    const a = this.app, q = a.quad, c = a.camera, W = innerWidth, H = innerHeight, fpv = settings.camera === 'fpv';
    this.hz.hidden = !fpv; this.el.classList.toggle('cine', !fpv);
    if (fpv) { const p = Math.asin(Math.max(-1, Math.min(1, -q.r[5]))), roll = Math.atan2(-q.r[3], q.r[4]); this.hzl.style.transform = `rotate(${-roll}rad) translateY(${Math.max(-0.7, Math.min(0.7, p)) * H * 0.42}px)`; }
    this.sticks.set(a.input.sticks); this.st.hidden = !settings.sticks || (TOUCH && !a.input.pad);
    if (this.bigT > 0 && (this.bigT -= dt) <= 0) this.set('big', '');
    if (a.lock > 0 && a.lock <= 3) { this.set('big', String(Math.ceil(a.lock))); this.t.big.className = ''; this.bigT = 0.3; } else if (a.goT > 0) { a.goT = 0; this.flash('Go', 0.9, 'good'); }

    const race = a.race.gates.length > 0; this.raceEl.hidden = !race;
    if (race) this.set('lap', fmt(a.race.running ? a.race.lapTime : a.race.done ? a.race.last : 0));
    if ((this.slowT += dt) > 0.1) {
      this.el.classList.toggle('calm', settings.calm); this.place(a.town, q.p);
      this.slowT = 0; const cell = q.vbat / SPEC.cells, sp = Math.hypot(...q.v) * 3.6, alt = q.p[1] - a.terrain.surface(q.p[0], q.p[2]);
      this.set('speed', sp.toFixed(0)); this.set('alt', alt.toFixed(alt < 10 ? 1 : 0)); this.set('vs', `${q.v[1] < -0.05 ? '−' : '+'}${Math.abs(q.v[1]).toFixed(1)} m/s`);
      this.set('cell', cell.toFixed(2) + ' V'); this.set('pack', `${q.vbat.toFixed(1)} V   ${q.amps.toFixed(0)} A   ${(q.used * 1000).toFixed(0)} mAh`); this.bar.style.transform = `scaleX(${Math.max(0, q.soc)})`; this.t.cell.parentElement.classList.toggle('bad', cell < 3.4);
      this.set('mode', (a.armed ? '' : 'Disarmed  ') + { acro: 'Acro', horizon: 'Horizon', angle: 'Angle' }[a.mode] + (a.assist ? ' + altitude hold' : '')); this.set('time', fmt(a.flown).slice(0, -4)); this.set('fps', `${Math.round(a.fps)} fps`);
      this.set('link', a.net.online ? `Room ${a.net.room.code}  ${a.net.ping ?? '--'} ms` : '');
      if (race) { this.set('lapn', a.race.running ? `Lap ${a.race.lap} of ${a.race.laps}   gate ${a.race.next || a.race.gates.length}/${a.race.gates.length}` : a.race.done ? 'Finished' : 'Clock starts at the first gate'); this.set('last', a.race.last ? 'Last ' + fmt(a.race.last) : ''); this.set('best', settings.bests[a.loc.id] ? 'Best ' + fmt(settings.bests[a.loc.id]) : ''); }
      const radio = a.radio, tap = TOUCH && !a.input.pad; let w = '';
      if (a.crashed) w = settings.respawn ? 'Crashed. Back to the pad in a moment' : radio && a.input.cfg?.reset ? 'Crashed. Use your reset switch' : tap ? 'Crashed. Tap the reset arrow' : 'Crashed. Press R to reset';
      else if (q.soc <= 0) w = tap ? 'Battery empty. Tap the reset arrow' : 'Battery empty. Press R for a fresh pack'; else if (a.edge > 0) w = 'Turn back, you are leaving the map';
      else if (a.lock > 0) w = 'Race starting';
      else if (!a.armed) w = radio && a.input.cfg?.arm ? (a.spring ? 'Press your arm button' : a.input.sticks.throttle > 0.06 ? 'Lower the throttle, then arm' : 'Flip your arm switch') : a.manual ? 'Press Space to arm' : a.spring ? '' : 'Lower the throttle to arm';
      else if (a.following !== null) w = cell < 3.4 ? 'Land soon, battery low' : ''; else if (a.assist && !a.fc.airborne) w = radio ? 'Throttle up to take off' : tap ? 'Push the left stick up to take off' : 'Hold W to take off'; else if (cell < 3.4) w = 'Land soon, battery low'; else if (a.race.missed && a.race.running) w = 'Missed gate';
      this.set('warn', w);
    }

    // Next-gate pointer: only when the gate is out of view
    let shown = false;
    if (race && !a.race.done && !a.crashed) {
      const g = a.race.gates[a.race.next]; this.v.set(g.x, g.y, g.z); const d = this.v.distanceTo(c.position); this.v.applyMatrix4(c.matrixWorldInverse); const back = this.v.z > 0, vx = this.v.x, vy = this.v.y; this.v.applyMatrix4(c.projectionMatrix);
      if (back || Math.abs(this.v.x) > 0.88 || Math.abs(this.v.y) > 0.85) { shown = true; const ang = Math.atan2(vx, vy), R = Math.min(W, H) * 0.3; this.ptr.style.transform = `translate(${W / 2 + Math.sin(ang) * R}px,${H / 2 - Math.cos(ang) * R}px)`; this.ptr.firstElementChild.style.transform = `rotate(${ang}rad)`; const s = d.toFixed(0) + ' m'; if (this.ptr.lastElementChild.textContent !== s) this.ptr.lastElementChild.textContent = s; }
    }
    if (this.ptr.hidden === shown) this.ptr.hidden = !shown;

    for (const [id, m] of a.remotes) {
      let t = this.tags.get(id); if (!t) { t = document.createElement('div'); t.style.setProperty('--c', PILOT_COLORS[id]); t.innerHTML = '<b></b><span></span>'; this.tagBox.append(t); this.tags.set(id, t); }
      this.v.copy(m.group.position); this.v.y += 0.25 * m.group.scale.x; this.v.project(c); const on = this.v.z < 1 && Math.abs(this.v.x) < 1 && Math.abs(this.v.y) < 1; t.hidden = !on;
      if (on) { t.style.transform = `translate(${(this.v.x + 1) / 2 * W}px,${(1 - this.v.y) / 2 * H}px) translate(-50%,-100%)`; const n = a.net.room?.pilots.find((p) => p.id === id)?.name || ''; if (t.firstChild.textContent !== n) t.firstChild.textContent = n; const s = m.crashed ? 'crashed' : m.dist.toFixed(0) + ' m' + (m.behind >= 0 && m.behind === a.net.id ? ', following you' : ''); if (t.lastChild.textContent !== s) t.lastChild.textContent = s; }
    }
  }
}
