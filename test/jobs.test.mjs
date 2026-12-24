// Plays one job to completion with the scripted operator: node test/jobs.test.mjs gas|pit|fill
import assert from 'node:assert/strict';
import { World, JOBS, GEO } from '../src/sim.js';
import { Bot, idle, ik } from './bot.mjs';
const id = process.argv[2], w = new World(), b = new Bot(w); w.start(JOBS.find((j) => j.id === id));
const ex = w.ex, over = () => w.state !== 'play';
const dump = (swing, r, y = 2.4) => { b.go({ boom: Math.max(ex.boom, 0.7) }, 3); b.go({ swing }, 6); b.teeth(r, y, -20, 4); b.run(1.1, idle()); };
// Reach out with the boom high, then lower: dropping first would plough the ground on the way.
const reach = (r, y, deg) => { const a = deg * Math.PI / 180, q = ik(r - GEO.tip * Math.cos(a), y - GEO.tip * Math.sin(a), a); b.go({ boom: Math.max(ex.boom, q.boom + 0.25) }, 3); b.go({ stick: q.stick, bucket: q.bucket }, 5); b.go(q, 4); };
const drive = (x) => { b.go({ boom: 0.8, stick: -1.6 }, 4); for (let i = 0; i < 1200 && Math.abs(ex.x - x) > 0.1; i++) { const s = Math.sign(x - ex.x); w.update(1 / 60, { ...idle(), left: s, right: s }); } b.run(0.6, idle()); };
// Dig straight down the machine's axis between two world x positions.
const cut = (swing, x1, x0, y) => b.scoop(swing, x1 - ex.x, x0 - ex.x, y);
if (id === 'gas') {
  drive(2.6);
  for (let c = 0; c < 26 && !over(); c++) { cut([0, 0.03, -0.03][c % 3], 11.1, 8.75, Math.max(-1.22, -0.35 - 0.3 * Math.floor(c / 3))); dump(-1.5, 7); if (w.dig > 0.49) break; }
  drive(-1.6);
  for (let c = 0; c < 26 && !over(); c++) { cut([0, 0.04, -0.04][c % 3], 6.4, 3.9, Math.max(-1.22, -0.35 - 0.3 * Math.floor(c / 3))); dump(-1.5, 7); }
}
if (id === 'pit') {
  b.run(20, idle());
  for (let c = 0; c < 140 && !over(); c++) {
    const z = [0, -1.45, 1.45, -0.75, 0.75][c % 5], far = c % 10 < 5, r = far ? 8.9 : 6.7, y = Math.max(-1.24, -0.35 - 0.28 * Math.floor(c / 10));
    b.scoop(Math.atan2(-z, r - 1), r, far ? 6.6 : 4.7, y); if (over()) break;
    const t = w.truck; if (w.sent < 2 && t.phase === 'wait') dump(Math.PI / 2 - 0.05, 7.6, 3.3); else dump(-1.7, 7.5);
  }
}
if (id === 'fill') {
  // Take from the highest dirt, drop it in the lowest part of the strip.
  const mean = (x, z) => { let v = 0; for (let a = -2; a <= 2; a++) for (let c = -2; c <= 2; c++) v += w.t.height(x + a * 0.2, z + c * 0.2); return v / 25; };
  const pick = (zMax, sign) => { let best = null; for (let x = 4.8; x <= 9.3; x += 0.3) for (let z = -zMax; z <= zMax; z += 0.3) { const v = mean(x, z) * sign; if (!best || v > best.v) best = { v, x, z }; } return best; };
  const polar = (p) => [Math.atan2(-p.z, p.x - ex.x), Math.hypot(p.x - ex.x, p.z)];
  for (let c = 0; c < 110 && !over(); c++) {
    const [s1, r1] = polar(pick(3.2, 1)); b.go({ boom: 0.7 }, 3); b.go({ swing: s1 }, 4);
    const far = Math.min(r1 + 0.9, 9.4); reach(far, 0.1, -100);
    for (let i = 1; i <= 5; i++) b.teeth(far - i * 0.36, 0.1, -105, 1.5); // hold the angle: curling here digs the heel in
    for (let i = 1; i <= 4; i++) b.teeth(far - 1.8, 0.1 + i * 0.3, -105 - i * 20, 1.5);
    const [s2, r2] = polar(pick(1, -1)); b.go({ boom: 0.75 }, 2); b.go({ swing: s2 }, 3); reach(r2 + 0.8, 1.5, -15); b.run(1, idle());
    if (c % 3 === 2 && pick(1, -1).v < 0.2) for (const sw of [-0.18, -0.09, 0, 0.09, 0.18]) { // grade: drag the teeth level across the strip
      b.go({ boom: 0.7 }, 2); b.go({ swing: sw }, 3); reach(9.4, 0.08, -105);
      for (let i = 1; i <= 12 && !over(); i++) b.teeth(9.4 - i * 0.42, 0.08, -105, 1.5);
    }
  }
}
console.log(id, w.state, 'dig', w.dig.toFixed(2), 'over', w.over.toFixed(2), 'sent', w.sent, 'time', w.time.toFixed(0), 'par', w.job.par);
assert.equal(w.state, 'done');
