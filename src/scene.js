// Everything visible: ground, machines, scenery, particles, camera.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { N, S, HALF, baseHeight, ROAD_Z, RAIL_Z, WATER, FINDS, GEO, DOZ, RIP, ripX, BED, clamp } from './sim.js';
import { makeNoise, partMaterial, rnd, U, TIMES, Sky, Post } from './look.js';
export { TIMES };

const V = (x, y, z) => new THREE.Vector3(x, y, z);
// Surfaces: [colour, roughness, metalness, glow]
const PAINT = [0xf2a20c, 0.36, 0.05], DARK = [0x24282b, 0.55, 0.3], BLACK = [0x121416, 0.75, 0.1], RUBBER = [0x191a1b, 0.92, 0], STEEL = [0x8b9194, 0.38, 0.9], CHROME = [0xe8eef0, 0.12, 1], WORN = [0x9a948a, 0.42, 0.85],
  RED = [0x9f1d12, 0.35, 0.05], REDD = [0x6f130c, 0.5, 0.05], CREAM = [0xe9dfc8, 0.6, 0], ORANGE = [0xe4560f, 0.5, 0], HIVIS = [0xff5a0a, 0.85, 0], LAMP = [0xfff1d0, 0.2, 0, 7], SCREEN = [0x58c6e8, 0.3, 0, 1.4], WINDOW = [0xffc070, 0.12, 0, 1.6], TAIL = [0xff2010, 0.3, 0, 2.5];

// Collects primitives with per-vertex colour and surface, merged into one mesh to keep draw calls low.
class Kit {
  constructor(round = 0) { this.g = []; this.round = round; }
  geo(g, mat, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    if (!Array.isArray(mat)) mat = [mat, 0.85, 0];
    g = g.index ? g.toNonIndexed() : g;
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    const c = new THREE.Color(mat[0]), n = g.attributes.position.count, a = new Float32Array(n * 3), b = new Float32Array(n * 3);
    for (let i = 0; i < n * 3; i += 3) { c.toArray(a, i); b[i] = mat[1]; b[i + 1] = mat[2]; b[i + 2] = mat[3] || 0; }
    g.setAttribute('color', new THREE.BufferAttribute(a, 3)); g.setAttribute('rm', new THREE.BufferAttribute(b, 3));
    g.groups = []; this.g.push(g); return this;
  }
  // box from min/max corners; rounded edges when the kit asks for them
  box(x0, x1, y0, y1, z0, z1, c, r = this.round) {
    const w = x1 - x0, h = y1 - y0, d = z1 - z0, m = Math.min(w, h, d); r = Math.min(r, m * 0.45);
    return this.geo(r > 0.008 ? new RoundedBoxGeometry(w, h, d, 2, r) : new THREE.BoxGeometry(w, h, d), c, (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  }
  // cylinder; axis 'x' | 'y' | 'z'
  cyl(r, len, axis, c, x, y, z, n = 18, r2 = r) { return this.geo(new THREE.CylinderGeometry(r2, r, len, n), c, x, y, z, axis === 'z' ? Math.PI / 2 : 0, 0, axis === 'x' ? Math.PI / 2 : 0); }
  // side profile in x/y extruded across z, with a small bevel
  plate(pts, z0, z1, c, bevel = this.round ? 0.018 : 0) {
    const s = new THREE.Shape(pts.map((p) => new THREE.Vector2(p[0], p[1])));
    return this.geo(new THREE.ExtrudeGeometry(s, { depth: z1 - z0 - bevel * 2, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelOffset: -bevel, bevelSegments: 2 }), c, 0, 0, z0 + bevel);
  }
  hose(pts, r = 0.03, c = RUBBER) { return this.geo(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map((p) => V(...p))), 24, r, 7), c); }
  mesh(parent, mat, shadow = true) {
    const m = new THREE.Mesh(mergeGeometries(this.g), mat);
    m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
  }
}

function label(text, w, h, color = '#ffe5ac') {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * h / w);
  const g = c.getContext('2d'); g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'middle';
  let px = c.height * 0.8; g.font = `700 ${px}px "Avenir Next", Helvetica, sans-serif`;
  px *= Math.min(1, 490 / g.measureText(text).width); g.font = `700 ${px}px "Avenir Next", Helvetica, sans-serif`;
  g.fillText(text, 256, c.height / 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }));
}

// ---------------------------------------------------------------- terrain
// Soil, grass and gravel are blended per pixel from noise, so dug edges stay crisp at any distance.
function groundMaterial() {
  const m = new THREE.MeshStandardMaterial({ roughness: 1 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aS; attribute vec4 aZ; varying vec3 vS,vWP,vWN; varying vec4 vZ;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvS=aS; vZ=aZ; vWP=position; vWN=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      uniform sampler2D uN,uD; varying vec3 vS,vWP,vWN; varying vec4 vZ; vec3 gN=vec3(0.); float gR=1.;
      vec3 slope(vec3 w,float k,float m,float g){ vec4 a=texture2D(uD,vWP.zy*k)-.5,b=texture2D(uD,vWP.xz*k)-.5,c=texture2D(uD,vWP.xy*k)-.5; vec2 x=a.xy*g+a.zw*m,y=b.xy*g+b.zw*m,z=c.xy*g+c.zw*m; return vec3(0.,x.y,x.x)*w.x+vec3(y.x,0.,y.y)*w.y+vec3(z.x,z.y,0.)*w.z; }
      vec4 tri(vec3 w,float k){ return texture2D(uN,vWP.zy*k)*w.x+texture2D(uN,vWP.xz*k)*w.y+texture2D(uN,vWP.xy*k)*w.z; }`)
      .replace('#include <map_fragment>', `
      { vec3 w=pow(abs(normalize(vWN)),vec3(4.)); w/=w.x+w.y+w.z;
        vec4 a=tri(w,.11), b=tri(w,.47), big=texture2D(uN,vWP.xz*.013);
        float near=1./(1.+length(vViewPosition)*.035);
        float peb=max(b.g,a.g*.0), dep=vS.z+(a.r-.5)*.34;
        vec3 top=vec3(.115,.068,.04), clay=vec3(.33,.155,.07), deep=vec3(.29,.235,.17);
        vec3 so=mix(top,clay,smoothstep(.22,.4,dep)); so=mix(so,deep,smoothstep(1.15,1.5,dep));
        float band=sin((vWP.y+a.r*.35)*26.)*.5+.5; so*=mix(1.,.82+.3*band,smoothstep(.4,.15,vS.y)*smoothstep(.2,.5,dep)*(1.-w.y));
        so=mix(so,mix(top*1.45,clay*.8,.5),vS.y*.65);
        so*=.5+.55*a.r+.3*b.r+.35*b.b; so=mix(so,vec3(.36,.32,.27)*(.65+.6*a.b),smoothstep(.62,.8,peb)*.4);
        so*=1.-.45*smoothstep(-1.75,-2.25,vWP.y);
        vec3 gr=mix(vec3(.105,.12,.03),vec3(.21,.175,.06),smoothstep(.3,.72,big.r*.6+a.a*.4)); gr*=.55+.55*a.r+.35*b.b;
        float road=smoothstep(2.9,2.2,abs(vWP.z-(${ROAD_Z.toFixed(1)}))+(a.r-.5)*1.4);
        vec3 gv=vec3(.3,.275,.24)*(.45+.45*b.b+.55*b.g+.2*a.r);
        float rut=smoothstep(.45,.1,abs(abs(vWP.z-(${ROAD_Z.toFixed(1)}))-1.02)); gv*=1.-.25*rut;
        float k=smoothstep(.38,.55,vS.x+(a.r-.5)*.5+(b.b-.5)*.3);
        vec3 base=mix(gr,gv,road); vec3 c=mix(base,so,k);
        gN=(slope(w,.13,0.,1.7*k)+slope(w,.51,mix(.5,1.5,road)*(1.-k),1.5*k))*near;
        gR=mix(1.,.86,k*(1.-vS.y));
        if(vZ.a>.02){ vec2 q=abs(fract(vWP.xz*2.)-.5); float ln=smoothstep(.47,.5,max(q.x,q.y)); c=mix(c*.55,vZ.rgb,vZ.a*(.5+.3*ln)); }
        diffuseColor.rgb=c; }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=gR;')
      .replace('#include <normal_fragment_maps>', '{ vec3 q=(viewMatrix*vec4(gN,0.)).xyz; normal=normalize(normal-(q-dot(q,normal)*normal)*1.15); }');
  };
  return m;
}
class Ground {
  constructor(scene, mat) {
    const n3 = () => new THREE.BufferAttribute(new Float32Array(N * N * 3), 3).setUsage(THREE.DynamicDrawUsage), idx = new Uint32Array((N - 1) * (N - 1) * 6);
    this.p = n3(); this.nm = n3(); this.s = n3(); this.z = new THREE.BufferAttribute(new Float32Array(N * N * 4), 4).setUsage(THREE.DynamicDrawUsage);
    let q = 0;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * N + i; this.p.array[k * 3] = i * S - HALF; this.p.array[k * 3 + 2] = j * S - HALF;
      if (i < N - 1 && j < N - 1) for (const v of (i + j) % 2 ? [k, k + N, k + 1, k + 1, k + N, k + N + 1] : [k, k + N, k + N + 1, k, k + N + 1, k + 1]) idx[q++] = v;
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', this.p); g.setAttribute('normal', this.nm); g.setAttribute('aS', this.s); g.setAttribute('aZ', this.z);
    g.setIndex(new THREE.BufferAttribute(idx, 1)); g.boundingSphere = new THREE.Sphere(V(0, 0, 0), 60);
    const m = new THREE.Mesh(g, mat); m.receiveShadow = m.castShadow = true; scene.add(m);
    this.zone = new Float32Array(N * N);
    this.tint = { dig: [0.02, 0.3, 0.8], ok: [0.03, 0.55, 0.16], over: [0.8, 0.05, 0.02], low: [0.9, 0.42, 0.02] };
    this.grass(scene); this.cam = V(0, 0, 0);
  }
  // One tuft per lucky cell. Tufts vanish when their cell is dug or driven over.
  grass(scene) {
    this.tuft = new Int32Array(N * N).fill(-1); const at = [], C = 50, starts = [];
    for (let cj = 0; cj < 6; cj++) for (let ci = 0; ci < 6; ci++) { starts.push(at.length); for (let j = Math.max(1, cj * C); j < (cj + 1) * C; j++) for (let i = Math.max(1, ci * C); i < (ci + 1) * C; i++) { const z = j * S - HALF; if (Math.abs(z - ROAD_Z) > 2.5 + rnd(0, 0.7) && rnd() < 0.5) { this.tuft[j * N + i] = at.length; at.push([i * S - HALF + rnd(-0.1, 0.1), z + rnd(-0.1, 0.1)]); } } }
    starts.push(at.length);
    const pos = [], h = [];
    for (let b = 0; b < 5; b++) {
      const a = b * 2.4 + 0.4, r = 0.05 + b * 0.012, x = Math.cos(a) * r, z = Math.sin(a) * r, dx = Math.sin(a) * 0.012, dz = -Math.cos(a) * 0.012, H = 0.15 + (b % 3) * 0.05, l = 0.05 + 0.02 * b;
      const P = [[x - dx, 0, z - dz], [x + dx, 0, z + dz], [x + Math.cos(a) * l * 0.4 - dx * 0.7, H * 0.6, z + Math.sin(a) * l * 0.4 - dz * 0.7], [x + Math.cos(a) * l * 0.4 + dx * 0.7, H * 0.6, z + Math.sin(a) * l * 0.4 + dz * 0.7], [x + Math.cos(a) * l * 1.5, H, z + Math.sin(a) * l * 1.5]];
      for (const i of [0, 1, 2, 1, 3, 2, 2, 3, 4]) { pos.push(...P[i]); h.push(P[i][1] / H); }
    }
    const base = [['position', pos, 3], ['normal', pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3], ['aH', h, 1]].map(([n, d, s]) => [n, new THREE.Float32BufferAttribute(d, s)]);
    this.gp = { array: new Float32Array(at.length * 4) }; at.forEach((p, i) => { this.gp.array[i * 4] = p[0]; this.gp.array[i * 4 + 2] = p[1]; });
    this.gs = Float32Array.from(at, () => rnd(0.55, 1.35)); 
    const m = new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.9 });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, U);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aH; attribute vec4 iP; uniform float uT; uniform sampler2D uN; varying vec3 vG;')
        .replace('#include <begin_vertex>', `float an=iP.x*37.+iP.z*91.; mat2 R=mat2(cos(an),sin(an),-sin(an),cos(an)); vec3 transformed=position*iP.w; transformed.xz=R*transformed.xz;
          float wd=texture2D(uN,iP.xz*.012+uT*.022).r-.35; transformed.xz+=vec2(.13,.06)*wd*aH*aH*(1.+.3*sin(uT*5.+an)); transformed+=iP.xyz;
          float dry=texture2D(uN,iP.xz*.013).r*.6+fract(an*.37)*.5; vG=mix(vec3(.10,.125,.028),vec3(.33,.26,.09),smoothstep(.3,.85,dry))*(.45+.95*aH);`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vG;').replace('#include <color_fragment>', 'diffuseColor.rgb=vG;')
        .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
    };
    // 10 m chunks, so grass off screen or far away costs nothing
    this.chunks = starts.slice(0, 36).map((a, n) => {
      const g = new THREE.InstancedBufferGeometry(); for (const [k, b] of base) g.setAttribute(k, b);
      const iP = new THREE.InstancedBufferAttribute(this.gp.array.subarray(a * 4, starts[n + 1] * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('iP', iP); g.instanceCount = starts[n + 1] - a;
      const x = (n % 6) * 10 - 25, z = ((n / 6) | 0) * 10 - 25; g.boundingSphere = new THREE.Sphere(V(x, 0, z), 7.8);
      const mesh = new THREE.Mesh(g, m); mesh.receiveShadow = true; scene.add(mesh); return { mesh, iP, x, z };
    });
  }
  setJob(world) {
    this.zone.fill(NaN); this.grade = world.job.grade;
    world.eachZoneCell((k, t) => { this.zone[k] = t; }); world.t.dirty = [0, 0, N - 1, N - 1];
  }
  update(t) {
    for (const c of this.chunks) c.mesh.visible = Math.hypot(c.x - this.cam.x, c.z - this.cam.z) < 44;
    const r = t.dirty; if (!r) return; t.dirty = null;
    const { zone, tint } = this, P = this.p.array, M = this.nm.array, A = this.s.array, Z = this.z.array, H = t.h, G = this.gp.array;
    const i0 = Math.max(0, r[0] - 1), j0 = Math.max(0, r[1] - 1), i1 = Math.min(N - 1, r[2] + 1), j1 = Math.min(N - 1, r[3] + 1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * N + i, h = H[k], l = H[i ? k - 1 : k], e = H[i < N - 1 ? k + 1 : k], u = H[j ? k - N : k], d = H[j < N - 1 ? k + N : k];
      P[k * 3 + 1] = h;
      const nx = l - e, nz = u - d, ny = 2 * S, q = 1 / Math.hypot(nx, ny, nz); M[k * 3] = nx * q; M[k * 3 + 1] = ny * q; M[k * 3 + 2] = nz * q;
      A[k * 3] = t.worn[k]; A[k * 3 + 1] = Math.min(1, (t.loose[k] + t.rip[k]) * 14); A[k * 3 + 2] = t.orig[k] - h;
      const g = zone[k];
      if (g === g) { const v = h - g, c = this.grade ? (v > 0.2 ? tint.dig : v < -0.2 ? tint.low : tint.ok) : v > 0.12 ? tint.dig : v < -0.35 ? tint.over : tint.ok; Z[k * 4] = c[0]; Z[k * 4 + 1] = c[1]; Z[k * 4 + 2] = c[2]; Z[k * 4 + 3] = 1; } else Z[k * 4 + 3] = 0;
      const f = this.tuft[k]; if (f >= 0) { G[f * 4 + 1] = h - 0.01; G[f * 4 + 3] = t.worn[k] > 0.3 ? 0 : this.gs[f]; }
    }
    for (const a of [this.p, this.nm, this.s, this.z]) { a.clearUpdateRanges(); a.addUpdateRange(j0 * N * a.itemSize, (j1 - j0 + 1) * N * a.itemSize); a.needsUpdate = true; }
    for (const c of this.chunks) if (c.x + 5.2 > i0 * S - HALF && c.x - 5.2 < i1 * S - HALF && c.z + 5.2 > j0 * S - HALF && c.z - 5.2 < j1 * S - HALF) c.iP.needsUpdate = true;
  }
}

