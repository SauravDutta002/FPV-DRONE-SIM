/* Remembers what the pilot was doing across a forced reload, in this tab only. */
const KEY = 'kestrel.resume', LOST = 'kestrel.lost';
const get = (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } };
const set = (k, v) => { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };

export const saveResume = (state) => set(KEY, { ...state, at: Date.now() });
/** Read once. Anything older than two minutes is stale. */
export function takeResume() { const s = get(KEY); set(KEY, null); return s && Date.now() - s.at < 120000 ? s : null; }
/** How many times this tab has lost the graphics chip. Each loss steps the automatic quality down. */
export const losses = () => get(LOST) || 0;
export const countLoss = () => set(LOST, losses() + 1);
