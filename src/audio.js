// Synthesised sound: diesel, hydraulics, digging, horn, alarms. No samples.
export class Sound {
  constructor() { this.on = true; this.ctx = null; }
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)();
    this.out = C.createGain(); this.out.gain.value = this.on ? 0.5 : 0; this.out.connect(C.destination);
    const buf = C.createBuffer(1, C.sampleRate * 2, C.sampleRate), d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const noise = (type, f, q) => { const s = C.createBufferSource(); s.buffer = buf; s.loop = true; const b = C.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; const g = C.createGain(); g.gain.value = 0; s.connect(b).connect(g).connect(this.out); s.start(); return { g: g.gain, f: b.frequency }; };
    const tone = (type, f, dest) => { const o = C.createOscillator(); o.type = type; o.frequency.value = f; o.connect(dest); o.start(); return o.frequency; };
    const low = C.createBiquadFilter(); low.type = 'lowpass'; low.frequency.value = 230; const eg = C.createGain(); eg.gain.value = 0; low.connect(eg).connect(this.out);
    this.eng = { g: eg.gain, cut: low.frequency, a: tone('sawtooth', 42, low), b: tone('square', 63, low), c: tone('sawtooth', 21, low) };
    const hg = C.createGain(); hg.gain.value = 0; hg.connect(this.out); this.hyd = { g: hg.gain, a: tone('triangle', 420, hg), b: tone('sine', 847, hg) };
    this.dig = noise('bandpass', 420, 0.8); this.pour = noise('bandpass', 1300, 0.5); this.gas = noise('highpass', 2500, 0.4); this.slosh = noise('bandpass', 680, 1.4);
    this.beepAt = 0;
  }
  toggle() { this.on = !this.on; if (this.ctx) this.out.gain.value = this.on ? 0.5 : 0; return this.on; }
  note(type, f0, f1, dur, vol, at = 0) {
    if (!this.ctx) return; const C = this.ctx, t = C.currentTime + at, o = C.createOscillator(), g = C.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + 0.012); g.gain.setValueAtTime(vol, t + dur * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + 0.02);
  }
  clank() { for (const f of [311, 523, 890, 1370]) this.note('triangle', f, f * 0.92, 0.22, 0.12); }
  horn() { this.note('sawtooth', 330, 328, 0.45, 0.16); this.note('sawtooth', 415, 413, 0.45, 0.13); }
  win() { [523, 659, 784, 1047].forEach((f, i) => this.note('triangle', f, f, 0.3, 0.22, i * 0.13)); }
  fail() { this.note('sawtooth', 220, 90, 0.9, 0.25); }
  update(world, ev, quiet) {
    if (!this.ctx) return; const t = this.ctx.currentTime, { ex } = world, v = ex.v, to = (p, x, k = 0.08) => p.setTargetAtTime(x, t, k);
    const flow = ex.flow(), low = ex.kind === 'dozer' ? 0.86 : 1; // the dozer's engine sits a little deeper
    const rev = low * (1 + flow * 0.22 - ex.effort * 0.13), q = quiet ? 0 : 1;
    to(this.eng.a, 42 * rev); to(this.eng.b, 63.4 * rev); to(this.eng.c, 21 * rev); to(this.eng.cut, 210 + 260 * flow + 200 * ex.effort); to(this.eng.g, q * (0.3 + 0.16 * ex.effort));
    to(this.hyd.g, q * flow * 0.028); to(this.hyd.a, 380 + 260 * flow - 120 * ex.effort); to(this.hyd.b, 770 + 500 * flow - 200 * ex.effort);
    to(this.dig.g, q * (ev.dug || ev.rip ? 0.35 : 0), 0.05); to(this.dig.f, ev.rip ? 250 : 420); // the ripper growls lower
    to(this.pour.g, q * (ev.pour ? 0.2 : 0), 0.08); to(this.gas.g, q * (world.state === 'failed' ? 0.4 : 0));
    to(this.slosh.g, q * (ev.splash ? 0.28 : 0), 0.06); to(this.slosh.f, ev.splash ? 520 + Math.random() * 340 : 680, 0.04);
    if (!quiet && v.left + v.right < -0.3 && t > this.beepAt) { this.beepAt = t + 0.9; this.note('square', 1180, 1180, 0.4, 0.05); }
  }
}
