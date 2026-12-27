// Dig Site simulation core. Pure JS: no DOM and no three.js, so it runs under node for tests.
// Axes: +X forward, +Y up, +Z right. Positive swing/yaw turns left (towards -Z). Metres, seconds, m³.

export const N = 301, S = 0.2, HALF = 30, CELL = S * S;
export const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const D2R = Math.PI / 180;
export const WATER = -2.3;
export const FINDS = [['bottle', 'Glass bottle, 1890s'], ['horseshoe', 'Iron horseshoe'], ['ammonite', 'Ammonite fossil'], ['strongbox', 'Rusted strongbox'], ['skull', 'Dinosaur skull']];
export const ROAD_Z = -7, RAIL_Z = 40;

// Shape of the undisturbed world, inside and outside the diggable square.
export function baseHeight(x, z) {
  const m = Math.max(Math.abs(x), Math.abs(z)), r = Math.hypot(x, z);
  const road = smooth(4, 14, Math.abs(z - ROAD_Z));
  const inner = smooth(13, 20, r) * (1 - smooth(24, 28, m)) * road;
  const outer = smooth(36, 110, r) * road * smooth(6, 22, Math.abs(z - RAIL_Z));
  return inner * 0.35 * (Math.sin(x * 0.45) * Math.cos(z * 0.38) + 0.5 * Math.sin(x * 0.9 + z * 0.7))
    + outer * (7 + 6 * Math.sin(x * 0.031 + 1) * Math.cos(z * 0.027) + 3 * Math.sin(x * 0.07 - z * 0.05));
}

export class Terrain {
  constructor() {
    this.h = new Float32Array(N * N);      // surface height
    this.orig = new Float32Array(N * N);   // height before any work
    this.loose = new Float32Array(N * N);  // thickness of loose spoil on top
    this.rip = new Float32Array(N * N);    // thickness of ripped ground under that: broken up, but still in place
    this.worn = new Float32Array(N * N);   // 0 grass .. 1 bare dirt
    this.dirty = null;                     // region the renderer must refresh
    this.active = null;                    // region that may still slump
    this.reset();
  }
  reset() {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i;
      this.h[k] = this.orig[k] = baseHeight(i * S - HALF, j * S - HALF);
      this.loose[k] = this.rip[k] = this.worn[k] = 0;
    }
    this.active = null;
    this.dirty = [0, 0, N - 1, N - 1];
  }
  index(x, z) {
    return clamp(Math.round((z + HALF) / S), 0, N - 1) * N + clamp(Math.round((x + HALF) / S), 0, N - 1);
  }
  height(x, z) {
    const u = (x + HALF) / S, v = (z + HALF) / S;
    if (u < 0 || v < 0 || u >= N - 1 || v >= N - 1) return baseHeight(x, z);
    const i = u | 0, j = v | 0, fu = u - i, fv = v - j, k = j * N + i, h = this.h;
    return (h[k] * (1 - fu) + h[k + 1] * fu) * (1 - fv) + (h[k + N] * (1 - fu) + h[k + N + 1] * fu) * fv;
  }
  touch(k, wake = true) {
    const i = k % N, j = (k / N) | 0;
    const grow = (r) => {
      if (!r) return [i, j, i, j];
      if (i < r[0]) r[0] = i; if (j < r[1]) r[1] = j;
      if (i > r[2]) r[2] = i; if (j > r[3]) r[3] = j;
      return r;
    };
    this.dirty = grow(this.dirty);
    if (wake) this.active = grow(this.active);
  }
  cut(k, d) {
    this.h[k] -= d;
    this.peel(k, d);
    this.worn[k] = 1;
    this.touch(k);
  }
  // Take d off the top layers: loose soil first, then ripped ground.
  peel(k, d) {
    const l = Math.min(d, this.loose[k]); this.loose[k] -= l;
    if (d > l) this.rip[k] = Math.max(0, this.rip[k] - (d - l));
  }
  // Undug ground within d of the surface.
  solid(k, d) { return Math.max(0, d - this.loose[k] - this.rip[k]); }
  // Drop vol m³ of loose soil in a soft circular footprint. Conserves volume exactly.
  add(x, z, vol, radius = 0.35) {
    const lim = HALF - 1;
    x = clamp(x, -lim, lim); z = clamp(z, -lim, lim);
    const ci = Math.round((x + HALF) / S), cj = Math.round((z + HALF) / S), R = Math.ceil(radius / S);
    let sum = 0;
    const cells = [];
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      if (i < 0 || j < 0 || i >= N || j >= N) continue;
      const w = 1 - Math.hypot(i * S - HALF - x, j * S - HALF - z) / (radius + S);
      if (w > 0) { cells.push(j * N + i, w); sum += w; }
    }
    for (let c = 0; c < cells.length; c += 2) {
      const k = cells[c], d = (vol * cells[c + 1]) / sum / CELL;
      this.h[k] += d; this.loose[k] += d; this.worn[k] = 1;
      this.touch(k);
    }
  }
  // Angle-of-repose relaxation. Spoil settles near 33 degrees; undug ground holds near-vertical walls;
  // below the water table, saturated mud oozes flatter and wet banks slough in.
  slump() {
    const r = this.active;
    if (!r) return;
    this.active = null;
    const { h, loose } = this;
    const i0 = Math.max(1, r[0] - 1), j0 = Math.max(1, r[1] - 1), i1 = Math.min(N - 2, r[2] + 1), j1 = Math.min(N - 2, r[3] + 1);
    const nb = [1, N, N + 1, N - 1], ds = [S, S, S * Math.SQRT2, S * Math.SQRT2];
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i;
      for (let n = 0; n < 4; n++) {
        let a = k, b = k + nb[n];
        if (h[a] < h[b]) { const t = a; a = b; b = t; }
        const wet = clamp((WATER + 0.55 - h[b]) / 0.5, 0, 1);
        const diff = h[a] - h[b], soft = (0.65 - 0.5 * wet) * ds[n], hard = (8 - 6.85 * wet) * ds[n];
        let mv = 0;
        if (diff > hard) mv = (diff - hard) * (0.25 + 0.1 * wet);
        if (loose[a] > 0.004 && diff > soft + 0.004) mv = Math.max(mv, Math.min((diff - soft) * (0.22 + 0.12 * wet), loose[a]));
        if (mv > 0.0008) {
          h[a] -= mv; this.peel(a, mv);
          h[b] += mv; loose[b] += mv; this.worn[a] = this.worn[b] = 1;
          this.touch(a); this.touch(b);
        }
      }
    }
  }
  volume() { let v = 0; for (let k = 0; k < N * N; k++) v += this.h[k]; return v * CELL; }
}

