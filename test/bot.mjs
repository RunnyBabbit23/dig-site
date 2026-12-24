// A scripted operator that plays through the normal control inputs, so tests prove jobs can be finished.
import { GEO, LIMITS, clamp } from '../src/sim.js';
export const idle = () => ({ swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 });
// Joint angles that put the bucket pin at (r, y) from the swing centre with the teeth pointing at angle a3.
export function ik(r, y, a3) {
  const dx = r - GEO.px, dy = y - GEO.py, d = clamp(Math.hypot(dx, dy), 3, GEO.boom + GEO.stick - 0.02);
  const A = Math.acos(clamp((GEO.boom ** 2 + d * d - GEO.stick ** 2) / (2 * GEO.boom * d), -1, 1));
  const B = Math.acos(clamp((GEO.boom ** 2 + GEO.stick ** 2 - d * d) / (2 * GEO.boom * GEO.stick), -1, 1));
  const boom = clamp(Math.atan2(dy, dx) + A, ...LIMITS.boom), stick = clamp(B - Math.PI, ...LIMITS.stick);
  return { boom, stick, bucket: clamp(a3 - boom - stick, ...LIMITS.bucket) };
}
export class Bot {
  constructor(w) { this.w = w; }
  run(sec, inp) { for (let t = 0; t < sec; t += 1 / 60) this.w.update(1 / 60, inp); }
  // Move until the joints reach the goal, or give up after max seconds.
  go(goal, max = 6, tol = 0.04) {
    const ex = this.w.ex;
    for (let t = 0; t < max; t += 1 / 60) {
      const inp = idle(); let far = 0;
      for (const j in goal) { const e = goal[j] - ex[j]; far = Math.max(far, Math.abs(e)); inp[j] = clamp(e * 6, -1, 1); }
      if (far < tol) return true;
      this.w.update(1 / 60, inp);
    }
    return false;
  }
  teeth(r, y, deg, max, extra = {}) { // place the teeth tip at (r, y)
    const a = deg * Math.PI / 180;
    return this.go({ ...ik(r - GEO.tip * Math.cos(a), y - GEO.tip * Math.sin(a), a), ...extra }, max);
  }
  scoop(swing, far, near, y) {
    this.go({ boom: 0.8 }, 3);
    this.go({ swing }, 6);
    this.teeth(far, y + 1.3, -75, 6);
    this.teeth(far, y, -95, 4);
    for (let i = 1; i <= 5; i++) this.teeth(far + (near - far) * i / 5, y, -100 - i * 12, 2.2);
    this.go({ bucket: LIMITS.bucket[0] }, 2);
    this.go({ boom: this.w.ex.boom + 0.45 }, 3);
  }
}
