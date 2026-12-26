// Plays one bulldozer job through the normal controls: node test/dozer.test.mjs road|pad|pond|basics
import assert from 'node:assert/strict';
import { World, JOBS, DOZ, clamp } from '../src/sim.js';
const id = process.argv[2], w = new World(), start = (j) => w.start(JOBS.find((o) => o.id === j)), over = () => w.state !== 'play';
const idle = () => ({ left: 0, right: 0, lift: 0, tilt: 0 });
const run = (sec, inp) => { for (let t = 0; t < sec; t += 1 / 60) w.update(1 / 60, { ...idle(), ...inp }); };
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const face = (yaw) => { for (let i = 0; i < 600 && !over(); i++) { const e = wrap(yaw - w.ex.yaw); if (Math.abs(e) < 0.03) return; const s = clamp(e * 3, -0.6, 0.6); w.update(1 / 60, { ...idle(), left: -s, right: s }); } };
// Drive to a point (backwards if dir is -1), working the blade towards edge(x, z) or parking it high.
function drive(x, z, dir = 1, edge = null, max = 40) {
  const d = w.ex, x0 = d.x, z0 = d.z, L = Math.hypot(x - x0, z - z0);
  for (let t = 0; t < max && !over(); t += 1 / 60) {
    const gone = ((d.x - x0) * (x - x0) + (d.z - z0) * (z - z0)) / L; if (gone > L - 0.15) return;
    const a = Math.atan2(-(z - d.z) * dir, (x - d.x) * dir), e = L - gone < 1 ? 0 : clamp(wrap(a - d.yaw) * 1.5, -0.4, 0.4), tip = d.tip();
    const lift = edge ? clamp((edge(tip[0], tip[2]) - tip[1]) * 8, -1, 1) : clamp((0.8 - d.lift) * 6, -1, 1);
    w.update(1 / 60, { left: dir - e, right: dir + e, lift, tilt: edge ? clamp((-d.r[1] - d.tilt) * 8, -1, 1) : 0 });
  }
}
const level = (y) => () => y;
if (id === 'basics') {
  start('pond'); const v = w.soil(); run(3); assert(Math.abs(w.soil() - v) < 1e-3, 'idle is stable'); assert.equal(w.time, 0);
  run(2.6, { left: 1, right: 1 }); run(0.8, { left: 1, right: 1, lift: -1 }); run(6, { left: 1, right: 1 });
  console.log('   pushing', w.ex.load.toFixed(2), 'm³'); assert(w.ex.load > 1, 'the blade gathers soil'); assert(Math.abs(w.soil() - v) < 1e-3, `soil is conserved: ${w.soil() - v}`);
  run(40, { left: 1, right: 1, lift: -1 }); assert(w.ex.x < 26, 'stays on site'); assert(Math.abs(w.soil() - v) < 1e-2, 'conserved when buried');
  // Auto grade cuts flat.
  start('pad'); w.update(1 / 60, { ...idle(), hold: true }); assert(w.ex.hold !== null); run(5, { left: 1, right: 1, lift: -0.3 }); const h = w.ex.hold; run(3, { left: 1, right: 1 }); assert(Math.abs(w.ex.tip()[1] - h) < 0.05, 'auto grade holds height');
  // Ripper: breaks the ground without moving it away, lifts itself to back up, and makes the next cut quicker.
  const cut = (rip) => {
    start('pond'); const d = w.ex, soil = w.soil(), solid = () => { let n = 0; for (let x = -5; x < 3; x += 0.2) for (let z = -0.8; z < 0.9; z += 0.2) n += w.t.solid(w.t.index(x, z), 0.2) * 0.04; return n; };
    if (rip) {
      const before = solid(); w.update(1 / 60, { ...idle(), ripper: true }); run(2); assert(d.ripDepth > 0.35, `ripper goes in: ${d.ripDepth}`);
      drive(8, 0); assert(solid() < before * 0.2, `ground is broken: ${solid()} of ${before}`); assert(Math.abs(w.soil() - soil) < 1e-2, 'ripping conserves soil'); assert(Math.abs(w.t.height(-1, 0.4)) < 0.15, 'ripped ground stays put');
      const x = d.x; run(3, { left: -1, right: -1 }); assert(d.rip > 0.5 && d.x < x - 1, 'lifts, then backs up'); w.ex.reset(-11, 0);
    }
    const t = w.time; drive(3, 0, 1, level(-0.2)); return w.time - t;
  };
  const solidT = cut(false), rippedT = cut(true); console.log('   cut', solidT.toFixed(1), 's solid,', rippedT.toFixed(1), 's ripped'); assert(rippedT < solidT * 0.8, 'ripped ground cuts faster');
  start('pond'); run(1.5, { rip: -1 }); assert(w.ex.rip < 0, 'manual lower'); run(3, { rip: 1 }); assert(w.ex.ripDepth <= 0, 'manual raise');
  // Open Site: swapping machines, neither passes through the other or the truck.
  start('free'); assert(w.ex === w.excavator); w.swap(); assert(w.ex === w.bulldozer);
  face(Math.atan2(w.ex.z, -w.ex.x)); run(20, { left: 1, right: 1 }); assert(Math.hypot(w.ex.x, w.ex.z) > 5, 'keeps clear of the excavator');
  w.ex.reset(1, 3, Math.PI / 2); w.excavator.reset(15, 5); run(20); assert.equal(w.truck.phase, 'wait'); run(20, { left: 1, right: 1 }); assert(w.ex.z - w.truck.z > 4, `stops short of the truck: ${w.ex.z - w.truck.z}`);
  for (const j of JOBS) { w.start(j); run(1); assert(Number.isFinite(w.soil())); }
  console.log('ok basics'); process.exit();
}
start(id); let c = 0;
if (id === 'road') for (; c < 40 && !over(); c++) {
  // Aim at whichever lane still has the most dirt, and carry it out past the far stakes.
  let best = [-7, 0]; for (let z = -8.6; z <= -5.3; z += 0.3) { let s = 0; for (let x = -5; x < 7; x += 0.4) for (const b of [-1.2, -0.6, 0, 0.6, 1.2]) if (Math.abs(z + b + 7) < 2.4) s += Math.max(0, w.t.height(x, z + b) - 0.1); if (s > best[1]) best = [z, s]; }
  const z = best[0]; drive(-9, z, w.ex.x > -9 ? -1 : 1); face(0); drive(7.2, z, 1, level(0.03));
}
if (id === 'pad') for (; c < 60 && !over(); c++) {
  // Try every lane both ways on paper, and take the push that would fill the most.
  let best = null;
  for (let z = 1; z <= 7.01; z += 0.5) for (const dir of [1, -1]) {
    let carry = 0, s = 0;
    for (let n = 0; n <= 32; n++) {
      const x = dir > 0 ? n * 0.4 - 0.4 : 12.4 - n * 0.4; let h = 0; for (let b = -1.6; b <= 1.61; b += 0.4) h += w.t.height(x, z + b) / 9;
      if (h > 0.06) { carry = Math.min(carry + h, 8); s += h > 0.12 ? h * 0.3 : 0; } else if (h < 0) { const f = Math.min(carry, -h); carry -= f; s += f; }
    }
    if (!best || s > best.s) best = { z, dir, s };
  }
  const { z, dir } = best, from = 6 - dir * 11, to = 6 + dir * 6.5;
  drive(from, z, Math.sign(from - w.ex.x) * (Math.abs(wrap(w.ex.yaw)) < 1.57 ? 1 : -1)); face(dir > 0 ? 0 : Math.PI); drive(to, z, 1, level(0.04));
}
if (id === 'pond') for (; c < 60 && !over(); c++) {
  const z = [0, -0.35, 0.35][c % 3], depth = Math.min(1.03, 0.2 + 0.12 * Math.floor(c / 1.5));
  drive(-7.5, z, w.ex.x > -7.5 ? -1 : 1); face(0); drive(11.5, z, 1, (x) => Math.max(-depth, Math.min(0, Math.abs(x - 4) / 7 - 1) - 0.03));
}
console.log(id, w.state, 'passes', c, 'dig', w.dig.toFixed(2), 'over', w.over.toFixed(2), 'time', w.time.toFixed(0), 'par', w.job.par, 'stars', w.stars(), 'moved', w.moved.toFixed(1));
assert.equal(w.state, 'done');