// ---------------------------------------------------------------- machines
const TRK = { L: 3.5, r: 0.44, n: 38, z: 1.17 }, DTRK = { L: 2.7, r: 0.5, n: 32, z: 1.0 };
const shoes = (n, bar = 0.045) => {
  const k = new Kit().box(-0.118, 0.118, -0.025, 0.015, -0.31, 0.31, [0x4a4845, 0.5, 0.75]).box(-0.105, -0.075, 0.01, bar + 0.01, -0.31, 0.31, WORN).box(0.03, 0.055, 0.01, bar, -0.31, 0.31, WORN).box(-0.1, 0.1, -0.075, -0.02, -0.1, 0.1, DARK);
  const m = new THREE.InstancedMesh(mergeGeometries(k.g), partMaterial(1), n * 2); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; return m;
};
// Run the shoes round both tracks. Left side is -Z.
function belts(pads, T, ex, o) {
  const { L, r, n, z } = T, per = 2 * L + 2 * Math.PI * r;
  for (let s = 0; s < 2; s++) for (let i = 0; i < n; i++) {
    let d = ((i * per / n + (s ? ex.distR : ex.distL)) % per + per) % per, x, y, a;
    if (d < L) { x = -L / 2 + d; y = 2 * r; a = 0; }
    else if ((d -= L) < Math.PI * r) { a = -d / r; x = L / 2 + r * Math.sin(-a); y = r + r * Math.cos(a); }
    else if ((d -= Math.PI * r) < L) { x = L / 2 - d; y = 0; a = Math.PI; }
    else { d -= L; a = Math.PI - d / r; x = -L / 2 - r * Math.sin(d / r); y = r - r * Math.cos(d / r); }
    o.position.set(x, y + 0.05, s ? z : -z); o.rotation.z = a; o.updateMatrix(); pads.setMatrixAt(s * n + i, o.matrix);
  }
  pads.instanceMatrix.needsUpdate = true;
}
function operator(seat, mat) {
  new Kit(0.05).box(0.12, 0.66, 1.72, 1.9, -1.1, -0.7, BLACK).box(0.06, 0.2, 1.86, 2.5, -1.1, -0.7, BLACK).box(0.22, 0.48, 1.9, 2.42, -1.08, -0.72, HIVIS, 0.1).box(0.3, 0.8, 1.88, 2.02, -1.05, -0.94, [0x26354a, 0.9, 0], 0.05).box(0.3, 0.8, 1.88, 2.02, -0.86, -0.75, [0x26354a, 0.9, 0], 0.05)
    .hose([[0.38, 2.32, -1.1], [0.55, 2.08, -1.17], [0.84, 2.0, -1.14]], 0.055, HIVIS).hose([[0.38, 2.32, -0.7], [0.55, 2.08, -0.64], [0.84, 2.0, -0.68]], 0.055, HIVIS)
    .geo(new THREE.SphereGeometry(0.125, 16, 12), [0xb07a58, 0.7, 0], 0.4, 2.56, -0.9).geo(new THREE.SphereGeometry(0.16, 18, 10, 0, 7, 0, 1.65), [0xf5f3ea, 0.35, 0], 0.39, 2.6, -0.9).geo(new THREE.CylinderGeometry(0.19, 0.19, 0.015, 18), [0xf5f3ea, 0.35, 0], 0.43, 2.6, -0.9).mesh(seat, mat);
}
class Digger {
  constructor(scene, soilMat) {
    this.root = new THREE.Group(); this.root.matrixAutoUpdate = false; scene.add(this.root);
    this.mat = partMaterial(0.85); this.clean = partMaterial(0.3); const R = 0.035;
    const k = new Kit(R);
    k.box(-1.0, 1.0, 0.5, 0.95, -0.95, 0.95, DARK).cyl(0.88, 0.22, 'y', STEEL, 0, 1.03, 0, 36).cyl(0.95, 0.08, 'y', BLACK, 0, 1.11, 0, 36);
    for (const s of [-1, 1]) {
      const z = s * 1.17;
      k.plate([[-1.55, 0.28], [1.55, 0.28], [1.7, 0.45], [1.55, 0.68], [-1.55, 0.68], [-1.7, 0.45]], z - 0.17, z + 0.17, DARK);
      for (const x of [-1.75, 1.75]) { k.cyl(0.36, 0.26, 'z', DARK, x, 0.46, z, 24).cyl(0.2, 0.36, 'z', PAINT, x, 0.46, z, 20).cyl(0.1, 0.42, 'z', STEEL, x, 0.46, z, 12); for (let i = 0; i < 6; i++) k.cyl(0.028, 0.4, 'z', STEEL, x + 0.145 * Math.cos(i * 1.047), 0.46 + 0.145 * Math.sin(i * 1.047), z, 6); }
      for (let x = -1.32; x < 1.4; x += 0.38) k.cyl(0.125, 0.4, 'z', STEEL, x, 0.19, z, 14).cyl(0.06, 0.46, 'z', BLACK, x, 0.19, z, 10);
      for (const x of [-0.6, 0.6]) k.cyl(0.09, 0.36, 'z', STEEL, x, 0.77, z, 12);
      k.box(-0.45, 0.45, 0.72, 0.78, z - 0.22 + s * 0.2, z + 0.22 + s * 0.2, BLACK);
    }
    k.mesh(this.root, this.mat);
    this.pads = shoes(TRK.n); this.root.add(this.pads);

    this.eye = [0.42, 2.56, -0.96]; this.pipe = [-1.5, 3.2, 0.72];
    const house = this.house = new THREE.Group(); this.root.add(house);
    const b = new Kit(R);
    b.box(-2.1, 1.5, 1.17, 1.38, -1.3, 1.3, DARK);
    // engine bay, counterweight, right-hand tank and toolbox
    b.box(-1.95, -0.12, 1.36, 2.3, -1.3, 1.3, PAINT, 0.09).box(-1.75, -0.35, 2.28, 2.48, -1.0, 1.0, PAINT, 0.08);
    for (let x = -1.55; x < -0.55; x += 0.13) b.box(x, x + 0.07, 2.47, 2.5, -0.75, 0.75, BLACK, 0);
    b.plate([[-2.6, 1.2], [-1.92, 1.12], [-1.92, 2.36], [-2.45, 2.36], [-2.72, 2.1], [-2.76, 1.5]], -1.31, 1.31, DARK, 0.09);
    b.box(-2.79, -2.74, 1.52, 1.62, -1.1, -0.8, TAIL, 0).box(-2.79, -2.74, 1.52, 1.62, 0.8, 1.1, TAIL, 0).box(-2.775, -2.73, 1.75, 1.95, -0.6, 0.6, PAINT, 0.01);
    b.box(-0.1, 0.72, 1.36, 2.0, 0.44, 1.3, PAINT, 0.06).box(0.74, 1.46, 1.36, 1.78, 0.44, 1.3, PAINT, 0.06).cyl(0.09, 0.07, 'y', BLACK, 0.3, 2.03, 0.9);
    b.cyl(0.085, 0.42, 'y', DARK, -1.5, 2.65, 0.72, 16).cyl(0.07, 0.36, 'y', STEEL, -1.5, 2.98, 0.72, 16).cyl(0.17, 0.4, 'y', BLACK, -0.75, 2.62, 0.62, 18).cyl(0.2, 0.05, 'y', DARK, -0.75, 2.84, 0.62, 18);
    for (const s of [-1, 1]) {
      for (let y = 1.52; y < 2.12; y += 0.085) b.box(-1.78, -1.02, y, y + 0.045, s * 1.305 - 0.015, s * 1.305 + 0.015, BLACK, 0);
      b.box(-0.93, -0.91, 1.42, 2.22, s * 1.3 - 0.008, s * 1.3 + 0.008, BLACK, 0).box(-0.36, -0.24, 1.78, 1.82, s * 1.31 - 0.02, s * 1.31 + 0.02, STEEL, 0);
      b.plate([[0.0, 1.36], [0.78, 1.36], [0.55, 2.1], [0.35, 2.19], [0.15, 2.1]], s * 0.31 - 0.05, s * 0.31 + 0.05, DARK).cyl(0.11, 0.09, 'z', STEEL, GEO.px, GEO.py, s * 0.38, 16);
    }
    const rail = (pts) => b.hose(pts, 0.018, PAINT);
    rail([[0.0, 2.0, 1.24], [0.02, 2.62, 1.24], [0.5, 2.64, 1.24], [0.7, 2.6, 1.24], [0.72, 2.0, 1.24]]); rail([[0.02, 2.32, 1.24], [0.4, 2.32, 1.24], [0.72, 2.32, 1.24]]);
    rail([[-1.8, 2.3, -1.2], [-1.78, 2.72, -1.2], [-1.0, 2.74, -1.2], [-0.4, 2.72, -1.2], [-0.35, 2.3, -1.2]]);
    b.box(1.44, 1.52, 0.98, 1.06, 0.6, 1.2, STEEL, 0).box(1.46, 1.5, 1.0, 1.4, 0.62, 0.66, STEEL, 0).box(1.46, 1.5, 1.0, 1.4, 1.14, 1.18, STEEL, 0);
    // cab: dark frame, roof with beacon and lamps
    const [x0, x1, y1, z0, z1] = [-0.05, 1.56, 3.02, -1.32, -0.5];
    b.box(x0, x1, 1.36, 1.6, z0, z1, PAINT, 0.05).box(x0 - 0.03, x1 + 0.1, y1, y1 + 0.11, z0 - 0.03, z1 + 0.03, DARK, 0.05).box(x0 + 0.15, x1 - 0.5, y1 + 0.1, y1 + 0.15, z0 + 0.12, z1 - 0.12, PAINT, 0.02);
    const post = (x, xx, z) => b.plate([[x, 1.56], [x + 0.055, 1.56], [xx + 0.055, y1], [xx, y1]], z, z + 0.055, BLACK, 0.01);
    for (const z of [z0, z1 - 0.055]) { post(x0, x0, z); post(0.66, 0.66, z); post(x1 - 0.06, x1 - 0.2, z); b.box(x0, x1 - 0.05, 2.16, 2.2, z, z + 0.05, BLACK, 0.01); }
    b.box(x0, x0 + 0.06, 1.56, 2.3, z0, z1, DARK).box(0.6, 0.63, 1.9, 2.1, z0 - 0.03, z0, STEEL, 0);
    for (const z of [-1.18, -0.64]) b.box(x1 - 0.02, x1 + 0.09, y1 + 0.1, y1 + 0.23, z - 0.09, z + 0.09, BLACK, 0.02).box(x1 + 0.085, x1 + 0.1, y1 + 0.12, y1 + 0.21, z - 0.07, z + 0.07, LAMP, 0);
    b.cyl(0.07, 0.14, 'y', [0xff7a00, 0.2, 0, 5], 0.15, y1 + 0.21, -0.75, 14);
    b.hose([[1.45, 2.9, -1.34], [1.62, 2.88, -1.55], [1.62, 2.6, -1.6]], 0.014, BLACK).box(1.58, 1.62, 2.3, 2.66, -1.7, -1.52, BLACK, 0.015).box(1.572, 1.578, 2.33, 2.63, -1.685, -1.535, CHROME, 0);
    // cab interior seen from the driver's seat
    b.box(1.32, 1.36, 1.6, 2.02, -0.72, -0.66, BLACK, 0).geo(new RoundedBoxGeometry(0.05, 0.2, 0.28, 2, 0.02), BLACK, 1.3, 2.02, -0.69);
    for (const z of [-1.14, -0.68]) b.box(0.35, 0.95, 1.78, 1.86, z - 0.06, z + 0.06, BLACK, 0.03);
    for (const z of [-1.0, -0.82]) b.hose([[1.1, 1.6, z], [1.12, 1.85, z], [1.05, 2.0, z]], 0.014, STEEL).box(1.02, 1.2, 1.62, 1.65, z - 0.05, z + 0.05, STEEL, 0);
    b.mesh(house, this.clean);
    this.scr = document.createElement('canvas'); this.scr.width = 256; this.scr.height = 176; this.scrT = new THREE.CanvasTexture(this.scr); this.scrT.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.25, 0.172), new THREE.MeshBasicMaterial({ map: this.scrT })); sm.position.set(1.273, 2.02, -0.69); sm.rotation.y = -Math.PI / 2; house.add(sm); this.scrN = 0;
    const seat = this.seat = new THREE.Group(); house.add(seat);
    operator(seat, this.clean);
    this.sticks = [-1.14, -0.68].map((z) => {
      const g = new THREE.Group(); g.position.set(0.88, 1.84, z); house.add(g);
      new Kit(0.02).cyl(0.045, 0.06, 'y', RUBBER, 0, 0.03, 0, 12, 0.02).cyl(0.012, 0.2, 'y', STEEL, 0, 0.1, 0, 8).box(-0.024, 0.024, 0.15, 0.27, -0.022, 0.022, BLACK).cyl(0.009, 0.012, 'y', [0xff4010, 0.4, 0, 1], 0, 0.275, 0, 8).mesh(g, this.clean); return g;
    });
    this.glass = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 - 0.2, y1 - 1.62, z1 - z0 - 0.03), new THREE.MeshStandardMaterial({ color: 0x31424a, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.32, depthWrite: false, envMapIntensity: 2.2 }));
    this.glass.position.set((x0 + x1) / 2 - 0.05, (y1 + 1.62) / 2, (z0 + z1) / 2); house.add(this.glass);
    for (const s of [-1, 1]) { const l = label('LC 220', 0.62, 0.2, '#1b1e20'); l.position.set(-0.55, 2.0, s * 1.312); if (s < 0) l.rotation.y = Math.PI; house.add(l); }

    this.boom = new THREE.Group(); this.stick = new THREE.Group(); this.bucket = new THREE.Group();
    house.add(this.boom, this.stick, this.bucket);
    const bk = new Kit(R).plate([[-0.22, -0.18], [0.3, -0.24], [1.4, 0.12], [2.3, 0.42], [2.8, 0.5], [3.3, 0.4], [4.6, 0.03], [5.7, -0.2], [5.92, -0.08], [5.92, 0.12], [5.7, 0.22], [4.6, 0.64], [3.3, 1.04], [2.75, 1.14], [2.2, 1.06], [1.1, 0.68], [-0.1, 0.24]], -0.22, 0.22, PAINT, 0.03)
      .cyl(0.17, 0.6, 'z', STEEL, 0, 0, 0).cyl(0.15, 0.6, 'z', DARK, 5.7, 0, 0, 20).cyl(0.07, 0.66, 'z', STEEL, 5.7, 0, 0).cyl(0.16, 0.56, 'z', DARK, 2.5, 0.62, 0, 20).cyl(0.075, 0.94, 'z', STEEL, 2.5, 0.62, 0);
    for (const s of [-1, 1]) bk.plate([[1.95, 1.0], [2.5, 1.08], [2.34, 1.36], [2.16, 1.36]], s * 0.17 - 0.035, s * 0.17 + 0.035, PAINT).cyl(0.085, 0.09, 'z', DARK, 1.0, 0.5, s * 0.24, 14)
      .hose([[-0.1, 0.36, s * 0.1], [1.0, 0.78, s * 0.1], [1.9, 1.12, s * 0.1], [2.4, 1.24, s * 0.1], [3.4, 1.12, s * 0.12], [4.6, 0.74, s * 0.12], [5.5, 0.42, s * 0.12], [5.85, 0.32, s * 0.12]], 0.03).hose([[-0.1, 0.33, s * 0.17], [1.1, 0.76, s * 0.17], [2.3, 1.16, s * 0.18], [3.4, 1.07, s * 0.18], [4.6, 0.68, s * 0.18], [5.6, 0.32, s * 0.18]], 0.022, STEEL);
    for (const x of [3.5, 4.7]) bk.box(x, x + 0.08, 0.98 - (x - 3.5) * 0.32, 1.18 - (x - 3.5) * 0.32, -0.21, 0.21, DARK, 0.01);
    for (const s of [-1, 1]) bk.geo(new THREE.CylinderGeometry(0.09, 0.075, 0.12, 14), BLACK, 3.05, 0.52, s * 0.31, 0, 0, -Math.PI / 2 - 0.5).geo(new THREE.CircleGeometry(0.075, 14), LAMP, 3.105, 0.49, s * 0.31, 0, Math.PI / 2, 0);
    bk.mesh(this.boom, this.clean);
    new Kit(R).plate([[-0.98, 0.1], [-0.86, 0.4], [-0.6, 0.44], [0.1, 0.5], [0.55, 0.46], [2.95, 0.15], [3.05, 0], [2.92, -0.15], [0.4, -0.27], [0, -0.26]], -0.16, 0.16, PAINT, 0.03)
      .cyl(0.08, 0.52, 'z', STEEL, 2.9, 0, 0).cyl(0.12, 0.44, 'z', DARK, -0.78, 0.25, 0).cyl(0.06, 0.5, 'z', STEEL, -0.78, 0.25, 0).cyl(0.07, 0.5, 'z', STEEL, 2.45, 0.05, 0).plate([[0.12, 0.44], [0.5, 0.42], [0.42, 0.68], [0.28, 0.68]], -0.12, 0.12, PAINT).hose([[-0.3, 0.52, 0.09], [0.15, 0.62, 0.13], [0.6, 0.6, 0.11], [1.3, 0.62, 0.08]], 0.026).hose([[-0.3, 0.52, -0.09], [0.15, 0.62, -0.13], [0.5, 0.6, -0.11], [0.8, 0.66, -0.08]], 0.026).mesh(this.stick, this.clean);
    // bucket: side plates, curved shell with wear strips, lip and forged teeth
    const w = GEO.width / 2, k2 = new Kit(0.015), HARD = [0x3b3a38, 0.5, 0.7];
    const arc = [[0.02, 0.32], [0.12, 0.48], [0.3, 0.6], [0.52, 0.66], [0.75, 0.64], [0.95, 0.52], [1.12, 0.36], [1.32, 0.05]], inn = [[1.27, 0.02], [1.07, 0.31], [0.91, 0.46], [0.73, 0.575], [0.52, 0.595], [0.33, 0.54], [0.17, 0.44], [0.07, 0.3]];
    k2.plate([...arc, ...inn], -w, w, HARD, 0);
    for (const s of [-1, 1]) k2.plate([[-0.02, -0.1], [0.3, 0.05], [0.8, 0.06], [1.24, 0.0], ...arc.slice().reverse()], s * w - 0.03, s * w + 0.03, HARD).plate([[0.85, 0.02], [1.3, -0.03], [1.26, 0.1], [0.88, 0.1]], s * w - 0.045, s * w + 0.045, WORN);
    for (const z of [-0.36, 0, 0.36]) k2.plate([[0.5, 0.655], [0.76, 0.63], [0.96, 0.51], [1.13, 0.35], [1.16, 0.37], [0.98, 0.55], [0.77, 0.68], [0.5, 0.7]], z - 0.05, z + 0.05, WORN, 0.008);
    k2.plate([[1.1, 0.33], [1.16, 0.36], [1.34, 0.04], [1.28, 0.0]], -w, w, WORN, 0.01);
    for (let i = 0; i < 5; i++) { const z = -w + 0.07 + i * (GEO.width - 0.14) / 4; k2.plate([[1.17, 0.2], [1.22, 0.24], [1.34, 0.12], [1.32, 0.0], [1.22, 0.02]], z - 0.065, z + 0.065, DARK).plate([[1.3, 0.13], [1.31, 0.0], [1.47, -0.05]], z - 0.045, z + 0.045, [0xc3bfb6, 0.32, 0.95], 0.008); }
    for (const s of [-1, 1]) k2.plate([[-0.13, -0.08], [0.1, -0.12], [0.36, 0.5], [0.3, 0.62], [0.08, 0.5], [-0.02, 0.36]], s * 0.235 - 0.035, s * 0.235 + 0.035, HARD);
    k2.cyl(0.06, 0.58, 'z', STEEL, 0.12, 0.38, 0).mesh(this.bucket, partMaterial(0.55));
    const sg = new THREE.IcosahedronGeometry(1, 5), sp = sg.attributes.position; for (let i = 0; i < sp.count; i++) { const [x, y, z] = [sp.getX(i), sp.getY(i), sp.getZ(i)], f = 1 + 0.09 * Math.sin(x * 7 + y * 5 + z * 8) + 0.05 * Math.sin(x * 19 + z * 23) + 0.03 * Math.sin(y * 31 + z * 37); sp.setXYZ(i, x * f, y * f, z * f); }
    sg.computeVertexNormals(); this.soil = new THREE.Mesh(sg, soilMat); this.soil.receiveShadow = true; this.bucket.add(this.soil);
    // working lamps for the night shift
    this.spots = [0, 1].map((i) => { const l = new THREE.SpotLight(0xffe6bd, 0, 42, i ? 0.62 : 0.72, 0.65, 1.3); l.position.set(i ? 3.15 : 1.75, i ? 0.42 : 3.2, i ? 0.4 : -0.9); l.target.position.set(i ? 5.6 : 9.5, i ? -4 : -0.6, i ? 0 : 0.5); l.target.position.z = i ? 0.9 : 0.5; (i ? this.boom : house).add(l, l.target); if (!i) { l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.bias = -0.0008; l.shadow.normalBias = 0.03; l.shadow.camera.near = 1; } return l; });

    // hydraulic rams: barrel and rod are unit cylinders along +X
    const unit = (r, c) => { const g = new THREE.CylinderGeometry(r, r, 1, 20).rotateZ(-Math.PI / 2).translate(0.5, 0, 0); const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: c[0], roughness: c[1], metalness: c[2] })); m.castShadow = m.receiveShadow = true; house.add(m); return m; };
    const ram = (len, r, z = 0) => ({ a: unit(r, PAINT), b: unit(r * 0.52, CHROME), len, z });
    this.rams = { l: ram(1.35, 0.095, -0.36), r: ram(1.35, 0.095, 0.36), s: ram(1.7, 0.12), b: ram(1.35, 0.1) };
    this.rock = [unit(0.05, DARK), unit(0.05, DARK), unit(0.045, DARK), unit(0.045, DARK)];
    this.m = new THREE.Matrix4(); this.q = new THREE.Object3D();
  }
  line(mesh, p, q, z, len) {
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]);
    mesh.position.set(p[0], p[1], z); mesh.rotation.z = Math.atan2(q[1] - p[1], q[0] - p[0]); mesh.scale.x = len || d;
  }
  // Live readout on the cab display: load, teeth height and a side view of the arm
  monitor(ex) {
    const g = this.scr.getContext('2d'), h = ex.tip()[1], k = ex.fk(ex), P = (p) => [118 + p[0] * 13, 128 - p[1] * 13];
    g.fillStyle = '#0b1a1e'; g.fillRect(0, 0, 256, 176); g.fillStyle = '#5b3a22'; g.fillRect(100, 128, 156, 48);
    g.lineCap = g.lineJoin = 'round'; g.strokeStyle = '#ffb02e'; g.lineWidth = 7; g.beginPath(); for (const p of [[GEO.px, GEO.py], k.p1, k.p2, k.bkt([GEO.tip, 0])]) g.lineTo(...P(p)); g.stroke();
    g.fillStyle = '#9fc4c8'; g.font = '600 16px "Avenir Next",sans-serif'; g.fillText('TEETH m', 10, 24); g.fillText('LOAD m³', 10, 104);
    g.fillStyle = '#fff'; g.font = '700 34px "Avenir Next",sans-serif'; g.fillText(`${h < 0 ? '−' : ''}${Math.abs(h).toFixed(1)}`, 10, 58); g.fillText(ex.load.toFixed(2), 10, 138);
    this.scrT.needsUpdate = true;
  }
  ram(r, p, q) { this.line(r.a, p, q, r.z, r.len); this.line(r.b, p, q, r.z); }
  update(ex, inp) {
    this.root.matrix.makeBasis(V(...ex.f), V(...ex.u), V(...ex.r)).setPosition(ex.x, ex.y, ex.z);
    this.root.updateMatrixWorld(true);
    this.house.rotation.y = ex.swing;
    const k = ex.fk(ex), rot = (o, a, q) => [o[0] + q[0] * Math.cos(a) - q[1] * Math.sin(a), o[1] + q[0] * Math.sin(a) + q[1] * Math.cos(a)];
    const p0 = [GEO.px, GEO.py];
    this.boom.position.set(...p0, 0); this.boom.rotation.z = k.a1;
    this.stick.position.set(...k.p1, 0); this.stick.rotation.z = k.a2;
    this.bucket.position.set(...k.p2, 0); this.bucket.rotation.z = k.a3;
    const bm = rot(p0, k.a1, [2.5, 0.62]);
    this.ram(this.rams.l, [1.2, 1.4], bm); this.ram(this.rams.r, [1.2, 1.4], bm);
    this.ram(this.rams.s, rot(p0, k.a1, [2.25, 1.24]), rot(k.p1, k.a2, [-0.78, 0.25]));
    const f = clamp((ex.bucket + 2.18) / 2.85, 0, 1), piv = rot(k.p1, k.a2, [2.45, 0.05]), th = k.a2 + 0.75 + f * 1.5;
    const end = [piv[0] + 0.52 * Math.cos(th), piv[1] + 0.52 * Math.sin(th)], lug = rot(k.p2, k.a3, [0.12, 0.38]);
    this.ram(this.rams.b, rot(k.p1, k.a2, [0.35, 0.58]), end);
    [-0.21, 0.21].forEach((z, i) => { this.line(this.rock[i], piv, end, z); this.line(this.rock[i + 2], end, lug, z); });
    const fill = ex.load / GEO.cap; this.soil.visible = fill > 0.03;
    this.soil.scale.set(0.3 + 0.24 * fill, 0.12 + 0.3 * fill, 0.4 + 0.16 * fill); this.soil.position.set(0.68, 0.4 - 0.27 * fill, 0);
    if (this.scrN++ % 8 === 0) this.monitor(ex);
    belts(this.pads, TRK, ex, this.q);
    this.sticks[0].rotation.set(inp.lx * 0.3, 0, -inp.ly * 0.3); this.sticks[1].rotation.set(inp.rx * 0.3, 0, -inp.ry * 0.3);
  }
}

