import { World, JOBS, FINDS, TRUCK_CAP, GEO, DOZ, WATER, clamp } from './sim.js';
import { View, TIMES } from './scene.js';
import { Sound } from './audio.js';
import { Stick, press, look } from './touch.js';

const $ = (id) => document.getElementById(id);
const world = new World(), view = new View($('c')), sound = new Sound();
const store = { get(k, d) { try { return JSON.parse(localStorage.getItem('dig-' + k)) ?? d; } catch { return d; } }, set(k, v) { try { localStorage.setItem('dig-' + k, JSON.stringify(v)); } catch { /* private mode */ } } };
const PATTERNS = {
  easy: ['Easy', 'Up arrow raises the boom'],
  iso: ['ISO', 'Real excavator pattern: pull back (down arrow) to raise the boom'],
  sae: ['SAE', 'Backhoe pattern: boom on the left hand (W / S), stick on the right'],
};
// Saved data is checked on the way in, so a damaged save cannot stop the game from starting.
const savedBest = (v) => Object.fromEntries(JOBS.filter((j) => v && typeof v === 'object' && Number.isFinite(v[j.id]?.time)).map((j) => [j.id, { stars: clamp(v[j.id].stars | 0, 0, 3), time: Math.max(0, v[j.id].time) }]));
const savedFinds = (v) => FINDS.map(([kind]) => kind).filter((k) => Array.isArray(v) && v.includes(k));
let pattern = store.get('pattern', 'easy'), best = savedBest(store.get('best', {})), screen = 'menu', note = '', noteT = 0, horn = false, hold = false, ripper = false, pick = 0, finds = savedFinds(store.get('finds', []));
view.setTime(clamp(store.get('time', 1) | 0, 0, 2)); view.setFinds(finds);
const nextTime = () => { const i = (view.time + 1) % TIMES.length; view.setTime(i); store.set('time', i); say(TIMES[i].name, 1.5); refresh(); };
if (!Object.hasOwn(PATTERNS, pattern)) pattern = 'easy';
const HELP = $('help').textContent;
const CAMS = ['Chase', 'Cab', 'Overview', 'Side'];
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const say = (t, s = 4) => { note = t; noteT = s; };

