// Shared look: noise texture, materials, sky and the post-processing chain.
import * as THREE from 'three';

let seed = 7;
export const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
export const U = { uN: { value: null }, uD: { value: null }, uT: { value: 0 }, uGlow: { value: 0 } };

// Tileable noise. R: soft fbm, G: pebbles (cells), B: fine grain, A: broad patches
export function makeNoise(n = 512) {
  const d = new Uint8Array(n * n * 4), f = [0, 1, 2, 3].map(() => new Float32Array(n * n));
  const layer = (out, cells, amp) => {
    const g = Float32Array.from({ length: cells * cells }, () => rnd()), k = cells / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const u = x * k, v = y * k, i = u | 0, j = v | 0; let a = u - i, b = v - j; a = a * a * (3 - 2 * a); b = b * b * (3 - 2 * b);
      const i1 = (i + 1) % cells, j1 = (j + 1) % cells;
      out[y * n + x] += amp * ((g[j * cells + i] * (1 - a) + g[j * cells + i1] * a) * (1 - b) + (g[j1 * cells + i] * (1 - a) + g[j1 * cells + i1] * a) * b);
    }
  };
  [[8, 0.45], [16, 0.27], [32, 0.15], [64, 0.09], [128, 0.04]].forEach((l) => layer(f[0], ...l));
  [[64, 0.4], [128, 0.35], [256, 0.25]].forEach((l) => layer(f[2], ...l));
  [[4, 0.6], [8, 0.3], [16, 0.1]].forEach((l) => layer(f[3], ...l));
  const C = 26, pts = Array.from({ length: C * C }, () => [rnd(), rnd(), rnd(0.12, 0.55)]);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const u = x / n * C, v = y / n * C, i = u | 0, j = v | 0; let m = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const p = pts[((j + b + C) % C) * C + (i + a + C) % C], r = Math.hypot(i + a + p[0] - u, j + b + p[1] - v) / p[2];
      if (r < 1) m = Math.max(m, Math.sqrt(1 - r * r) * (0.4 + p[2]));
    }
    f[1][y * n + x] = m;
  }
  for (let k = 0; k < n * n; k++) for (let c = 0; c < 4; c++) d[k * 4 + c] = Math.max(0, Math.min(255, (c === 1 ? f[c][k] : (f[c][k] - 0.5) * 1.7 + 0.5) * 255));
  const t = new THREE.DataTexture(d, n, n); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true;
  U.uN.value = t;
  // Slopes of the clumpy-soil height (RG) and the gravel height (BA), for smooth per-pixel relief
  const e = new Uint8Array(n * n * 4), soil = (k) => f[0][k] * 1.5 + f[2][k] * 0.42 + f[1][k] * 0.1, grav = (k) => f[1][k] * 0.4 + f[2][k] * 0.18;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = y * n + x, r = y * n + (x + 1) % n, l = y * n + (x + n - 1) % n, u = ((y + 1) % n) * n + x, b = ((y + n - 1) % n) * n + x;
    [[soil, 0, 900], [grav, 2, 500]].forEach(([q, c, g]) => { e[k * 4 + c] = Math.max(0, Math.min(255, 127.5 + (q(r) - q(l)) * g)); e[k * 4 + c + 1] = Math.max(0, Math.min(255, 127.5 + (q(u) - q(b)) * g)); });
  }
  const s = t.clone(); s.image = { data: e, width: n, height: n }; s.source = new THREE.TextureSource(s.image); s.needsUpdate = true; U.uD.value = s; return t;
}

// Painted metal, rubber, glass and so on. Each vertex carries (roughness, metalness, glow) in "rm".
export function partMaterial(grime = 0, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, ...opts });
  const uG = { value: grime };
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U, { uG });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 rm; varying vec3 vRM, vOP, vON;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRM=rm; vOP=position; vON=normal;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nuniform sampler2D uN; uniform float uG,uGlow; varying vec3 vRM,vOP,vON; float gr=0.;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec3 w=abs(vON); vec4 a=w.x>w.y&&w.x>w.z?texture2D(uN,vOP.zy*.35):w.y>w.z?texture2D(uN,vOP.xz*.35):texture2D(uN,vOP.xy*.35);
          float low=smoothstep(1.7,.1,vOP.y);
          gr=uG*smoothstep(.42,.95,a.r*.7+a.b*.25+low*.42+max(vON.y,0.)*.1);
          diffuseColor.rgb*=.93+.14*a.a;
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.23,.15,.09)*(.7+.6*a.b),gr*.85); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor=mix(vRM.x,.97,gr);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor=vRM.y*(1.-gr);')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vColor.rgb*vRM.z*(.12+uGlow);');
  };
  m.customProgramCacheKey = () => 'part';
  return m;
}

