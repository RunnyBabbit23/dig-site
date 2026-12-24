import assert from 'node:assert/strict';
import { World, JOBS, GEO, TRUCK_CAP } from '../src/sim.js';
import { Bot, idle } from './bot.mjs';
const job = (id) => JOBS.find((j) => j.id === id);
let n = 0; const test = (name, fn) => { const t = Date.now(); fn(); n++; console.log(`ok ${name} (${Date.now() - t} ms)`); };
const w = new World(), bot = new Bot(w);

test('idle world is stable', () => {
  w.start(job('trench')); const v = w.soil(); bot.run(3, idle());
  assert(Math.abs(w.soil() - v) < 1e-3); assert.equal(w.time, 0);
});
test('scoop fills the bucket and conserves soil', () => {
  w.start(job('trench')); const v = w.soil();
  bot.scoop(0, 8.5, 5, -0.5);
  console.log('   bucket', w.ex.load.toFixed(2), 'm³');
  assert(w.ex.load > 0.6); assert(w.ex.load <= GEO.cap + 1e-6);
  bot.go({ swing: 1.4 }); bot.teeth(7, 2.5, -20, 4); bot.run(2, idle());
  assert(w.ex.load < 0.05, 'dumps'); assert(Math.abs(w.soil() - v) < 0.05, `drift ${w.soil() - v}`);
});
test('arm cannot pass through truck', () => {
  w.start(job('load')); bot.run(25, idle()); assert.equal(w.truck.phase, 'wait');
  bot.teeth(7, 4, -120, 6, { swing: Math.PI / 2 }); 
  for (let i = 0; i < 300; i++) { w.update(1 / 60, { ...idle(), boom: -1 }); assert(w.ex.pen(w.ex, w.truck) < 0.25); }
});
test('driving works and stops at the site edge', () => {
  w.start(job('free')); bot.run(60, { ...idle(), left: 1, right: 1 }); assert(w.ex.x > 5 && w.ex.x < 27);
});
test('First Shift can be completed', () => {
  w.start(job('load')); bot.run(22, idle()); let c = 0;
  while (w.state !== 'done' && c++ < 25) {
    bot.scoop([0, -0.2, 0.15][c % 3], 8.8, 5.6, 0.25 - c * 0.02);
    const got = w.ex.load;
    bot.go({ boom: 0.75 }, 3); bot.go({ swing: Math.PI / 2 - 0.05 }, 6);
    bot.teeth(7.6, 3.3, -35, 4); bot.run(1.2, idle());
    if (c < 4) console.log('   pass', c, 'bucket', got.toFixed(2), 'truck', w.truck.load.toFixed(2), 't', w.time.toFixed(0));
    bot.go({ boom: 0.75 }, 3);
  }
  console.log('   passes', c, 'time', w.time.toFixed(0), 'stars', w.stars()); assert.equal(w.state, 'done');
});
test('Drain Trench can be completed', () => {
  w.start(job('trench')); let c = 0;
  while (w.state !== 'done' && c < 70) {
    const seg = [[9.3, 6.6], [7, 4.4]][c % 2], depth = Math.max(-1.42, -0.4 - 0.3 * Math.floor(c / 4));
    if (c === 26) { bot.go({ boom: 0.8 }); while (w.ex.x < 2.6) w.update(1 / 60, { ...idle(), left: 1, right: 1 }); bot.run(1, idle()); }
    bot.scoop(0, seg[0], seg[1], depth); bot.go({ boom: 0.6 }, 2); bot.go({ swing: -1.5 }); bot.teeth(7, 2.4, -20, 3); bot.run(0.8, idle()); c++;
    if (c % 8 === 0) console.log('   pass', c, 'dig', w.dig.toFixed(2), 'over', w.over.toFixed(2), 't', w.time.toFixed(0));
  }
  assert.equal(w.state, 'done');
});
test('gas main strike fails the job', () => {
  w.start(job('gas')); bot.scoop(0, 8.6, 6, -0.8); assert.equal(w.state, 'failed');
});
console.log(`${n} passed`);