class Dozer {
  constructor(scene) {
    this.root = new THREE.Group(); this.root.matrixAutoUpdate = false; scene.add(this.root);
    this.house = this.root; this.eye = [-0.58, 2.76, 0]; this.pipe = [0.2, 2.75, 0.46];
    const mat = partMaterial(0.8), clean = partMaterial(0.35), R = 0.035, k = new Kit(R);
    // belly, track frames, rollers and sprockets
    k.box(-1.75, 1.75, 0.45, 1.0, -0.68, 0.68, DARK);
    for (const s of [-1, 1]) {
      const z = s * DTRK.z;
      k.plate([[-1.2, 0.3], [1.2, 0.3], [1.35, 0.5], [1.2, 0.74], [-1.2, 0.74], [-1.35, 0.5]], z - 0.18, z + 0.18, DARK);
      for (const x of [-1.35, 1.35]) { k.cyl(0.42, 0.24, 'z', DARK, x, 0.53, z, 26).cyl(0.25, 0.36, 'z', PAINT, x, 0.53, z, 22).cyl(0.12, 0.42, 'z', STEEL, x, 0.53, z, 14); for (let i = 0; i < 7; i++) k.cyl(0.028, 0.4, 'z', STEEL, x + 0.18 * Math.cos(i * 0.898), 0.53 + 0.18 * Math.sin(i * 0.898), z, 6); }
      for (let x = -0.9; x < 1; x += 0.36) k.cyl(0.13, 0.4, 'z', STEEL, x, 0.2, z, 14).cyl(0.06, 0.46, 'z', BLACK, x, 0.2, z, 10);
      for (const x of [-0.5, 0.5]) k.cyl(0.08, 0.36, 'z', STEEL, x, 0.86, z, 12);
      k.plate([[-1.75, 1.18], [0.55, 1.18], [0.75, 1.24], [0.55, 1.32], [-1.75, 1.32]], z - 0.36, z + 0.36, PAINT, 0.03).cyl(0.13, 0.12, 'z', STEEL, -0.25, 0.55, s * 1.4, 18); // fenders, push-arm trunnions
      k.box(-1.6, -0.75, 1.3, 1.78, s * 1.0 - 0.3, s * 1.0 + 0.3, PAINT, 0.07).box(-0.62, -0.3, 0.86, 0.92, s * 1.32 - 0.08, s * 1.32 + 0.08, STEEL, 0);
    }
    // hood, grille and exhaust
    k.plate([[-0.1, 1.0], [1.8, 1.0], [1.86, 1.12], [1.84, 1.46], [1.7, 1.56], [-0.1, 1.98]], -0.6, 0.6, PAINT, 0.05).box(1.82, 1.9, 1.06, 1.46, -0.5, 0.5, DARK, 0.02);
    for (let y = 1.1; y < 1.42; y += 0.07) k.box(1.89, 1.92, y, y + 0.04, -0.44, 0.44, BLACK, 0);
    for (const s of [-1, 1]) { for (let x = 0.35; x < 1.5; x += 0.13) k.box(x, x + 0.07, 1.12, 1.42, s * 0.605 - 0.012, s * 0.605 + 0.012, BLACK, 0); k.box(1.6, 1.78, 1.5, 1.64, s * 0.42 - 0.1, s * 0.42 + 0.1, BLACK, 0.02).box(1.775, 1.79, 1.52, 1.62, s * 0.42 - 0.08, s * 0.42 + 0.08, LAMP, 0); }
    k.cyl(0.08, 0.34, 'y', DARK, 0.2, 2.05, 0.46, 16).cyl(0.045, 0.56, 'y', STEEL, 0.2, 2.45, 0.46, 14).cyl(0.11, 0.22, 'y', BLACK, 0.3, 1.98, -0.42, 18).cyl(0.14, 0.05, 'y', DARK, 0.3, 2.11, -0.42, 18);
    // cab
    const [x0, x1, y0, y1, z] = [-1.5, -0.12, 1.32, 3.02, 0.68];
    k.box(x0, x1, 1.0, y0 + 0.3, -z, z, PAINT, 0.05).box(x0 - 0.12, x1 + 0.16, y1, y1 + 0.12, -z - 0.1, z + 0.1, DARK, 0.05).box(x0 + 0.1, x1 - 0.1, y1 + 0.1, y1 + 0.16, -z + 0.12, z - 0.12, PAINT, 0.03);
    for (const s of [-1, 1]) for (const [x, w] of [[x0, 0.1], [-0.86, 0.05], [x1 - 0.08, 0.08]]) k.box(x, x + w, y0 + 0.25, y1, s * z - (s > 0 ? 0.07 : 0), s * z + (s > 0 ? 0 : 0.07), BLACK, 0.01);
    for (const s of [-1, 1]) k.box(x1 + 0.12, x1 + 0.2, y1 - 0.02, y1 + 0.1, s * 0.55 - 0.09, s * 0.55 + 0.09, BLACK, 0.02).box(x1 + 0.195, x1 + 0.21, y1, y1 + 0.08, s * 0.55 - 0.07, s * 0.55 + 0.07, LAMP, 0).box(x0 - 0.13, x0 - 0.1, 1.5, 1.6, s * 0.5 - 0.1, s * 0.5 + 0.1, TAIL, 0)
      .hose([[-0.7, 1.32, s * 1.28], [-0.7, 1.9, s * 1.3], [-0.3, 1.95, s * 1.3], [0.1, 1.9, s * 1.28], [0.12, 1.32, s * 1.26]], 0.018, PAINT);
    k.cyl(0.07, 0.14, 'y', [0xff7a00, 0.2, 0, 5], -1.2, y1 + 0.22, 0.4, 14).box(-0.34, -0.13, 1.62, 2.14, -0.5, 0.5, BLACK, 0.03);
    for (const [sz, w0] of [[-0.26, 0.07], [0.2, 0.07]]) k.box(-0.28, -0.12, 2.1, 2.2, sz - w0, sz + w0, BLACK, 0.02);
    k.hose([[-0.15, 2.38, 0.62], [-0.15, 2.38, 0.47]], 0.015, DARK).geo(new RoundedBoxGeometry(0.036, 0.154, 0.22, 2, 0.016), BLACK, -0.15, 2.38, 0.425, 0, -0.34, 0);
    // tank at the back, with the brackets the ripper hangs from
    k.box(-2.0, -1.5, 1.0, 1.95, -0.72, 0.72, PAINT, 0.08).box(-1.95, -1.6, 0.6, 1.0, -0.6, 0.6, DARK, 0.03);
    for (const s of [-1, 1]) for (const z of [0.3, 0.52]) k.plate([[-1.9, 0.66], [-2.03, 0.72], [-2.03, 0.88], [-1.98, 1.5], [-2.06, 1.56], [-2.06, 1.68], [-1.9, 1.7]], s * z - 0.02, s * z + 0.02, DARK, 0.005);
    for (const s of [-1, 1]) k.cyl(0.05, 0.3, 'z', STEEL, RIP.px, RIP.py, s * 0.41, 14).cyl(0.04, 0.3, 'z', STEEL, -2.03, 1.61, s * 0.41, 14);
    k.mesh(this.root, clean); this.pads = shoes(DTRK.n, 0.075); this.root.add(this.pads);
    this.scr = document.createElement('canvas'); this.scr.width = 256; this.scr.height = 176; this.scrT = new THREE.CanvasTexture(this.scr); this.scrT.colorSpace = THREE.SRGBColorSpace;
    const sm = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.138), new THREE.MeshBasicMaterial({ map: this.scrT })); sm.position.set(-0.168, 2.38, 0.418); sm.rotation.y = -Math.PI / 2 - 0.34; this.root.add(sm); this.scrN = 0;
    this.sticks = [-0.26, 0.2].map((sz, i) => {
      const g = new THREE.Group(); g.position.set(-0.18, 2.18, sz); this.root.add(g);
      const sk = new Kit(0.018).cyl(0.04, 0.05, 'y', RUBBER, 0, 0.025, 0, 12, 0.018).cyl(0.011, 0.17, 'y', STEEL, 0, 0.09, 0, 8);
      if (i) sk.box(-0.022, 0.022, 0.14, 0.24, -0.02, 0.02, BLACK).cyl(0.008, 0.012, 'y', [0x8fd46a, 0.4, 0, 1], 0, 0.245, 0, 8);
      else sk.cyl(0.017, 0.1, 'z', BLACK, 0, 0.19, 0, 10);
      sk.mesh(g, clean); return g;
    });
    for (const s of [-1, 1]) { const l = label('LC 6', 0.6, 0.24, '#1b1e20'); l.position.set(-1.18, 1.55, s * 1.306); if (s < 0) l.rotation.y = Math.PI; this.root.add(l); }
    const seat = this.seat = new THREE.Group(); seat.position.set(-1.2, 0, 0.9); this.root.add(seat); operator(seat, clean);
    this.glass = new THREE.Mesh(new THREE.BoxGeometry(x1 - x0 - 0.1, y1 - y0 - 0.32, z * 2 - 0.05), new THREE.MeshStandardMaterial({ color: 0x31424a, roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false, envMapIntensity: 2.2 }));
    this.glass.position.set((x0 + x1) / 2, (y0 + y1) / 2 + 0.15, 0); this.root.add(this.glass);

    // blade: curved mouldboard with a worn face, cutting edge and end bits. Origin at the cutting edge.
    const H = DOZ.height, w = DOZ.width / 2, face = [], back = [];
    for (let i = 0; i <= 8; i++) { const t = i / 8, x = -0.3 * Math.sin(Math.PI * (0.12 + t * 0.8)) + 0.13, y = 0.06 + t * (H - 0.06); face.push([x, y]); back.unshift([x - 0.09, y]); }
    this.blade = new THREE.Group(); this.root.add(this.blade);
    const b = new Kit(0.012).plate([...face, ...back], -w, w, PAINT, 0).plate(face.slice(0, 6).concat(face.slice(0, 6).reverse().map(([x, y]) => [x - 0.02, y])).map(([x, y]) => [x + 0.012, y]), -w + 0.05, w - 0.05, WORN, 0);
    b.plate([[-0.03, 0], [0.04, 0], [0.06, 0.2], [0.02, 0.22]], -w, w, [0xb4b0a7, 0.35, 0.9], 0.006);
    for (const s of [-1, 1]) b.plate([[-0.1, 0], [0.09, 0], [0.1, 0.3], [0.12, H], [-0.2, H], [-0.26, 0.6]], s * w - 0.025, s * w + 0.025, DARK).box(-0.42, -0.2, 0.2, 0.42, s * 1.42 - 0.1, s * 1.42 + 0.1, DARK).box(-0.34, -0.18, 0.62, 0.82, s * 0.5 - 0.08, s * 0.5 + 0.08, DARK);
    b.box(-0.36, -0.18, 0.28, 0.5, -w + 0.1, w - 0.1, PAINT, 0.03).box(-0.36, -0.18, 0.8, 0.96, -w + 0.1, w - 0.1, PAINT, 0.03).box(-0.17, 0.03, H - 0.01, H + 0.05, -w, w, DARK, 0.01);
    b.mesh(this.blade, mat);
    const unit = (r, c) => { const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 1, 18).rotateZ(-Math.PI / 2).translate(0.5, 0, 0), new THREE.MeshStandardMaterial({ color: c[0], roughness: c[1], metalness: c[2] })); m.castShadow = m.receiveShadow = true; this.root.add(m); return m; };
    // ripper: toolbar and three shanks. Origin at the points, which sit RIP.toe ahead of the bar's pins.
    this.ripper = new THREE.Group(); this.root.add(this.ripper); const y = RIP.shank, x = -RIP.toe, p = new Kit(0.015);
    p.box(x - 0.24, x - 0.02, y - 0.13, y + 0.13, -1.05, 1.05, PAINT, 0.03);
    for (const s of [-1, 1]) { p.box(x - 0.26, x, y - 0.15, y + 0.15, s * 1.05 - 0.02, s * 1.05 + 0.02, DARK); for (const z of [0.3, 0.52]) p.plate([[x - 0.06, y - 0.1], [x + 0.05, y - 0.05], [x + 0.05, y + 0.05], [x - 0.02, y + 0.36], [x - 0.12, y + 0.36], [x - 0.2, y + 0.1]], s * z - 0.02, s * z + 0.02, DARK, 0.005); p.cyl(0.05, 0.3, 'z', STEEL, x, y, s * 0.41, 14).cyl(0.04, 0.3, 'z', STEEL, x - 0.07, y + 0.31, s * 0.41, 14); }
    for (const z of RIP.z) {
      p.box(x - 0.29, x + 0.03, y - 0.17, y + 0.17, z - 0.09, z + 0.09, DARK, 0.02).cyl(0.03, 0.24, 'z', STEEL, x - 0.13, y + 0.05, z, 12);
      p.plate([[x - 0.23, y + 0.3], [x - 0.04, y + 0.3], [x - 0.05, 0.42], [-0.13, 0.2], [-0.05, 0.09], [-0.14, 0.03], [-0.25, 0.14], [x - 0.22, 0.4]], z - 0.04, z + 0.04, WORN, 0.008);
      p.plate([[0, 0], [-0.03, 0.05], [-0.13, 0.15], [-0.2, 0.08], [-0.12, 0]], z - 0.05, z + 0.05, [0xb4b0a7, 0.35, 0.9], 0.006);
    }
    p.mesh(this.ripper, mat);
    const beam = () => { const m = new THREE.Mesh(new THREE.BoxGeometry(1, 0.24, 0.16).translate(0.5, 0, 0), new THREE.MeshStandardMaterial({ color: PAINT[0], roughness: 0.45 })); m.castShadow = m.receiveShadow = true; this.root.add(m); return m; };
    this.arms = [-1, 1].map((s) => ({ s, arm: beam(), a: unit(0.075, PAINT), b: unit(0.04, CHROME) }));
    this.links = [-1, 1].map((s) => { const link = beam(); link.scale.set(1, 0.6, 0.9); return { z: s * 0.41, link, a: unit(0.06, PAINT), b: unit(0.032, CHROME) }; }); this.q = new THREE.Object3D();
  }
  line(m, p, q, z, len) { m.position.set(p[0], p[1], z); m.rotation.z = Math.atan2(q[1] - p[1], q[0] - p[0]); m.scale.x = len || Math.hypot(q[0] - p[0], q[1] - p[1]); }
  // Live grade-control display in the dozer cab: blade/ripper height, heap load, cross-slope bar and hold-level lamp
  monitor(d) {
    const g = this.scr.getContext('2d'), rip = d.ripDepth > 0.03, h = rip ? -d.ripDepth : d.tip()[1], held = d.hold !== null, roll = d.r[1] + d.tilt;
    g.fillStyle = '#0b1a1e'; g.fillRect(0, 0, 256, 176);
    g.fillStyle = '#13282e'; g.fillRect(112, 14, 132, 108);
    g.strokeStyle = '#355860'; g.lineWidth = 2; g.beginPath(); g.moveTo(120, 68); g.lineTo(236, 68); g.moveTo(178, 26); g.lineTo(178, 110); g.stroke();
    g.save(); g.translate(178, 68 - clamp(h, -1, 1) * 18); g.rotate(clamp(roll, -0.45, 0.45));
    g.strokeStyle = held ? '#8fd46a' : '#ffb02e'; g.lineWidth = 8; g.lineCap = 'round'; g.beginPath(); g.moveTo(-46, 0); g.lineTo(46, 0); g.stroke(); g.restore();
    g.fillStyle = held ? '#8fd46a' : (d.ripTo ?? d.rip) <= 0 ? '#ffb02e' : '#213a42'; g.fillRect(112, 132, 132, 30);
    g.fillStyle = held || (d.ripTo ?? d.rip) <= 0 ? '#0c1810' : '#9fc4c8'; g.font = '700 15px "Avenir Next",sans-serif'; g.textAlign = 'center';
    g.fillText(held ? `HOLD ${d.hold >= 0 ? '+' : '−'}${Math.abs(d.hold).toFixed(2)} m` : (d.ripTo ?? d.rip) <= 0 ? 'RIPPER DOWN' : 'FREE GRADE', 178, 152); g.textAlign = 'left';
    g.fillStyle = '#9fc4c8'; g.font = '600 15px "Avenir Next",sans-serif'; g.fillText(rip ? 'RIP m' : 'BLADE m', 10, 24); g.fillText('LOAD m³', 10, 104);
    g.fillStyle = '#fff'; g.font = '700 32px "Avenir Next",sans-serif'; g.fillText(`${h < 0 ? '−' : '+'}${Math.abs(h).toFixed(2)}`, 10, 58); g.fillText(d.load.toFixed(2), 10, 138);
    this.scrT.needsUpdate = true;
  }
  update(d, inp = REST) {
    this.root.matrix.makeBasis(V(...d.f), V(...d.u), V(...d.r)).setPosition(d.x, d.y, d.z);
    this.blade.position.set(DOZ.bx, d.lift, 0); this.blade.rotation.x = -d.tilt;
    for (const { s, arm, a, b } of this.arms) {
      const up = (z) => d.lift + z * d.tilt;
      this.line(arm, [-0.25, 0.55], [DOZ.bx - 0.3, up(s * 1.42) + 0.31], s * 1.42);
      const p = [1.5, 1.42], q = [DOZ.bx - 0.26, up(s * 0.5) + 0.72]; this.line(a, p, q, s * 0.72, 0.62); this.line(b, p, q, s * 0.72);
    }
    const X = ripX(d.rip); this.ripper.position.set(X, d.rip, 0);
    for (const { z, link, a, b } of this.links) {
      const pin = [X - RIP.toe, d.rip + RIP.shank], from = [-2.03, 1.61], to = [pin[0] - 0.07, pin[1] + 0.31];
      this.line(link, [RIP.px, RIP.py], pin, z); this.line(a, from, to, z, 0.42); this.line(b, from, to, z);
    }
    if (this.scrN++ % 8 === 0) this.monitor(d);
    this.sticks[0].rotation.set(inp.lx * 0.28, 0, -inp.ly * 0.28); this.sticks[1].rotation.set(inp.rx * 0.28, 0, -inp.ry * 0.28);
    belts(this.pads, DTRK, d, this.q); this.root.updateMatrixWorld(true);
  }
}

