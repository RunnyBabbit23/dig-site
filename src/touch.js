// On-screen joysticks and gestures for touch devices.
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const DEAD = 0.13;
// A dead zone on each axis keeps a straight push straight; the curve gives fine control near the middle.
const shape = (v) => { const a = Math.abs(v); return a < DEAD ? 0 : Math.sign(v) * ((a - DEAD) / (1 - DEAD)) ** 1.5; };
const capture = (el, id) => { try { el.setPointerCapture(id); } catch { /* the finger has already lifted */ } };

export class Stick {
  constructor(el) {
    this.el = el; this.knob = el.querySelector('i'); this.reset();
    el.addEventListener('pointerdown', (e) => { e.preventDefault(); if (this.id !== null) return; this.id = e.pointerId; this.ox = e.clientX; this.oy = e.clientY; this.rad = Math.max(36, (el.clientWidth - this.knob.offsetWidth) / 2); el.classList.add('held'); capture(el, e.pointerId); });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId !== this.id) return;
      const r = this.rad || 58;
      let dx = (e.clientX - this.ox) / r, dy = (e.clientY - this.oy) / r; const d = Math.hypot(dx, dy); if (d > 1.15) { dx *= 1.15 / d; dy *= 1.15 / d; }
      this.x = shape(clamp(dx, -1, 1)); this.y = shape(clamp(-dy, -1, 1)); this.knob.style.transform = `translate(${dx * r * 0.83}px,${dy * r * 0.83}px)`;
    });
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, (e) => { if (e.pointerId === this.id) this.reset(); });
  }
  reset() { this.id = null; this.x = this.y = 0; this.knob.style.transform = ''; this.el.classList.remove('held'); }
}

// Safari sends no click for a second finger while the first is on a stick, so game buttons act on touch.
export function press(el, fn) { el.addEventListener('pointerdown', (e) => { e.preventDefault(); fn(); }); }

// One finger or the mouse looks around, two fingers zoom.
export function look(el, drag, zoom) {
  const on = new Map(), gap = () => { const [a, b] = [...on.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
  el.addEventListener('pointerdown', (e) => { on.set(e.pointerId, { x: e.clientX, y: e.clientY }); capture(el, e.pointerId); });
  el.addEventListener('pointermove', (e) => {
    const p = on.get(e.pointerId); if (!p) return;
    if (on.size === 2) { const g = gap(); p.x = e.clientX; p.y = e.clientY; zoom(g / Math.max(gap(), 1)); return; }
    const dx = e.clientX - p.x, dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; if (on.size === 1) drag(dx, dy);
  });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) el.addEventListener(n, (e) => on.delete(e.pointerId));
}
