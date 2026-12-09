// 深海ルック試作：描画の段取り、後処理、入力、進行。night-street の js/main.js を土台に、水の中に合わせて組み替えたもの。
// 1コマの流れ：影（ライトの1灯）→ 舞台（低解像度＋奥行き。粒と泡も一緒）→ もやと光（別の絵）→ にじみ・ぼかし → 画面の解像度で合成（ここで水のゆらぎを掛ける）。
(function () {
'use strict';
const VERSION = 'v0.1.2';
const Z = DiveSim, AU = window.DiveAudio;
const $ = id => document.getElementById(id), clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const frame = $('frame'), canvas = $('c');
let sim = Z.create();
const A = Diver.mkActor(); Diver.step(A, sim.p);

// 演出の入切（保存しない）
const FX = { on: true, shadow: true, rim: true, atmo: true, caus: true, snow: true, wob: true, bloom: true, dof: true, grade: true, hud: true, ok: true };
const FXKEYS = [['on', '演出ぜんぶ'], ['atmo', '光の筋・もや・光の輪'], ['caus', 'コースティクス（光の網）'], ['snow', 'マリンスノー・泡'], ['wob', '水のゆらぎ'], ['shadow', '影（ライト）'], ['rim', 'キャラの縁の光'],
  ['bloom', 'ブルーム'], ['dof', '被写界深度（遠景をぼかす）'], ['grade', '色調整・ビネット・粒'], ['hud', 'HUD のにじみ']];
const on = k => FX.on && FX[k];
let SEE = 2;                       // 主人公の見え方（0=素のまま 〜 4）。night-street と同じつまみ
const SEENAME = ['0（素のまま）', '1', '2', '3', '4（強め）'];

let renderer;
try { renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' }); } catch (e) { FX.ok = false; }
if (!FX.ok) { if (window.__bootFail) window.__bootFail('この環境では WebGL が使えないため、表示できません。'); $('bootReload').hidden = true; return; }
renderer.setPixelRatio(1); renderer.autoClear = false;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.BasicShadowMap;     // 影は硬い縁のまま（ドットに合う）
const gl = renderer.getContext();
const HALF = renderer.capabilities.isWebGL2 && !!gl.getExtension('EXT_color_buffer_float');

const S = Stage.build(THREE), scene = S.scene, SU = S.SU;
const F = Fx.build(THREE, S, Diver, Z), U = F.U;
const camera = new THREE.PerspectiveCamera(46, 2, 10, 5000);
const CAMD = 250, NEAR = 10, FAR = 5000;      // 遊ぶ面までの距離
camera.matrixAutoUpdate = true;

// ---- 描画先と、後処理のシェーダー ----
let W = 0, H = 0, FS = 1, RT = null, HOR = 0;
const TYPE = HALF ? THREE.HalfFloatType : THREE.UnsignedByteType;
function mkRT(w, h, depth) { const o = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: TYPE, format: THREE.RGBAFormat, depthBuffer: !!depth, stencilBuffer: false };
  const t = new THREE.WebGLRenderTarget(w, h, o); if (depth === 2) { t.depthTexture = new THREE.DepthTexture(w, h); t.depthTexture.type = THREE.UnsignedIntType; t.depthTexture.minFilter = t.depthTexture.magFilter = THREE.NearestFilter; } return t; }
const quadScene = new THREE.Scene(), quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), null); quad.frustumCulled = false; quadScene.add(quad);
const PVS = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pmat = (fs, u) => new THREE.ShaderMaterial({ vertexShader: PVS, fragmentShader: fs, uniforms: u, depthTest: false, depthWrite: false });
const mBlur = pmat('varying vec2 v; uniform sampler2D t; uniform vec2 d; void main(){ vec3 c = texture2D(t, v).rgb * 0.227; c += (texture2D(t, v + d * 1.385).rgb + texture2D(t, v - d * 1.385).rgb) * 0.316; c += (texture2D(t, v + d * 3.231).rgb + texture2D(t, v - d * 3.231).rgb) * 0.0703; gl_FragColor = vec4(c, 1.0); }',
  { t: { value: null }, d: { value: new THREE.Vector2() } });