class Hauler {
  constructor(scene, soilMat) {
    this.root = new THREE.Group(); scene.add(this.root);
    const k = new Kit(0.03), z = 1.25;
    k.box(-3.5, 3.4, 0.7, 0.95, -0.45, 0.45, BLACK).box(-3.45, 1.45, 1.07, 1.24, -z, z, REDD);
    k.box(-3.56, -3.42, 1.2, 2.17, -z, z, RED).box(1.4, 1.54, 1.2, 2.46, -z, z, RED).box(1.0, 2.5, 2.44, 2.5, -1.1, 1.1, RED);
    for (const s of [-1, 1]) {
      k.box(-3.5, 1.5, 1.2, 2.13, s * 1.2 - 0.05, s * 1.2 + 0.05, RED).box(-3.55, 1.55, 2.1, 2.2, s * 1.2 - 0.075, s * 1.2 + 0.075, WORN);
      for (let x = -3.05; x < 1.5; x += 0.72) k.box(x, x + 0.09, 1.2, 2.12, s * 1.27 - 0.045, s * 1.27 + 0.045, REDD);
      k.box(-3.45, -0.6, 0.98, 1.05, s * 1.02 - 0.24, s * 1.02 + 0.24, BLACK).box(1.95, 2.9, 1.02, 1.12, s * 1.03 - 0.22, s * 1.03 + 0.22, RED);
      k.box(3.49, 3.55, 1.02, 1.24, s * 0.88 - 0.17, s * 0.88 + 0.17, LAMP).box(-3.58, -3.55, 0.95, 1.05, s * 0.9 - 0.16, s * 0.9 + 0.16, TAIL);
      k.cyl(0.3, 1.1, 'x', CHROME, 0.4, 0.72, s * 0.95, 22).cyl(0.055, 2.4, 'y', CHROME, 1.62, 2.1, s * 1.12, 14);
      k.hose([[3.0, 2.5, s * 1.18], [3.1, 2.5, s * 1.45], [3.1, 2.1, s * 1.45]], 0.015, CHROME).box(3.06, 3.12, 2.0, 2.45, s * 1.45 - 0.09, s * 1.45 + 0.09, CHROME);
    }
    k.plate([[1.72, 0.8], [3.12, 0.8], [3.12, 1.9], [2.86, 2.85], [1.72, 2.85]], -1.18, 1.18, RED, 0.04).box(3.05, 3.48, 0.68, 1.78, -1.0, 1.0, RED, 0.1);
    k.box(1.74, 2.86, 2.83, 2.92, -1.14, 1.14, DARK).box(3.44, 3.62, 0.5, 0.82, -1.24, 1.24, CHROME, 0.05);
    for (let y = 0.95; y < 1.65; y += 0.1) k.box(3.46, 3.5, y, y + 0.05, -0.55, 0.55, CHROME, 0);
    const GL = [0x0d1518, 0.06, 0.4];
    k.geo(new THREE.PlaneGeometry(2.0, 0.78), GL, 3.012, 2.36, 0, 0, Math.PI / 2, 0); k.g[k.g.length - 1].translate(-3.012, -2.36, 0).rotateZ(0.267).translate(3.012, 2.36, 0);
    for (const s of [-1, 1]) k.plate([[1.98, 1.95], [2.98, 1.95], [2.8, 2.66], [1.98, 2.66]], s * 1.18 - 0.012, s * 1.18 + 0.012, GL, 0).box(1.88, 1.9, 1.0, 2.7, s * 1.181 - 0.006, s * 1.181 + 0.006, BLACK, 0).box(2.0, 2.16, 1.78, 1.82, s * 1.19 - 0.02, s * 1.19 + 0.02, CHROME, 0);
    const pm = partMaterial(0.6); k.mesh(this.root, pm);
    for (const s of [-1, 1]) { const l = label('LAUREL CREEK HAULING', 2.3, 0.22, '#f3e6c6'); l.position.set(-1.05, 1.66, s * 1.322); if (s < 0) l.rotation.y = Math.PI; this.root.add(l); }
    this.wheels = [2.4, -1.3, -2.5].flatMap((x) => [-1, 1].map((s) => {
      const g = new THREE.Group(); g.position.set(x, 0.5, s * 1.02); this.root.add(g); const w = new Kit(0);
      w.geo(new THREE.LatheGeometry([[0.27, -0.17], [0.44, -0.18], [0.49, -0.13], [0.5, 0], [0.49, 0.13], [0.44, 0.18], [0.27, 0.17]].map((p) => new THREE.Vector2(...p)), 30), RUBBER, 0, 0, 0, Math.PI / 2);
      for (let i = 0; i < 26; i++) { const a = i / 26 * 6.283; w.geo(new THREE.BoxGeometry(0.03, 0.05, 0.3), RUBBER, 0.492 * Math.cos(a), 0.492 * Math.sin(a), 0, 0, 0, a + Math.PI / 2); }
      w.cyl(0.29, 0.22, 'z', CHROME, 0, 0, 0, 24).cyl(0.11, 0.36, 'z', DARK, 0, 0, 0, 16); for (let i = 0; i < 8; i++) w.cyl(0.02, 0.27, 'z', STEEL, 0.2 * Math.cos(i * 0.785), 0.2 * Math.sin(i * 0.785), 0, 6);
      w.mesh(g, pm); return g;
    }));
    const { nx, nz } = BED, g = this.bg = new THREE.PlaneGeometry(BED.x1 - BED.x0, BED.z * 2, nx, nz).rotateX(-Math.PI / 2);
    this.bed = new THREE.Mesh(g, soilMat); this.bed.position.set((BED.x0 + BED.x1) / 2, BED.floor, 0);
    this.bed.receiveShadow = true; this.bed.frustumCulled = false; this.root.add(this.bed);
  }
  update(t) {
    this.root.visible = !!t; if (!t) return;
    this.root.position.set(t.x, t.y, t.z); this.root.rotation.z = t.pitch;
    for (const w of this.wheels) w.rotation.z = -t.x / 0.5;
    const { nx, nz } = BED, p = this.bg.attributes.position; this.bed.visible = t.load > 0.02;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      let s = 0, n = 0;
      for (const [a, b] of [[i - 1, j - 1], [i, j - 1], [i - 1, j], [i, j]]) if (a >= 0 && b >= 0 && a < nx && b < nz) { s += t.g[b * nx + a]; n++; }
      p.setY(j * (nx + 1) + i, s / n + 0.02);
    }
    p.needsUpdate = true; this.bg.computeVertexNormals();
  }
}

