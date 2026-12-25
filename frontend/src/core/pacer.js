/**
 * Trades resolution for frame rate. If two steps down bring nothing, the limit is elsewhere (browsers cap pages
 * at 30 fps on low battery, for one), so it goes back to full sharpness and accepts the rate it gets.
 */
export class Pacer {
  constructor() { this.reset(); this.fps = 60; this.warm = 0; }
  reset() { this.scale = 1; this.target = 60; this.slow = this.fast = 0; this.from = null; }

  /** Feed every frame time in seconds. Returns true when `scale` changed. */
  step(dt, auto = true) {
    if (dt > 0.08 || dt <= 0 || (this.warm += dt) < 2) return false;
    this.ft = (this.ft ?? dt) + (dt - (this.ft ?? dt)) * 0.05; const fps = (this.fps = 1 / this.ft); if (!auto) return false;
    if (this.target < 60 && fps > this.target * 1.2) this.target = 60;   // the cap was lifted
    this.slow = fps < this.target * 0.87 ? this.slow + dt : 0; this.fast = fps > this.target * 0.95 ? this.fast + dt : 0;
    if (this.fast > 3) this.from = null;
    if (this.slow > 1.2 && this.from && this.from.scale - this.scale > 0.15 && fps < this.from.fps * 1.08) { this.target = fps; this.scale = this.from.scale; this.from = null; this.slow = this.fast = 0; return true; }
    if (this.slow > 1.2 && this.scale > 0.5) {
      if (!this.from || fps > this.from.fps * 1.08) this.from = { scale: this.scale, fps };
      this.scale = Math.max(0.5, this.scale - 0.1); this.slow = this.fast = 0; return true;
    }
    if (this.fast > 20 && this.scale < 1) { this.scale = Math.min(1, this.scale + 0.1); this.fast = 0; return true; }
    return false;
  }
}