const mBright = pmat('varying vec2 v; uniform sampler2D t, ta; uniform float uA; void main(){ vec3 c = texture2D(t, v).rgb + texture2D(ta, v).rgb * uA * 0.5; float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.8, 1.5, l); gl_FragColor = vec4(min(c, vec3(6.0)), 1.0); }',
  { t: { value: null }, ta: { value: null }, uA: { value: 1 } });
const mFinal = pmat(`varying vec2 v;
  uniform sampler2D tScene, tBlur, tAtmo, tB1, tB2, tDepth, tNoise; uniform vec2 uLow, uSeed; uniform vec4 uOn; uniform float uNear, uFar, uPlay, uWob, uT, uVig;
  float distAt(vec2 q){ float z = texture2D(tDepth, q).x * 2.0 - 1.0; return 2.0 * uNear * uFar / (uFar + uNear - z * (uFar - uNear)) - uPlay; }
  void main(){
    vec2 uv0 = (floor(v * uLow) + 0.5) / uLow;                    // 低解像度の絵は、画素の中心で読む（くっきり拡大）
    // 水のゆらぎ：読む位置を、行ごと・列ごとに少しずらす。遊ぶ面はほぼ動かさず、奥ほど大きくゆらす
    float wk = uWob * clamp(distAt(uv0) / 170.0 + 0.1, 0.1, 1.0);
    vec2 off = vec2(sin(uv0.y * uLow.y * 0.21 + uT * 1.7), sin(uv0.x * uLow.x * 0.11 + uT * 1.3) * 0.6) * wk * 1.25 / uLow;
    vec2 uvs = (floor((uv0 + off) * uLow) + 0.5) / uLow, vv = v + off;
    vec3 c = texture2D(tScene, uvs).rgb;
    float D = distAt(uvs), coc = uOn.z * clamp((D - 110.0) / 480.0, 0.0, 0.92);
    c = mix(c, texture2D(tBlur, vv).rgb, coc);
    c += texture2D(tAtmo, vv).rgb * uOn.y;                        // もやと光は、なめらかなまま重ねる
    c += (texture2D(tB1, vv).rgb * 0.5 + texture2D(tB2, vv).rgb * 0.75) * uOn.x;
    c = max(c, vec3(0.0)); vec3 hi = 0.72 + 0.28 * (1.0 - exp(-(c - 0.72) * 2.6)); c = mix(c, hi, step(0.72, c));
    if (uOn.w > 0.5) {
      float l = dot(c, vec3(0.3, 0.59, 0.11));
      c = mix(vec3(l), c, 1.12); c = mix(c, c * c * (3.0 - 2.0 * c), 0.4);
      c *= mix(vec3(0.9, 1.0, 1.12), vec3(1.04, 1.0, 0.96), smoothstep(0.0, 0.55, l));
      vec2 q = (v - 0.5) * vec2(1.15, 1.0); c *= 1.0 - uVig * smoothstep(0.3, 1.0, length(q) * 1.2);
      c += (texture2D(tNoise, uv0 * uLow / 128.0 + uSeed).g - 0.5) * 0.035;
    }
    gl_FragColor = vec4(c, 1.0);
  }`, { tScene: { value: null }, tBlur: { value: null }, tAtmo: { value: null }, tB1: { value: null }, tB2: { value: null }, tDepth: { value: null }, tNoise: U.tNoise,
  uLow: { value: new THREE.Vector2() }, uSeed: { value: new THREE.Vector2() }, uOn: { value: new THREE.Vector4(1, 1, 1, 1) }, uNear: { value: NEAR }, uFar: { value: FAR }, uPlay: { value: CAMD }, uWob: { value: 1 }, uT: { value: 0 }, uVig: { value: 0.4 } });
