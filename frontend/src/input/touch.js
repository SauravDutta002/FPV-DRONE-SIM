/** Phones and tablets: finger control. Add ?touch to the address to try it with a mouse. */
const web = typeof window !== 'undefined' && typeof matchMedia === 'function';
export const TOUCH = web && ((navigator.maxTouchPoints > 0 && matchMedia('(pointer: coarse)').matches) || new URLSearchParams(location.search).has('touch'));

/** Finger offset in pixels to stick position -1..1: a small dead spot, soft near the centre, full at the rim. */
export function stick(dx, dy, radius) {
  const l = Math.hypot(dx, dy), k = l > radius ? radius / l : 1, f = (v) => { const a = Math.max(0, Math.abs(v * k / radius) - 0.06) / 0.94; return Math.sign(v) * (0.45 * a + 0.55 * a ** 3) || 0; };
  return [f(dx), f(-dy)];
}

/** Fill the screen and turn it sideways. Browsers only allow this straight after a tap; iPhones refuse the turn. */
export async function fullscreen() {
  if (!TOUCH) return;
  try { if (!document.fullscreenElement && !document.webkitFullscreenElement) { const e = document.documentElement; await (e.requestFullscreen ? e.requestFullscreen({ navigationUI: 'hide' }) : e.webkitRequestFullscreen?.()); } } catch { /* not offered here */ }
  try { await screen.orientation?.lock?.('landscape'); } catch { /* the turn-your-phone hint covers this */ }
}

let lock = null;
/** Keep the display on while flying: sticks are held still for long stretches. */
export async function stayAwake(on) {
  if (!TOUCH) return;
  try { if (on) lock = await navigator.wakeLock?.request('screen'); else { await lock?.release(); lock = null; } } catch { /* not offered here */ }
}
