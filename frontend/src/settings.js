import { DEFAULT_PIDS, DEFAULT_RATES } from './physics/fc.js';
const KEY = 'kestrel.settings';
export const DEFAULTS = {
  name: 'Pilot', location: 'mussoorie', time: 'autumn', airframe: 'interceptor', camera: 'fpv', modeRadio: 'acro', modeKeys: 'angle',
  tilt: 28, fov: 84, quality: 'auto', scaleAuto: true, analog: 0, blur: 0.6, volume: 0.6, sticks: true, ghost: true,
  damage: true, respawn: true, infinite: false, calm: false, led: 'steady', headlight: true, wind: 1.5, rates: DEFAULT_RATES, pids: DEFAULT_PIDS, bests: {},
};
const merge = (d, s) => { const o = structuredClone(d); if (s && typeof s === 'object') for (const k in s) o[k] = d[k] && typeof d[k] === 'object' && !Array.isArray(d[k]) ? merge(d[k], s[k]) : s[k]; return o; };
let saved = null;
try { saved = JSON.parse(localStorage.getItem(KEY)); } catch { /* fresh start */ }
export const settings = merge(DEFAULTS, saved);
// The autumn light arrived after the first release: show it once to everyone still on the old default
if (saved && !saved.airframe && settings.time === 'golden') settings.time = 'autumn';
let after = null;
/** Called after every save, for the account to pick up changes. */
export function onSave(f) { after = f; }
export function save() { try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* storage blocked: settings last for this visit */ } after?.(); }