function pass(mat, target) { quad.material = mat; renderer.setRenderTarget(target); renderer.render(quadScene, quadCam); }
function blur(src, tmp, dst, r) { mBlur.uniforms.t.value = src.texture; mBlur.uniforms.d.value.set(r / src.width, 0); pass(mBlur, tmp); mBlur.uniforms.t.value = tmp.texture; mBlur.uniforms.d.value.set(0, r / tmp.height); pass(mBlur, dst); }

function alloc() {
  if (RT) for (const k in RT) { if (RT[k].depthTexture) RT[k].depthTexture.dispose(); RT[k].dispose(); }
  const h2 = [Math.max(2, W >> 1), Math.max(2, H >> 1)], h4 = [Math.max(2, W >> 2), Math.max(2, H >> 2)];
  RT = { scene: mkRT(W, H, 2), atmo: mkRT(W, H, 0), a: mkRT(W, H, 0), b: mkRT(W, H, 0), b1a: mkRT(h2[0], h2[1], 0), b1b: mkRT(h2[0], h2[1], 0), b2a: mkRT(h4[0], h4[1], 0), b2b: mkRT(h4[0], h4[1], 0) };
  U.uRes.value.set(W, H); U.tDepth.value = RT.scene.depthTexture;
  // 水平なカメラ。視線の高さは画面のまん中（上下どちらへも泳ぐので、night-street のように下へ寄せない）。遊ぶ面では 1 単位 = 1 画素
  const hor = HOR = Math.round(H * 0.5), k = NEAR / CAMD;
  camera.projectionMatrix.makePerspective(-W / 2 * k, W / 2 * k, (H - hor) * k, -hor * k, NEAR, FAR); camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert();
  mFinal.uniforms.uLow.value.set(W, H);
}
let isTouch = matchMedia('(pointer:coarse)').matches;
function layout() {
  const fw = frame.clientWidth, fh = frame.clientHeight; if (!fw || !fh) return;
  const band = fh / fw > 1.25, bh = band ? Math.round(Math.min(fw * 0.9, fh * 0.6)) : fh, dpr = window.devicePixelRatio || 1;
  const f = Math.max(1, Math.round(bh * dpr / 216)), nw = clamp(Math.ceil(fw * dpr / f), 160, 720), nh = clamp(Math.ceil(bh * dpr / f), 120, 300);
  $('view').style.height = bh + 'px'; frame.classList.toggle('band', band);
  let fs = f; while (fs > 1 && nw * nh * fs * fs > 2.6e6) fs--;          // 画面に出す絵の画素数の上限
  const cssW = (nw * f / dpr) + 'px';
  if (RT && nw === W && nh === H && fs === FS && canvas.style.width === cssW) { measureButtons(); hud.resize(); return; }
  W = nw; H = nh; FS = fs; renderer.setSize(W * FS, H * FS, false); canvas.style.width = cssW; canvas.style.height = (H * f / dpr) + 'px';
  alloc(); measureButtons(); info(); hud.resize();
}

// ---- HUD ----
const hud = Hud.build({ canvas: $('hud'), frame, compact: () => frame.clientHeight < 520 || frame.clientWidth < 560,
  top: () => frame.classList.contains('band') ? $('view').clientHeight + 10 : (frame.clientHeight < 520 ? 8 : 14),      // 縦持ちでは、絵の下の空いた所へ出す（左上の版の表示・右上のボタンと重なるため）
  zones: Z.ZONES.map(z => ({ name: z.name, en: z.en, from: Math.round(-z.y * Z.M_PER_UNIT) + ' m 〜' })) });