// ---------------------------------------------------------------- dump truck
export const BED = { x0: -3.4, x1: 1.4, z: 1.15, floor: 1.25, top: 2.15, nx: 16, nz: 8 };
export const TRUCK_CAP = 7;
const TRUCK_BOXES = [
  [-3.5, 3.5, 0.45, 1.25, -1.25, 1.25],
  [-3.55, -3.4, 1.2, 2.15, -1.25, 1.25],
  [1.4, 1.55, 1.2, 2.45, -1.25, 1.25],
  [-3.5, 1.5, 1.2, 2.15, -1.27, -1.13],
  [-3.5, 1.5, 1.2, 2.15, 1.13, 1.27],
  [1.7, 3.5, 1.2, 2.95, -1.2, 1.2],
];
export class Truck {
  constructor(terrain) {
    this.t = terrain; this.g = new Float32Array(BED.nx * BED.nz);
    this.stop = 1; this.z = ROAD_Z; this.hauled = 0; this.trips = 0;
    this.arrive();
  }
  arrive() { this.g.fill(0); this.load = 0; this.x = -70; this.v = 0; this.phase = 'in'; this.y = 0; this.pitch = 0; }
  send() { if (this.phase === 'wait' && this.load > 0.3) { this.phase = 'out'; return true; } return false; }
  step(dt, machines) {
    let want = 0;
    if (this.phase === 'in') {
      const d = this.stop - this.x;
      want = Math.min(11, Math.sqrt(Math.max(0, d) * 4));
      if (d < 0.05) { this.phase = 'wait'; want = 0; this.v = 0; }
    } else if (this.phase === 'out') {
      want = 11;
      if (this.x > 80) { this.hauled += this.load; this.trips++; this.arrive(); this.x = -85; }
    }
    for (const m of machines) { // never run a machine over
      const gap = m.x - this.x, side = m.kind === 'dozer' ? 4.8 : 3.4;
      if (Math.abs(m.z - this.z) < side && gap > 0 && gap < 9) want = 0;
    }
    this.v += clamp(want - this.v, -7 * dt, 2.6 * dt);
    this.x += this.v * dt;
    const f = this.t.height(this.x + 2.3, this.z), b = this.t.height(this.x - 2.4, this.z);
    this.y += ((f + b) / 2 - this.y) * Math.min(1, dt * 8);
    this.pitch += (Math.atan2(f - b, 4.7) - this.pitch) * Math.min(1, dt * 8);
  }
  overBed(x, y, z) {
    const lx = x - this.x, lz = z - this.z;
    if (lx < BED.x0 || lx > BED.x1 || Math.abs(lz) > BED.z) return false;
    return y - this.y <= BED.floor + this.g[this.cell(lx, lz)];
  }
  cell(lx, lz) {
    const i = clamp(((lx - BED.x0) / (BED.x1 - BED.x0) * BED.nx) | 0, 0, BED.nx - 1);
    const j = clamp(((lz + BED.z) / (2 * BED.z) * BED.nz) | 0, 0, BED.nz - 1);
    return j * BED.nx + i;
  }
  add(x, z, vol) {
    const area = (BED.x1 - BED.x0) * 2 * BED.z / (BED.nx * BED.nz);
    this.g[this.cell(x - this.x, z - this.z)] += vol / area;
    this.load += vol;
  }
  relax() {
    const { nx, nz } = BED, g = this.g;
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      for (const b of [i < nx - 1 ? k + 1 : -1, j < nz - 1 ? k + nx : -1]) {
        if (b < 0) continue;
        const d = g[k] - g[b], lim = 0.15;
        if (Math.abs(d) > lim) { const m = (d - Math.sign(d) * lim) * 0.2; g[k] -= m; g[b] += m; }
      }
    }
  }
  // How deep a point is inside the truck's bodywork (0 when clear).
  pen(x, y, z) {
    const lx = x - this.x, ly = y - this.y, lz = z - this.z;
    if (Math.abs(lx) > 4 || Math.abs(lz) > 1.4) return 0;
    let p = 0;
    for (const b of TRUCK_BOXES) {
      const d = Math.min(lx - b[0], b[1] - lx, ly - b[2], b[3] - ly, lz - b[4], b[5] - lz);
      if (d > p) p = d;
    }
    return p;
  }
}

// ---------------------------------------------------------------- excavator
export const GEO = { px: 0.35, py: 1.95, boom: 5.7, stick: 2.9, tip: 1.4, width: 1.2, cap: 1.15 };
export const LIMITS = {
  boom: [-48 * D2R, 62 * D2R],
  stick: [-152 * D2R, -32 * D2R],
  bucket: [-125 * D2R, 38 * D2R],
};
const SPEED = { swing: 0.85, boom: 0.5, stick: 0.72, bucket: 1.2, track: 1.35 };
// bucket shell in bucket-local coordinates: teeth, floor, heel, back
export const SHELL = [[1.4, 0], [1.12, 0.34], [0.75, 0.62], [0.3, 0.6]];
const FLOOR = [];
for (let s = 0; s < SHELL.length - 1; s++) for (let i = 0; i < 4; i++) {
  const t = i / 4; FLOOR.push([SHELL[s][0] * (1 - t) + SHELL[s + 1][0] * t, SHELL[s][1] * (1 - t) + SHELL[s + 1][1] * t]);
}
const JOINTS = ['swing', 'boom', 'stick', 'bucket'];

// What the two machines share: sitting on the ground, and the marks their tracks leave.
class Tracked {
  settle(k) {
    // Least-squares plane under both tracks, eased so the machine rocks rather than snaps.
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), g = this.gauge;
    let sum = 0, fs = 0, rs = 0, ff = 0, rr = 0;
    for (let a = -2; a <= 2; a++) for (const b of [-g, g]) {
      const f = a * this.pitchArm, h = this.t.height(this.x + c * f + s * b, this.z - s * f + c * b);
      sum += h; fs += h * f; rs += h * b; ff += f * f; rr += b * b;
    }
    this.y += (sum / 10 - this.y) * k;
    this.sx += (fs / ff + this.lift0 - this.sx) * k;
    this.sz += (rs / rr - this.sz) * k;
    this.basis(this);
  }
  basis(p) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), nf = Math.hypot(1, this.sx);
    const f = [c / nf, this.sx / nf, -s / nf];
    let r = [s, this.sz, c];
    const d = r[0] * f[0] + r[1] * f[1] + r[2] * f[2];
    r = r.map((v, i) => v - f[i] * d);
    const nr = Math.hypot(...r); r = r.map((v) => v / nr);
    this.f = f; this.r = r;
    this.u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
  }
  wear(dt) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), g = this.gauge;
    for (const a of [-1.8, 0, 1.8]) for (const b of [-g - 0.15, -g + 0.05, -g + 0.25, g - 0.25, g - 0.05, g + 0.15]) {
      const i = this.t.index(this.x + c * a + s * b, this.z - s * a + c * b);
      if (this.t.worn[i] < 0.7) { this.t.worn[i] = Math.min(0.7, this.t.worn[i] + dt * 0.8); this.t.touch(i, false); }
    }
  }
  // Too near the other machine, and getting nearer?
  crowds(other, x, z) {
    if (!other) return false;
    const d = Math.hypot(x - other.x, z - other.z);
    return d < 5.6 && d < Math.hypot(this.x - other.x, this.z - other.z);
  }
}