// ---------------------------------------------------------------- scenery
function leafTexture(needle) {
  const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d');
  for (let i = 0; i < (needle ? 150 : 64); i++) {
    const a = rnd(0, 6.283), r = 52 * Math.sqrt(rnd()), v = 150 + rnd(0, 105) | 0; g.save(); g.translate(64 + Math.cos(a) * r, 64 + Math.sin(a) * r); g.rotate(rnd(0, 6.283)); g.fillStyle = `rgb(${v},${v},${v})`; g.beginPath();
    if (needle) g.rect(-9, -1, 18, 2); else g.ellipse(0, 0, rnd(6, 10), rnd(3.5, 5.5), 0, 0, 6.283); g.fill(); g.restore();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
// A tree is a trunk with limbs plus a cloud of leaf cards shaded as one soft volume.
function treeGeo(pine) {
  const leaf = [], nrm = [], uv = [], wood = new Kit(), o = new THREE.Object3D(), v = V(0, 0, 0);
  const card = (x, y, z, s, n) => { o.position.set(x, y, z); o.rotation.set(rnd(-1.2, 1.2), rnd(0, 6.28), rnd(0, 6.28)); o.scale.setScalar(s); o.updateMatrix(); for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]]) { v.set(a - 0.5, b - 0.5, 0).applyMatrix4(o.matrix); leaf.push(v.x, v.y, v.z); nrm.push(n.x, n.y, n.z); uv.push(a, b); } };
  if (pine) {
    wood.cyl(0.2, 9, 'y', 0x4a3526, 0, 4.5, 0, 7, 0.03);
    for (let i = 0; i < 190; i++) { const t = Math.pow(rnd(), 0.75), y = 1.3 + t * 8.2, r = (1 - t) * 2.3 * Math.sqrt(rnd(0.3, 1)) + 0.05, a = rnd(0, 6.283); card(Math.cos(a) * r, y - r * 0.35, Math.sin(a) * r, 1.0 + (1 - t) * 0.7, V(Math.cos(a), 0.5, Math.sin(a)).normalize()); }
  } else {
    wood.cyl(0.26, 3.6, 'y', 0x4b3a2c, 0, 1.6, 0, 8, 0.15); const bl = [];
    for (let i = 0; i < 6; i++) { const a = i * 1.05 + rnd(0, 0.6), r = i ? rnd(0.9, 1.7) : 0, p = V(Math.cos(a) * r, i ? rnd(3.6, 5.6) : 6.1, Math.sin(a) * r); bl.push([p, rnd(1.2, 1.75)]); wood.hose([[0, 2.4, 0], [p.x * 0.4, 3.3, p.z * 0.4], [p.x, p.y, p.z]], 0.07, 0x4b3a2c); }
    for (let i = 0; i < 230; i++) { const [p, r] = bl[i % 6], d = V(rnd(-1, 1), rnd(-0.8, 1), rnd(-1, 1)).normalize().multiplyScalar(r * rnd(0.7, 1.02)), q = p.clone().add(d); card(q.x, q.y, q.z, rnd(1.0, 1.5), q.clone().sub(V(0, 4.1, 0)).normalize().lerp(d.normalize(), 0.4).add(V(0, 0.45, 0)).normalize()); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(leaf, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return { leaf: g, wood: mergeGeometries(wood.g) };
}
function leafMaterial(needle) {
  const m = new THREE.MeshStandardMaterial({ map: leafTexture(needle), alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.85 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uT; varying float vLy;').replace('#include <begin_vertex>', '#include <begin_vertex>\nfloat ph=instanceMatrix[3].x+instanceMatrix[3].z; transformed+=vec3(.05,.02,.04)*sin(uT*1.7+ph+position.y*2.+position.x*3.); vLy=clamp(length(position.xz)*.3+position.y*.09,0.,1.);');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vLy;').replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb*=.35+.85*vLy;')
      .replace('#include <normal_fragment_begin>', 'float faceDirection=1.; vec3 normal=normalize(vNormal); vec3 nonPerturbedNormal=normal;');
  };
  return m;
}
function scenery(scene, groundMat) {
  // Outer land shares the ground shader, so grass and gravel run on seamlessly.
  const E = 260, C = 4, W = 2 * E / C + 1, pos = [], nor = [], idx = [];
  const skip = (x, z) => x >= -28 && x < 28 && z >= -28 && z < 28;
  for (let j = 0; j < W; j++) for (let i = 0; i < W; i++) { const x = i * C - E, z = j * C - E, e = 0.6; pos.push(x, baseHeight(x, z) - (Math.max(Math.abs(x), Math.abs(z)) < 30 ? 0.04 : 0), z); const n = V(baseHeight(x - e, z) - baseHeight(x + e, z), 2 * e, baseHeight(x, z - e) - baseHeight(x, z + e)).normalize(); nor.push(n.x, n.y, n.z); }
  for (let j = 0; j < W - 1; j++) for (let i = 0; i < W - 1; i++) { if (skip(i * C - E, j * C - E)) continue; const k = j * W + i; idx.push(k, k + W, k + 1, k + 1, k + W, k + W + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aS', new THREE.BufferAttribute(new Float32Array(W * W * 3), 3)); g.setAttribute('aZ', new THREE.BufferAttribute(new Float32Array(W * W * 4), 4)); g.setIndex(idx);
  const land = new THREE.Mesh(g, groundMat); land.receiveShadow = true; scene.add(land);
  // Ridges fading into the haze
  for (let r = 0; r < 3; r++) {
    const R = 300 + r * 150, n = 160, p = [], ix = [];
    for (let i = 0; i <= n; i++) { const a = i / n * 6.2832, h = 26 + r * 22 + 13 * Math.sin(a * 3 + r * 2) + 8 * Math.sin(a * 7 + r) + 3.5 * Math.sin(a * 17 + r * 5) + 1.5 * Math.sin(a * 41); p.push(Math.cos(a) * R, -20, Math.sin(a) * R, Math.cos(a) * (R + 60), h, Math.sin(a) * (R + 60)); if (i < n) ix.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3); }
    const q = new THREE.BufferGeometry(); q.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); q.setIndex(ix); q.computeVertexNormals(); scene.add(new THREE.Mesh(q, new THREE.MeshStandardMaterial({ color: 0x5a4a2c, roughness: 1, side: THREE.DoubleSide })));
  }
  // Trees
  const fall = [0xb8481a, 0xd07a1c, 0xd9a02a, 0x9c2f16, 0x8a8a2c, 0xc25f20, 0xcf8f22], spots = [[], [], [], []], c = new THREE.Color(); let n = 0;
  const near = [[-22, 18], [-26, 6], [22, 21], [26, 12], [14, 25.5], [-9, 26], [27, -20], [-27, -24]];
  while (n < 520) {
    const close = n < near.length, x = close ? near[n][0] : rnd(-235, 235), z = close ? near[n][1] : rnd(-235, 235);
    if (!close && (Math.hypot(x, z) < 45 || Math.abs(z - ROAD_Z) < 9 || Math.abs(z - RAIL_Z) < 9 || (Math.abs(z + 30) < 13 && Math.abs(x) < 105) || Math.sin(x * 0.045) * Math.cos(z * 0.05) + rnd(-0.6, 0.6) < -0.25)) continue;
    spots[rnd() < 0.27 ? 3 : n % 3].push([x, baseHeight(x, z) - 0.15, z, rnd(0.8, 1.45)]); n++;
  }
  const o = new THREE.Object3D(), lm = leafMaterial(false), pmN = leafMaterial(true), wm = partMaterial(0), blob = [];
  const kinds = [0, 1, 2, 3].map((i) => treeGeo(i === 3)), groups = [];
  spots.forEach((list, i) => { const by = {}; for (const s of list) (by[((Math.atan2(s[2], s[0]) + Math.PI) / 6.2832 * 7.99 | 0)] ||= []).push(s); for (const l of Object.values(by)) groups.push([l, i]); });
  groups.forEach(([list, i]) => {
    const t = kinds[i], A = new THREE.InstancedMesh(t.leaf, i === 3 ? pmN : lm, list.length), B = new THREE.InstancedMesh(t.wood, wm, list.length);
    list.forEach((s, j) => { o.position.set(s[0], s[1], s[2]); o.scale.setScalar(s[3]); o.rotation.y = s[0]; o.updateMatrix(); A.setMatrixAt(j, o.matrix); B.setMatrixAt(j, o.matrix); A.setColorAt(j, i === 3 ? c.set(0x4c6a3a).multiplyScalar(rnd(0.7, 1.1)) : c.set(fall[rnd(0, fall.length) | 0]).multiplyScalar(rnd(0.85, 1.25))); blob.push(s); });
    A.computeBoundingSphere(); B.computeBoundingSphere(); scene.add(A, B);
  });
  const cv = document.createElement('canvas'); cv.width = cv.height = 64; const cx = cv.getContext('2d'), gr = cx.createRadialGradient(32, 32, 2, 32, 32, 32); gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); cx.fillStyle = gr; cx.fillRect(0, 0, 64, 64);
  const bm = new THREE.InstancedMesh(new THREE.PlaneGeometry(8, 8).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(cv), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40 }), blob.length);
  blob.forEach((s, i) => { const e = 1, q = V(baseHeight(s[0] - e, s[2]) - baseHeight(s[0] + e, s[2]), 2 * e, baseHeight(s[0], s[2] - e) - baseHeight(s[0], s[2] + e)).normalize(); o.position.set(s[0], s[1] + 0.25, s[2]); o.quaternion.setFromUnitVectors(V(0, 1, 0), q); o.scale.setScalar(s[3]); o.updateMatrix(); bm.setMatrixAt(i, o.matrix); }); bm.frustumCulled = false; scene.add(bm);

  // Road, rail line, houses, site furniture
  const k = new Kit(), ASPH = [0x4a4845, 0.95, 0];
  for (const s of [-1, 1]) { k.box(s > 0 ? 30 : -260, s > 0 ? 260 : -30, -0.2, 0.05, ROAD_Z - 3, ROAD_Z + 3, ASPH); for (let x = 34; x < 250; x += 8) k.box(s * x - 1.5, s * x + 1.5, 0.05, 0.06, ROAD_Z - 0.07, ROAD_Z + 0.07, 0xc9a54a); }
  k.plate([[RAIL_Z - 3, -0.1], [RAIL_Z + 3, -0.1], [RAIL_Z + 1.8, 0.28], [RAIL_Z - 1.8, 0.28]], -260, 260, 0x6d665d); k.g[k.g.length - 1].rotateY(-Math.PI / 2);
  for (let x = -259; x < 260; x += 0.9) k.box(x, x + 0.26, 0.25, 0.34, RAIL_Z - 1.3, RAIL_Z + 1.3, 0x3a2c22);
  for (const s of [-1, 1]) k.box(-260, 260, 0.34, 0.5, RAIL_Z + s * 0.75 - 0.04, RAIL_Z + s * 0.75 + 0.04, [0x8a7a6c, 0.3, 0.9]);
  const house = (x, z, w, d, wall, roof) => {
    const y = baseHeight(x, z) - 0.4, a = d / 2;
    k.box(x - w / 2 - 0.1, x + w / 2 + 0.1, y, y + 0.7, z - a - 0.1, z + a + 0.1, 0x77716a);
    for (let q = 0.7; q < 4; q += 0.22) k.box(x - w / 2 - 0.02 * ((q / 0.22 | 0) % 2), x + w / 2 + 0.02 * ((q / 0.22 | 0) % 2), y + q, y + q + 0.22, z - a - 0.02 * ((q / 0.22 | 0) % 2), z + a + 0.02 * ((q / 0.22 | 0) % 2), wall);
    const tri = (h, e, dp) => new THREE.ExtrudeGeometry(new THREE.Shape([new THREE.Vector2(-a - e, 0), new THREE.Vector2(a + e, 0), new THREE.Vector2(0, h)]), { depth: dp, bevelEnabled: false });
    k.geo(tri(2.5, 0.02, w), wall, x - w / 2, y + 4, z, 0, Math.PI / 2, 0);
    const L = Math.hypot(a + 0.6, 2.9); for (const s of [-1, 1]) k.geo(new THREE.BoxGeometry(w + 1, 0.14, L), roof, x, y + 5.32, z + s * (a + 0.6) / 2, s * Math.atan2(2.9, a + 0.6));
    k.box(x + w / 4, x + w / 4 + 0.8, y + 5, y + 7.8, z - 1.4, z - 0.6, 0x7a4334);
    const f = z + a, win = (wx, y0, y1, ww) => k.box(wx - ww - 0.1, wx + ww + 0.1, y + y0 - 0.1, y + y1 + 0.1, f, f + 0.07, 0xe8e2d4).box(wx - ww, wx + ww, y + y0, y + y1, f + 0.05, f + 0.09, WINDOW).box(wx - 0.03, wx + 0.03, y + y0, y + y1, f + 0.08, f + 0.11, 0xe8e2d4);
    win(x - w / 3.4, 1.7, 3.1, 0.6); win(x + w / 3.4, 1.7, 3.1, 0.6); k.box(x - 0.5, x + 0.5, y + 0.7, y + 2.9, f, f + 0.08, 0x3d2a20);
    k.box(x - w / 2, x + w / 2, y + 0.4, y + 0.7, f, f + 2, 0x8c8272).box(x - w / 2, x + w / 2, y + 3.2, y + 3.34, f, f + 2.2, roof); for (let p = -2; p <= 2; p++) k.box(x + p * w / 4.3 - 0.07, x + p * w / 4.3 + 0.07, y + 0.7, y + 3.2, f + 1.85, f + 2, 0xe8e2d4);
  };
  const walls = [0xcfc4a8, 0x8c3a2c, 0x7d9496, 0xc9ad72, 0x9ca59f];
  for (let i = 0; i < 8; i++) if (i !== 3) house(-88 + i * 24, -31 - (i % 2) * 3, 10 + (i % 3) * 2, 8, walls[i % 5], i % 2 ? 0x3d434a : 0x4a3a34);
  const ox = -15, oz = -17;
  k.box(ox - 4, ox + 4, 0.5, 3.2, oz - 1.5, oz + 1.5, [0xd8d4c8, 0.5, 0.1]).box(ox - 4.1, ox + 4.1, 3.2, 3.35, oz - 1.6, oz + 1.6, DARK); for (let x = -3.9; x < 4; x += 0.26) k.box(ox + x, ox + x + 0.1, 0.5, 3.2, oz + 1.48, oz + 1.53, [0xe2dfd4, 0.5, 0.1]);
  for (const x of [-2, 2.5]) k.box(ox + x - 0.85, ox + x + 0.85, 1.6, 2.7, oz + 1.5, oz + 1.57, DARK).box(ox + x - 0.75, ox + x + 0.75, 1.7, 2.6, oz + 1.55, oz + 1.58, WINDOW);
  k.box(ox - 0.2, ox + 0.8, 0.6, 2.7, oz + 1.5, oz + 1.58, RED).box(ox - 0.4, ox + 1, 0, 0.3, oz + 1.5, oz + 2.4, STEEL); for (let x = -3.6; x < 4; x += 2.4) k.box(ox + x, ox + x + 0.4, 0, 0.5, oz - 1.2, oz + 1.2, 0x77716a);
  // Trophy bench beside the office steps: unearthed Open Site finds sit here permanently.
  k.box(-13.9, -11.1, 0.76, 0.84, -15.25, -14.45, 0x9c7648).box(-13.8, -11.2, 0.32, 0.38, -14.9, -14.8, 0x7a5b36);
  for (const bx of [-13.75, -11.25]) for (const bz of [-15.18, -14.52]) k.box(bx - 0.05, bx + 0.05, 0, 0.76, bz - 0.05, bz + 0.05, 0x7a5b36);
  for (let i = 0; i < 3; i++) { const y = 0.45 + (i === 2 ? 0.8 : 0), z = -17 + (i === 2 ? 0.5 : i * 0.95); k.geo(new THREE.CylinderGeometry(0.45, 0.45, 6, 28, 1, true), [0x9a978f, 0.9, 0], 9, y, z, 0, 0, Math.PI / 2).cyl(0.38, 6.02, 'x', [0x15161a, 1, 0], 9, y, z, 24); }
  for (let i = 0; i < 5; i++) k.box(14, 17, 0.1 + i * 0.13, 0.2 + i * 0.13, -18, -16.4, 0xa8814f); // timber
  for (let x = -28; x <= 28; x += 3.5) { k.box(x - 0.07, x + 0.07, -0.2, 1.35, 28.4, 28.54, 0x6b5a48); if (x < 28) for (const y of [0.5, 1.0]) k.box(x, x + 3.5, y, y + 0.13, 28.34, 28.4, 0x7b6852); }
  for (let x = -26; x <= 26; x += 6.5) for (const z of [ROAD_Z - 3.2, ROAD_Z + 2.9]) if (Math.abs(x) > 8) k.box(x - 0.19, x + 0.19, 0, 0.04, z - 0.19, z + 0.19, BLACK).cyl(0.14, 0.62, 'y', ORANGE, x, 0.34, z, 16, 0.025).cyl(0.1, 0.12, 'y', [0xf4f1e8, 0.3, 0], x, 0.38, z, 16, 0.082);
  k.mesh(scene, partMaterial(0));
  const sign = label('LAUREL CREEK SITE WORKS', 5.4, 0.36, '#24282b'); sign.position.set(ox, 2.95, oz + 1.56); scene.add(sign);

  // An American Rails freight rolls through now and then.
  const t = new Kit(0.04), AR = [0xd9591c, 0.4, 0.05];
  t.box(-10, 10, 0.95, 1.5, -1.5, 1.5, DARK).box(-9.5, 5, 1.5, 4.1, -1.2, 1.2, AR, 0.1).box(5, 8.4, 1.5, 4.6, -1.5, 1.5, AR, 0.12).box(8.4, 9.9, 1.5, 2.9, -1.2, 1.2, AR, 0.2).box(-9.5, 8.5, 4.05, 4.3, -1.22, 1.22, DARK).box(8.38, 8.46, 3.4, 4.2, -1.25, 1.25, [0x0d1518, 0.06, 0.4]).box(8.45, 8.55, 4.3, 4.5, -0.3, 0.3, LAMP);
  for (const x of [-7, -4.5]) t.cyl(0.8, 0.2, 'y', BLACK, x, 4.38, 0, 20);
  const boxes = [0xa8392a, 0x2f5a75, 0x2a7566, 0xb87f22, 0xc9c2ae].map((q) => [q, 0.6, 0.1]);
  for (let i = 0; i < 10; i++) {
    const x = -21 - i * 17.5; t.box(x - 8, x + 8, 0.7, 1.2, -1.3, 1.3, [0x7a4a2a, 0.7, 0.1]);
    const crate = (y, c) => { t.box(x - 6.2, x + 6.2, y, y + 2.5, -1.18, 1.18, c, 0); for (let q = -6.1; q < 6.1; q += 0.5) t.box(x + q, x + q + 0.25, y + 0.1, y + 2.4, -1.22, 1.22, c, 0); };
    crate(1.2, boxes[i % 5]); if (i % 3 !== 1) crate(3.75, boxes[(i * 2 + 1) % 5]);
  }
  for (let x = -183; x < 9; x += 5.8) for (const z of [-0.8, 0.8]) t.cyl(0.45, 0.2, 'z', STEEL, x, 0.95, z, 16);
  const train = new THREE.Group(); scene.add(train); t.mesh(train, partMaterial(0.4), false); train.position.set(-240, 0, RAIL_Z);
  for (const s of [-1, 1]) { const l = label('AMERICAN RAILS', 11, 1.3); l.position.set(-2.4, 2.9, s * 1.22); if (s < 0) l.rotation.y = Math.PI; train.add(l); }
  return train;
}
function findMesh(kind) {
  const k = new Kit(0.02), g = new THREE.Group(), BONE = [0xd9c9a3, 0.75, 0], RUST = [0x6d3a1e, 0.85, 0.4];
  if (kind === 'bottle') k.cyl(0.09, 0.3, 'y', [0x1d6b4a, 0.08, 0.1], 0, 0.15, 0, 18).cyl(0.09, 0.1, 'y', [0x1d6b4a, 0.08, 0.1], 0, 0.35, 0, 18, 0.03).cyl(0.03, 0.12, 'y', [0x1d6b4a, 0.08, 0.1], 0, 0.45, 0, 12);
  if (kind === 'horseshoe') k.geo(new THREE.TorusGeometry(0.17, 0.035, 8, 24, 4.4), RUST, 0, 0.2, 0, 0, 0, 2.5);
  if (kind === 'ammonite') for (let i = 0; i < 44; i++) { const a = i * 0.36, r = 0.03 + i * 0.0055; k.geo(new THREE.TorusGeometry(0.015 + i * 0.0014, 0.012 + i * 0.0006, 6, 12), [0xb08d5e, 0.5, 0.1], Math.cos(a) * r, 0.28 + Math.sin(a) * r, 0, 0, 0, a); }
  if (kind === 'strongbox') k.box(-0.28, 0.28, 0, 0.26, -0.18, 0.18, RUST).cyl(0.18, 0.56, 'x', RUST, 0, 0.26, 0, 18).box(-0.2, -0.15, 0, 0.45, -0.2, 0.2, [0xb8862c, 0.35, 0.9]).box(0.15, 0.2, 0, 0.45, -0.2, 0.2, [0xb8862c, 0.35, 0.9]).box(-0.05, 0.05, 0.2, 0.32, 0.17, 0.22, [0xb8862c, 0.35, 0.9]);
  if (kind === 'skull') { k.plate([[-0.5, 0.05], [-0.45, 0.45], [-0.2, 0.6], [0.05, 0.52], [0.6, 0.35], [0.7, 0.2], [0.6, 0.12], [-0.1, 0.12]], -0.16, 0.16, BONE, 0.05).plate([[-0.45, 0.02], [0.62, -0.04], [0.62, 0.03], [-0.3, 0.1]], -0.13, 0.13, BONE, 0.02); for (const s of [-1, 1]) { k.cyl(0.085, 0.04, 'z', BLACK, -0.12, 0.4, s * 0.155, 14); for (let x = 0; x < 0.62; x += 0.075) k.geo(new THREE.ConeGeometry(0.022, 0.11, 6), [0xf1e8cf, 0.4, 0], x, 0.08, s * 0.12, Math.PI); } }
  k.mesh(g, partMaterial(0.25)); return g;
}