// ---- 進行 ----
const cam = { x: sim.p.x, y: sim.p.y };
let ext = null, tSec = 0, lampI = 0, zoneWas = 0;
function camClamp() { const lo = Math.min(330, W / 2 - 90), hi = Math.max(330, S.WORLD - W / 2 + 90); cam.x = clamp(cam.x, lo, hi); cam.y = clamp(cam.y, Z.SEABED + H / 2 - 44, -(H / 2 - 30)); }
function tick() {
  tSec += 1 / 60; hud.tick(1 / 60);
  const inp = readInput();
  Z.step(sim, inp);
  for (const e of sim.events) if (AU) try { AU.event(e); } catch (_) { }
  sim.events.length = 0; Diver.step(A, sim.p);
  const p = sim.p, tx = p.x + p.face * W * 0.05 + p.vx * 12, ty = p.y + p.vy * 16; cam.x += (tx - cam.x) * 0.09; cam.y += (ty - cam.y) * 0.09; camClamp();
  const z = Z.zoneAt(p.y); if (z !== zoneWas) { zoneWas = z; hud.setZone(z); if (AU) AU.event({ t: 'zone' }); }
}
const col = new THREE.Color();
function update() {
  const o = Diver.render(A, sim.p), p = sim.p; F.setHero(o); F.setBubbles(sim.bubbles); F.setFish(sim.fish); S.update(tSec);
  const cx = Math.round(cam.x), cy = Math.round(cam.y);
  // 深さで決まるもの：水の色、霧、太陽と環境光（深いほど暗く、青く）
  const w = S.water(cam.y), f = w.fog;
  scene.fog.color.setRGB(f[0], f[1], f[2]); scene.fog.density = w.dens; SU.uFogC.value.set(f[0], f[1], f[2]); SU.uFogD.value = w.dens; U.uAmbW.value.set(f[0], f[1], f[2]);
  S.sun.color.setRGB(w.sunC[0], w.sunC[1], w.sunC[2]); S.sun.intensity = w.sun * 0.85; SU.uSun.value.set(w.sunC[0], w.sunC[1], w.sunC[2]).multiplyScalar(w.sun * 0.5);
  const sky = [Math.min(1.6, f[0] * 2.4 + 0.09), Math.min(1.6, f[1] * 2.4 + 0.17), Math.min(1.6, f[2] * 2.4 + 0.4)];      // 深い所でも、岩の形が青く読める程度の下限を持たせる
  S.hemi.color.setRGB(sky[0], sky[1], sky[2]); S.hemi.groundColor.setRGB(f[0] * 0.7 + 0.01, f[1] * 0.7 + 0.016, f[2] * 0.7 + 0.03); S.hemi.intensity = Math.max(w.hemi, 0.5);
  S.ambient.set(sky[0], sky[1], sky[2]).multiplyScalar(Math.max(w.hemi, 0.5) * 0.46);
  for (const m of S.sil) m.color.setRGB(f[0] * 0.45, f[1] * 0.45, f[2] * 0.45);
  SU.uCaus.value = on('caus') ? 1 : 0;
  const rayK = clamp(w.sun / 1.5, 0, 1); for (const s of S.shafts) s.mesh.material.uniforms.uK.value = s.k * (0.25 + 0.75 * rayK); S.sunHalo.k = 0.5 * rayK;
  // ダイバーのライト（影つきのスポット光）と、光の束
  const L = o.lamp, sp = S.lamp.l; lampI += ((p.lamp ? 1 : 0) - lampI) * 0.3;
  sp.position.set(L.x, L.y, 2); sp.target.position.set(L.x + L.dx * 100, L.y + L.dy * 100, -20); sp.intensity = S.lamp.base * lampI * (1 - 0.35 * rayK);
  S.spill.l.position.set(L.x - L.dx * 5, L.y - L.dy * 5 + 2, 9); S.spill.l.intensity = 0.46 * lampI * (1 - 0.6 * rayK);
  F.beam.position.set(L.x, L.y, 0); F.beam.rotation.z = Math.atan2(L.dy, L.dx); F.beamU.uK.value = 0.34 * lampI * (1 - 0.7 * rayK);
  for (const h of S.halos) h.mesh.material.uniforms.uK.value = h.k;
  for (const m of F.fogPlanes) { m.position.x = cx; m.position.y = cy; }
  S.backdrop.position.x = cx; S.backdrop.position.y = cy;
  F.updateLights(); SU.uTime.value = tSec; F.heroU.uRim.value = on('rim') ? 1 : 0; F.heroU.uSee.value = F.backU.uSee.value = SEE / 4;
  camera.position.set(cx, cy, CAMD); camera.rotation.set(0, 0, 0); camera.updateMatrixWorld(); SU.uCam.value.copy(camera.position);
  hud.depth = Math.max(0, -p.y * Z.M_PER_UNIT); hud.lamp = p.lamp; hud.boost = boostLock; hud.glow = FX.hud;
  mFinal.uniforms.uVig.value = 0.36 + 0.22 * clamp(-cam.y / 700, 0, 1);
  col.setRGB(f[0], f[1], f[2]);
}
let shadowState = null;
function draw() {
  if (!RT) return;
  const sh = on('shadow'); if (sh !== shadowState) { shadowState = sh; S.lamp.l.castShadow = sh; }
  for (const m of F.snow) m.visible = on('snow');
  renderer.setClearColor(col, 1);
  // 1. 舞台（＋粒・泡）
  camera.layers.set(0); camera.layers.enable(2); renderer.setRenderTarget(RT.scene); renderer.clear(); renderer.render(scene, camera);
  // 2. もやと光（舞台の奥行きを見て、物の後ろは描かない）
  renderer.shadowMap.autoUpdate = false;
  renderer.setClearColor(0x000000, 1); renderer.setRenderTarget(RT.atmo); renderer.clear();
  if (on('atmo')) { camera.layers.set(1); renderer.render(scene, camera); }
  // 3. にじみ（明るい所だけ）と、ぼかし
  const u = mFinal.uniforms;
  if (on('bloom')) { mBright.uniforms.t.value = RT.scene.texture; mBright.uniforms.ta.value = RT.atmo.texture; pass(mBright, RT.b1a); blur(RT.b1a, RT.b1b, RT.b1a, 1.2); blur(RT.b1a, RT.b2b, RT.b2a, 1.0); blur(RT.b2a, RT.b2b, RT.b2a, 1.6); }
  if (on('dof')) { blur(RT.scene, RT.a, RT.b, 1.0); blur(RT.b, RT.a, RT.b, 1.5); }
  // 4. 画面の解像度で合成
  u.tScene.value = RT.scene.texture; u.tBlur.value = RT.b.texture; u.tAtmo.value = RT.atmo.texture; u.tB1.value = RT.b1a.texture; u.tB2.value = RT.b2a.texture; u.tDepth.value = RT.scene.depthTexture;
  u.uOn.value.set(on('bloom') ? 1 : 0, on('atmo') ? 1 : 0, on('dof') ? 1 : 0, on('grade') ? 1 : 0); u.uWob.value = on('wob') ? 1 : 0; u.uT.value = tSec; u.uSeed.value.set(Math.random(), Math.random());
  pass(mFinal, null);
  renderer.shadowMap.autoUpdate = true;
}