export const TIMES = [
  { name: 'Morning', sun: [-0.55, 0.62, 0.5], col: 0xfff0da, i: 3.7, zen: 0x2f66b0, hor: 0xbdd6e8, glow: 0xfff0d8, fog: 0xb4cbdc, dens: 0.0042, env: 0.62, exp: 0.88, night: 0 },
  { name: 'Golden hour', sun: [-0.82, 0.36, 0.5], col: 0xffbd7a, i: 4.6, zen: 0x35609c, hor: 0xe6c9a2, glow: 0xffa050, fog: 0xcdb296, dens: 0.004, env: 0.6, exp: 0.92, night: 0 },
  { name: 'Night', sun: [-0.5, 0.6, -0.55], col: 0x9db8ff, i: 0.55, zen: 0x050a18, hor: 0x18253c, glow: 0x33456a, fog: 0x141f33, dens: 0.0055, env: 1.25, exp: 1.3, night: 1 },
];

const FS = 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }';
export class Sky {
  constructor(renderer, scene) {
    this.scene = scene;
    this.u = { uSun: { value: new THREE.Vector3() }, uZen: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uGl: { value: new THREE.Color() }, uDisc: { value: 1 }, uNight: { value: 0 }, uN: U.uN, uT: U.uT };
    this.mat = new THREE.ShaderMaterial({ side: THREE.BackSide, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec3 vD; void main(){ vD=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.); gl_Position=p.xyww; }',
      fragmentShader: `uniform vec3 uSun,uZen,uHor,uGl; uniform float uDisc,uNight,uT; uniform sampler2D uN; varying vec3 vD;
        void main(){ vec3 d=normalize(vD); float y=max(d.y,0.), s=max(dot(d,normalize(uSun)),0.);
          vec3 c=mix(uHor,uZen,1.-exp(-y*3.6));
          c+=uGl*(pow(s,6.)*.32+pow(s,48.)*.6)*(1.-.7*uNight)*(1.-y*.4);
          if(d.y>.015){ vec2 q=d.xz/(d.y+.12)*.055+vec2(uT*.0004,0.); float n=texture2D(uN,q).r*.62+texture2D(uN,q*2.7+.3).r*.28+texture2D(uN,q*7.).b*.1;
            float k=smoothstep(.5,.78,n)*smoothstep(.015,.2,d.y); float lit=.62+.5*texture2D(uN,q+uSun.xz*.012).r;
            vec3 cc=mix(uHor*1.1+uGl*.18,vec3(1.)*dot(uHor,vec3(.36)),.35)*(1.6-lit*.8)*(1.+uGl*pow(s,8.)*1.4);
            c=mix(c,cc,k*.8); 
            vec3 g=floor(d*170.); float h=fract(sin(dot(g,vec3(12.9,78.2,37.7)))*43758.5); c+=uNight*(1.-k)*step(.9972,h)*(.5+.5*sin(uT*2.+h*999.))*vec3(.8,.9,1.)*smoothstep(.05,.3,d.y); }
          c+=uDisc*uGl*(1.-uNight)*smoothstep(.9994,.9998,s)*22.+uDisc*uNight*vec3(1.,1.02,1.1)*smoothstep(.9992,.9995,s)*2.4;
          if(d.y<0.) c=mix(c,uHor*vec3(.42,.36,.28),smoothstep(0.,-.2,d.y));
          gl_FragColor=vec4(c,1.); }` });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), this.mat); this.mesh.frustumCulled = false; this.mesh.renderOrder = -10; scene.add(this.mesh);
    this.pm = new THREE.PMREMGenerator(renderer);
  }
  set(t) {
    const u = this.u; u.uSun.value.set(...t.sun).normalize(); u.uZen.value.set(t.zen); u.uHor.value.set(t.hor); u.uGl.value.set(t.glow); u.uNight.value = t.night; u.uDisc.value = 0;
    const s = new THREE.Scene(), m = new THREE.Mesh(this.mesh.geometry, this.mat); s.add(m);
    this.env?.dispose(); this.env = this.pm.fromScene(s, 0.02); this.scene.environment = this.env.texture; this.scene.environmentIntensity = t.env; u.uDisc.value = 1;
  }
}