// ---------------------------------------------------------------- the view
// Soft camera-facing sprites for dust, exhaust and gas
class Puffs {
  constructor(scene) {
    this.list = []; const M = this.max = 260, g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(M * 4), 4); g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); this.g = g;
    this.amb = { value: new THREE.Color(1, 1, 1) };
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { uN: U.uN, amb: this.amb },
      vertexShader: 'attribute vec4 iA,iB; varying vec2 q; varying vec4 c; void main(){ q=position.xy; c=iB; vec4 p=viewMatrix*vec4(iA.xyz,1.); p.xy+=position.xy*iA.w; gl_Position=projectionMatrix*p; }',
      fragmentShader: 'uniform sampler2D uN; uniform vec3 amb; varying vec2 q; varying vec4 c; void main(){ float r=length(q), n=texture2D(uN,q*.16+c.rg*3.+c.a).r; float a=smoothstep(1.,.15,r+(n-.5)*.9)*c.a; if(a<.004) discard; gl_FragColor=vec4(c.rgb*amb*(.75+.5*n),a); }' })); m.frustumCulled = false; m.renderOrder = 5; scene.add(m);
    this.c = new THREE.Color();
  }
  add(x, y, z, col, s, vy, life, al = 0.4) { if (this.list.length < this.max) this.list.push({ x, y, z, col, s, vy, life, al, t: 0, vx: (Math.random() - 0.3) * 0.7, vz: (Math.random() - 0.5) * 0.7 }); }
  step(dt) {
    let n = 0; this.list = this.list.filter((p) => (p.t += dt) < p.life);
    for (const p of this.list) { p.x += (p.vx + 0.3) * dt; p.y += p.vy * dt; p.z += p.vz * dt; const a = p.t / p.life; this.a.setXYZW(n, p.x, p.y, p.z, p.s * (0.5 + 1.7 * a)); this.c.set(p.col); this.b.setXYZW(n++, this.c.r, this.c.g, this.c.b, p.al * Math.min(1, a * 8) * (1 - a)); }
    this.g.instanceCount = n; this.a.needsUpdate = this.b.needsUpdate = true;
  }
}

