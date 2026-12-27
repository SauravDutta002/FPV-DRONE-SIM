import { DEFAULTS, onSave, save, settings } from '../settings.js';

/*
 * Sign in with Google. Optional: the game is the same without it. Signed in, a pilot's name, controls, tuning and best
 * laps follow them to any device. What belongs to the device (graphics level, chosen place) stays on it.
 */
const CLIENT = import.meta.env?.VITE_GOOGLE_CLIENT_ID || '922142400989-1uak9q6ls7me3euehdp9cna3cjapotpc.apps.googleusercontent.com';
const KEY = 'kestrel.account', LOCAL = new Set(['location', 'time', 'quality', 'scaleAuto', 'bests', 'name']);
const store = (v) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* lasts for this visit */ } };

/** Copies what the defaults know from b into a, and only where the kind of value matches. */
export function take(a, b, shape) {
  if (!b || typeof b !== 'object') return;
  for (const k in shape) { const d = shape[k], v = b[k]; if (v === undefined || v === null || typeof v !== typeof d || Array.isArray(v) !== Array.isArray(d)) continue; if (typeof d === 'object') take(a[k], v, d); else if (typeof d !== 'number' || Number.isFinite(v)) a[k] = v; }
}
/** Best laps from two devices: the quicker one counts. */
export function quickest(a, b) { const o = { ...a }; for (const [k, v] of Object.entries(b || {})) if (/^\w{1,20}$/.test(k) && k !== '__proto__' && Number.isFinite(v) && v > 0 && !(o[k] <= v)) o[k] = v; return o; }

const shape = Object.fromEntries(Object.entries(DEFAULTS).filter(([k]) => !LOCAL.has(k)));
const pack = () => { const o = { bests: settings.bests }; for (const k in shape) o[k] = settings[k]; return o; };
const mark = () => JSON.stringify([settings.name, pack()]);

class Account {
  me = null; busy = false; err = '';
  start(ui) {
    this.ui = ui; try { const m = JSON.parse(localStorage.getItem(KEY)); if (typeof m?.token === 'string') this.me = m; } catch { /* signed out */ }
    onSave(() => { if (!this.me || mark() === this.sent) return; if (!this.me.dirty) { this.me.dirty = true; store(this.me); } clearTimeout(this.timer); this.timer = setTimeout(() => this.push(), 4000); });
    if (this.me) this.pull(); else this.sent = null;
  }
  async post(path, body) { const r = await fetch(`${this.ui.server}/account/${path}`, { method: 'POST', body: JSON.stringify(body) }); if (!r.ok) throw Object.assign(new Error('refused'), { status: r.status }); return r.json(); }      // sent as plain text, so no permission round trip
  /** Bring this device and the account together. The account wins, unless this device has changes that never got sent. */
  merge(r) {
    const mine = this.me.dirty, bests = quickest(settings.bests, r.saved?.bests); settings.bests = bests; if (r.saved && !mine) { take(settings, r.saved, shape); if (r.name) settings.name = r.name; }
    else if (!r.saved && settings.name === DEFAULTS.name && r.name) settings.name = r.name;
    this.sent = r.saved && !mine && JSON.stringify(quickest({}, r.saved.bests)) === JSON.stringify(bests) ? mark() : null; const a = this.ui.app; if (a) { a.applyTune(); a.audio.setVolume(settings.volume); } save(); this.ui.touch();
  }
  async pull() { try { this.merge(await this.post('load', { token: this.me.token })); } catch (e) { if (e.status === 401) { this.clear(); this.ui.touch(); } } }
  async push() { const m = this.me, now = mark(); if (!m) return; try { await this.post('save', { token: m.token, name: settings.name, saved: pack() }); this.sent = now; if (mark() === now) { m.dirty = false; if (this.me === m) store(m); } } catch (e) { if (e.status === 401 && this.me === m) { this.clear(); this.ui.toast('Signed out. Sign in again to keep saving'); } } }
  clear() { clearTimeout(this.timer); this.me = null; store(null); }

  /** Google's own button, fetched only when someone opens the sign-in page. */
  async button(el, then = null) {
    this.err = ''; this.then = then;
    try {
      await (this.lib ||= new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = () => { this.lib = null; s.remove(); no(new Error('blocked')); }; document.head.append(s); }));
      const g = window.google.accounts.id; if (!this.set) { this.set = true; g.initialize({ client_id: CLIENT, callback: (r) => this.finish(r.credential), auto_select: false }); }
      if (el.isConnected) { el.replaceChildren(); g.renderButton(el, { type: 'standard', theme: 'outline', size: 'large', shape: 'rectangular', text: 'continue_with', logo_alignment: 'left', width: Math.min(382, el.clientWidth || 320) }); }
    } catch { this.err = 'Google’s sign-in could not load. Check your connection, or whether a blocker is stopping it.'; this.ui.touch(); }
  }
  async finish(credential) {
    this.busy = true; this.err = ''; this.ui.touch();
    try { const r = await this.post('google', { credential }); this.me = { token: r.token, dirty: false, ...(r.admin === true && { admin: true }) }; store(this.me); this.merge(r); if (r.admin) await this.admin('login', { credential });
      this.ui.toast(`Signed in as ${settings.name}`); }
    catch (e) { this.err = e.status === 401 ? 'Google’s answer could not be checked. Try again.' : 'The server did not answer. Wait a moment and try again.'; }
    this.busy = false; this.ui.touch(); if (!this.err) this.then?.();
  }
  /** The admin account's second step, on the game's own address so its cookie stays there. The admin screen asks again if this fails. */
  admin(what, body = {}) { return fetch('/api/admin/' + what, { method: 'POST', credentials: 'same-origin', body: JSON.stringify(body) }).catch(() => {}); }
  async leave(forget = false) {
    const t = this.me?.token; if (!t) return; this.busy = true; this.err = ''; this.ui.touch();
    try { if (this.me.dirty && !forget) await this.push(); await this.post(forget ? 'forget' : 'out', { token: t }); } catch (e) { if (forget && e.status !== 401) { this.busy = false; this.err = 'The server did not answer, so nothing was deleted. Try again.'; this.ui.touch(); return; } }
    if (this.me?.admin) await this.admin('logout'); this.clear(); window.google?.accounts.id.disableAutoSelect(); this.busy = false; this.ui.toast(forget ? 'Your account was deleted' : 'Signed out'); this.ui.touch();
  }
}
export const account = new Account();
