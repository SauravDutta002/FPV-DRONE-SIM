import { clamp } from '../core/math.js';
import { TOUCH } from './touch.js';

export const FUNCS = ['throttle', 'yaw', 'pitch', 'roll'];
const KEY = 'kestrel.radio.';

/** EdgeTX / OpenTX / Betaflight-style AETR joystick: roll, pitch, throttle, yaw. */
const radioDefault = () => ({
  calibrated: false, deadband: 0.01, springThrottle: false,
  axes: { roll: ax(0), pitch: ax(1), throttle: ax(2), yaw: ax(3) }, arm: null, mode: null, reset: null,
});
/** Xbox / PlayStation layout, stick mode 2. Browser Y axes are positive down. */
const padDefault = () => ({
  calibrated: true, deadband: 0.06, springThrottle: true,
  axes: { yaw: ax(0), throttle: ax(1, true), roll: ax(2), pitch: ax(3, true) },
  arm: { kind: 'button', index: 0, toggle: true }, mode: { kind: 'button', index: 3, toggle: true }, reset: { kind: 'button', index: 1 },
});
function ax(index, invert = false) { return { index, invert, min: -1, center: 0, max: 1 }; }

const store = { get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } } };

export function readAxis(raw, m, deadband = 0) {
  let v = raw >= m.center ? (raw - m.center) / Math.max(0.05, m.max - m.center) : (raw - m.center) / Math.max(0.05, m.center - m.min);
  v = clamp(m.invert ? -v : v, -1, 1);
  const a = Math.abs(v);
  return a <= deadband ? 0 : Math.sign(v) * (a - deadband) / (1 - deadband);
}

/** Position of an assigned switch: 0..1, or null when unassigned. */
export function readSwitch(pad, s) {
  if (!s || !pad) return null;
  if (s.kind === 'button') { const p = pad.buttons[s.index]?.pressed ? 1 : 0; return s.invert ? 1 - p : p; }
  const v = pad.axes[s.index] ?? 0;
  return clamp((v - s.from) / ((s.to - s.from) || 1));
}

