// 水の中の空気感とダイバー：水のもや、光の輪、水面から差す光の筋、ライトの光の束、マリンスノー、泡、魚の群れ、ダイバーの板。
// どれも「舞台の光の一覧」を自前のシェーダーで読むので、光の色と位置に合わせて色づく（ライトの中だけ粒が光る）。
(function (G) {
'use strict';
const NL = 16;
const LIGHTS = `
#define NL ${NL}
uniform vec4 uLP[NL]; uniform vec4 uLC[NL]; uniform vec3 uLD[NL];
vec3 lightAt(vec3 p, int i, out vec3 L){
  vec3 d = uLP[i].xyz - p; float dist = length(d); L = d / max(dist, 0.001);
  float a = clamp(1.0 - dist / uLP[i].w, 0.0, 1.0); a *= a;
  if (uLC[i].w > -1.5) { float c = dot(-L, uLD[i]); a *= smoothstep(uLC[i].w, mix(uLC[i].w, 1.0, 0.55), c); }
  return uLC[i].rgb * a;
}`;
const DEPTHCUT = `uniform sampler2D tDepth; uniform vec2 uRes;
bool hidden(){ return gl_FragCoord.z > texture2D(tDepth, gl_FragCoord.xy / uRes).x; }`;
const WFOG = `uniform vec3 uFogC; uniform float uFogD; float wfade(float dist){ float d = dist * uFogD; return exp(-d * d); } vec3 wfog(vec3 c, float dist){ return mix(uFogC, c, wfade(dist)); }`;

G.Fx = { build, NL };
function build(THREE, S, Diver, Sim) {
  const SU = S.SU;
  const U = {
    uLP: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, 0, 0, 1)) }, uLC: { value: Array.from({ length: NL }, () => new THREE.Vector4(0, 0, 0, -2)) },
    uLD: { value: Array.from({ length: NL }, () => new THREE.Vector3(0, -1, 0)) }, uTime: SU.uTime, tDepth: { value: null }, uRes: { value: new THREE.Vector2(480, 216) },
    tNoise: SU.tNoise, uCam: SU.uCam, uFogC: SU.uFogC, uFogD: SU.uFogD, uSun: SU.uSun, uAmbW: { value: new THREE.Vector3() }
  };
  const F = { U, atmo: [], snow: [] };
  const tmp = new THREE.Color(), v3 = new THREE.Vector3();
  F.updateLights = function () {
    let n = 0;
    for (const e of S.lights) { if (n >= NL) break; const l = e.l; tmp.copy(l.color).multiplyScalar(l.intensity);
      U.uLP.value[n].set(l.position.x, l.position.y, l.position.z, l.distance || 300);
      if (e.kind === 'spot') { v3.copy(l.target.position).sub(l.position).normalize(); U.uLD.value[n].copy(v3); U.uLC.value[n].set(tmp.r, tmp.g, tmp.b, Math.cos(l.angle)); }
      else U.uLC.value[n].set(tmp.r, tmp.g, tmp.b, -2);
      n++; }
    for (; n < NL; n++) U.uLC.value[n].set(0, 0, 0, -2);
  };
  // なめらかなノイズ（もや、コースティクス、粒の種）。シェーダーの中の乱数はスマホで崩れることがあるので、画像で持つ
  { const N = 128, d = new Uint8Array(N * N * 4);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = G.Stage.fbm(x / 32, y / 32, 4, 70) * 255; d[i + 1] = G.Stage.hash2(x + 900, y + 77) * 255; d[i + 2] = G.Stage.pnoise(x / 4, y / 16, 32, 80) * 255; d[i + 3] = 255; }
    const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; U.tNoise.value = t; }
  const addMat = (o) => new THREE.ShaderMaterial(Object.assign({ blending: THREE.AdditiveBlending, depthTest: false, depthWrite: false, transparent: true }, o));
  const onAtmo = m => { m.layers.set(1); m.frustumCulled = false; S.scene.add(m); F.atmo.push(m); return m; };
  const VS = `varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

  // ---- 水のもや（奥行きの違う所に数枚。カメラに付いて動くが、模様は世界に固定。近くの光の色で光る＝ライトの光が体積に見える） ----
  const fogFS = `varying vec3 vW; ${LIGHTS} ${DEPTHCUT}
    uniform sampler2D tNoise; uniform float uTime, uK, uOff; uniform vec3 uAmbW, uSun;
    void main(){ if (hidden()) discard;
      float n = texture2D(tNoise, vW.xy / vec2(520.0, 340.0) + vec2(uTime * 0.006 + uOff, uTime * 0.003)).r;
      float n2 = texture2D(tNoise, vW.xy / vec2(210.0, 170.0) - vec2(uTime * 0.01, uOff)).r;
      float dens = smoothstep(0.25, 0.95, n * 0.7 + n2 * 0.55) + 0.1;
      vec3 lit = uAmbW * 0.35 + uSun * 0.05; vec3 L;
      for (int i = 0; i < NL; i++) lit += lightAt(vW, i, L) * 0.5;
      gl_FragColor = vec4(lit * dens * uK, 1.0); }`;
  F.fogPlanes = [];
  for (const [D, k, off] of [[-52, 0.14, 0.0], [-12, 0.2, 0.37], [22, 0.24, 0.61], [70, 0.24, 0.2], [150, 0.3, 0.83], [300, 0.34, 0.11]]) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1900, 1000), addMat({ vertexShader: VS, fragmentShader: fogFS, uniforms: Object.assign({ uK: { value: k }, uOff: { value: off } }, U) }));
    m.position.z = -D; onAtmo(m); F.fogPlanes.push(m); }

  // ---- 光の輪 ----
  const haloFS = `varying vec2 vUv; ${DEPTHCUT} uniform vec3 uC; uniform float uK;
    void main(){ if (hidden()) discard; float r = length(vUv - 0.5) * 2.0; float a = pow(max(1.0 - r, 0.0), 2.4); gl_FragColor = vec4(uC * uK * a, 1.0); }`;
  for (const h of S.halos) { const m = new THREE.Mesh(new THREE.PlaneGeometry(h.r * 2, h.r * 2), addMat({ vertexShader: VS, fragmentShader: haloFS,
      uniforms: { uC: { value: new THREE.Vector3(h.c[0], h.c[1], h.c[2]) }, uK: { value: h.k }, tDepth: U.tDepth, uRes: U.uRes } }));
    m.position.set(h.x, h.y, -h.D + 0.5); onAtmo(m); h.mesh = m; }

  // ---- 水面から差す光の筋（斜めの台形。ゆっくり明滅し、深くなるほど消える） ----
  // 台形を三角2枚で作ると uv が斜めにゆがむので、筋の中の位置は、世界の座標から計算する
  const shaftFS = `varying vec2 vUv; varying vec3 vW; ${DEPTHCUT} uniform sampler2D tNoise; uniform vec3 uC; uniform vec4 uG; uniform vec2 uY; uniform float uK, uTime, uSeed;
    void main(){ if (hidden()) discard; float t = clamp((uY.x - vW.y) / uY.y, 0.0, 1.0), ac = (vW.x - mix(uG.x, uG.y, t)) / (mix(uG.z, uG.w, t) * 0.5);
      float e = pow(max(1.0 - abs(ac), 0.0), 1.8) * pow(1.0 - t, 1.3) * smoothstep(0.0, 0.05, t);
      float n = texture2D(tNoise, vec2(ac * 0.25 + uSeed, uSeed * 3.0 + uTime * 0.05)).b; float m = texture2D(tNoise, vec2(uSeed * 7.0, uTime * 0.035 + uSeed)).r;
      gl_FragColor = vec4(uC * uK * e * (0.5 + n * 0.8) * smoothstep(0.25, 0.7, m) * 1.6, 1.0); }`;
  F.rayK = { value: 1 };
  for (const s of S.shafts) { const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([s.x - s.w0 / 2, s.y, 0, s.x + s.w0 / 2, s.y, 0, s.bx - s.w1 / 2, s.y - s.h, 0, s.bx + s.w1 / 2, s.y - s.h, 0], 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    const m = new THREE.Mesh(g, addMat({ vertexShader: VS, fragmentShader: shaftFS, side: THREE.DoubleSide,
      uniforms: { uC: { value: new THREE.Vector3(s.c[0], s.c[1], s.c[2]) }, uK: { value: s.k }, uSeed: { value: s.seed }, uG: { value: new THREE.Vector4(s.x, s.bx, s.w0, s.w1) }, uY: { value: new THREE.Vector2(s.y, s.h) }, uTime: U.uTime, tNoise: U.tNoise, tDepth: U.tDepth, uRes: U.uRes } }));
    m.position.z = -s.D; onAtmo(m); s.mesh = m; }

  // ---- ライトの光の束（手もとから向けた先へ広がる三角。もやの板だけだと形がぼやけるので、芯として足す） ----
  { const g = new THREE.BufferGeometry(), Lb = 200, w0 = 3, w1 = 78;
    g.setAttribute('position', new THREE.Float32BufferAttribute([0, -w0, 0, 0, w0, 0, Lb, -w1, 0, Lb, w1, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 0, 1, 1, 0, 1, 1], 2)); g.setIndex([0, 2, 1, 1, 2, 3]);
    const u = { uK: { value: 0 }, uTime: U.uTime, tNoise: U.tNoise, tDepth: U.tDepth, uRes: U.uRes };
    const m = new THREE.Mesh(g, addMat({ side: THREE.DoubleSide, uniforms: u,
      vertexShader: 'varying vec3 vW; varying vec2 vP; void main(){ vP = position.xy; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec2 vP; varying vec3 vW; ${DEPTHCUT} uniform sampler2D tNoise; uniform float uK, uTime;
        void main(){ if (hidden()) discard; float t = vP.x / 200.0, ac = vP.y / mix(3.0, 78.0, t); float a = pow(max(1.0 - abs(ac), 0.0), 1.1) * pow(1.0 - t, 1.5) * smoothstep(0.0, 0.03, t);
          float n = texture2D(tNoise, vW.xy / 150.0 + vec2(uTime * 0.012, -uTime * 0.008)).r;
          gl_FragColor = vec4(vec3(1.0, 0.92, 0.74) * a * (0.55 + n * 0.8) * uK, 1.0); }` }));
    onAtmo(m); F.beam = m; F.beamU = u; }

  // ---- マリンスノー（沈んでいく粒。カメラのまわりで折り返す）。舞台と一緒に撮るので、ドットの点のまま ----
  function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
  { const N = 1300, pos = new Float32Array(N * 3), seed = new Float32Array(N), r = mulberry(11);
    for (let i = 0; i < N; i++) { pos[i * 3] = r() * 900; pos[i * 3 + 1] = r() * 500; pos[i * 3 + 2] = -(-130 + r() * r() * 520); seed[i] = r(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, uniforms: U,
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec3 uCam, uAmbW, uSun; varying vec3 vC; ${LIGHTS} ${WFOG}
        void main(){ vec3 q = position; q.y -= uTime * (3.0 + aSeed * 5.0); q.x += sin(uTime * (0.3 + aSeed * 0.5) + aSeed * 40.0) * 5.0 + uTime * 1.5;
          vec3 p = vec3(uCam.x + mod(q.x - uCam.x + 450.0, 900.0) - 450.0, uCam.y + mod(q.y - uCam.y + 250.0, 500.0) - 250.0, q.z);
          vec3 lit = uAmbW * 0.55 + uSun * 0.22; vec3 L; for (int i = 0; i < NL; i++) lit += lightAt(p, i, L) * 0.75;
          float tw = 0.55 + 0.45 * sin(uTime * (1.0 + aSeed * 2.0) + aSeed * 90.0);
          vC = lit * tw * (0.45 + aSeed * 0.6) * wfade(length(p - uCam)); if (p.y > -1.0) vC = vec3(0.0);
          gl_PointSize = aSeed > 0.86 ? 2.0 : 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }` }));
    m.layers.set(2); m.frustumCulled = false; S.scene.add(m); F.snow.push(m); }
  // ---- 海底から昇る泡の列（決まった場所から、くり返し昇る） ----
  { const VENTS = [[196, 20], [444, 60], [286, 130], [90, 96], [590, 30]], per = 26, N = VENTS.length * per, pos = new Float32Array(N * 3), seed = new Float32Array(N), r = mulberry(31);
    for (let i = 0; i < N; i++) { const v = VENTS[(i / per) | 0]; pos[i * 3] = v[0]; pos[i * 3 + 1] = Sim.SEABED; pos[i * 3 + 2] = -v[1]; seed[i] = r(); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, uniforms: U,
      vertexShader: `attribute float aSeed; uniform float uTime; uniform vec3 uCam, uAmbW; varying vec3 vC; ${LIGHTS} ${WFOG}
        void main(){ float ph = fract(aSeed * 13.0 + uTime * (0.05 + aSeed * 0.03)); vec3 p = position; p.y += ph * 420.0; p.x += sin(ph * 30.0 + aSeed * 60.0) * (2.0 + ph * 9.0);
          vec3 lit = uAmbW * 0.9 + 0.03; vec3 L; for (int i = 0; i < NL; i++) lit += lightAt(p, i, L) * 0.9;
          vC = lit * (1.0 - ph) * (0.6 + aSeed * 0.5) * wfade(length(p - uCam)); gl_PointSize = aSeed > 0.7 ? 2.0 : 1.0; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0); }`,
      fragmentShader: `varying vec3 vC; void main(){ gl_FragColor = vec4(vC, 1.0); }` }));
    m.layers.set(2); m.frustumCulled = false; S.scene.add(m); F.snow.push(m); }
  // ---- ダイバーの泡（ルール側が持つ粒を、毎コマ点にして描く。大きい泡は輪） ----
  { const MAXB = 120, pos = new Float32Array(MAXB * 3), sz = new Float32Array(MAXB), g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
    const m = new THREE.Points(g, new THREE.ShaderMaterial({ blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, uniforms: U,
      vertexShader: `attribute float aSize; uniform vec3 uAmbW, uSun; varying vec3 vC; varying float vS; ${LIGHTS}
        void main(){ vec3 lit = uAmbW * 1.3 + uSun * 0.35 + 0.05; vec3 L; for (int i = 0; i < NL; i++) lit += lightAt(position, i, L) * 0.8; vC = lit; vS = aSize;
          gl_PointSize = aSize; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `varying vec3 vC; varying float vS; void main(){ if (vS > 2.5) { vec2 q = floor(gl_PointCoord * 3.0); if (q == vec2(1.0)) discard; if ((q.x == 0.0 || q.x == 2.0) && (q.y == 0.0 || q.y == 2.0)) discard; } gl_FragColor = vec4(vC, 1.0); }` }));
    m.layers.set(2); m.frustumCulled = false; S.scene.add(m); F.snow.push(m);
    F.setBubbles = function (list) { const n = Math.min(list.length, MAXB); for (let i = 0; i < n; i++) { const b = list[i]; pos[i * 3] = Math.round(b.x) + (b.r === 2 ? 0.5 : 0); pos[i * 3 + 1] = Math.round(b.y) + (b.r === 2 ? 0.5 : 0); pos[i * 3 + 2] = 0.5; sz[i] = b.r; }
      g.setDrawRange(0, n); g.attributes.position.needsUpdate = true; g.attributes.aSize.needsUpdate = true; }; }

  // ---- 魚の群れ（1匹＝小さな板。絵は2コマ。毎コマ、位置を詰め直す） ----
  { const tex = S.kit.makeTex(20, 6, (x, y) => { const fr = x >= 10 ? 1 : 0, lx = x % 10, cy = 2.5, dx = (lx - 5.5) / 3.6, dy = (y - cy) / 2.3;      // 頭が右
      if (lx <= 2) { const t = fr ? [[0, 1], [1, 2], [2, 2], [2, 3], [1, 3], [0, 4]] : [[0, 0], [1, 1], [2, 2], [2, 3], [1, 4], [0, 5]]; for (const q of t) if (q[0] === lx && q[1] === y) return [120, 160, 190, 255]; return [0, 0, 0, 0]; }
      if (dx * dx + dy * dy > 1) return [0, 0, 0, 0]; if (lx === 8 && y === 2) return [20, 24, 40, 255]; if (y <= 1) return [84, 128, 168, 255]; if (y === 2) return [250, 214, 96, 255]; return y >= 4 ? [236, 244, 248, 255] : [176, 206, 226, 255]; }, { mip: false, clamp: true });
    const MAXF = Sim.SCHOOLS.reduce((a, s) => a + s.n, 0), pos = new Float32Array(MAXF * 18), uv = new Float32Array(MAXF * 12), cen = new Float32Array(MAXF * 18), g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setAttribute('aCen', new THREE.BufferAttribute(cen, 3));
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({ tMap: { value: tex } }, U),
      vertexShader: `attribute vec3 aCen; uniform vec3 uCam, uAmbW, uSun; varying vec3 vC; varying vec2 vUv; varying float vD; ${LIGHTS}
        void main(){ vUv = uv; vec3 lit = uAmbW * 1.5 + uSun * 0.55; vec3 L; for (int i = 0; i < NL; i++) lit += lightAt(aCen, i, L) * 1.1; vC = lit; vD = length(aCen - uCam);
          gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }`,
      fragmentShader: `uniform sampler2D tMap; varying vec3 vC; varying vec2 vUv; varying float vD; ${WFOG} void main(){ vec4 t = texture2D(tMap, vUv); if (t.a < 0.5) discard; gl_FragColor = vec4(wfog(t.rgb * vC, vD), 1.0); }` }));
    m.frustumCulled = false; S.scene.add(m); F.fish = m;
    const Q = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]];
    F.setFish = function (list) { for (let i = 0; i < list.length; i++) { const f = list[i], w = 10 * f.sz, h = 6 * f.sz, fx = Math.round(f.x), fy = Math.round(f.y), dir = f.vx >= 0 ? 1 : -1, fr = Math.sin(f.ph) > 0 ? 0.5 : 0, tilt = Math.max(-0.5, Math.min(0.5, f.vy * 0.5));
        for (let k = 0; k < 6; k++) { const q = Q[k], lx = (q[0] - 0.5) * w * dir, o = (i * 6 + k) * 3;
          pos[o] = fx + lx; pos[o + 1] = fy + (q[1] - 0.5) * h + lx * dir * tilt * 0.6; pos[o + 2] = -f.d; cen[o] = fx; cen[o + 1] = fy; cen[o + 2] = -f.d; uv[(i * 6 + k) * 2] = fr + q[0] * 0.5; uv[(i * 6 + k) * 2 + 1] = q[1]; } }
      g.attributes.position.needsUpdate = g.attributes.uv.needsUpdate = g.attributes.aCen.needsUpdate = true; }; }

  // ---- ダイバーの板（night-street の主人公の板と同じ。太陽の分を1つ足した） ----
  const mkTex = () => { const t = new THREE.DataTexture(new Uint8Array(Diver.SW * Diver.SH * 4), Diver.SW, Diver.SH, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.NearestFilter; return t; };
  const tA = mkTex(), tB = mkTex();
  const heroU = Object.assign({ tA: { value: tA }, tB: { value: tB }, uModel: { value: new THREE.Matrix4() }, uAmb: { value: S.ambient }, uRim: { value: 1 }, uEmit: { value: 1.3 }, uSee: { value: 0 } }, U);
  const hero = new THREE.Mesh(new THREE.PlaneGeometry(Diver.SW, Diver.SH), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: heroU,
    vertexShader: `uniform mat4 uModel; varying vec3 vW; varying vec2 vUv; void main(){ vUv = vec2(uv.x, 1.0 - uv.y); vW = (uModel * vec4(position, 1.0)).xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 vW; varying vec2 vUv; uniform sampler2D tA, tB; uniform vec3 uAmb, uSun; uniform float uRim, uEmit, uSee; ${LIGHTS}
      void main(){ vec4 a = texture2D(tA, vUv); if (a.a < 0.2) discard; vec4 b = texture2D(tB, vUv);
        if (b.b > 0.5) { gl_FragColor = vec4(a.rgb * uEmit, 1.0); return; }
        vec2 nxy = b.rg * 2.0 - 1.0; float e = b.a;
        vec3 N = normalize(vec3(nxy * 1.5, 1.0 - e * 0.7));
        float al = dot(a.rgb, vec3(0.3, 0.59, 0.11)); a.rgb += uSee * vec3(0.03, 0.055, 0.11) * (1.0 - smoothstep(0.1, 0.35, al));
        float top = max(nxy.y, 0.0) * e;                                         // 太陽：上を向いた縁だけ明るくする
        vec3 sum = uAmb * 1.9 + uSun * (0.35 + top * 1.3), sheen = uSun * top * uRim * 0.8, tot = uAmb + uSun * 0.5; vec3 L;
        for (int i = 0; i < NL; i++) { vec3 c = lightAt(vW, i, L);
          float lam = max(dot(N, L), 0.0) * 0.8 + max(L.z, 0.0) * 0.18 + 0.2;
          float rim = e * pow(max(dot(normalize(nxy + vec2(0.0001)), normalize(L.xy + vec2(0.0001))), 0.0), 2.0) * (0.35 + 0.65 * length(L.xy));
          sum += c * (lam + rim * 1.15 * uRim); sheen += c * rim * uRim; tot += c; }
        float have = dot(sheen, vec3(0.3, 0.59, 0.11)), tl = max(dot(tot, vec3(0.3, 0.59, 0.11)), 0.001);
        sheen += tot / tl * max(uSee * 0.42 - have, 0.0) * e;
        gl_FragColor = vec4(a.rgb * sum + (a.rgb * 0.35 + 0.16) * sheen * 0.55, 1.0); }` }));
  hero.customDepthMaterial = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, map: tA, alphaTest: 0.5, side: THREE.DoubleSide });
  hero.customDepthMaterial.onBeforeCompile = sh => { sh.vertexShader = sh.vertexShader.replace('#include <uv_vertex>', 'vUv = vec2(uv.x, 1.0 - uv.y);'); };
  hero.castShadow = true; hero.frustumCulled = false; S.scene.add(hero);
  const backU = Object.assign({ uSee: { value: 0 } }, U);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(110, 96), addMat({ vertexShader: VS, uniforms: backU,
    fragmentShader: `varying vec3 vW; varying vec2 vUv; ${LIGHTS} ${DEPTHCUT} uniform float uSee; uniform vec3 uAmbW;
      void main(){ if (hidden()) discard; vec2 q = (vUv - 0.5) * 2.0; float a = pow(max(1.0 - dot(q, q), 0.0), 1.6);
        vec3 lit = uAmbW * 0.8 + 0.01; vec3 L; for (int i = 0; i < NL; i++) lit += lightAt(vW, i, L) * 0.3;
        gl_FragColor = vec4(lit * a * uSee * 0.5, 1.0); }` }));
  onAtmo(back); F.back = back; F.backU = backU; F.hero = hero; F.heroU = heroU;
  F.setHero = function (o) { tA.image.data.set(o.a); tB.image.data.set(o.b); tA.needsUpdate = tB.needsUpdate = true;
    hero.position.set(o.x, o.y + (o.OY - o.SH / 2), 0); hero.updateMatrix(); heroU.uModel.value.copy(hero.matrix); back.position.set(o.x, o.y, -3); };
  return F;
}
})(typeof globalThis !== 'undefined' ? globalThis : this);