export class Excavator extends Tracked {
  constructor(terrain) {
    super(); this.kind = 'excavator'; this.gauge = 1.15; this.pitchArm = 0.9;
    this.t = terrain;
    this.v = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0 };
    this.reset();
  }
  reset(x = 0, z = 0, yaw = 0) {
    Object.assign(this, { x, z, yaw, swing: 0, boom: 38 * D2R, stick: -112 * D2R, bucket: -60 * D2R });
    for (const k in this.v) this.v[k] = 0;
    this.load = 0; this.distL = 0; this.distR = 0; this.effort = 0; this.contact = 0; this.lift0 = 0;
    this.y = this.t.height(x, z); this.sx = 0; this.sz = 0;
    this.settle(1);
  }
  flow() { const v = this.v; return Math.min(1, (Math.abs(v.boom) / 0.5 + Math.abs(v.stick) / 0.72 + Math.abs(v.bucket) / 1.2 + Math.abs(v.swing) / 0.85 + (Math.abs(v.left) + Math.abs(v.right)) / 2.7) / 2.2); }
  pose() { return { x: this.x, z: this.z, yaw: this.yaw, swing: this.swing, boom: this.boom, stick: this.stick, bucket: this.bucket }; }
  // Forward kinematics: returns helpers to place house-local points in the world for pose p.
  fk(p) {
    if (p.yaw !== this.yaw) this.basis(p);
    const { f, u, r } = this, y0 = this.y;
    if (p.yaw !== this.yaw) this.basis(this);
    const cs = Math.cos(p.swing), ss = Math.sin(p.swing);
    const world = (px, py, pz) => {
      const cx = px * cs + pz * ss, cz = -px * ss + pz * cs;
      return [p.x + f[0] * cx + u[0] * py + r[0] * cz, y0 + f[1] * cx + u[1] * py + r[1] * cz, p.z + f[2] * cx + u[2] * py + r[2] * cz];
    };
    const a1 = p.boom, a2 = a1 + p.stick, a3 = a2 + p.bucket;
    const p1 = [GEO.px + GEO.boom * Math.cos(a1), GEO.py + GEO.boom * Math.sin(a1)];
    const p2 = [p1[0] + GEO.stick * Math.cos(a2), p1[1] + GEO.stick * Math.sin(a2)];
    const c3 = Math.cos(a3), s3 = Math.sin(a3);
    const bkt = (q) => [p2[0] + q[0] * c3 - q[1] * s3, p2[1] + q[0] * s3 + q[1] * c3];
    return { world, p1, p2, a1, a2, a3, bkt };
  }
  tip(p = this) { const k = this.fk(p), t = k.bkt([GEO.tip, 0]); return k.world(t[0], t[1], 0); }
  // Obstruction measure used to block moves through the truck, own undercarriage, or ground (arm only).
  pen(p, truck, other) {
    const k = this.fk(p); let sum = 0;
    const own = (q) => {
      const cx = q[0] * Math.cos(p.swing), cz = -q[0] * Math.sin(p.swing);
      const box = Math.min(2.35 - Math.abs(cx), 1.6 - Math.abs(cz), 1.15 - q[1], q[1] + 0.25);
      return Math.max(0, box, Math.min(1.75 - q[0], q[1] - 0.6));
    };
    for (const s of SHELL) {
      const q = k.bkt(s); sum += own(q);
      if (truck) for (const z of [-0.6, 0, 0.6]) sum += truck.pen(...k.world(q[0], q[1], z));
      if (other) for (const z of [-0.6, 0, 0.6]) sum += other.pen(...k.world(q[0], q[1], z));
    }
    const mid = [(k.p1[0] + k.p2[0]) / 2, (k.p1[1] + k.p2[1]) / 2];
    const bm = [(GEO.px + k.p1[0]) / 2 - Math.sin(k.a1) * 0.4, (GEO.py + k.p1[1]) / 2 + Math.cos(k.a1) * 0.4];
    for (const q of [k.p2, mid, k.p1, bm]) {
      const w = k.world(q[0], q[1], 0);
      sum += Math.max(0, this.t.height(w[0], w[2]) + 0.15 - w[1]);
      if (truck) sum += truck.pen(...w);
    }
    sum += Math.max(0, 1.7 - k.p2[0]);
    return sum;
  }
  // Soil columns standing above the bucket shell in pose p.
  overlap(p) {
    const k = this.fk(p), cells = new Map(), { h } = this.t; let vol = 0, soft = 0;
    for (const s of FLOOR) {
      const q = k.bkt(s);
      for (let l = -4; l <= 4; l++) {
        const w = k.world(q[0], q[1], l * 0.14), i = this.t.index(w[0], w[2]), o = cells.get(i);
        if (h[i] > w[1] && (o === undefined || w[1] < o)) cells.set(i, w[1]);
      }
    }
    for (const [i, y] of cells) { const d = h[i] - y; vol += d; soft += d - this.t.solid(i, d); }
    return { cells, vol: vol * CELL, soft: vol > 0 ? soft / vol : 0 };
  }
  step(dt, inp, truck, other) {
    const ev = {}, v = this.v, fine = inp.fine ? 0.35 : 1;
    const ease = (k, target, up, down) => {
      const rate = Math.abs(target) > Math.abs(v[k]) && target * v[k] >= 0 ? up : down;
      v[k] += clamp(target - v[k], -rate * dt, rate * dt);
    };
    const heavy = 1 - 0.18 * (this.load / GEO.cap);
    ease('swing', inp.swing * SPEED.swing * fine * heavy, 1.3, 2.4);
    ease('boom', inp.boom * SPEED.boom * fine * (inp.boom > 0 ? heavy : 1.15), 2.6, 4);
    ease('stick', inp.stick * SPEED.stick * fine, 4, 6);
    ease('bucket', inp.bucket * SPEED.bucket * fine, 7, 10);
    ease('left', inp.left * SPEED.track * fine, 2, 4);
    ease('right', inp.right * SPEED.track * fine, 2, 4);

    const old = this.pose(), next = this.pose();
    for (const j of JOINTS) {
      next[j] += v[j] * dt;
      if (LIMITS[j]) { const c = clamp(next[j], ...LIMITS[j]); if (c !== next[j]) { next[j] = c; v[j] = 0; } }
    }
    const fwd = (v.left + v.right) / 2, turn = (v.right - v.left) / 2.3;
    if (fwd || turn) {
      next.yaw += turn * dt;
      const nx = next.x + Math.cos(next.yaw) * fwd * dt, nz = next.z - Math.sin(next.yaw) * fwd * dt;
      const gap = (x, z) => !truck ? 9 : Math.hypot(Math.max(0, Math.abs(x - truck.x) - 3.5), Math.max(0, Math.abs(z - truck.z) - 1.25));
      const steep = this.sx * Math.sign(fwd) > 0.62;
      if (gap(nx, nz) < 2.4 && gap(nx, nz) < gap(next.x, next.z)) { v.left = v.right = 0; ev.bump = true; }
      else if (this.crowds(other, nx, nz)) { v.left = v.right = 0; ev.crowd = true; }
      else if (Math.max(Math.abs(nx), Math.abs(nz)) > HALF - 4 && Math.hypot(nx, nz) > Math.hypot(next.x, next.z)) v.left = v.right = 0;
      else if (steep) v.left = v.right = 0;
      else { next.x = nx; next.z = nz; }
    }

    // Hard obstructions: keep whichever joint motions are clear.
    const pen0 = this.pen(old, truck, other);
    if (this.pen(next, truck, other) > pen0 + 1e-5) {
      const ok = { ...old, x: next.x, z: next.z, yaw: next.yaw }; let pen = this.pen(ok, truck, other);
      if (pen > pen0 + 1e-5) { ok.x = old.x; ok.z = old.z; ok.yaw = old.yaw; pen = pen0; v.left = v.right = 0; }
      for (const j of JOINTS) {
        const keep = ok[j]; ok[j] = next[j];
        const p = this.pen(ok, truck, other);
        if (p > pen + 1e-5) { ok[j] = keep; if (Math.abs(v[j]) > 0.25) ev.clank = true; v[j] *= 0.2; } else pen = p;
      }
      Object.assign(next, ok);
    }

    // Soil: work out what the bucket would have to move, and slow the hydraulics to match.
    const kOld = this.fk(old), kNew = this.fk(next);
    const qa = kOld.bkt([GEO.tip, 0]), qb = kNew.bkt([GEO.tip, 0]);
    const ta = kOld.world(qa[0], qa[1], 0), tb = kNew.world(qb[0], qb[1], 0);
    const mv = [tb[0] - ta[0], tb[1] - ta[1], tb[2] - ta[2]], len = Math.hypot(...mv);
    let effort = 0;
    if (len > 1e-6) {
      const at = (q) => kNew.world(q[0], q[1], 0);
      const t0 = at(kNew.bkt([0.4, 0])), to = at(kNew.bkt([0.4, -1]));
      const open = [to[0] - t0[0], to[1] - t0[1], to[2] - t0[2]], along = [(tb[0] - t0[0]), (tb[1] - t0[1]), (tb[2] - t0[2])];
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const digging = dot(mv, open) > 0.05 * len || dot(mv, along) > 0.35 * len;
      let o = this.overlap(next);
      if (o.vol > 1e-6) {
        const room = GEO.cap - this.load, fills = digging && room > 0.002;
        const q = (fills ? 0.95 + 0.9 * o.soft : 0.3 + 0.5 * o.soft) * dt;
        effort = clamp(o.vol / q, 0, 1);
        if (o.vol > q) {
          const s = Math.max(0.03, q / o.vol);
          for (const j in next) next[j] = old[j] + (next[j] - old[j]) * s;
          o = this.overlap(next);
        }
        let got = 0;
        for (const [i, y] of o.cells) { const d = this.t.h[i] - y; got += d * CELL; this.t.cut(i, d); }
        const take = fills ? Math.min(got, room) : 0;
        this.load += take; ev.dug = got; ev.took = take; this.contact = 0.3;
        const rest = got - take;
        if (rest > 0) {
          const dir = digging ? open : mv, hl = Math.hypot(dir[0], dir[2]);
          if (hl > 0.3 * Math.hypot(...dir)) this.t.add(tb[0] + dir[0] / hl * 0.9, tb[2] + dir[2] / hl * 0.9, rest, 0.6);
          else for (const [a, b] of [[1.3, 0], [-1.3, 0], [0, 1.3], [0, -1.3]]) this.t.add(tb[0] + a, tb[2] + b, rest / 4, 0.5);
        }
      }
    }
    this.contact = Math.max(0, this.contact - dt);
    this.effort += (effort - this.effort) * Math.min(1, dt * 10);
    // Pressing down hard lifts the front of the machine a touch.
    this.lift0 += ((effort > 0.9 && inp.boom < 0 ? 0.045 : 0) - this.lift0) * Math.min(1, dt * 4);

    const dl = (next.x - old.x) * Math.cos(next.yaw) - (next.z - old.z) * Math.sin(next.yaw), dy = next.yaw - old.yaw;
    this.distL += dl - dy * 1.15; this.distR += dl + dy * 1.15;
    Object.assign(this, next);
    if (Math.abs(dl) + Math.abs(dy) > 1e-6) this.wear(dt);
    this.settle(Math.min(1, dt * 7));
    return ev;
  }
}