export class Input extends EventTarget {
  constructor() {
    super();
    this.keys = new Set(); this.pad = null; this.cfg = null; this.source = 'keyboard';
    this.kb = { throttle: 0.5, roll: 0, pitch: 0, yaw: 0 };
    this.touch = { throttle: 0, yaw: 0, pitch: 0, roll: 0 };   // -1..1, written by the on-screen sticks
    this.sticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
    this.prev = { arm: null, mode: null, reset: null };
    this.capture = false;
    addEventListener('keydown', (e) => {
      if (e.target.closest?.('input,select,textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
      if (this.capture && ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
      if (!e.repeat) { this.keys.add(e.code); this.dispatchEvent(new CustomEvent('key', { detail: e.code })); }
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.keys.clear());
    addEventListener('gamepadconnected', () => this.scan());
    addEventListener('gamepaddisconnected', () => this.scan());
  }

  list() { try { return [...(navigator.getGamepads?.() || [])].filter((p) => p && p.connected && p.axes.length >= 4); } catch { return []; } }

  /** Prefer a real transmitter over a console pad; keep the current device while it is present. */
  scan() {
    const pads = this.list();
    const cur = this.pad && pads.find((p) => p.index === this.pad.index && p.id === this.pad.id);
    const pick = cur || pads.find((p) => p.mapping !== 'standard') || pads[0] || null;
    const changed = (pick?.id || null) !== (this.pad?.id || null);
    this.pad = pick;
    if (changed) {
      this.cfg = pick ? store.get(KEY + pick.id) || (pick.mapping === 'standard' ? padDefault() : radioDefault()) : null;
      this.prev = { arm: null, mode: null, reset: null };
      this.source = pick ? 'radio' : 'keyboard';
      this.dispatchEvent(new CustomEvent('device', { detail: pick }));
    }
  }

  use(index) { const p = this.list().find((q) => q.index === index); if (p) { this.pad = { index: -1, id: '' }; this.pad = null; this.cfg = null; const l = this.list; this.list = () => [p]; this.scan(); this.list = l; } }
  save() { if (this.pad && this.cfg) store.set(KEY + this.pad.id, this.cfg); }
  resetConfig() { if (!this.pad) return; this.cfg = this.pad.mapping === 'standard' ? padDefault() : radioDefault(); this.save(); }

  get name() { return this.pad ? this.pad.id.replace(/\s*\((?:STANDARD GAMEPAD )?.*Vendor.*\)$/i, '').trim() || 'USB controller' : null; }

  /** Call once per frame, as late as possible before stepping physics. */
  poll(dt) {
    this.scan();
    const s = this.sticks;
    const K = (a, b) => (this.keys.has(a) ? 1 : 0) - (this.keys.has(b) ? 1 : 0);
    const kr = K('ArrowRight', 'ArrowLeft'), kp = K('ArrowUp', 'ArrowDown'), ky = K('KeyD', 'KeyA'), kt = K('KeyW', 'KeyS');
    if (this.pad && (kr || kp || ky || kt)) this.source = 'keyboard';
    if (this.pad && this.cfg) {
      const a = this.cfg.axes, db = this.cfg.deadband, x = this.pad.axes;
      const r = { roll: readAxis(x[a.roll.index] ?? 0, a.roll, db), pitch: readAxis(x[a.pitch.index] ?? 0, a.pitch, db), yaw: readAxis(x[a.yaw.index] ?? 0, a.yaw, db), throttle: (readAxis(x[a.throttle.index] ?? 0, a.throttle, this.cfg.springThrottle ? db : 0) + 1) / 2 };
      this.raw = r;
      if (this.source === 'keyboard' && !(kr || kp || ky || kt) && Math.max(Math.abs(r.roll), Math.abs(r.pitch), Math.abs(r.yaw)) > 0.25) this.source = 'radio';
      if (this.source === 'radio') { Object.assign(s, r); this.switches(); return s; }
    }
    if (TOUCH && !this.pad && !(kr || kp || ky || kt)) { const t = this.touch; s.roll = t.roll * 0.85; s.pitch = t.pitch * 0.85; s.yaw = t.yaw * 0.6; s.throttle = 0.5 + t.throttle * 0.48; return s; }
    // Keyboard: ramped so it flies smoothly instead of banging the stops
    const k = this.kb, go = (v, t, up, down) => v + clamp(t - v, -dt * (t === 0 ? down : up), dt * (t === 0 ? down : up));
    k.roll = go(k.roll, kr * 0.62, 2.6, 4.5); k.pitch = go(k.pitch, kp * 0.62, 2.6, 4.5); k.yaw = go(k.yaw, ky * 0.42, 2, 4);
    k.throttle = 0.5 + go((k.throttle - 0.5) * 2, kt * 0.85, 3, 5) / 2;
    return Object.assign(s, k);
  }

  switches() {
    for (const f of ['arm', 'mode', 'reset']) {
      const v = readSwitch(this.pad, this.cfg[f]);
      if (v === null) { this.prev[f] = null; continue; }
      const q = f === 'mode' ? Math.round(v * 2) : v > 0.5 ? 1 : 0, was = this.prev[f];
      this.prev[f] = q;
      if (was !== q) this.dispatchEvent(new CustomEvent('switch', { detail: { f, value: q, was, toggle: !!this.cfg[f].toggle } }));
    }
  }
}

/** Finds which axis moved furthest from a baseline. */
export function detectAxis(base, now, used = [], min = 0.45) {
  let best = -1, amt = min;
  for (let i = 0; i < now.length; i++) { const d = Math.abs(now[i] - base[i]); if (!used.includes(i) && d > amt) { amt = d; best = i; } }
  return best < 0 ? null : { index: best, sign: Math.sign(now[best] - base[best]) };
}
export function detectSwitch(base, pad, stickAxes) {
  for (let i = 0; i < pad.buttons.length; i++) if (pad.buttons[i].pressed !== base.buttons[i]) return { kind: 'button', index: i, invert: base.buttons[i] };
  for (let i = 0; i < pad.axes.length; i++) if (!stickAxes.includes(i) && Math.abs(pad.axes[i] - base.axes[i]) > 0.7) return { kind: 'axis', index: i, from: base.axes[i], to: pad.axes[i] };
  return null;
}
