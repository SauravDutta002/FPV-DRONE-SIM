import { useEffect, useRef, useSyncExternalStore } from 'react';
import { DEFAULTS, save, settings } from '../settings.js';
import { PILOT_COLORS } from '../net/net.js';
import { Wizard } from '../input/wizard.js';
import { TOUCH } from '../input/touch.js';

const REASONS = { 'no-room': 'No room with that code. Check it with whoever made the room.', full: 'That room already has four pilots.', short: 'Codes are five characters long.' };
const HOSTED = import.meta.env.VITE_SERVER_URL;
const cleanCode = (s) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);

/**
 * The bridge between React and the simulator. The simulator runs outside React at full frame rate
 * and calls touch() when something on screen should change; components read through useUI().
 */
class UI {
  app = null; name = null; err = ''; code = ''; wiz = null;
  message = ''; messageOn = false; load = { msg: 'Starting', k: 0, done: false, gone: false };
  version = 0; listeners = new Set(); frames = new Set();

  subscribe = (f) => { this.listeners.add(f); return () => this.listeners.delete(f); };
  snapshot = () => this.version;
  touch() { this.version++; for (const f of this.listeners) f(); }

  // ---------- called by the simulator ----------
  progress(msg, k = this.load.k) { this.load = { ...this.load, msg, k }; this.touch(); }
  loading(msg, place = null) { this.load = { msg, k: 0.05, done: false, gone: false, place }; this.touch(); }
  loaded() { this.load = { ...this.load, done: true }; this.touch(); setTimeout(() => { if (this.load.done) { this.load = { ...this.load, gone: true }; this.touch(); } }, 700); }
  tick(dt) { for (const f of this.frames) f(dt); this.wiz?.update(dt); }
  toast(s) { this.message = s; this.messageOn = true; clearTimeout(this.toastTimer); this.toastTimer = setTimeout(() => { this.messageOn = false; this.touch(); }, 2200); this.touch(); }
  device() { this.wiz = null; this.touch(); }

  // ---------- navigation ----------
  show(name) { this.wiz = null; this.name = name; if (!name) this.note = { ...this.note, open: false }; this.touch(); }
  back() {
    if (this.wiz) { this.closeWizard(); return; }
    if (this.name && !['home', 'pause', 'room'].includes(this.name)) this.show(this.app.state === 'pause' ? 'pause' : this.app.net.online ? 'room' : 'home');
  }

  // ---------- flight ----------
  restart() { this.app.reset(); this.app.resume(); }
  race() { this.app.net.send({ type: 'race' }); if (this.app.state === 'pause') this.app.resume(); }

  // ---------- feedback ----------
  note = { open: false, asked: false, kind: 'idea', text: '' };
  setNote(patch) { this.note = { ...this.note, ...patch }; this.touch(); }
  openNote(asked = false) { this.setNote({ open: true, asked }); }
  closeNote() { this.setNote({ open: false }); }
  /** After a real flight, once per browser: ask how it was. */
  landed(seconds) {
    if (seconds < 10 || this.note.seen) return; this.note.seen = true;
    try { if (localStorage.getItem('kestrel.asked')) return; localStorage.setItem('kestrel.asked', '1'); } catch { /* asks once per visit */ } this.openNote(true);
  }
  /** Returns what went wrong, or nothing. The text stays until it has arrived. */
  async sendNote() {
    const { kind, text } = this.note, device = !TOUCH ? 'Computer' : Math.min(screen.width, screen.height) < 600 ? 'Phone' : 'Tablet';
    try { const r = await fetch(this.server + '/feedback', { method: 'POST', body: JSON.stringify({ kind, text, name: settings.name, place: settings.location, device }), signal: AbortSignal.timeout(90000) }); if (r.status === 429) return 'That is a lot of messages. Try again later.'; if (!r.ok) throw new Error('refused'); }
    catch { return 'It did not go through. Wait a moment and send it again.'; }
    this.setNote({ open: false, text: '', kind: 'idea' }); this.toast('Thank you. Your message was sent');
  }

  // ---------- settings ----------
  set(key, value) {
    const a = this.app; settings[key] = value;
    if (key === 'volume') a.audio.setVolume(value);
    if (key === 'quality') a.applyQuality();
    if (key === 'camera') { a.cut = 2; a.chase = null; }
    if (key === 'scaleAuto' && !value) { a.pacer.reset(); a.resize(); }
    save(); this.touch();
  }
  setMode(m) { this.app.mode = m; this.touch(); }
  setLocation(id) { const { net } = this.app; if (net.online) { net.send({ type: 'settings', location: id }); return; } settings.location = id; this.app.setLocation(id); save(); this.touch(); }
  setTime(id) { const { net } = this.app; if (net.online) { net.send({ type: 'settings', time: id }); return; } this.app.setTime(id); save(); this.touch(); }
  setRateType(t) { settings.rates.type = t; save(); this.touch(); }
  setRate(axis, i, v) { settings.rates[settings.rates.type][axis][i] = v; save(); this.touch(); }
  setPid(axis, i, v) { settings.pids[axis][i] = v; save(); this.touch(); }
  resetTune() { settings.pids = structuredClone(DEFAULTS.pids); settings.rates = structuredClone(DEFAULTS.rates); this.app.applyTune(); save(); this.touch(); }