// ---------------------------------------------------------------- input
const down = new Set();
const ls = new Stick($('t-left')), rs = new Stick($('t-right')); let touch = false, drive = false;
function setTouch(v) { if (v === touch) return; touch = v; ls.reset(); rs.reset(); document.body.classList.toggle('touch', v); refresh(); }
function setDrive(v) { drive = v; refresh(); }
const axis = (a, b) => (down.has(a) ? 1 : 0) - (down.has(b) ? 1 : 0);
const pads = {};
function readInput() {
  let lx = 0, ly = 0, left = axis('KeyR', 'KeyF'), right = axis('KeyT', 'KeyG');
  const sx = axis('KeyD', 'KeyA'), sy = axis('KeyW', 'KeyS');
  const dozer = world.ex.kind === 'dozer';
  if (!dozer && (down.has('ShiftLeft') || down.has('ShiftRight'))) { left += sy + sx; right += sy - sx; } else { lx = sx; ly = sy; }
  let rx = axis('ArrowRight', 'ArrowLeft'), ry = axis('ArrowUp', 'ArrowDown'), fine = down.has('Space');
  if (touch) { if (drive && !dozer) { left += ls.y + ls.x * 0.8; right += ls.y - ls.x * 0.8; } else { lx += ls.x; ly += ls.y; } rx += rs.x; ry += rs.y; }
  let rip = axis('KeyQ', 'KeyE');
  const pad = [...(navigator.getGamepads?.() || [])].find((p) => p && p.connected);
  if (pad && screen === 'play') {
    const z = (v = 0) => (Math.abs(v) < 0.14 ? 0 : (v - Math.sign(v) * 0.14) / 0.86), b = (i) => pad.buttons[i]?.value || 0;
    lx += z(pad.axes[0]); ly -= z(pad.axes[1]); rx += z(pad.axes[2]); ry -= z(pad.axes[3]);
    left += b(6) - b(4); right += b(7) - b(5); rip += b(12) - b(13); fine ||= b(0) > 0.5;
    const edge = (i, fn) => { const p = b(i) > 0.5; if (p && !pads[i]) fn(); pads[i] = p; };
    edge(3, () => setCam((view.mode + 1) % 4)); edge(1, honk); edge(9, pause); edge(8, swap); edge(0, () => { hold = true; });
  }
  [lx, ly, rx, ry, left, right] = [lx, ly, rx, ry, left, right].map((v) => clamp(v, -1, 1));
  const boom = pattern === 'easy' ? ry : pattern === 'iso' ? -ry : -ly, stick = pattern === 'sae' ? ry : ly;
  const h = horn, g = hold, p = ripper; horn = hold = ripper = false;
  // Bulldozer: the left hand drives, the right hand works the blade.
  if (dozer) return { left: clamp(left + ly + lx * 0.55, -1, 1), right: clamp(right + ly - lx * 0.55, -1, 1), lift: pattern === 'easy' ? ry : -ry, tilt: -rx, hold: g, rip: clamp(rip, -1, 1), ripper: p, horn: h, lx, ly, rx, ry };
  return { swing: -lx, stick, boom, bucket: rx, left, right, fine, horn: h, lx, ly, rx, ry };
}
const IDLE = { swing: 0, stick: 0, boom: 0, bucket: 0, left: 0, right: 0, lx: 0, ly: 0, rx: 0, ry: 0 };
function honk() { horn = true; sound.horn(); if (world.truck && world.truck.phase === 'wait' && world.truck.load <= 0.3) say('The truck is waiting for a load'); }
function swap() { if (world.swap()) { view.setMachine(world.ex); setDrive(false); say(world.ex.kind === 'dozer' ? 'Bulldozer' : 'Excavator', 2); } }
function setCam(m) { view.setMode(m); say(`Camera: ${CAMS[m]}`, 1.5); }
const patternNote = (p) => (touch ? { easy: 'Push the right stick up to raise the boom', iso: 'Real excavator pattern: pull the right stick down to raise the boom', sae: 'Backhoe pattern: boom on the left stick, stick on the right' }[p] : PATTERNS[p][1]);
function setPattern(p) { pattern = p; store.set('pattern', p); say(touch ? `Controls: ${PATTERNS[p][0]}. ${patternNote(p)}` : world.ex.kind === 'dozer' && screen === 'play' ? `Controls: ${PATTERNS[p][0]}. ${p === 'easy' ? 'Up arrow raises the blade' : 'Pull back (down arrow) to raise the blade'}` : `Controls: ${PATTERNS[p][0]}. ${PATTERNS[p][1]}`); refresh(); }
const nextPattern = () => { const k = Object.keys(PATTERNS); setPattern(k[(k.indexOf(pattern) + 1) % k.length]); };