// ---- 入力（キー、タッチのスティック＝8方向より細かい向き、パッド） ----
const KEYMAP = { ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', Space: 'boost', ShiftLeft: 'boost', ShiftRight: 'boost', KeyK: 'boost', KeyF: 'lamp', KeyE: 'lamp', KeyL: 'lamp', KeyJ: 'lamp' };
const held = { left: false, right: false, up: false, down: false, boost: false, lamp: false }, latch = { lamp: 0 };
let started = /[?&]manual/.test(location.search);      // 起動画面で「潜行開始」を押すまでは、入力を受けない（後ろで舞台は動いている）
let fakePad = null, padSeen = false, boostLock = false;      // 右クリックで「強く蹴る」を入れっぱなしにする（もう一度で戻す）
function wake() { if (AU) try { AU.start(); } catch (_) { } }
addEventListener('keydown', e => { const act = KEYMAP[e.code]; if (act) e.preventDefault(); if (e.repeat) return;
  if (!started) { if (window.__ready && (e.code === 'Enter' || e.code === 'Space')) start(); return; }
  wake();
  if (e.code === 'KeyP') { FX.on = !FX.on; fxUI(); return; }
  if (e.code === 'KeyM' && AU) { AU.toggle(); return; }
  if (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit3') { warp(+e.code.slice(5) - 1); return; }
  if (!act) return; held[act] = true; if (act in latch) latch[act] = 2; });
addEventListener('keyup', e => { const act = KEYMAP[e.code]; if (act) held[act] = false; });
const stickEl = $('stick'), knob = $('stickKnob'), stick = { id: null, ox: 0, oy: 0, ax: 0, ay: 0 }, pointers = new Map();
let buttons = [];
function measureButtons() { buttons = [...document.querySelectorAll('.tbtn')].map(el => { const r = el.getBoundingClientRect(); return { el, act: el.dataset.act, x: r.left + r.width / 2, y: r.top + r.height / 2, r: r.width / 2 }; }); }
function buttonAt(x, y) { let best = null, bd = 1e9; for (const b of buttons) { if (!b.r) continue; const d = Math.hypot(x - b.x, y - b.y) / b.r; if (d < 1.6 && d < bd) { best = b; bd = d; } } return best; }
function showButtons(o) { for (const b of buttons) b.el.classList.toggle('on', !!o[b.act]); }
function stickStart(e) { const half = (stickEl.offsetWidth || 116) / 2 + 6; stick.id = e.pointerId; stick.ox = clamp(e.clientX, half, frame.clientWidth * 0.5); stick.oy = clamp(e.clientY, half, frame.clientHeight - half); stickEl.style.left = stick.ox + 'px'; stickEl.style.top = stick.oy + 'px'; stickEl.classList.add('active'); stickMove(e); }
function stickMove(e) { const reach = (stickEl.offsetWidth || 116) * 0.34; let dx = e.clientX - stick.ox, dy = e.clientY - stick.oy; const d = Math.hypot(dx, dy);
  if (d > reach) { dx *= reach / d; dy *= reach / d; }
  const m = Math.hypot(dx, dy) / reach; if (m < 0.22) { stick.ax = stick.ay = 0; } else { stick.ax = dx / reach; stick.ay = -dy / reach; }
  knob.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; }
function stickEnd() { stick.id = null; stick.ax = stick.ay = 0; stickEl.classList.remove('active'); stickEl.style.left = stickEl.style.top = ''; knob.style.transform = ''; }
function setTouch(v) { if (isTouch === v) return; isTouch = v; document.body.classList.toggle('touch', v); layout(); bootKeys(); }
frame.addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch') setTouch(true);
  if (!started) return;
  wake();
  if (e.target.closest('button,#fxPanel')) return;
  if (e.pointerType !== 'touch') return;
  e.preventDefault();
  if (stick.id === null && e.clientX < frame.clientWidth * 0.5 && !buttonAt(e.clientX, e.clientY)) { stickStart(e); return; }
  const b = buttonAt(e.clientX, e.clientY); pointers.set(e.pointerId, b ? b.act : null); if (b && b.act in latch) latch[b.act] = 2; });