// ---------------------------------------------------------------- bulldozer
// The blade works directly on the terrain. Soil in its way is cut to the cutting edge and set down just
// ahead, so the heap, the spill round the blade's ends and the windrows all come from the slumping above.
export const DOZ = { bx: 2.75, width: 3.4, height: 1.15, lift: [-0.5, 1.0], tilt: [-0.17, 0.17], cap: 4 };
// Ripper: a beam on parallel arms behind the tank, with three shanks. `rip` is the height of the points.
export const RIP = { px: -1.95, py: 0.8, arm: 0.85, shank: 0.75, toe: 0.12, up: 0.6, down: -0.5, z: [-0.85, 0, 0.85], reach: 0.45, speed: 0.6 };
export const ripX = (rip) => RIP.px + RIP.toe - Math.sqrt(RIP.arm ** 2 - (rip + RIP.shank - RIP.py) ** 2);
const DSPEED = { fwd: 2.1, back: 2.5, lift: 0.55, tilt: 0.22 };
export class Bulldozer extends Tracked {
  constructor(terrain) {
    super(); this.kind = 'dozer'; this.gauge = 1.0; this.pitchArm = 0.7; this.t = terrain;
    this.v = { left: 0, right: 0, lift: 0, tilt: 0, rip: 0 }; this.swing = 0; this.col = new Float32Array(18);
    this.reset();
  }
  reset(x = 0, z = 0, yaw = 0) {
    Object.assign(this, { x, z, yaw, lift: 0.35, tilt: 0, hold: null, rip: RIP.up, ripTo: null, ripDepth: 0, bite: 0, load: 0, peak: 0, distL: 0, distR: 0, effort: 0, lift0: 0, sx: 0, sz: 0, way: 1 });
    for (const k in this.v) this.v[k] = 0;
    this.y = this.t.height(x, z); this.settle(1);
  }
  flow() { const v = this.v; return Math.min(1, (Math.abs(v.lift) / 0.55 + Math.abs(v.tilt) / 0.22 + Math.abs(v.rip) / RIP.speed) * 0.35 + (Math.abs(v.left) + Math.abs(v.right)) / 5); }
  tip() { const { f, u } = this; return [0, 1, 2].map((i) => [this.x, this.y, this.z][i] + f[i] * DOZ.bx + u[i] * this.lift); }
  // Blade height that sits at world height y.
  liftFor(y) { return (y - this.y - this.f[1] * DOZ.bx) / this.u[1]; }
  // Auto grade: keep the cutting edge level at the height it has now.
  toggleHold() { this.hold = this.hold === null ? this.tip()[1] : null; return this.hold !== null; }
  pen(x, y, z) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), dx = x - this.x, dz = z - this.z, a = c * dx - s * dz, b = s * dx + c * dz;
    return Math.max(0, Math.min(a + 2.9, 3.1 - a, 1.7 - Math.abs(b), y - this.y + 0.2, 2.9 - (y - this.y)));
  }
  // Drop the ripper all the way in, or lift it clear.
  toggleRip() { this.ripTo = (this.ripTo ?? this.rip) > 0 ? RIP.down : RIP.up; return this.ripTo < 0; }
  // Where a ripper point is, `ahead` metres in front of itself.
  point(z, ahead = 0) { const a = ripX(this.rip) + ahead, { f, u, r } = this; return [0, 1, 2].map((i) => [this.x, this.y, this.z][i] + f[i] * a + u[i] * this.rip + r[i] * z); }
  // Break the ground round each point, shallower between the shanks. It stays where it is, but the blade or a
  // bucket then takes it like loose soil. Each shank also throws up a furrow. Returns the volume broken.
  tear() {
    const { t } = this, c = Math.cos(this.yaw), s = Math.sin(this.yaw), R = RIP.reach; let vol = 0; this.ripDepth = 0;
    for (const z of RIP.z) {
      const [x, y, w] = this.point(z), deep = t.height(x, w) - y; this.ripDepth = Math.max(this.ripDepth, deep);
      if (deep < 0.03 || Math.max(Math.abs(x), Math.abs(w)) > HALF - 1) continue;
      const ci = Math.round((x + HALF) / S), cj = Math.round((w + HALF) / S);
      for (let j = cj - 3; j <= cj + 3; j++) for (let i = ci - 3; i <= ci + 3; i++) {
        const dx = i * S - HALF - x, dz = j * S - HALF - w, a = c * dx - s * dz, b = s * dx + c * dz;
        if (Math.abs(a) > 0.15 || Math.abs(b) > R) continue;
        const k = j * N + i, d = t.solid(k, t.h[k] - y - 0.3 * deep * Math.abs(b) / R);
        if (d < 0.005) continue;
        t.rip[k] += d; t.worn[k] = 1; t.touch(k); vol += d * CELL;
        if (Math.abs(b) > 0.1) continue;
        const f = Math.min(0.1, d * (0.16 + 0.12 * Math.random())); t.cut(k, f);
        for (const e of [-0.24, 0.24]) t.add(x + c * a + s * (b + e), w - s * a + c * (b + e), f * CELL / 2, 0.12);
      }
    }
    return vol;
  }
  // Soil standing above the cutting edge, in a strip along the blade.
  strip(p) {
    const c = Math.cos(p.yaw), s = Math.sin(p.yaw), { h } = this.t, { f, u, r } = this;
    const y0 = this.y + f[1] * DOZ.bx + u[1] * p.lift, roll = r[1] + p.tilt, half = DOZ.width / 2;
    const bx = p.x + c * DOZ.bx, bz = p.z - s * DOZ.bx, cells = [], R = half + 0.4;
    const i0 = Math.max(1, Math.ceil((bx - R + HALF) / S)), i1 = Math.min(N - 2, Math.floor((bx + R + HALF) / S));
    const j0 = Math.max(1, Math.ceil((bz - R + HALF) / S)), j1 = Math.min(N - 2, Math.floor((bz + R + HALF) / S));
    let hard = 0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const dx = i * S - HALF - bx, dz = j * S - HALF - bz, a = c * dx - s * dz, b = s * dx + c * dz;
      if (Math.abs(a) > 0.22 || Math.abs(b) > half) continue;
      const k = j * N + i, d = h[k] - (y0 + b * roll);
      if (d > 0) { cells.push(k, d, b); hard += this.t.solid(k, d); }
    }
    return { cells, hard: hard * CELL, bx, bz, c, s, y0, roll };
  }
  // Loose soil heaped ahead of the blade: what the machine is pushing.
  heap(q) {
    let v = 0;
    for (let a = 0.3; a < 2.4; a += S) for (let b = -1.6; b <= 1.61; b += S) {
      const k = this.t.index(q.bx + q.c * a + q.s * b, q.bz - q.s * a + q.c * b);
      v += clamp(this.t.h[k] - (q.y0 + b * q.roll), 0, this.t.loose[k]);
    }
    return v * CELL;
  }
  step(dt, inp, truck, other) {
    const ev = {}, v = this.v;
    const ease = (k, target, up, down) => { const rate = Math.abs(target) > Math.abs(v[k]) && target * v[k] >= 0 ? up : down; v[k] += clamp(target - v[k], -rate * dt, rate * dt); };
    // Solid ground ahead of the points holds the machine back; ground that is already ripped lets it run.
    const inGround = this.ripDepth > 0.03; let bite = 0;
    if (inGround) for (const z of RIP.z) { const [x, y, w] = this.point(z, 0.3); bite += this.t.solid(this.t.index(x, w), Math.max(0, this.t.height(x, w) - y)) / 1.5; }
    this.bite += (bite - this.bite) * Math.min(1, dt * 6);
    const drag = 1 / (1 + 1.1 * (this.load / DOZ.cap) ** 2 + 0.8 * this.bite), pace = (x = 0) => x * (x > 0 ? DSPEED.fwd * drag : DSPEED.back);
    let L = inp.left || 0, R = inp.right || 0;
    if (inGround) {
      // Shanks only pull forwards. Backing up lifts them out first, and they fight a tight turn.
      if (L + R < -0.1) { if (this.ripTo !== RIP.up) ev.stow = true; this.ripTo = RIP.up; L = R = 0; }
      const m = (L + R) / 2, k = 1 - 0.65 * Math.min(1, this.ripDepth / 0.3); L = m + (L - m) * k; R = m + (R - m) * k;
    }
    ease('left', pace(L), 2.2, 4.5); ease('right', pace(R), 2.2, 4.5);
    if (inp.rip && !ev.stow) this.ripTo = null;
    ease('rip', this.ripTo === null ? (inp.rip || 0) * RIP.speed : clamp((this.ripTo - this.rip) * 8, -1, 1) * RIP.speed, 3, 5);
    ease('lift', (inp.lift || 0) * DSPEED.lift, 3, 5); ease('tilt', (inp.tilt || 0) * DSPEED.tilt, 1.5, 3);

    const old = { x: this.x, z: this.z, yaw: this.yaw, lift: this.lift, tilt: this.tilt }, next = { ...old };
    this.rip = clamp(this.rip + v.rip * dt, RIP.down, RIP.up);
    if (this.hold !== null) {
      this.hold += v.lift * dt;
      const want = this.liftFor(this.hold); // stop the set height running away from what the blade can reach
      this.hold += (clamp(want, DOZ.lift[0], DOZ.lift[1]) - want) * this.u[1];
      next.lift += clamp(this.liftFor(this.hold) - next.lift, -1.6 * dt, 1.6 * dt);
      next.tilt += clamp(-this.r[1] - next.tilt, -0.6 * dt, 0.6 * dt); v.tilt = 0;
    } else { next.lift += v.lift * dt; next.tilt += v.tilt * dt; }
    for (const j of ['lift', 'tilt']) { const c = clamp(next[j], ...DOZ[j]); if (c !== next[j]) { next[j] = c; v[j] = 0; } }

    const fwd = (v.left + v.right) / 2, turn = (v.right - v.left) / (2 * this.gauge);
    if (fwd || turn) {
      next.yaw += turn * dt;
      const c = Math.cos(next.yaw), s = Math.sin(next.yaw), nx = next.x + c * fwd * dt, nz = next.z - s * fwd * dt;
      // Clearance from the truck at the middle, the blade's ends and the back corners.
      const gap = (p) => { let g = 9; if (truck) for (const [a, b] of [[0, 0], [3, -1.7], [3, 0], [3, 1.7], [-2.9, -1.2], [-2.9, 1.2]]) {
        const C = Math.cos(p.yaw), D = Math.sin(p.yaw), x = p.x + C * a + D * b, z = p.z - D * a + C * b;
        g = Math.min(g, Math.hypot(Math.max(0, Math.abs(x - truck.x) - 3.6), Math.max(0, Math.abs(z - truck.z) - 1.35)));
      } return g; };
      const to = { x: nx, z: nz, yaw: next.yaw }, near = gap(to);
      if (near < 0.4 && near <= gap(old)) { v.left = v.right = 0; next.yaw = old.yaw; ev.bump = true; }
      else if (this.crowds(other, nx, nz)) { v.left = v.right = 0; next.yaw = old.yaw; ev.crowd = true; }
      else if (Math.max(Math.abs(nx), Math.abs(nz)) > HALF - 5 && Math.hypot(nx, nz) > Math.hypot(old.x, old.z)) v.left = v.right = 0;
      else if (this.sx * Math.sign(fwd) > 0.6) v.left = v.right = 0;
      else { next.x = nx; next.z = nz; }
    }
    if (Math.abs(fwd) > 0.05) this.way = Math.sign(fwd);

    // Undug ground resists the cutting edge: past what the engine can shear, the machine slows and the tracks slip.
    const q0 = 0.55 * dt; let q = this.strip(next), strain = q.hard / q0;
    if (strain > 1) { const k = Math.max(0.03, 1 / strain); for (const j in next) next[j] = old[j] + (next[j] - old[j]) * k; q = this.strip(next); }
    const col = this.col.fill(0), n = q.cells; let got = 0;
    for (let i = 0; i < n.length; i += 3) { this.t.cut(n[i], n[i + 1]); got += n[i + 1]; col[Math.round((n[i + 2] + 1.7) / S)] += n[i + 1] * CELL; }
    if (got > 0) for (let i = 0; i < 18; i++) {
      if (!col[i]) continue;
      // Set it down against the blade, or further out once the heap there tops the blade.
      const b = i * S - 1.7, top = q.y0 + b * q.roll + DOZ.height; let a = 0.55;
      const at = () => [q.bx + this.way * q.c * a + q.s * b, q.bz - this.way * q.s * a + q.c * b];
      while (a < 2.2 && this.t.height(...at()) > top) a += S;
      this.t.add(...at(), col[i], 0.15);
    }
    const moved = Math.hypot(next.x - old.x, next.z - old.z) + Math.abs(next.yaw - old.yaw);
    if (got > 0 && moved > 1e-5) { ev.dug = got * CELL; ev.took = 0; }
    // Count each heap once, when it's left behind.
    this.load = this.heap(q); this.peak = Math.max(this.peak, this.load);
    if (this.load < this.peak * 0.4 && this.peak > 0.2) { ev.took = this.peak; this.peak = this.load; }
    const effort = Math.abs(fwd) + Math.abs(turn) > 0.05 ? clamp(Math.max(strain, this.load / DOZ.cap, this.bite * 1.8), 0, 1) : 0;
    this.effort += (effort - this.effort) * Math.min(1, dt * 8);
    // Track travel follows the engine, not the ground, so a stalled push visibly spins them.
    this.distL += v.left * dt; this.distR += v.right * dt;
    Object.assign(this, next);
    if (moved > 1e-6) this.wear(dt);
    this.settle(Math.min(1, dt * 7));
    ev.rip = this.tear();
    return ev;
  }
}

