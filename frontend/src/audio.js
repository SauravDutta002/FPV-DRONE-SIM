/* Motor, wind and event sound, synthesised so there is nothing to download. */
export class Audio {
  constructor() { this.ctx = null; this.vol = 0.6; this.sources = new Map(); }
  start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    const c = (this.ctx = new C()); this.out = c.createGain(); this.out.gain.value = this.vol;
    const lim = c.createDynamicsCompressor(); this.out.connect(lim).connect(c.destination);
    const b = (this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate)), d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const n = c.createBufferSource(); n.buffer = b; n.loop = true; this.wf = c.createBiquadFilter(); this.wf.type = 'bandpass'; this.wf.Q.value = 0.5; this.wg = c.createGain(); this.wg.gain.value = 0;
    n.connect(this.wf).connect(this.wg).connect(this.out); n.start(); this.self = this.quad();
  }
  setVolume(v) { this.vol = v; if (this.ctx) this.out.gain.setTargetAtTime(v, this.ctx.currentTime, 0.03); }
  quad() {
    const c = this.ctx, g = c.createGain(), f = c.createBiquadFilter(); g.gain.value = 0; f.type = 'lowpass'; f.frequency.value = 2000;
    const os = [0, 1, 2, 3].map((i) => { const o = c.createOscillator(), o2 = c.createOscillator(), a = c.createGain(); o.type = 'sawtooth'; o2.type = 'triangle'; a.gain.value = 0.16; o.detune.value = i * 5; o.connect(a); o2.connect(a); a.connect(f); o.start(); o2.start(); return [o, o2]; });
    const n = c.createBufferSource(), nf = c.createBiquadFilter(), ng = c.createGain(); n.buffer = this.noise; n.loop = true; nf.type = 'bandpass'; nf.Q.value = 0.8; ng.gain.value = 0.25; n.connect(nf).connect(ng).connect(g); n.start(); f.connect(g).connect(this.out);
    return { set: (m, gain, load) => {
      const t = c.currentTime; let avg = 0;
      os.forEach(([a, b], i) => { const hz = Math.max(20, m[i] / 6.2832); avg += hz / 4; a.frequency.setTargetAtTime(hz * 3, t, 0.012); b.frequency.setTargetAtTime(hz, t, 0.012); });
      f.frequency.setTargetAtTime(500 + avg * 9, t, 0.03); nf.frequency.setTargetAtTime(600 + avg * 7, t, 0.03); g.gain.setTargetAtTime(gain * Math.min(1, avg / 140) * (0.16 + 0.34 * load), t, 0.03);
    }, stop: () => { g.gain.setTargetAtTime(0, c.currentTime, 0.05); setTimeout(() => { os.flat().forEach((o) => o.stop()); n.stop(); g.disconnect(); }, 400); } };
  }
  update(quad, air, load, on) {
    if (!this.ctx) return; const t = this.ctx.currentTime;
    this.self.set(quad.m, on ? 1 : 0, load + quad.propwash * 0.4); this.wf.frequency.setTargetAtTime(300 + air * 28, t, 0.08); this.wg.gain.setTargetAtTime(on ? Math.min(0.32, (air / 45) ** 2 * 0.36) : 0, t, 0.08);
  }
  /** Other pilots, attenuated by distance with a little Doppler. */
  remote(id, dist, closing, thr, armed) {
    if (!this.ctx) return; let s = this.sources.get(id); if (!s) this.sources.set(id, (s = this.quad()));
    const w = (900 + 2200 * thr) * 340 / (340 - Math.max(-60, Math.min(60, closing))); s.set([w, w * 1.01, w * 0.99, w * 1.02], armed ? Math.min(0.8, 9 / (6 + dist)) : 0, thr);
  }
  drop(id) { this.sources.get(id)?.stop(); this.sources.delete(id); }
  beep(f = 1200, d = 0.08, g = 0.12, at = 0) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime + at, o = c.createOscillator(), a = c.createGain(); o.type = 'square'; o.frequency.value = f; a.gain.setValueAtTime(g * 0.5, t); a.gain.exponentialRampToValueAtTime(0.0005, t + d); o.connect(a).connect(this.out); o.start(t); o.stop(t + d + 0.02); }
  gate() { this.beep(1320, 0.07); this.beep(1980, 0.12, 0.12, 0.06); }
  lap() { [1046, 1318, 1568, 2093].forEach((f, i) => this.beep(f, 0.13, 0.13, i * 0.08)); }
  hit(v) { if (!this.ctx) return; const c = this.ctx, t = c.currentTime, n = c.createBufferSource(), f = c.createBiquadFilter(), a = c.createGain(); n.buffer = this.noise; f.type = 'lowpass'; f.frequency.setValueAtTime(3500, t); f.frequency.exponentialRampToValueAtTime(140, t + 0.3); a.gain.setValueAtTime(Math.min(0.9, v / 9), t); a.gain.exponentialRampToValueAtTime(0.001, t + 0.35); n.connect(f).connect(a).connect(this.out); n.start(t, Math.random()); n.stop(t + 0.4); }
}