addEventListener('pointermove', e => { if (e.pointerId === stick.id) stickMove(e);
  else if (pointers.has(e.pointerId)) { const b = buttonAt(e.clientX, e.clientY), was = pointers.get(e.pointerId), now = b ? b.act : null; if (now !== was) pointers.set(e.pointerId, now); } });
function pointerEnd(e) { if (e.pointerId === stick.id) stickEnd(); pointers.delete(e.pointerId); }
addEventListener('pointerup', pointerEnd); addEventListener('pointercancel', pointerEnd);
for (const type of ['touchend', 'touchcancel']) addEventListener(type, e => { if (e.touches.length === 0 && (stick.id !== null || pointers.size)) { stickEnd(); pointers.clear(); showButtons({}); } }, { passive: true });
frame.addEventListener('mousedown', e => { if (!started || e.button !== 2 || e.target.closest('button,#fxPanel')) return; e.preventDefault(); wake(); boostLock = !boostLock; if (AU) AU.event({ t: 'boost', on: boostLock }); });
frame.addEventListener('contextmenu', e => e.preventDefault());
function releaseAll() { for (const k in held) held[k] = false; stickEnd(); pointers.clear(); showButtons({}); }
addEventListener('blur', releaseAll);
function readInput() {
  if (ext) return Object.assign({}, ext);
  if (!started) return {};
  const inp = { left: held.left, right: held.right, up: held.up, down: held.down, boost: held.boost || boostLock, lamp: false };
  const tt = {}; for (const act of pointers.values()) if (act) { tt[act] = true; if (act === 'boost') inp.boost = true; }
  if (isTouch) showButtons(tt);
  let ax = (inp.right ? 1 : 0) - (inp.left ? 1 : 0), ay = (inp.up ? 1 : 0) - (inp.down ? 1 : 0), padLamp = false;
  if (stick.ax || stick.ay) { ax = stick.ax; ay = stick.ay; }
  const pads = fakePad ? [fakePad] : navigator.getGamepads ? navigator.getGamepads() : [];
  for (const g of pads) { if (!g) continue; const b = i => g.buttons[i] && g.buttons[i].pressed, sx = g.axes[0] || 0, sy = g.axes[1] || 0;
    if (Math.hypot(sx, sy) > 0.25) { ax = sx; ay = -sy; }
    if (b(14)) ax = -1; if (b(15)) ax = 1; if (b(12)) ay = 1; if (b(13)) ay = -1;
    if (b(0) || b(1) || b(5) || b(7)) inp.boost = true; if (b(2) || b(3)) padLamp = true;
    if (!padSeen && (b(0) || b(1) || b(2))) { padSeen = true; wake(); } }
  inp.ax = ax; inp.ay = ay;
  // ライトは「押した瞬間」で切り替える（ルール側が、前のコマとの差で見る）
  inp.lamp = padLamp || latch.lamp > 0 && latch.lamp-- === 2;
  return inp;
}

