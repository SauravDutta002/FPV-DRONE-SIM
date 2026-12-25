import { settings } from '../settings.js';
import { TOUCH } from '../input/touch.js';

/**
 * Tells the room server that someone is here: name, place, kind of device, and whether they are flying. No address or
 * location is stored. The visitor number is random and made in this browser. Failures are ignored: the game never waits.
 */
const uuid = () => crypto.randomUUID?.() || '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) => (c ^ (crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16));
const visitor = () => { try { let v = localStorage.getItem('kestrel.visitor'); if (!v) localStorage.setItem('kestrel.visitor', (v = uuid())); return v; } catch { return uuid(); } };

export function startPresence(app, server) {
  const sid = uuid(), vid = visitor(), url = server + '/beat', device = !TOUCH ? 'Computer' : Math.min(screen.width, screen.height) < 600 ? 'Phone' : 'Tablet'; let last = '', at = 0;
  const body = (bye = false) => JSON.stringify({ sid, vid, bye, device, name: settings.name, place: app.loc.id, flying: app.state === 'fly' && !document.hidden, radio: !!app.input.pad });
  const send = () => { last = body(); at = Date.now(); fetch(url, { method: 'POST', body: last, keepalive: true }).catch(() => {}); };      // sent as plain text, so no permission round trip
  setInterval(() => { if (!document.hidden && (Date.now() - at > 25000 || (Date.now() - at > 4000 && body() !== last))) send(); }, 2000);
  document.addEventListener('visibilitychange', () => { if (document.hidden) navigator.sendBeacon?.(url, body()); else send(); });
  addEventListener('pagehide', () => navigator.sendBeacon?.(url, body(true))); addEventListener('pageshow', (e) => { if (e.persisted) send(); });
  send();
}