addEventListener('keydown', (e) => {
  if (e.metaKey || e.ctrlKey) return;
  e.preventDefault(); if (e.repeat) return;
  setTouch(false); sound.start(); const k = e.code, num = k.startsWith('Digit') ? +k[5] : 0;
  if (k === 'KeyM') { say(sound.toggle() ? 'Sound on' : 'Sound off', 1.5); refresh(); return; }
  if (k === 'KeyX') { nextPattern(); return; }
  if (k === 'KeyL') { nextTime(); return; }
  if (screen === 'menu') {
    if (num >= 1 && num <= JOBS.length) begin(num - 1);
    else if (k === 'ArrowRight') { pick = (pick + 1) % JOBS.length; refresh(); }
    else if (k === 'ArrowLeft') { pick = (pick + JOBS.length - 1) % JOBS.length; refresh(); }
    else if (k === 'ArrowDown' || k === 'ArrowUp') { pick = across(k === 'ArrowDown' ? 1 : -1); refresh(); }
    else if (k === 'Enter' || k === 'Space') begin(pick);
    return;
  }
  if (screen === 'pause') { if (k === 'Escape' || k === 'KeyP' || k === 'Enter') show('play'); else if (k === 'Backspace') begin(JOBS.indexOf(world.job)); else if (k === 'KeyQ') show('menu'); return; }
  if (screen === 'end') { if (k === 'Enter') { const i = JOBS.indexOf(world.job); begin(world.state === 'failed' ? i : Math.min(i + 1, JOBS.length - 1)); } else if (k === 'Backspace') begin(JOBS.indexOf(world.job)); else if (k === 'Escape' || k === 'KeyQ') show('menu'); return; }
  down.add(k);
  if (k === 'Escape' || k === 'KeyP') pause();
  else if (k === 'KeyC') setCam((view.mode + 1) % 4);
  else if (num >= 1 && num <= 4) setCam(num - 1);
  else if (k === 'KeyH') honk();
  else if (k === 'Tab') swap();
  else if (k === 'Space') hold = true;
  else if (k === 'KeyK') $('keys').classList.toggle('off');
});
addEventListener('keyup', (e) => { down.delete(e.code); if (e.key === 'Meta') down.clear(); });
addEventListener('blur', () => { down.clear(); if (screen === 'play') pause(); });
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
const zoomBy = (f) => { view.zoom = clamp(view.zoom * f, 5, 45); };
look($('c'), (dx, dy) => view.drag(dx, dy), zoomBy);
addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') setTouch(true); }, true);
addEventListener('pointerup', () => sound.start(), true);  // iOS allows sound only from a finished tap
for (const n of ['gesturestart', 'dblclick']) addEventListener(n, (e) => e.preventDefault());
press($('t-pause'), pause); press($('t-cam'), () => setCam((view.mode + 1) % 4)); press($('t-truck'), honk); press($('t-swap'), swap);
press($('t-mode'), () => { if (world.ex.kind === 'dozer') hold = true; else setDrive(!drive); });
press($('t-rip'), () => { ripper = true; });
addEventListener('wheel', (e) => { if (screen === 'play') { e.preventDefault(); zoomBy(Math.exp(e.deltaY * 0.0015)); } }, { passive: false });
addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', () => { view.resize(); setTimeout(() => view.resize(), 300); });  // iPadOS settles its size after turning