// ---------------------------------------------------------------- airborne soil
const MAXP = 1400, CLOD = 0.012;
export class Clods {
  constructor() { this.p = new Float32Array(MAXP * 7); this.n = 0; this.acc = 0; }
  emit(ex, vol) {
    this.acc += vol;
    while (this.acc >= CLOD) {
      this.acc -= CLOD;
      const k = ex.fk(ex), t = 0.55 + Math.random() * 0.8, q = k.bkt([t, -0.05 - Math.random() * 0.15]);
      const w = k.world(q[0], q[1], (Math.random() - 0.5) * GEO.width * 0.85);
      if (this.n >= MAXP) { ex.t.add(w[0], w[2], CLOD); continue; }
      this.p.set([w[0], w[1], w[2], (Math.random() - 0.5) * 0.7, -0.4, (Math.random() - 0.5) * 0.7, CLOD], this.n++ * 7);
    }
  }
  step(dt, terrain, truck, onLand) {
    const p = this.p;
    for (let n = this.n - 1; n >= 0; n--) {
      const o = n * 7;
      p[o + 4] -= 9.81 * dt;
      p[o] += p[o + 3] * dt; p[o + 1] += p[o + 4] * dt; p[o + 2] += p[o + 5] * dt;
      let hit = false;
      const gy = terrain.height(p[o], p[o + 2]);
      if (truck && truck.overBed(p[o], p[o + 1], p[o + 2])) { truck.add(p[o], p[o + 2], p[o + 6]); hit = 'truck'; }
      else if (p[o + 1] <= gy) { terrain.add(p[o], p[o + 2], p[o + 6]); hit = gy < WATER ? 'water' : 'ground'; }
      if (hit) { onLand && onLand(p[o], hit === 'water' ? WATER : p[o + 1], p[o + 2], hit); this.n--; p.copyWithin(o, this.n * 7, this.n * 7 + 7); }
    }
  }
  volume() { return this.n * CLOD + this.acc; }
}