  // ---------- transmitter ----------
  setRadio(patch) { Object.assign(this.app.input.cfg, patch); this.app.input.save(); this.touch(); }
  resetRadio() { this.app.input.resetConfig(); this.touch(); }
  wizard(assign = null) {
    this.wiz = new Wizard(this.app.input, assign, {
      change: () => this.touch(), beep: () => this.app.audio.beep(1400, 0.07),
      done: (msg) => { this.closeWizard(); if (msg) this.toast(msg); },
    });
    this.touch();
  }
  closeWizard() { this.wiz = null; this.touch(); }

  // ---------- rooms ----------
  /** Room server: VITE_SERVER_URL when the site is hosted apart from it, otherwise the same host. */
  get server() { return (HOSTED || location.origin).trim().replace(/\/+$/, '').replace(/^ws/, 'http').replace(/\/ws$/, ''); }
  /** Free hosts sleep when idle. Knock as soon as the friends page opens so it is up by the time they press a button. */
  wake() { if (HOSTED) fetch(this.server + '/health', { cache: 'no-store' }).catch(() => {}); }
  setErr(s) { this.err = s; this.touch(); }
  setCode(s) { this.code = cleanCode(s); this.touch(); }
  connect(m) {
    this.rejoining = 0;
    const { net } = this.app; this.setErr('Connecting'); clearTimeout(this.slow);
    this.slow = setTimeout(() => { if (net.ws && !net.online) this.setErr('Waking the room server. This can take about a minute the first time.'); }, 3000);
    net.connect(this.server.replace(/^http/, 'ws') + '/ws', { ...m, name: settings.name });
  }
  create() { this.code = ''; this.connect({ type: 'create', location: settings.location, time: settings.time }); }
  join() { if (this.code.length !== 5) this.setErr(REASONS.short); else this.connect({ type: 'join', code: this.code }); }
  invite(code) { this.code = cleanCode(code); this.show('join'); }
  /** Returns true when this was an automatic rejoin, so the pilot is left where they are. */
  joined() { clearTimeout(this.slow); const again = !!this.rejoining; this.rejoining = 0; this.err = ''; this.code = ''; if (again) this.toast('Back in the room'); return again; }
  room() { this.lastRoom = this.app.net.room.code; if (this.app.state === 'menu' && ['join', 'home'].includes(this.name)) this.show('room'); else this.touch(); }
  netError(reason) { clearTimeout(this.slow); if (this.rejoining) { this.rejoining = 0; this.toast('That room has closed'); } this.app.net.close(); if (this.app.resuming) { this.app.resuming = false; this.toast('That room has closed'); this.app.fly(); return; } this.setErr(REASONS[reason] || 'The server refused that.'); }
  netClosed(was) {
    clearTimeout(this.slow);
    // The line dropped: try the same room again a few times before giving up
    if (was || this.rejoining) {
      if (was) { this.lostRoom = was; this.rejoining = 0; }
      if (this.rejoining < 6) { this.rejoining++; if (this.rejoining === 1) this.toast('Connection lost. Rejoining'); setTimeout(() => { if (this.rejoining && !this.app.net.ws) this.app.net.connect(this.server.replace(/^http/, 'ws') + '/ws', { type: 'join', code: this.lostRoom.code, name: settings.name }); }, this.rejoining === 1 ? 600 : 3000); this.touch(); return; }
      this.rejoining = 0; was = this.lostRoom;
    }
    this.err = was ? 'The connection to the room dropped. Join again with the same code.' : HOSTED ? 'Could not reach the room server. Wait a moment and try again.' : 'Could not reach the room server. Start it with "npm start" in the backend folder.';
    if (was) { this.code = was.code; this.toast('Lost connection to the room'); }
    if (this.app.state === 'menu') this.show('join');
  }
  leave() { const a = this.app; this.rejoining = 0; this.lastRoom = null; a.net.close(); for (const id of [...a.remotes.keys()]) a.dropRemote(id); a.drone.setColor(PILOT_COLORS[0]); a.respawn(true); this.show('home'); }
  async copyInvite() { const u = `${location.origin}${location.pathname}?room=${this.app.net.room.code}`; if (TOUCH && navigator.share) { try { await navigator.share({ title: 'Fly with me in Kestrel FPV', url: u }); return; } catch (e) { if (e.name === 'AbortError') return; } } try { await navigator.clipboard.writeText(u); this.toast('Invite link copied'); } catch { this.toast(u); } }
}

export const ui = new UI();

export function useUI() { useSyncExternalStore(ui.subscribe, ui.snapshot); return ui; }

/** Run on every simulator frame without re-rendering. For live readouts that write to the DOM directly. */
export function useFrame(fn) {
  const f = useRef(fn);
  useEffect(() => { f.current = fn; });
  useEffect(() => { const g = (dt) => f.current(dt); ui.frames.add(g); return () => ui.frames.delete(g); }, []);
}

import.meta.hot?.accept(() => location.reload());