// ---------------------------------------------------------------- screens
// The card above or below the picked one, however many fit in a row. Stays put at the edges.
function across(dir) {
  const c = [...$('cards').children], r = c.map((e) => e.getBoundingClientRect()), a = r[pick], mid = (b) => (b.left + b.right) / 2; let best = pick, d = Infinity;
  r.forEach((b, i) => { const dy = (b.top - a.top) * dir, e = dy * 4 + Math.abs(mid(b) - mid(a)); if (dy > 4 && e < d) { d = e; best = i; } }); return best;
}
function pause() { if (screen === 'play') show('pause'); }
function show(s) { if (s === 'play' && screen === 'menu') { view.hide = false; view.setMode(0); } screen = s; down.clear(); ls.reset(); rs.reset(); document.body.dataset.screen = s; refresh(); }
function begin(i) {
  pick = i; drive = false; world.start(JOBS[i]); view.setJob(world); show('play'); view.setMode(view.mode); view.look.set(world.ex.x + 4, 1, world.ex.z);
  $('keys').classList.toggle('off', JOBS.some((j) => best[j.id] && (j.machine || '') === (world.job.machine || '')));  // show the keys until a job is done on this machine
  say((touch && world.job.touchTip) || world.job.tip, 14);
}
function finish() {
  const j = world.job, old = best[j.id], s = world.stars(); const rec = !old || world.time < old.time;
  best[j.id] = { stars: Math.max(s, old?.stars || 0), time: rec ? world.time : old.time }; store.set('best', best);
  sound.win(); endCard('Job complete', '★'.repeat(s) + '☆'.repeat(3 - s), [`Time ${clock(world.time)}${rec ? ', your best' : `, best ${clock(old.time)}`}`, `Three stars: under ${clock(j.par)}${j.zones && !j.grade ? ' without over-digging' : ''}`, `Soil moved: ${world.moved.toFixed(1)} m³`], 'Next job');
}
function endCard(title, stars, lines, go) {
  $('end-title').textContent = title; $('end-stars').textContent = stars; $('end-lines').replaceChildren(...lines.map((l) => { const d = document.createElement('div'); d.textContent = l; return d; })); $('end-go').textContent = go; $('end-again').hidden = world.state === 'failed';
  setTimeout(() => { if (world.state !== 'play') show('end'); }, 1400);
}
function refresh() {
  const cards = $('cards');
  cards.replaceChildren(...JOBS.map((j, i) => {
    const b = document.createElement('button'), r = best[j.id]; b.className = 'card' + (i === pick ? ' on' : '') + (j.free ? ' wide' : '');
    for (const [c, t] of [['num', `${i + 1}  ${{ dozer: 'Bulldozer', both: 'Both machines' }[j.machine] || 'Excavator'}`], ['name', j.name], ['blurb', j.blurb], ['rec', j.free ? `Finds ${finds.length} of 5` : r ? `${'★'.repeat(r.stars)}${'☆'.repeat(3 - r.stars)}  ${clock(r.time)}` : `Par ${clock(j.par)}`]]) { const d = document.createElement('div'); d.className = c; d.textContent = t; b.append(d); }
    b.onclick = () => { sound.start(); begin(i); }; return b;
  }));
  for (const el of document.querySelectorAll('.pattern')) el.textContent = `Controls: ${PATTERNS[pattern][0]}`;
  for (const el of document.querySelectorAll('.pattern-note')) el.textContent = patternNote(pattern);
  for (const el of document.querySelectorAll('.sound')) el.textContent = `Sound: ${sound.on ? 'on' : 'off'}`;
  for (const el of document.querySelectorAll('.time')) el.textContent = `Light: ${TIMES[view.time].name}`;
  const P = { easy: ['Stick out', 'Stick in', 'Boom up', 'Boom down'], iso: ['Stick out', 'Stick in', 'Boom down', 'Boom up'], sae: ['Boom down', 'Boom up', 'Stick out', 'Stick in'] }[pattern];
  const dozer = world.ex.kind === 'dozer', L = dozer ? ['Forward', 'Reverse', ...(pattern === 'easy' ? ['Raise blade', 'Lower blade'] : ['Lower blade', 'Raise blade']), 'Turn left', 'Turn right', 'Tilt left', 'Tilt right'] : [...P, 'Swing left', 'Swing right', 'Curl', 'Dump'];
  ['l-up', 'l-dn', 'r-up', 'r-dn', 'l-l', 'l-r', 'r-l', 'r-r'].forEach((id, i) => { $(id).textContent = L[i]; });
  const T = [...L.slice(0, 2), ...L.slice(4, 6), ...L.slice(2, 4), ...L.slice(6, 8)]; if (drive && !dozer) T.splice(0, 4, 'Forward', 'Reverse', 'Turn left', 'Turn right');
  document.querySelectorAll('.tstick span').forEach((el, i) => { el.textContent = T[i]; });
  $('t-mode').textContent = dozer ? 'Hold level' : 'Drive'; $('t-rip').hidden = !dozer; $('t-truck').hidden = !world.truck; $('t-swap').hidden = world.machines.length < 2;
  $('help').textContent = touch ? 'Drag the scene to look around and pinch to zoom. On the excavator, Drive turns the left stick into the tracks.' : HELP;
  const more = [...(dozer ? [['Q / E', 'Ripper up / down'], ['Space', 'Hold blade level']] : [['Shift + WASD', 'Drive'], ['Space', 'Fine control']]), ['C', 'Camera'], ...(world.truck ? [['H', 'Send truck']] : []), ...(world.machines.length > 1 ? [['Tab', 'Switch machine']] : []), ['K', 'Hide keys']];
  $('more').replaceChildren(...more.flatMap(([a, b]) => [['b', a], ['span', b]].map(([t, x]) => { const e = document.createElement(t); e.textContent = x; return e; })));
  $('load-name').textContent = dozer ? 'On the blade' : 'Bucket';
}
for (const el of document.querySelectorAll('.time')) el.onclick = nextTime;
for (const el of document.querySelectorAll('.pattern')) el.onclick = nextPattern;
for (const el of document.querySelectorAll('.sound')) el.onclick = () => { sound.start(); sound.toggle(); refresh(); };
$('resume').onclick = () => show('play'); $('restart').onclick = $('end-again').onclick = () => begin(JOBS.indexOf(world.job)); $('quit').onclick = $('end-menu').onclick = () => show('menu');
$('end-go').onclick = () => { const i = JOBS.indexOf(world.job); begin(world.state === 'failed' ? i : Math.min(i + 1, JOBS.length - 1)); };