// ---------------------------------------------------------------- jobs
const rect = (x0, x1, z0, z1, target) => ({ x0, x1, z0, z1, target });
export const JOBS = [
  { id: 'load', name: 'First Shift', blurb: 'Load a dump truck from the stockpile.', goal: 'Load and send 1 truck (7 m³)', par: 240, trucks: 1, truck: true,
    tip: 'Scoop from the pile ahead, curl the bucket to hold the load, raise the boom, swing left and open the bucket over the truck bed.' },
  { id: 'trench', name: 'Drain Trench', blurb: 'Cut an 8 m trench to depth.', goal: 'Dig the marked trench 1.4 m deep', par: 420, need: 0.88,
    zones: [rect(4, 12, -0.7, 0.7, -1.4)],
    tip: 'Start at the far end and work back towards yourself. Dump the spoil well clear of the trench. Blue needs digging, green is done, red is too deep.' },
  { id: 'gas', name: 'Live Line', blurb: 'Trench past a buried gas main without hitting it.', goal: 'Dig both sides of the gas main, 1.2 m deep', par: 420, need: 0.86,
    zones: [rect(3.8, 6.6, -0.7, 0.7, -1.2), rect(8.4, 11.2, -0.7, 0.7, -1.2)], pipe: { x: 7.5, y: -0.75, r: 0.14 },
    tip: 'The yellow flags mark the gas main. It sits 0.75 m down. Keep the teeth out of the strip between the two zones.' },
  { id: 'pit', name: 'Foundation', blurb: 'Dig a footing and haul the spoil away.', goal: 'Dig the 5 × 4 m pit 1.2 m deep and send 2 trucks', par: 900, need: 0.88, trucks: 2, truck: true,
    zones: [rect(4.4, 9.4, -2, 2, -1.2)],
    tip: 'Cut in rows across the pit. Two full trucks have to leave the site. Press H to send a truck early.',
    touchTip: 'Cut in rows across the pit. Two full trucks have to leave the site. Tap Send truck to send one early.' },
  { id: 'fill', name: 'Backfill', blurb: 'Fill the old trench and grade it flat.', goal: 'Bring the marked strip level, within 20 cm', par: 600, need: 0.88, grade: true,
    zones: [rect(4.5, 9.5, -1.2, 1.2, 0)],
    tip: 'Drag the spoil banks into the trench, then sweep the bucket flat across the top to level it. Hold Space for fine control.',
    touchTip: 'Drag the spoil banks into the trench, then sweep the bucket flat across the top to level it. Small stick movements give fine control.' },
  { id: 'road', name: 'Road Slide', blurb: 'Push a landslide off the road.', goal: 'Clear the marked road, within 20 cm', par: 240, need: 0.95, grade: true, machine: 'dozer', from: [-14, -7],
    zones: [rect(-5, 7, -9.4, -4.6, 0)],
    tip: 'W drives and the arrows work the blade. Lower it to the road, press Space to hold it level, and push the dirt off the sides or out past the far stakes.',
    touchTip: 'The left stick drives and the right stick works the blade. Lower it to the road, tap Hold level, and push the dirt off the sides or out past the far stakes.' },
  { id: 'pad', name: 'Level Pad', blurb: 'Cut the mounds, fill the dips, leave it flat.', goal: 'Bring the marked pad level, within 20 cm', par: 240, need: 0.93, grade: true, machine: 'dozer', from: [-8, 4],
    zones: [rect(0, 12, 0, 8, 0)],
    tip: 'Blue is high, orange is low, green is done. Push each mound into the dip beside it. Press Space to hold the blade at one height, which makes flat ground easy.',
    touchTip: 'Blue is high, orange is low, green is done. Push each mound into the dip beside it. Tap Hold level to keep the blade at one height, which makes flat ground easy.' },
  { id: 'pond', name: 'Stock Pond', blurb: 'Cut a pond with sloping ends.', goal: 'Dig the marked pond: 1 m deep in the middle, sloping up at both ends', par: 420, need: 0.86, machine: 'dozer', from: [-11, 0],
    zones: [rect(-3, 11, -2, 2, (x) => Math.abs(x - 4) / 7 - 1)],
    tip: 'Take thin cuts, and hold E to drop the ripper: it breaks the ground behind you, so the next pass goes faster. Push all the way out of the far end, back up, and go again. Leave Space off here so the blade follows the slope.',
    touchTip: 'Take thin cuts, and tap Ripper: it breaks the ground behind you, so the next pass goes faster. Push all the way out of the far end, back up, and go again. Leave Hold level off here so the blade follows the slope.' },
  { id: 'free', name: 'Open Site', blurb: 'Both machines, endless trucks and no goals.', goal: 'Dig whatever you like', truck: true, free: true, machine: 'both',
    tip: 'Tab switches between the excavator and the bulldozer. H sends the truck. Five things are buried around the site. Groundwater sits 2.3 m down.',
    touchTip: 'Tap Switch machine to change between the excavator and the bulldozer, and Send truck when it is loaded. Five things are buried around the site. Groundwater sits 2.3 m down.' },
];