const REST = { lx: 0, ly: 0, rx: 0, ry: 0 };
export class View {
  constructor(canvas) {
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false });
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.maxRatio = this.ratio = Math.min(devicePixelRatio || 1, 1.5);
    makeNoise(); const s = this.scene = new THREE.Scene(); this.sky = new Sky(r, s); this.post = new Post(r);
    const sun = this.sun = new THREE.DirectionalLight(0xffffff, 3); sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048); Object.assign(sun.shadow.camera, { left: -20, right: 20, top: 20, bottom: -20, near: 5, far: 120 }); sun.shadow.normalBias = 0.045; sun.shadow.bias = -0.0003; sun.shadow.radius = 1.6; s.add(sun, sun.target);
    const gm = groundMaterial(), soil = groundMaterial();
    // Loads in the bucket and truck reuse the soil shader with fixed attributes.
    const fix = soil.onBeforeCompile; soil.onBeforeCompile = (q) => { fix(q); q.vertexShader = q.vertexShader.replace('vS=aS; vZ=aZ;', 'vS=vec3(1.,1.,.8); vZ=vec4(0.);').replace('vWP=position;', 'vWP=position+vec3(3.,1.,40.);').replace('attribute vec3 aS; attribute vec4 aZ;', ''); }; soil.customProgramCacheKey = () => 'soil'; gm.customProgramCacheKey = () => 'ground';
    this.ground = new Ground(s, gm); this.train = scenery(s, gm); this.digger = new Digger(s, soil); this.dozer = new Dozer(s); this.model = this.digger; this.hauler = new Hauler(s, soil);
    const wm = new THREE.MeshStandardMaterial({ color: 0x2a2116, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.86, envMapIntensity: 1.6 });
    wm.onBeforeCompile = (q) => { Object.assign(q.uniforms, U); q.vertexShader = q.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vW;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvW=position.xz;'); q.fragmentShader = q.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vW; uniform sampler2D uD; uniform float uT;').replace('#include <normal_fragment_maps>', 'vec2 q=(texture2D(uD,vW*.05+uT*.006).xy+texture2D(uD,vW*.083-uT*.005).xy-1.)*.28; normal=normalize((viewMatrix*vec4(-q.x,1.,-q.y,0.)).xyz);'); };
    this.water = new THREE.Mesh(new THREE.PlaneGeometry(58, 58).rotateX(-Math.PI / 2), wm); this.water.position.y = WATER; this.water.receiveShadow = true; s.add(this.water);
    this.cam = new THREE.PerspectiveCamera(46, 1, 0.12, 900);
    const cg = new THREE.IcosahedronGeometry(0.1, 1), cp = cg.attributes.position; for (let i = 0; i < cp.count; i++) { const f = 1 + 0.25 * Math.sin(cp.getX(i) * 60 + cp.getY(i) * 47 + cp.getZ(i) * 71); cp.setXYZ(i, cp.getX(i) * f, cp.getY(i) * f * 0.8, cp.getZ(i) * f); } cg.computeVertexNormals();
    this.clods = new THREE.InstancedMesh(cg, new THREE.MeshStandardMaterial({ color: 0x5f3a22, roughness: 1 }), 1400); this.clods.frustumCulled = false; this.clods.castShadow = this.clods.receiveShadow = true; s.add(this.clods);
    this.puffs = new Puffs(s);
    // drifting leaves
    this.leaves = Array.from({ length: 70 }, () => [rnd(-22, 22), rnd(0, 9), rnd(-22, 22), rnd(0, 6)]); this.leafMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(0.055, 5).scale(1.5, 1, 1), new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.8 }), 70); this.leaves.forEach((_, i) => this.leafMesh.setColorAt(i, new THREE.Color([0xc2571c, 0xd9992a, 0x9c3616][i % 3]))); this.leafMesh.frustumCulled = false; s.add(this.leafMesh);
    // track prints
    this.prints = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.07, 0.56).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x140c07, roughness: 1, transparent: true, opacity: 0.5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 }), 1200); this.prints.frustumCulled = false; this.prints.receiveShadow = true; s.add(this.prints); this.pd = []; this.pn = 0; this.chk = 0;
    this.job = new THREE.Group(); s.add(this.job); this.found = [];
    this.trophies = FINDS.map(([kind], i) => {
      const m = findMesh(kind); m.position.set(-13.55 + i * 0.52, 0.84, -14.85); m.rotation.y = 0.25 - i * 0.12; m.visible = false; s.add(m); return [kind, m];
    });
    const mark = (g, op, dt) => { const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: op, depthTest: dt, depthWrite: false })); m.renderOrder = 6; s.add(m); return m; };
    this.ring = mark(new THREE.RingGeometry(0.42, 0.47, 40).rotateX(-Math.PI / 2), 0.7, false); this.drop = mark(new THREE.BoxGeometry(0.018, 1, 0.018), 0.4, true);
    this.mode = 0; this.yaw = -0.62; this.pitch = 0.36; this.zoom = 14; this.follow = 0; this.look = V(3, 1, 0); this.o = new THREE.Object3D(); this.t = 0; this.shake = 0;
    this.setTime(1); this.resize();
  }
  setTime(i) {
    const t = TIMES[i]; this.time = i; this.sky.set(t); this.post.time(t); this.sun.color.set(t.col); this.sun.intensity = t.i; this.sunDir = V(...t.sun).normalize(); U.uGlow.value = t.night;
    this.digger.spots.forEach((l, j) => { l.intensity = t.night ? (j ? 34 : 95) : 0; l.visible = !!t.night; });
    this.puffs.amb.value.set(t.hor).lerp(new THREE.Color(1, 1, 1), 0.4).multiplyScalar(t.night ? 0.5 : 0.95);
  }
  resize() { const w = innerWidth, h = innerHeight, d = this.ratio; this.r.setPixelRatio(d); this.r.setSize(w, h, false); this.post.size(Math.floor(w * d), Math.floor(h * d)); this.cam.aspect = w / h; this.cam.updateProjectionMatrix(); }
  // Follow the machine being driven. The working lamps move with it: adding lights would rebuild every shader.
  setMachine(ex) {
    const dozer = ex.kind === 'dozer', m = this.model = dozer ? this.dozer : this.digger; this.lastL = ex.distL; this.lastR = ex.distR; this.follow = ex.yaw + ex.swing;
    const at = dozer ? [[1.95, 2.7, 0.4, 10, -0.6, 0.4], [1.95, 2.7, -0.4, 6, -1, -1.2]] : [[1.75, 3.2, -0.9, 9.5, -0.6, 0.5], [3.15, 0.42, 0.4, 5.6, -4, 0.9]];
    this.digger.spots.forEach((l, i) => { const p = at[i]; l.position.set(p[0], p[1], p[2]); l.target.position.set(p[3], p[4], p[5]); (dozer ? m.root : i ? m.boom : m.house).add(l, l.target); });
    for (const o of [this.digger, this.dozer]) o.seat.visible = o === m;
  }
  setFinds(list) { for (const [k, m] of this.trophies) m.visible = list.includes(k); }
  setJob(world) {
    this.setMachine(world.ex); this.digger.root.visible = world.machines.includes(world.excavator); this.dozer.root.visible = world.machines.includes(world.bulldozer);
    this.job.traverse((o) => o.geometry && o.geometry.dispose()); this.job.clear(); this.puffs.list.length = 0; this.gas = null; this.pd.length = 0; this.pn = 0; this.prints.count = 0;
    const k = new Kit(), { zones, pipe } = world.job, H = (x, z) => baseHeight(x, z);
    for (const z of zones || []) {
      const c = [[z.x0, z.z0], [z.x1, z.z0], [z.x1, z.z1], [z.x0, z.z1]].map(([x, y]) => [x + Math.sign(x - (z.x0 + z.x1) / 2) * 0.35, y + Math.sign(y - (z.z0 + z.z1) / 2) * 0.35]);
      c.forEach(([x, y], i) => { k.box(x - 0.025, x + 0.025, -0.5, 0.7, y - 0.025, y + 0.025, 0xb08a58).box(x - 0.027, x + 0.027, 0.58, 0.71, y - 0.027, y + 0.027, HIVIS); const n = c[(i + 1) % 4]; if (world.job.machine !== 'dozer') k.box(Math.min(x, n[0]) - 0.004, Math.max(x, n[0]) + 0.004, 0.5, 0.508, Math.min(y, n[1]) - 0.004, Math.max(y, n[1]) + 0.004, HIVIS); });
    }
    if (pipe) {
      k.cyl(pipe.r, 18, 'z', [0xe8b80c, 0.4, 0], pipe.x, pipe.y, 0, 24); for (let z = -8; z < 9; z += 2) k.cyl(pipe.r + 0.03, 0.12, 'z', STEEL, pipe.x, pipe.y, z, 24);
      for (const z of [-5, -3.6, -2.2, -1, 1, 2.2, 3.6, 5]) { const y = H(pipe.x, z); k.cyl(0.007, 0.6, 'y', STEEL, pipe.x, y + 0.3, z, 6).box(pipe.x, pipe.x + 0.24, y + 0.42, y + 0.6, z - 0.004, z + 0.004, [0xffc400, 0.7, 0]); }
    }
    if (k.g.length) k.mesh(this.job, partMaterial(0));
    this.found = world.finds.map((f) => { const m = findMesh(f.kind); m.position.set(f.x, f.y - 0.25, f.z); m.rotation.set(0.25, f.x * 3, 0.2); this.job.add(m); return { f, m, t: 0 }; });
    this.ground.setJob(world);
  }
  puff(...a) { this.puffs.add(...a); }
  setMode(m) { this.mode = m; if (m === 3) { this.yaw = Math.PI / 2; this.pitch = 0.1; this.zoom = 13; } else if (m !== 1) { this.yaw = 0.58; this.pitch = m === 2 ? 0.5 : 0.36; this.zoom = m === 2 ? 22 : 14; } else { this.yaw = 0; this.pitch = 0.27; } }
  drag(dx, dy) { this.yaw -= dx * 0.005; this.pitch = clamp(this.pitch + dy * 0.004, this.mode === 1 ? -0.3 : 0.02, this.mode === 1 ? 1.1 : 1.45); if (this.mode === 1) this.yaw = clamp(this.yaw, -1.6, 1.6); }
  stamp(ex, t) {
    const o = this.o, put = (side) => {
      const c = Math.cos(ex.yaw), s = Math.sin(ex.yaw), dir = Math.sign(side < 0 ? ex.distL - this.lastL : ex.distR - this.lastR), a = -dir * 1.7, x = ex.x + c * a + s * side * ex.gauge, z = ex.z - s * a + c * side * ex.gauge, y = t.height(x, z), e = 0.2;
      o.position.set(x, y + 0.012, z); o.scale.setScalar(1); const n = V(t.height(x - e, z) - t.height(x + e, z), 2 * e, t.height(x, z - e) - t.height(x, z + e)).normalize();
      o.quaternion.setFromUnitVectors(V(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), ex.yaw)); o.updateMatrix(); const i = this.pn++ % 1200; this.prints.setMatrixAt(i, o.matrix); this.pd[i] = [x, y, z]; this.prints.count = Math.min(this.pn, 1200); this.prints.instanceMatrix.needsUpdate = true;
    };
    if (Math.abs(ex.distL - this.lastL) > 0.24) { put(-1); this.lastL = ex.distL; } if (Math.abs(ex.distR - this.lastR) > 0.24) { put(1); this.lastR = ex.distR; }
    for (let q = 0; q < 60 && this.pd.length; q++) { const i = this.chk++ % this.pd.length, p = this.pd[i]; if (p && Math.abs(t.height(p[0], p[2]) - p[1]) > 0.04) { o.scale.setScalar(0); o.updateMatrix(); this.prints.setMatrixAt(i, o.matrix); this.prints.instanceMatrix.needsUpdate = true; this.pd[i] = null; } }
  }
  render(world, inp, dt) {
    const { ex, t, truck, clods } = world, o = this.o; this.t += dt; U.uT.value = this.t; this.r.info.reset();
    this.ground.cam = this.cam.position; this.ground.update(t); for (const m of world.machines) (m === world.excavator ? this.digger : this.dozer).update(m, m === ex ? inp : REST); this.hauler.update(truck); this.stamp(ex, t);
    this.train.position.x += 11 * dt; if (this.train.position.x > 480) this.train.position.x = -800;
    for (let i = 0; i < clods.n; i++) { const p = clods.p, q = i * 7; o.position.set(p[q], p[q + 1], p[q + 2]); o.rotation.set(i, i * 2 + this.t * 3, 0); o.scale.setScalar(0.35 + (i * 37 % 10) / 9); o.updateMatrix(); this.clods.setMatrixAt(i, o.matrix); }
    this.clods.count = clods.n; this.clods.instanceMatrix.needsUpdate = true;
    this.leaves.forEach((l, i) => { l[0] += dt * (0.7 + 0.4 * Math.sin(this.t + l[3])); l[1] -= dt * (0.45 + 0.25 * Math.sin(this.t * 2.3 + l[3])); l[2] += dt * 0.4 * Math.cos(this.t * 1.3 + l[3]); if (l[1] < 0) { l[1] = 6 + Math.random() * 4; l[0] = ex.x + (Math.random() - 0.6) * 44; l[2] = ex.z + (Math.random() - 0.5) * 44; } o.position.set(l[0], l[1], l[2]); o.scale.setScalar(clamp(this.cam.position.distanceTo(o.position) / 7 - 0.3, 0, 1)); o.rotation.set(this.t * 2 + l[3], this.t * 1.4 + i, 0); o.updateMatrix(); this.leafMesh.setMatrixAt(i, o.matrix); }); this.leafMesh.instanceMatrix.needsUpdate = true;
    for (const f of this.found) if (f.f.found && f.m.visible) { f.t += dt; f.m.position.y = f.f.y + Math.min(2.6, f.t * 1.6); f.m.rotation.set(0, f.t * 2.4, 0); f.m.scale.setScalar(Math.min(1.8, 1 + f.t) * clamp((5 - f.t) * 2, 0.001, 1)); if (f.t > 5) f.m.visible = false; }
    if (dt > 0) {
      const H = this.model.house.matrixWorld;
      if (Math.random() < dt * (14 + 40 * ex.effort)) { const e = V(...this.model.pipe).applyMatrix4(H); this.puff(e.x, e.y, e.z, 0x3c3a38, 0.12 + 0.12 * ex.effort, 1.5 + ex.effort, 1.1, 0.12 + 0.35 * ex.effort); }
      if (Math.abs(ex.v.left) + Math.abs(ex.v.right) > 0.6 && Math.random() < dt * 14) { const s = Math.random() < 0.5 ? -1.2 : 1.2, c = Math.cos(ex.yaw), n = Math.sin(ex.yaw); this.puff(ex.x - c * 1.9 + n * s, ex.y + 0.2, ex.z + n * 1.9 + c * s, 0xa8906c, 0.4, 0.3, 1.6, 0.2); }
      if (truck && truck.v > 2 && Math.abs(truck.x) < 60 && Math.random() < dt * 22) this.puff(truck.x - 3, 0.4, truck.z + (Math.random() - 0.5) * 2, 0xb8a88c, 0.7, 0.4, 2, 0.26);
      if (this.gas) for (let i = 0; i < 3; i++) this.puff(this.gas.x, this.gas.y, (Math.random() - 0.5) * 0.3, 0xf2f2f2, 0.3, 5 + Math.random() * 3, 1.1, 0.5);
    }
    this.puffs.step(dt);

    const cab = this.mode === 1, tip = ex.tip(), gy = Math.max(t.height(tip[0], tip[2]), WATER); this.ring.position.set(tip[0], gy + 0.06, tip[2]);
    const air = tip[1] - gy; this.ring.visible = this.drop.visible = air > 0.35 && !this.hide && ex.kind === 'excavator'; this.ring.material.depthTest = cab; this.drop.scale.y = Math.max(0.01, air); this.drop.position.set(tip[0], gy + air / 2, tip[2]);
    const face = ex.yaw + ex.swing, sx = ex.x + Math.cos(face) * 3, sz = ex.z - Math.sin(face) * 3; this.sun.target.position.set(sx, 0, sz); this.sun.position.copy(this.sunDir).multiplyScalar(60).add(this.sun.target.position);

    // camera
    this.shake *= Math.exp(-dt * 6); for (const m of [this.digger, this.dozer]) { m.glass.visible = !(cab && m === this.model); m.seat.visible = m === this.model && !cab; }
    const cam = this.cam; cam.fov = cab ? 70 : 46; cam.updateProjectionMatrix();
    if (cab) {
      const m = this.model.house.matrixWorld, eye = V(...this.model.eye), a = this.yaw - (this.model === this.digger ? 0.05 : 0), d = V(Math.cos(a) * Math.cos(this.pitch), -Math.sin(this.pitch), -Math.sin(a) * Math.cos(this.pitch));
      cam.position.copy(eye).applyMatrix4(m); this.look.copy(eye.add(d.multiplyScalar(8))).applyMatrix4(m);
    } else {
      const df = Math.atan2(Math.sin(face - this.follow), Math.cos(face - this.follow));
      this.follow += df * (1 - Math.exp(-dt * 2.2));
      const base = this.mode === 2 ? 0 : this.mode === 3 ? face : this.follow, a = base + this.yaw, reach = this.mode === 2 ? 2 : 3.8;
      const want = V(ex.x + Math.cos(face) * reach, ex.y + (this.mode === 3 ? 0.6 : 1.3), ex.z - Math.sin(face) * reach); this.look.lerp(want, dt ? 1 - Math.exp(-dt * 6) : 1);
      cam.position.set(this.look.x - Math.cos(a) * Math.cos(this.pitch) * this.zoom, this.look.y + Math.sin(this.pitch) * this.zoom, this.look.z + Math.sin(a) * Math.cos(this.pitch) * this.zoom);
      cam.position.y = Math.max(cam.position.y, t.height(cam.position.x, cam.position.z) + 0.5);
    }
    cam.position.y += Math.sin(this.t * 70) * 0.02 * this.shake; cam.lookAt(this.look);
    this.post.render(this.scene, cam, this.t);
  }
}