// ---- UI（ドットにしない） ----
const WARP = [[300, -48, '浅瀬'], [230, -380, '中層'], [320, -900, '深部']];
function warp(i) { const q = WARP[i]; sim.p.x = q[0]; sim.p.y = q[1]; sim.p.vx = sim.p.vy = 0; cam.x = q[0]; cam.y = q[1]; camClamp(); A.pony.init = false; zoneWas = Z.zoneAt(q[1]); hud.setZone(zoneWas); }
function fxUI() { const box = $('fxList'); box.innerHTML = '';
  const row0 = document.createElement('div'); row0.className = 'wrow'; row0.innerHTML = '<span>移動</span>';
  WARP.forEach((q, i) => { const b = document.createElement('button'); b.className = 'wbtn'; b.textContent = q[2]; b.addEventListener('click', () => warp(i)); row0.appendChild(b); }); box.appendChild(row0);
  for (const [k, name] of FXKEYS) { const b = document.createElement('button'); b.className = 'pbtn' + (FX[k] ? ' on' : '') + (k === 'on' ? ' master' : ''); b.textContent = name + '：' + (FX[k] ? 'ON' : 'OFF');
    if (k !== 'on' && !FX.on) b.disabled = true; b.addEventListener('click', () => { FX[k] = !FX[k]; fxUI(); }); box.appendChild(b); }
  const row = document.createElement('label'); row.className = 'srow'; row.innerHTML = '<span>主人公の見え方：<b id="seeVal"></b></span><input type="range" min="0" max="4" step="1">';
  const sl = row.querySelector('input'); sl.value = SEE; row.querySelector('b').textContent = SEENAME[SEE]; sl.addEventListener('input', () => { SEE = +sl.value; $('seeVal').textContent = SEENAME[SEE]; }); box.appendChild(row);
  const hint = document.createElement('div'); hint.className = 'shint'; hint.textContent = '後ろのもや・縁の光の下限・服の暗部の3つを一緒に動かす'; box.appendChild(hint);
  $('fxBtn').textContent = '演出：' + (FX.on ? 'ON' : 'OFF'); }