const PARKED = { swing: 0, boom: 0, stick: 0, bucket: 0, left: 0, right: 0, lift: 0, tilt: 0, rip: 0 };
export class World {
  constructor() { this.t = new Terrain(); this.excavator = new Excavator(this.t); this.bulldozer = new Bulldozer(this.t); this.start(JOBS.find((j) => j.free)); }
  start(job) {
    const t = this.t; this.job = job; t.reset();
    const pile = (x, z, vol, r) => { for (let i = 0; i < 60; i++) { const a = i * 2.4, q = r * Math.sqrt(i / 60); t.add(x + Math.cos(a) * q, z + Math.sin(a) * q, vol / 60, 0.8); } };
    if (job.id === 'load' || job.free) pile(7.6, job.free ? 5 : 0.5, 22, 2);
    if (job.id === 'fill') {
      for (let z = -0.6; z <= 0.61; z += S) for (let x = 5; x <= 9.01; x += S) t.cut(t.index(x, z), 1.0);
      for (const s of [-1, 1]) for (let x = 5; x <= 9; x += 0.25) t.add(x, s * 2.4, 4.8 / 17, 0.7);
    }
    if (job.id === 'road') { pile(1.5, -8.3, 22, 2.8); pile(-1.5, -6, 9, 2); }
    if (job.id === 'pad') {
      pile(3, 2.4, 5, 1.6); pile(8, 6, 5, 1.6);
      for (const [x0, z0] of [[1.6, 5], [7, 1]]) for (let z = z0; z <= z0 + 2.01; z += S) for (let x = x0; x <= x0 + 3.21; x += S) t.cut(t.index(x, z), 0.5);
    }
    for (let i = 0; i < 400 && t.active; i++) t.slump();
    t.active = null; t.dirty = [0, 0, N - 1, N - 1];
    // Open Site hides things to dig up, always within reach of a short drive.
    this.finds = !job.free ? [] : FINDS.map(([kind, name], i) => {
      const a = (i + 0.2 + Math.random() * 0.6) / FINDS.length * 4.2 - 2.6, r = 6 + Math.random() * 8, x = Math.cos(a) * r, z = Math.abs(Math.sin(a) * r) * (i % 2 ? 1 : 0.5) + 1;
      return { kind, name, x, z, y: t.orig[t.index(x, z)] - 0.6 - i * 0.3, found: false };
    });
    // The machines on this job. `ex` is the one being driven.
    const both = job.machine === 'both', dozer = job.machine === 'dozer';
    this.excavator.reset(); this.bulldozer.reset(...(job.from || [-9, 5]));
    this.machines = both ? [this.excavator, this.bulldozer] : [dozer ? this.bulldozer : this.excavator];
    this.ex = this.machines[0];
    this.truck = job.truck ? new Truck(t) : null;
    this.clods = new Clods();
    Object.assign(this, { time: 0, started: false, state: 'play', progress: 0, over: 0, bumps: 0, moved: 0, acc: 0, tick: 0, evalIn: 0, base: 0 });
    this.evaluate(); this.base = job.grade ? Math.min(this.dig, job.need - 0.01) : 0; this.evaluate();
  }
  // Climb into the other machine, where there is one.
  swap() { if (this.machines.length < 2) return false; this.ex = this.machines[this.ex === this.machines[0] ? 1 : 0]; return true; }
  // Advance by a frame's worth of time in fixed steps. Returns the events that happened.
  update(frame, inp, onLand) {
    const ev = {}, dt = 1 / 120;
    if (inp.hold && this.ex.toggleHold) ev.hold = this.ex.toggleHold();
    if (inp.ripper && this.ex.toggleRip) { ev.ripper = this.ex.toggleRip(); this.started = true; }
    this.acc = Math.min(this.acc + frame, 0.1);
    while (this.acc >= dt) { this.acc -= dt; this.step(dt, inp, ev, onLand); }
    return ev;
  }
  step(dt, inp, ev, onLand) {
    const { t, truck, clods, excavator: ex } = this, digs = this.machines.includes(ex);
    if (!this.started && (inp.swing || inp.boom || inp.stick || inp.bucket || inp.left || inp.right || inp.lift || inp.tilt || inp.rip)) this.started = true;
    if (this.started && this.state === 'play') this.time += dt;
    for (const m of this.machines) {
      const e = m.step(dt, m === this.ex ? inp : PARKED, truck, this.machines.find((o) => o !== m));
      if (e.dug) { ev.dug = (ev.dug || 0) + e.dug; if (m.tip()[1] < WATER + 0.08) ev.splash = true; }
      if (e.took) this.moved += e.took;
      if (e.rip) ev.rip = (ev.rip || 0) + e.rip;
      for (const k of ['clank', 'bump', 'crowd', 'stow']) if (e[k]) ev[k] = true;
    }
    // A bucket only holds what its angle allows; the rest pours out over the teeth.
    const k = ex.fk(ex), up = -Math.cos(k.a3);
    const hold = ex.contact > 0 && up > -0.3 ? GEO.cap : clamp((up + 0.25) / 0.8, 0, 1) * GEO.cap;
    if (digs && ex.load > hold) { const d = Math.min(ex.load - hold, 1.5 * dt); ex.load -= d; clods.emit(ex, d); ev.pour = true; }
    clods.step(dt, t, truck, onLand);
    if (truck) {
      const was = truck.phase; truck.step(dt, this.machines);
      if (inp.horn && truck.send()) ev.depart = true;
      if (truck.phase === 'wait' && truck.load >= TRUCK_CAP * 0.97 && !clods.n && !truck.pen(...ex.tip()) && !this.overTruck()) { truck.send(); ev.depart = true; }
      if (was === 'in' && truck.phase === 'wait') ev.arrive = true;
    }
    if (this.tick++ % 2 === 0) { t.slump(); truck && truck.relax(); }
    if (this.state === 'play' && this.job.pipe) {
      const p = this.job.pipe;
      for (const s of SHELL) { const q = k.bkt(s), w = k.world(q[0], q[1], 0);
        if (Math.hypot(w[0] - p.x, w[1] - p.y) < p.r + 0.04 && Math.abs(w[2]) < 9) { this.state = 'failed'; ev.strike = w; } }
    }
    for (const f of this.finds) if (!f.found && t.height(f.x, f.z) < f.y + 0.12) { f.found = true; ev.find = f; }
    if ((this.evalIn -= dt) <= 0) { this.evalIn = 0.4; this.evaluate(); if (this.state === 'won') { this.state = 'done'; ev.won = true; } }
  }
  overTruck() { const w = this.excavator.tip(); return Math.abs(w[0] - this.truck.x) < 4.5 && Math.abs(w[2] - this.truck.z) < 2; }
  evaluate() {
    const { job, t } = this; let dig = 1;
    if (job.zones) {
      let need = 0, done = 0, over = 0, cells = 0;
      this.eachZoneCell((i, target) => {
        cells++;
        if (job.grade) { need++; if (Math.abs(t.h[i] - target) < 0.2) done++; }
        else { const n = t.orig[i] - target; need += n; done += clamp(t.orig[i] - t.h[i], 0, n); if (t.h[i] < target - 0.35) over++; }
      });
      dig = done / need; this.over = over / cells;
    }
    this.dig = dig;
    const hauled = this.truck ? this.truck.trips + (this.truck.phase === 'out' ? 1 : 0) : 0;
    this.sent = hauled;
    if (job.free) { this.progress = 0; return; }
    const parts = [];
    if (job.zones) parts.push(clamp((dig - this.base) / (job.need - this.base), 0, 1));
    if (job.trucks) parts.push(clamp((hauled + (this.truck.phase === 'wait' ? this.truck.load / TRUCK_CAP * 0.95 : 0)) / job.trucks, 0, 1));
    this.progress = parts.reduce((a, b) => a + b, 0) / parts.length;
    if (this.state === 'play' && parts.every((p) => p >= 1)) this.state = 'won';
  }
  eachZoneCell(fn) {
    for (const z of this.job.zones || []) {
      const i0 = Math.ceil((z.x0 + 0.05 + HALF) / S), i1 = Math.floor((z.x1 - 0.05 + HALF) / S), j0 = Math.ceil((z.z0 + 0.05 + HALF) / S), j1 = Math.floor((z.z1 - 0.05 + HALF) / S);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * N + i, typeof z.target === 'function' ? z.target(i * S - HALF, j * S - HALF) : z.target);
    }
  }
  stars() {
    const tidy = this.over < 0.12;
    return 1 + (this.time <= this.job.par * 1.6 ? 1 : 0) + (this.time <= this.job.par && tidy ? 1 : 0);
  }
  soil() { return this.t.volume() + this.excavator.load + this.clods.volume() + (this.truck ? this.truck.load + this.truck.hauled : 0); }
}