function hud(inp) {
  const { ex, job, truck } = world, tip = ex.tip(), ripping = ex.kind === 'dozer' && ex.ripDepth > 0.03, rel = ripping ? -ex.ripDepth : tip[1];
  $('job').textContent = job.name; $('goal').textContent = job.goal;
  $('time').textContent = clock(world.time); $('par').textContent = job.free ? `${world.moved.toFixed(1)} m³ moved` : `Par ${clock(job.par)}`;
  $('pbar').style.width = `${world.progress * 100}%`; $('prog').hidden = !!job.free;
  $('ptext').textContent = job.zones ? `${job.grade ? 'Level' : 'Dug'} ${Math.round(world.dig * 100)}% of ${Math.round(job.need * 100)}%${world.over > 0.02 ? `, ${Math.round(world.over * 100)}% too deep` : ''}` : `${Math.round(world.progress * 100)}%`;
  $('load').textContent = ex.load.toFixed(2); $('lbar').style.width = `${clamp(ex.load / (ex.kind === 'dozer' ? DOZ.cap : GEO.cap), 0, 1) * 100}%`;
  const held = ex.kind === 'dozer' && ex.hold !== null; $('depth-name').textContent = ripping ? 'Ripper depth' : ex.kind === 'dozer' ? (held ? 'Holding level' : 'Blade height') : 'Teeth height'; $('depth-name').classList.toggle('on', held && !ripping); $('t-rip').classList.toggle('on', ex.kind === 'dozer' && (ex.ripTo ?? ex.rip) <= 0); $('t-mode').classList.toggle('on', held || (drive && ex.kind !== 'dozer'));
  $('depth').textContent = `${rel < 0 ? '−' : '+'}${Math.abs(rel).toFixed(2)}`; $('depth').className = rel < 0 ? 'below' : '';
  $('truck').hidden = !truck;
  if (truck) { $('tstate').textContent = { in: 'Truck arriving', wait: 'Truck ready', out: 'Truck leaving' }[truck.phase]; $('tbar').style.width = `${clamp(truck.load / TRUCK_CAP, 0, 1) * 100}%`; $('ttext').textContent = `${truck.load.toFixed(1)} / ${TRUCK_CAP} m³${job.trucks ? `   Sent ${world.sent || 0} of ${job.trucks}` : `   Sent ${world.sent || 0}`}`; }
  $('ls').style.transform = `translate(${inp.lx * 13}px,${-inp.ly * 13}px)`; $('rs').style.transform = `translate(${inp.rx * 13}px,${-inp.ry * 13}px)`;
  $('note').textContent = note; $('note').hidden = noteT <= 0;
}

