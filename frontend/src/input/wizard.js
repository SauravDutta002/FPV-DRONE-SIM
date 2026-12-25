import { detectAxis, detectSwitch } from './input.js';

const ASK = [['throttle', 'Push the throttle up', 'Left stick on a mode 2 radio.'], ['yaw', 'Yaw right', 'Push the yaw stick right.'], ['pitch', 'Pitch forward', 'Push the pitch stick away from you.'], ['roll', 'Roll right', 'Push the roll stick right.']];
const SWITCH = { arm: 'Flip your arm switch on', mode: 'Flip your mode switch to its far position', reset: 'Press the reset button or switch' };

/** Stick calibration, or the assignment of one switch when `assign` names it. update() runs every frame. */
export class Wizard {
  constructor(input, assign, on) {
    this.input = input; this.assign = assign; this.on = on; this.step = 0; this.t = 0;
    if (assign) {
      const p = input.pad; this.base = { axes: [...p.axes], buttons: p.buttons.map((b) => b.pressed) };
      this.say(SWITCH[assign], assign === 'mode' ? 'Where it is now means Angle. The far end means Acro. A middle position gives Horizon.' : 'Move it from off to on, and leave it there.');
    } else this.say('Centre both sticks, throttle down', 'Let the right stick rest. Pull the throttle all the way down.', true);
  }
  say(title, text, button = false, ready = button) { this.title = title; this.text = text; this.button = button; this.ready = ready; }

  next() {
    const p = this.input.pad; if (!p || !this.ready) return;
    if (this.step === 0) { this.min = [...p.axes]; this.max = [...p.axes]; this.step = 1; this.say('Move both sticks to every corner', 'Draw slow full circles with each stick, a few times.', true, false); }
    else if (this.step === 1) { this.step = 2; this.say('Centre again, throttle down', 'Same position as the first step.', true); }
    else if (this.step === 2) { this.base = [...p.axes]; this.step = 3; this.i = 0; this.used = []; this.axes = {}; this.ask(); }
    this.on.change();
  }
  ask() { const [f, title, text] = ASK[this.i]; this.f = f; this.t = 0; this.released = false; this.say(title, `${text} Hold it there. ${this.i + 1} of 4.`); }

  update(dt) {
    const p = this.input.pad;
    if (!p) this.on.done(); else if (this.assign) this.watchSwitch(p, dt); else if (this.step === 1) this.watchRange(p); else if (this.step === 3) this.watchAxis(p, dt);
  }
  watchSwitch(p, dt) {
    const I = this.input, f = this.assign, s = detectSwitch(this.base, p, Object.values(I.cfg.axes).map((a) => a.index)); this.t = s ? this.t + dt : 0;
    if (!s || this.t <= (s.kind === 'axis' ? 0.35 : 0)) return;
    if (I.cfg.springThrottle && s.kind === 'button' && f !== 'reset') s.toggle = true;
    I.cfg[f] = s; I.prev[f] = null; I.save(); this.on.done('Switch saved');
  }
  watchRange(p) {
    p.axes.forEach((v, i) => { this.min[i] = Math.min(this.min[i], v); this.max[i] = Math.max(this.max[i], v); });
    if (!this.ready && this.min.filter((m, i) => this.max[i] - m > 0.9).length >= 4) { this.ready = true; this.on.change(); }
  }
  watchAxis(p, dt) {
    const { min, max, base } = this;
    if (!this.released) { if (p.axes.every((v, i) => max[i] - min[i] < 0.9 || Math.abs(v - base[i]) < 0.3)) this.released = true; return; }
    const d = detectAxis(base, p.axes, this.used, 0.4); this.t = d && d.index === this.candidate ? this.t + dt : 0; this.candidate = d?.index; if (!d || this.t < 0.3) return;
    const i = d.index; this.used.push(i); this.axes[this.f] = { index: i, invert: d.sign < 0, min: min[i], max: max[i], center: this.f === 'throttle' ? (min[i] + max[i]) / 2 : base[i] };
    this.on.beep();
    if (++this.i < 4) { this.ask(); this.on.change(); return; }
    this.input.cfg.axes = this.axes; this.input.cfg.calibrated = true; this.input.save(); this.on.done('Calibration saved for this transmitter');
  }
}