// Scene -> half-res ambient occlusion + bloom -> one composite with aerial haze, grade and tone mapping.
export class Post {
  constructor(r) {
    this.r = r; const H = THREE.HalfFloatType, rt = (o = {}) => new THREE.WebGLRenderTarget(4, 4, { type: H, depthBuffer: false, ...o });
    this.main = rt({ depthBuffer: true, samples: 2 }); this.main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.ao = rt({ type: THREE.UnsignedByteType }); this.b = [0, 1, 2].map(() => [rt(), rt()]);
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1); this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); this.quad.frustumCulled = false; this.s = new THREE.Scene(); this.s.add(this.quad);
    const mk = (frag, u) => new THREE.ShaderMaterial({ vertexShader: FS, fragmentShader: 'varying vec2 vUv;\n' + frag, uniforms: u, depthTest: false, depthWrite: false });
    const v = (x) => ({ value: x }), pi = v(new THREE.Matrix4()), D = v(this.main.depthTexture);
    this.pi = pi; this.px = v(new THREE.Vector2());
    const POS = 'uniform sampler2D tD; uniform mat4 pi; vec3 vp(vec2 u){ vec4 p=pi*vec4(vec3(u,texture2D(tD,u).r)*2.-1.,1.); return p.xyz/p.w; }\n';
    this.mAO = mk(POS + `uniform vec2 px; uniform float asp;
      void main(){ vec2 uv=(floor(vUv/px)+.5)*px; float dz=texture2D(tD,uv).r; if(dz>=.99999){gl_FragColor=vec4(1.);return;}
        vec3 p=vp(uv); vec3 l=vp(uv-vec2(px.x,0.)),r=vp(uv+vec2(px.x,0.)),b=vp(uv-vec2(0.,px.y)),t=vp(uv+vec2(0.,px.y));
        vec3 dx=abs(l.z-p.z)<abs(r.z-p.z)?p-l:r-p, dy=abs(b.z-p.z)<abs(t.z-p.z)?p-b:t-p; vec3 n=normalize(cross(dx,dy));
        float R=1.1, rad=min(R*.9/-p.z,.16), a=fract(52.98*fract(dot(gl_FragCoord.xy,vec2(.0671,.00584))))*6.283, o=0.;
        for(int i=0;i<12;i++){ float k=(float(i)+.5)/12.; float an=a+float(i)*2.4; vec2 u=uv+vec2(cos(an),sin(an)*asp)*rad*sqrt(k)*k*1.3;
          vec3 v=vp(u)-p; float d2=dot(v,v); o+=max(0.,dot(v,n)-.02+p.z*.0006)/(d2+.06)*smoothstep(R*R*1.6,0.,d2); }
        float f=clamp(1.-o*.17,0.,1.); gl_FragColor=vec4(vec3(mix(f,1.,smoothstep(40.,90.,-p.z))),1.); }`, { tD: D, pi, px: v(new THREE.Vector2()), asp: v(1) });
    this.mBr = mk('uniform sampler2D t; uniform vec2 px; void main(){ vec3 c=vec3(0.); for(int i=0;i<4;i++){ vec2 o=vec2(i<2?-1.:1.,(i==0||i==2)?-1.:1.); vec3 s=min(texture2D(t,vUv+o*px).rgb,vec3(14.)); float l=max(s.r,max(s.g,s.b)); c+=s*smoothstep(1.,2.4,l)*.25; } gl_FragColor=vec4(c,1.); }', { t: v(this.main.texture), px: v(new THREE.Vector2()) });
    this.mBl = mk('uniform sampler2D t; uniform vec2 d; void main(){ vec3 c=texture2D(t,vUv).rgb*.227; c+=(texture2D(t,vUv+d*1.385).rgb+texture2D(t,vUv-d*1.385).rgb)*.316+(texture2D(t,vUv+d*3.231).rgb+texture2D(t,vUv-d*3.231).rgb)*.0703; gl_FragColor=vec4(c,1.); }', { t: v(null), d: v(new THREE.Vector2()) });
    this.mC = mk(POS + `uniform sampler2D tC,tA,b0,b1,b2; uniform vec2 apx; uniform mat4 cw; uniform vec3 sun,fog,gl,cp; uniform float dens,ex,night,T;
      vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.); }
      void main(){ vec3 c=texture2D(tC,vUv).rgb; float z=texture2D(tD,vUv).r; vec3 p=vp(vUv);
        if(z<.99999){ float a=0.,ws=0.; for(int i=-1;i<=2;i++)for(int j=-1;j<=2;j++){ vec2 u=vUv+(vec2(i,j)-.5)*apx; float w=1./(1.+6.*abs(vp(u).z-p.z)); a+=texture2D(tA,u).r*w; ws+=w; } a/=ws; c*=mix(vec3(a),vec3(1.),vec3(.1,.04,.0));
          vec3 w=(cw*vec4(p,1.)).xyz, d=w-cp; float L=length(d); d/=L; float hh=exp(-max(w.y,0.)*.03); float f=1.-exp(-pow(L*dens,1.25)*(.55+.45*hh));
          c=mix(c,fog+gl*pow(max(dot(d,sun),0.),5.)*.45*(1.-night),f); }
        c+=(texture2D(b0,vUv).rgb*.5+texture2D(b1,vUv).rgb*.35+texture2D(b2,vUv).rgb*.35)*.42;
        vec2 q=vUv-.5; c*=1.-dot(q,q)*.55; c=aces(c*ex); 
        float l=dot(c,vec3(.2126,.7152,.0722)); c=mix(vec3(l),c,1.08); c=mix(c,c*vec3(.93,1.,1.07),(1.-l)*.35);
        c=mix(c*12.92,1.055*pow(max(c,1e-5),vec3(1./2.4))-.055,step(.0031308,c));
        c+=(fract(sin(dot(gl_FragCoord.xy+T,vec2(12.98,78.23)))*43758.5)-.5)*.012; gl_FragColor=vec4(c,1.); }`,
    { tD: D, pi, tC: v(this.main.texture), tA: v(this.ao.texture), b0: v(this.b[0][0].texture), b1: v(this.b[1][0].texture), b2: v(this.b[2][0].texture), apx: v(new THREE.Vector2()), cw: v(new THREE.Matrix4()), sun: v(new THREE.Vector3()), fog: v(new THREE.Color()), gl: v(new THREE.Color()), cp: v(new THREE.Vector3()), dens: v(0.004), ex: v(1), night: v(0), T: v(0) });
  }
  size(w, h) {
    this.main.setSize(w, h); const a = [w >> 1, h >> 1]; this.ao.setSize(...a); this.b.forEach((p, i) => p.forEach((t) => t.setSize(w >> (i + 2), h >> (i + 2))));
    this.mAO.uniforms.px.value.set(1 / w, 1 / h); this.mAO.uniforms.asp.value = w / h; this.mBr.uniforms.px.value.set(1 / w, 1 / h); this.mC.uniforms.apx.value.set(1 / a[0], 1 / a[1]);
  }
  time(t) { const u = this.mC.uniforms; u.sun.value.set(...t.sun).normalize(); u.fog.value.set(t.fog); u.gl.value.set(t.glow); u.dens.value = t.dens; u.ex.value = t.exp; u.night.value = t.night; }
  pass(m, to) { this.quad.material = m; this.r.setRenderTarget(to); this.r.render(this.s, this.cam); }
  render(scene, cam, T) {
    const r = this.r; r.setRenderTarget(this.main); r.render(scene, cam);
    this.pi.value.copy(cam.projectionMatrixInverse); const u = this.mC.uniforms; u.cw.value.copy(cam.matrixWorld); u.cp.value.copy(cam.position); u.T.value = T % 10;
    this.pass(this.mAO, this.ao); this.pass(this.mBr, this.b[0][0]);
    this.b.forEach(([a, b], i) => { const B = this.mBl.uniforms, w = 1 / a.width, h = 1 / a.height; B.t.value = i ? this.b[i - 1][0].texture : a.texture; 
      B.d.value.set(w, 0); this.pass(this.mBl, b); B.t.value = b.texture; B.d.value.set(0, h); this.pass(this.mBl, a); });
    this.pass(this.mC, null);
  }
}