$('fxBtn').addEventListener('click', () => $('fxPanel').classList.toggle('show'));
// 全画面（スマホ用。使えない環境ではボタンを出さない）
{ const fsBtn = $('fsBtn'), el = document.documentElement, can = !!(document.fullscreenEnabled && el.requestFullscreen), isFs = () => !!document.fullscreenElement;
  const show = () => { fsBtn.textContent = '全画面：' + (isFs() ? 'ON' : 'OFF'); };
  if (!can) fsBtn.style.display = 'none';
  fsBtn.addEventListener('click', () => { const p = isFs() ? document.exitFullscreen() : el.requestFullscreen({ navigationUI: 'hide' });
    Promise.resolve(p).then(() => { if (isFs() && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => { }); })
      .catch(() => { fsBtn.textContent = '全画面：使えません'; setTimeout(show, 1800); }); });
  document.addEventListener('fullscreenchange', () => { show(); layout(); }); show(); }
// 起動画面
function bootKeys() { $('bootKeys').innerHTML = isTouch ? '<b>左のスティック</b>泳ぐ<b>BOOST</b>強く蹴る<b>灯</b>ライトの入切' : '<b>W A S D / 矢印</b>泳ぐ<b>Space / Shift</b>強く蹴る<br><b>右クリック</b>強く蹴るの入切<b>F</b>ライトの入切'; }
function start() { if (started) return; started = true; window.__started = true; $('boot').classList.add('hide'); wake(); hud.call = { z: zoneWas, t: 0 }; }
$('bootBtn').addEventListener('click', start);
let fps = 0, fpsN = 0, fpsT = performance.now();
function info() { $('ver').innerHTML = '深海ルック試作 ' + VERSION + '<span>' + fps + 'fps ・ ' + W + '×' + H + ' → ' + (W * FS) + '×' + (H * FS) + (HALF ? '' : ' ・ 8bit') + '</span>'; }

window.__game = { get sim() { return sim; }, get started() { return started; }, get boostLock() { return boostLock; }, get hero() { return A; }, hud, FX, see(v) { SEE = v; }, seeNow() { return SEE; }, fxUI, S, F, cam, warp, get view() { return [W, H, FS]; },
  step(n) { for (let i = 0; i < (n || 1); i++) tick(); update(); draw(); hud.draw(); }, fast(n) { for (let i = 0; i < (n || 1); i++) { tick(); update(); } draw(); hud.draw(); },
  pad(btns, axes) { fakePad = btns ? { axes: axes || [0, 0], buttons: Array.from({ length: 16 }, (_, i) => ({ pressed: btns.includes(i) })) } : null; }, input(k) { ext = k; },
  place(x, y) { sim.p.x = x; sim.p.y = y; sim.p.vx = sim.p.vy = 0; cam.x = x; cam.y = y; camClamp(); A.pony.init = false; zoneWas = Z.zoneAt(y); hud.setZone(zoneWas, true); }, layout };
let last = performance.now(), acc = 0;
function loop(now) {
  requestAnimationFrame(loop);                          // 先に次のコマを予約する（途中で落ちても止まらない）
  if (!RT) { layout(); last = now; if (!RT) return; }   // 読みこみ時に枠の大きさが 0 だった場合は、ここで作り直す
  acc += Math.min(0.1, (now - last) / 1000); last = now; let n = 0; while (acc >= 1 / 60 && n < 5) { tick(); acc -= 1 / 60; n++; }
  if (!started && navigator.getGamepads) for (const g of navigator.getGamepads()) if (g && g.buttons.some(b => b.pressed)) { start(); break; }      // パッドのボタンでも始められる
  update(); draw(); hud.draw();
  fpsN++; if (now - fpsT >= 500) { fps = Math.round(fpsN * 1000 / (now - fpsT)); fpsN = 0; fpsT = now; info(); }
}
document.body.classList.toggle('touch', isTouch);
addEventListener('resize', layout); if (window.visualViewport) visualViewport.addEventListener('resize', layout);
if (window.ResizeObserver) new ResizeObserver(() => layout()).observe(frame);
layout(); fxUI(); camClamp(); bootKeys();
window.__ready = true; $('bootMsg').textContent = started ? '' : 'クリック / タップ / Enter / パッドのボタンで開始'; $('bootBtn').hidden = false; if (started) $('boot').classList.add('hide');
if (!/[?&]manual/.test(location.search)) requestAnimationFrame(loop);
})();