// ---------------------------------------------------------------- loop
const meter = location.hash === '#fps'; let meterT = 0, meterN = 0; $('fps').hidden = !meter;  // index.html#fps shows the frame rate
let last = performance.now(), slow = 0, laggy = 0, smooth = 0, frames = 0, ceiling = view.maxRatio, dropped = false;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  tick(dt);
  if (meter) { meterT += dt; if (++meterN === 60) { $('fps').textContent = `${Math.round(60 / meterT)} fps at ${view.ratio.toFixed(2)}x`; meterT = meterN = 0; } }
  // Drop resolution on sustained GPU load (ignoring one-off OS hitches), and step back up once steady.
  if (screen === 'play' && document.hasFocus()) {
    slow += dt; if (dt > 0.021) laggy++;
    if (++frames === 120) {
      if (slow / 120 > 0.021 && laggy >= 30 && view.ratio > 0.9) {
        if (dropped) ceiling = Math.max(0.9, view.ratio - 0.25);
        view.ratio = Math.max(0.9, view.ratio - 0.25); dropped = true; smooth = 0; view.resize();
      } else if (slow / 120 < 0.0176 && laggy < 6 && view.ratio < ceiling) {
        if (++smooth >= 3) { view.ratio = Math.min(ceiling, view.ratio + 0.25); smooth = 0; view.resize(); }
      } else smooth = 0;
      slow = laggy = frames = 0;
    }
  }
}
function tick(dt) {
  const live = screen === 'play', inp = live && world.state !== 'failed' ? readInput() : IDLE; let ev = {};
  if (live || screen === 'end') {
    ev = world.update(dt, inp, (x, y, z, hit) => {
      if (hit === 'water') { ev.splash = true; if (Math.random() < 0.35) view.puff(x, y + 0.08, z, 0xc8d8dc, 0.32, 0.95, 0.75, 0.35); }
      else if (Math.random() < 0.12) view.puff(x, y + 0.1, z, 0x9a7a58, 0.4, 0.35, 1.3, 0.22);
    });
    if (ev.dug && Math.random() < 0.25) { const t = world.ex.tip(); view.puff(t[0], Math.max(world.t.height(t[0], t[2]), WATER) + 0.1, t[2], ev.splash ? 0xbccfd4 : 0x8a6a4a, 0.35, ev.splash ? 0.85 : 0.35, ev.splash ? 0.8 : 1.1, ev.splash ? 0.34 : 0.25); }
    if (ev.rip && Math.random() < 0.3) { const p = world.bulldozer.point([-0.85, 0, 0.85][Math.random() * 3 | 0]); view.puff(p[0], world.t.height(p[0], p[2]) + 0.1, p[2], 0x8a6a4a, 0.35, 0.4, 1.2, 0.28); }
    view.shake = Math.max(view.shake, world.ex.effort * 0.5);
    if (ev.clank) { sound.clank(); view.shake = 1.6; }
    if (ev.find) { sound.win(); if (!finds.includes(ev.find.kind)) { finds.push(ev.find.kind); store.set('finds', finds); view.setFinds(finds); } say(`You dug up something: ${ev.find.name} — on the office bench (${finds.length} of ${FINDS.length})`, 6); }
    if (ev.bump) say('Too close to the truck', 2);
    if (ev.crowd) say('Too close to the other machine', 2);
    if (ev.stow) say('Lifting the ripper before backing up', 2);
    if ('hold' in ev) say(ev.hold ? 'Holding the blade level at this height' : 'Blade free: it follows the machine', 3);
    if (ev.arrive) say('Truck in position', 3);
    if (ev.depart) { sound.horn(); say('Truck loaded and away', 3); }
    if (ev.won) finish();
    if (ev.strike) { view.gas = { x: ev.strike[0], y: ev.strike[1] }; view.shake = 3; sound.fail(); say('Gas main hit!', 5); endCard('Gas main hit', '', ['The bucket tore into the live line.', 'Stop short of the yellow flags on both sides.'], 'Try again'); }
  } else if (screen === 'menu') { view.yaw = -0.45 + 0.35 * Math.sin(view.t * 0.13); view.mode = 2; view.pitch = 0.16; view.zoom = 15; view.hide = true; }
  noteT -= dt; sound.update(world, ev, !live);
  view.render(world, inp, screen === 'pause' ? 0 : dt); hud(inp);
}
world.start(JOBS.find((j) => j.free)); view.setJob(world); show('menu');
if (navigator.maxTouchPoints > 0) setTouch(true);
requestAnimationFrame(frame);
if (window.digDebug) window.dig = { world, view, begin, show, tick, down, JOBS };  // the Mac self-test sets digDebug before the page loads
