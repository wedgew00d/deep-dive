// 舞台：水面から海底までの縦穴を 3D で組む。絵（テクスチャ）は全部コードでドットとして描く。
// 単位：1 = 遊ぶ面での 1 画素。x=横、y=上（水面が 0、下が負）、D=奥行き（手前が負、奥が正。three.js の z は -D）。
// 地形は js/sim.js の「深さごとの左右の壁」をそのまま箱にする（12 単位ごとの段。地層の棚に見える）。
(function (G) {
'use strict';
const Z = G.DiveSim, ROW = Z.ROW, ROWS = Z.ROWS, SEABED = Z.SEABED, L = Z.L, R = Z.R;
const SEED = 7;
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + SEED * 1442695 | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
const mulberry = Z.mulberry, clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function pnoise(x, y, per, s) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const h = (a, b) => hash2(((a % per) + per) % per + s * 131, ((b % per) + per) % per + s * 17);
  return (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy; }
function fbm(x, y, per, s) { return pnoise(x, y, per, s) * 0.5 + pnoise(x * 2, y * 2, per * 2, s + 1) * 0.3 + pnoise(x * 4, y * 4, per * 4, s + 2) * 0.2; }
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];

// 深さごとの水：[y, 水の色（霧の色）, 太陽の強さ, 環境光の強さ, 霧の濃さ]。浅いほど明るい青緑、深いほど暗い紺。赤から先に消える
const WATER = [[0, [0.09, 0.42, 0.52], 1.5, 1.0, 0.0014], [-200, [0.055, 0.3, 0.46], 1.1, 0.8, 0.0017], [-420, [0.03, 0.17, 0.34], 0.45, 0.46, 0.0021],
  [-640, [0.012, 0.06, 0.15], 0.1, 0.2, 0.0024], [-860, [0.006, 0.022, 0.06], 0, 0.1, 0.0026], [-1100, [0.004, 0.014, 0.04], 0, 0.08, 0.0026]];
function water(y) { y = clamp(y, -1100, 0); let i = 1; while (i < WATER.length - 1 && y < WATER[i][0]) i++; const a = WATER[i - 1], b = WATER[i], t = (y - a[0]) / (b[0] - a[0]), m = (p, q) => p + (q - p) * t;
  const k = clamp(-y / 500, 0, 1); return { fog: [m(a[1][0], b[1][0]), m(a[1][1], b[1][1]), m(a[1][2], b[1][2])], sun: m(a[2], b[2]), hemi: m(a[3], b[3]), dens: m(a[4], b[4]), sunC: [1 - 0.65 * k, 0.96 - 0.16 * k, 0.82 + 0.18 * k] }; }

G.Stage = { build, hash2, pnoise, fbm, water };

function build(THREE) {
  const scene = new THREE.Scene(); scene.fog = new THREE.FogExp2(0x0b1520, 0.002);
  const SU = { tNoise: { value: null }, uTime: { value: 0 }, uSun: { value: new THREE.Vector3() }, uCaus: { value: 1 }, uCam: { value: new THREE.Vector3() }, uFogC: { value: new THREE.Vector3() }, uFogD: { value: 0.002 } };
  const S = { scene, SU, lights: [], halos: [], shafts: [], sil: [], jellies: [], water, WORLD: 660 };
  const rnd = mulberry(4242);

  // ---- ドットのテクスチャ ----
  function makeTex(w, h, fn, o) {
    o = o || {}; const cv = document.createElement('canvas'); cv.width = w; cv.height = h; const cx = cv.getContext('2d'), im = cx.createImageData(w, h), d = im.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const c = fn(x, y), i = (y * w + x) * 4; d[i] = c[0]; d[i + 1] = c[1]; d[i + 2] = c[2]; d[i + 3] = c.length > 3 ? c[3] : 255; }
    cx.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(cv); t.magFilter = THREE.NearestFilter; t.minFilter = o.mip === false ? THREE.NearestFilter : THREE.NearestMipmapLinearFilter; t.generateMipmaps = o.mip !== false;
    t.wrapS = t.wrapT = o.clamp ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping; t.userData = { w, h }; return t;
  }
  const clump = (x, y, s) => hash2((x >> 1) + ((y >> 1) & 1) + s * 31, (y >> 1) + s * 57);
  const shade = (c, k) => [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)];
  // 岩：横に走る地層。色は昼の色で描く（暗さと青さは、水と光が作る）
  const BANDS = [8, 6, 10, 7, 9, 6, 11, 8, 7, 10, 6, 8], CW = [12, 16, 24, 32];
  const tRock = makeTex(96, 96, (x, y) => { const yw = (y + Math.round(pnoise(x / 12, 0.5, 8, 7) * 3 + pnoise(x / 5, 0.5, 19, 8) * 1.4) + 96) % 96; let bi = 0, ly = yw; while (ly >= BANDS[bi]) { ly -= BANDS[bi]; bi++; }      // 層の境目は波打たせる（まっすぐだと煉瓦に見える）
    const h = BANDS[bi], cw = CW[(hash2(bi, 3) * 4) | 0] * 2, ox = (hash2(bi, 9) * 40) | 0, lx = (x + ox + (ly >> 1)) % cw;
    let k = (0.8 + hash2(bi, 21) * 0.32) * (0.8 + fbm(x / 24, y / 24, 4, 5) * 0.42);
    if (ly === 0) k *= 0.62; else if (ly === 1) k *= 1.13; else if (ly === h - 1) k *= 0.88;
    if (lx === 0 && hash2(bi * 7 + ((x + ox) / cw | 0), 4) > 0.55) k *= 0.66;
    const n = clump(x, y, 2); if (n > 0.8) k *= 0.86; else if (n < 0.1) k *= 1.09;
    if (hash2(x >> 1, (y >> 1) + 500) > 0.972) return shade([196, 190, 170], k);          // 貝やフジツボの点
    return shade([150, 142, 132], k); });
  const tSand = makeTex(64, 64, (x, y) => { const v = Math.sin((y + Math.sin(x / 64 * 12.566) * 3 + pnoise(x / 8, y / 8, 8, 3) * 4) / 64 * 6.283 * 6); let k = 0.9 + 0.1 * v;
    const n = clump(x, y, 6); if (n > 0.86) k *= 0.88; else if (n < 0.1) k *= 1.08; if (hash2(x, y + 900) > 0.985) k *= 0.6; return shade([208, 192, 152], k); });
  const tMetal = makeTex(32, 32, (x, y) => { let k = 0.9 + pnoise(x / 10, y / 10, 3, 21) * 0.2; if (clump(x, y, 6) > 0.85) k *= 0.85; if (y % 16 === 0) k *= 0.6; return shade(hex('#5a6470'), k); });
  const tHaz = makeTex(32, 32, (x, y) => { if (y < 6) return ((x + y) >> 2) % 2 ? [230, 180, 60] : [40, 40, 46]; let k = 0.9 + clump(x, y, 9) * 0.2; if (x % 16 === 0 || y === 6) k *= 0.6; if (hash2(x >> 2, y >> 2) > 0.9) k *= 0.8; return shade(hex('#7a8690'), k); });

  // ---- 素材。標準の素材に、水中の差しこみを入れる：コースティクス（水面のゆらぎが作る光の網）、段の上面の堆積物、海藻のゆれ ----
  function hook(m, v) {
    m.customProgramCacheKey = () => 'uw' + (v.top ? 1 : 0) + (v.sway || 0);
    m.onBeforeCompile = sh => {
      sh.uniforms.tNoise = SU.tNoise; sh.uniforms.uTime = SU.uTime; sh.uniforms.uSun = SU.uSun; sh.uniforms.uCaus = SU.uCaus;
      sh.vertexShader = 'varying vec3 vWp; uniform float uTime;\n' + sh.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (v.sway ? ' transformed.x += sin(uTime * 1.1 + position.x * 0.07 + position.y * 0.035 + position.z * 0.05) * ' + v.sway.toFixed(1) + ' * uv.y * uv.y;' : ''))
        .replace('#include <project_vertex>', '#include <project_vertex>\n vWp = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      sh.fragmentShader = 'uniform sampler2D tNoise; uniform float uTime, uCaus; uniform vec3 uSun; varying vec3 vWp;\n' + sh.fragmentShader
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (v.top ? ' { float tk = smoothstep(0.5, 0.9, normal.y); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.2, 1.15, 0.98) + 0.03, tk * 0.85); }' : ''))
        .replace('gl_FragColor = vec4( outgoingLight, diffuseColor.a );', `
          { float cz = smoothstep(-470.0, -30.0, vWp.y) * uCaus;
            vec2 cq = floor(vec2(vWp.x + vWp.y * 0.4, -vWp.z + vWp.y * 0.7));            // 世界の 1 単位ごとに丸める（網の縁がドットの段になる）
            float c1 = texture2D(tNoise, cq / 150.0 + vec2(uTime * 0.021, uTime * 0.013)).r, c2 = texture2D(tNoise, cq / 97.0 + vec2(0.37 - uTime * 0.017, 0.11 + uTime * 0.019)).r;
            float ca = pow(clamp(1.0 - abs(c1 - c2) * 7.0, 0.0, 1.0), 3.0);
            outgoingLight += diffuseColor.rgb * uSun * ca * cz * (0.14 + 0.86 * max(normal.y, 0.0)) * 1.25; }
          gl_FragColor = vec4( outgoingLight, diffuseColor.a );`);
    };
  }
  const mats = new Map();
  function std(tex, o, v) { o = o || {}; v = v || {}; const key = (tex ? tex.uuid : 'none') + JSON.stringify(o) + JSON.stringify(v); if (mats.has(key)) return mats.get(key);
    const m = new THREE.MeshStandardMaterial(Object.assign({ map: tex || null, roughness: 0.85, metalness: 0 }, o)); hook(m, v); mats.set(key, m); return m; }
  const glow = (tex, gain, o) => { const m = new THREE.MeshBasicMaterial(Object.assign({ map: tex || null, fog: true }, o)); m.color.setScalar(gain); m.userData.gain = gain; return m; };

  // ---- 形の置き方 ----
  function fitUV(geo, sizes, tex, org) { if (!tex) return; const uv = geo.attributes.uv, tw = tex.userData.w, th = tex.userData.h;
    for (let f = 0; f < sizes.length; f++) for (let i = 0; i < 4; i++) { const k = f * 4 + i; uv.setXY(k, (uv.getX(k) * sizes[f][0] + (org ? org[0] : 0)) / tw, (uv.getY(k) * sizes[f][1] + (org ? org[1] : 0)) / th); } }
  function add(m, o) { o = o || {}; m.castShadow = !!o.cast; m.receiveShadow = o.recv !== false; scene.add(m); return m; }
  function box(x0, x1, y0, y1, D0, D1, mat, o) { const w = x1 - x0, h = y1 - y0, d = D1 - D0, g = new THREE.BoxGeometry(w, h, d);
    fitUV(g, [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], mat.map, [x0, y0]); const m = new THREE.Mesh(g, mat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -(D0 + D1) / 2); return add(m, o); }
  function plane(x0, x1, y0, y1, D, mat, o) { const g = new THREE.PlaneGeometry(x1 - x0, y1 - y0); if (!(o && o.stretch)) fitUV(g, [[x1 - x0, y1 - y0]], mat.map, [x0, y0]);
    const m = new THREE.Mesh(g, mat); m.position.set((x0 + x1) / 2, (y0 + y1) / 2, -D); return add(m, o); }
  function floor(x0, x1, D0, D1, y, mat, o) { const g = new THREE.PlaneGeometry(x1 - x0, D1 - D0); fitUV(g, [[x1 - x0, D1 - D0]], mat.map, [x0, D0]);
    const m = new THREE.Mesh(g, mat); m.rotation.x = -Math.PI / 2; m.position.set((x0 + x1) / 2, y, -(D0 + D1) / 2); return add(m, o); }
  // たくさんの箱を1つの形にまとめる（描く回数を減らす）
  function merge(list, mat, o) { if (!list.length) return null; const pos = [], nor = [], uv = [];
    for (const b of list) { const w = b[1] - b[0], h = b[3] - b[2], d = b[5] - b[4], g = new THREE.BoxGeometry(w, h, d);
      fitUV(g, [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]], mat.map, [b[0], b[2]]); g.translate((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, -(b[4] + b[5]) / 2);
      const n = g.toNonIndexed(); for (const v of n.attributes.position.array) pos.push(v); for (const v of n.attributes.normal.array) nor.push(v); for (const v of n.attributes.uv.array) uv.push(v); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    const m = new THREE.Mesh(g, mat); m.frustumCulled = false; return add(m, o); }
  // 立てた板（海藻、珊瑚、光る草）も、素材ごとに1つの形にまとめる。足もとを (x, y) に置く
  const quads = new Map();
  function sprite(mat, x, y, D, flip, segs) { const t = mat.map.userData, w = t.w, h = t.h; let q = quads.get(mat); if (!q) quads.set(mat, q = { pos: [], uv: [] }); segs = segs || 1;
    for (let i = 0; i < segs; i++) { const v0 = i / segs, v1 = (i + 1) / segs, y0 = y + h * v0, y1 = y + h * v1, x0 = x - w / 2, x1 = x + w / 2, u0 = flip ? 1 : 0, u1 = flip ? 0 : 1;
      q.pos.push(x0, y0, -D, x1, y0, -D, x1, y1, -D, x0, y0, -D, x1, y1, -D, x0, y1, -D); q.uv.push(u0, v0, u1, v0, u1, v1, u0, v0, u1, v1, u0, v1); } }
  function flushSprites() { for (const [mat, q] of quads) { const g = new THREE.BufferGeometry(), n = new Float32Array(q.pos.length); for (let i = 2; i < n.length; i += 3) n[i] = 1;
      g.setAttribute('position', new THREE.Float32BufferAttribute(q.pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(n, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(q.uv, 2));
      const m = new THREE.Mesh(g, mat); m.frustumCulled = false; add(m, { recv: true }); } }

  // ---- 光 ----
  function point(x, y, D, color, power, range) { const l = new THREE.PointLight(color, power, range, 2); l.position.set(x, y, -D); scene.add(l); const e = { l, base: power, kind: 'point' }; S.lights.push(e); return e; }
  // ダイバーのライト（影を落とすのはこの1灯だけ）。位置と向きは毎コマ main が決める
  { const l = new THREE.SpotLight(0xfff0d2, 0, 280, 0.44, 0.6, 2); scene.add(l); scene.add(l.target); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); l.shadow.camera.near = 6; l.shadow.camera.far = 280; l.shadow.bias = -0.002; l.userData.shadow = true;
    S.lamp = { l, base: 1.9, kind: 'spot' }; S.lights.push(S.lamp); }
  S.spill = point(0, 0, 0, 0xffe6c0, 0, 74);          // ライトのこぼれ光（手もとのまわりを弱く照らす。暗い所でダイバー自身が見えるように）
  S.sun = new THREE.DirectionalLight(0xffffff, 1); S.sun.position.set(-0.35, 1, 0.55); scene.add(S.sun);          // 太陽：上のやや手前から。強さと色は深さで変える
  S.hemi = new THREE.HemisphereLight(0xffffff, 0x000000, 1); scene.add(S.hemi);
  S.ambient = new THREE.Vector3(0.1, 0.14, 0.2);

  // ---- 地形：左右の壁と奥の壁を、12 単位ごとの段で積む ----
  const zoneOf = r => r < 17 ? 0 : r < 47 ? 1 : 2, rows = [[], [], []];
  const Dfl = r => -24 - Math.floor(hash2(r, 71) * 4) * 9, Dfr = r => -24 - Math.floor(hash2(r, 93) * 4) * 9;
  const Bk = r => r < 17 ? null : r < 47 ? 62 + Math.floor(hash2(r, 55) * 4) * 12 : 196 + Math.floor(hash2(r, 57) * 5) * 16;      // 奥の壁の位置（浅瀬には無い＝外海へ抜ける）
  S.Bk = Bk;
  for (let r = 0; r < ROWS; r++) { const y1 = -r * ROW, y0 = y1 - ROW, z = rows[zoneOf(r)];
    z.push([-360, L[r], y0, y1, Dfl(r), 720]); z.push([R[r], 1020, y0, y1, Dfr(r), 720]); if (Bk(r) !== null) z.push([L[r], R[r], y0, y1, Bk(r), 720]); }
  rows[2].push([-360, 1020, SEABED - 220, SEABED, -170, 720]);
  // 段を積んだ岩の柱（浅瀬の奥、洞の中）
  function pillar(z, x, y, D, h, w) { let yy = y; const n = Math.max(2, Math.round(h / 14)); for (let i = 0; i < n; i++) { const hh = h / n, k = 1 - i / n * 0.6, ww = w * k + (hash2(x + i, D) - 0.5) * 6;
      rows[z].push([x - ww / 2 + (hash2(i, x) - 0.5) * 5, x + ww / 2, yy, yy + hh, D - ww * 0.35, D + ww * 0.35]); yy += hh; } }
  for (const [x, D, h, w] of [[150, 190, 120, 46], [250, 330, 160, 60], [430, 260, 96, 52], [520, 480, 170, 70], [40, 420, 150, 64], [330, 560, 130, 80], [610, 180, 70, 40]]) pillar(0, x, -204, D, h, w);
  for (const [x, D, h, w] of [[150, 120, 90, 34], [470, 150, 130, 40], [250, 176, 60, 30], [560, 90, 70, 30], [80, 60, 50, 26], [236, 52, 118, 34], [440, 44, 76, 30], [520, 26, 44, 24], [120, 30, 150, 30], [384, 110, 190, 44]]) pillar(2, x, SEABED, D, h, w);
  const rockOpt = { roughness: 0.88 }, mRock = [std(tRock, Object.assign({ color: 0xfff2dc }, rockOpt), { top: 1 }), std(tRock, Object.assign({ color: 0xb4c0cc }, rockOpt), { top: 1 }), std(tRock, Object.assign({ color: 0x8c88a4 }, rockOpt), { top: 1 })];
  for (let z = 0; z < 3; z++) merge(rows[z], mRock[z], { cast: true });
  // 砂：棚の上、縦穴の口の奥、海底
  const mSand = std(tSand, { roughness: 0.92 });
  floor(R[17], 1020, Dfr(17), 720, -203.7, mSand); floor(-360, R[17], Bk(17), 720, -203.7, mSand); floor(-360, 1020, -170, 300, SEABED + 0.3, std(tSand, { roughness: 0.92, color: 0xb8b4c8 }));

  // ---- 生き物と草：絵をコードで作る ----
  // 枝珊瑚：根もとから枝分かれさせて描く
  function coralTex(seed, col) { const W = 36, g = new Uint8Array(W * W), r = mulberry(seed);
    const br = (x, y, a, len, th, dep) => { for (let i = 0; i < len; i++) { x += Math.cos(a); y += Math.sin(a); const xi = Math.round(x), yi = Math.round(y); for (let v = 0; v < th; v++) for (let u = 0; u < th; u++) { const px = xi + u, py = yi + v; if (px >= 0 && py >= 0 && px < W && py < W) g[py * W + px] = dep === 0 ? 2 : 1; } a += (r() - 0.5) * 0.25; }
      if (dep > 0) { const n = r() < 0.4 ? 3 : 2; for (let i = 0; i < n; i++) br(x, y, a + (i - (n - 1) / 2) * (0.75 + r() * 0.3) + (r() - 0.5) * 0.3, len * (0.62 + r() * 0.2), Math.max(1, th - 1), dep - 1); } };
    br(17, 35, -Math.PI / 2, 8, 2, 3);
    return makeTex(W, W, (x, y) => { const v = g[y * W + x]; if (!v) return [0, 0, 0, 0]; const up = y > 0 && !g[(y - 1) * W + x], dn = y < W - 1 && !g[(y + 1) * W + x]; let k = v === 2 ? 1.12 : 0.92; if (up) k *= 1.18; else if (dn) k *= 0.72; return [...shade(col, k), 255]; }, { mip: false, clamp: true }); }
  // 丸い珊瑚（半球）
  function domeTex(col) { return makeTex(30, 14, (x, y) => { const dx = (x - 14.5) / 15, dy = (13.5 - y) / 13; if (dx * dx + dy * dy > 1) return [0, 0, 0, 0]; const line = Math.sin(x * 0.9 + Math.sin(y * 0.8) * 2.2) > 0.2; let k = (line ? 0.78 : 1.05) * (0.75 + dy * 0.45); if (dx * dx + dy * dy > 0.84) k *= 0.7; return [...shade(col, k), 255]; }, { mip: false, clamp: true }); }
  // 海藻の葉（下が太く、上が細い。まん中に明るい筋）
  function weedTex(w, h, col, seed) { return makeTex(w, h, (x, y) => { const v = 1 - y / (h - 1), cxp = w / 2 - 0.5 + Math.sin(v * 5 + seed) * w * 0.2 * v, hw = 0.6 + (w * 0.26) * Math.pow(Math.sin(Math.PI * clamp(v * 0.9 + 0.1, 0, 1)), 0.6), d = Math.abs(x - cxp);
      if (d > hw) return [0, 0, 0, 0]; const k = d < 0.6 ? 1.25 : d > hw - 1 ? 0.7 : 1; return [...shade(col, k * (0.8 + v * 0.3)), 255]; }, { mip: false, clamp: true }); }
  // 昆布（長い茎に、左右へ交互に葉）
  function kelpTex(h, col, seed) { const w = 18; return makeTex(w, h, (x, y) => { const v = 1 - y / (h - 1), cxp = w / 2 - 0.5 + Math.sin(v * 9 + seed) * 2.2, d = x - cxp, seg = Math.floor((h - y) / 11), ly = (h - y) % 11, side = seg % 2 ? 1 : -1, leaf = d * side > 0 && d * side < 7 - Math.abs(ly - 5) * 1.3 && ly > 1 && ly < 10 && v > 0.08;
      if (Math.abs(d) < 1) return [...shade(col, 0.7), 255]; if (leaf) return [...shade(col, (d * side < 2 ? 1.2 : 0.95) * (0.8 + v * 0.35)), 255]; return [0, 0, 0, 0]; }, { mip: false, clamp: true }); }
  // 光る草（細い茎の先に、光る玉）
  function bulbTex(col) { return makeTex(10, 22, (x, y) => { const dx = x - 4.5, dy = y - 4.5, q = dx * dx + dy * dy; if (q < 3) return [255, 255, 255, 255]; if (q < 11) return [col[0], col[1], col[2], 255]; if (q < 18 && ((x + y) & 1)) return [col[0] * 0.5, col[1] * 0.5, col[2] * 0.5, 255];
      if (y > 8 && Math.abs(x - 4.5 - Math.sin(y * 0.5) * 1.2) < 0.8) return [col[0] * 0.22, col[1] * 0.22, col[2] * 0.22, 255]; return [0, 0, 0, 0]; }, { mip: false, clamp: true }); }
  // 壁の光る苔（まばらな点のかたまり）
  function lichenTex(col, seed) { return makeTex(48, 10, (x, y) => { const n = pnoise(x / 6, y / 3, 8, seed); if (n > 0.62 && hash2(x + seed * 9, y) > 0.45) { const k = n > 0.74 ? 1 : 0.55; return [col[0] * k, col[1] * k, col[2] * k, 255]; } return [0, 0, 0, 0]; }, { mip: false, clamp: true }); }
  // くらげ（傘の縁は明るく、中は市松で透かす。触手は点線）
  function jellyTex(col) { return makeTex(22, 30, (x, y) => { const dx = (x - 10.5) / 10.5, dy = (11.5 - y) / 11;
      if (y <= 12) { const q = dx * dx + dy * dy; if (q > 1 || dy < 0) return [0, 0, 0, 0]; if (q > 0.72 || y === 12) return [255, 255, 255, 255]; if (q < 0.3 && ((x + y) & 1)) return [col[0], col[1], col[2], 255]; return ((x + y * 2) % 3 === 0) ? [col[0] * 0.7, col[1] * 0.7, col[2] * 0.7, 255] : [0, 0, 0, 0]; }
      for (const tx of [4, 8, 13, 17]) { const wx = tx + Math.round(Math.sin(y * 0.55 + tx) * 1.2); if (x === wx && (y % 3 !== 0) && y < 30 - (tx % 5)) return [col[0] * 0.8, col[1] * 0.8, col[2] * 0.8, 255]; } return [0, 0, 0, 0]; }, { mip: false, clamp: true }); }
  const cut = { alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 };
  const CORALC = [[232, 84, 62], [244, 120, 168], [246, 196, 86], [240, 136, 64], [150, 96, 204], [226, 226, 232]];
  const mCoral = CORALC.map((c, i) => std(coralTex(11 + i * 7, c), cut)), mCoralPale = [std(coralTex(71, [150, 96, 204]), cut), std(coralTex(83, [200, 204, 220]), cut)];
  const mDome = [std(domeTex([226, 150, 90]), cut), std(domeTex([120, 190, 150]), cut)];
  const mWeed = [std(weedTex(10, 44, [70, 168, 96], 1), cut, { sway: 4 }), std(weedTex(12, 62, [96, 178, 80], 2), cut, { sway: 6 }), std(weedTex(8, 30, [56, 150, 120], 3), cut, { sway: 3 })];
  const mWeedDark = [std(weedTex(10, 50, [60, 110, 104], 4), cut, { sway: 5 }), std(weedTex(8, 34, [80, 96, 120], 5), cut, { sway: 3 })];
  const mKelp = [std(kelpTex(150, [132, 138, 62], 1), cut, { sway: 12 }), std(kelpTex(110, [112, 132, 70], 2), cut, { sway: 9 })];
  const mKelpFg = std(weedTex(16, 170, [44, 70, 78], 6), cut, { sway: 12 });
  const BULBC = [[80, 240, 255], [255, 90, 220], [120, 255, 170]], gl = { transparent: true, alphaTest: 0.4, side: THREE.DoubleSide };
  const mBulb = BULBC.map(c => glow(bulbTex(c), 1.9, gl)), mLichen = [glow(lichenTex([70, 230, 240], 3), 1.5, gl), glow(lichenTex([150, 110, 255], 8), 1.5, gl)];
  const pick = a => a[(rnd() * a.length) | 0];
  function plant(zone, x, y, D) { const q = rnd(), fl = rnd() < 0.5;
    if (zone === 0) { if (q < 0.5) sprite(pick(mCoral), x, y - 1, D, fl); else if (q < 0.64) sprite(pick(mDome), x, y, D, fl); else { const n = 2 + (rnd() * 3 | 0); for (let i = 0; i < n; i++) sprite(pick(mWeed), x + (i - n / 2) * 5 + rnd() * 3, y - 1, D + rnd() * 3, rnd() < 0.5, 4); } }
    else if (zone === 1) { if (q < 0.42) sprite(pick(mKelp), x, y - 1, D, fl, 8); else if (q < 0.8) { const n = 2 + (rnd() * 2 | 0); for (let i = 0; i < n; i++) sprite(pick(mWeedDark), x + (i - n / 2) * 5 + rnd() * 3, y - 1, D + rnd() * 3, rnd() < 0.5, 4); } else sprite(pick(mCoralPale), x, y - 1, D, fl); }
    else { if (q < 0.6) { const c = (rnd() * 3) | 0, n = 2 + (rnd() * 3 | 0); for (let i = 0; i < n; i++) sprite(mBulb[c], x + (i - n / 2) * 6 + rnd() * 3, y - 2 - rnd() * 5, D + rnd() * 4, rnd() < 0.5);
        if (S.halos.length < 30) S.halos.push({ x, y: y + 15, D: D - 1, r: 20 + n * 3, c: BULBC[c].map(v => v / 255), k: 0.3 }); }
      else if (q < 0.8) sprite(pick(mWeedDark), x, y - 1, D, fl, 4); } }
  // 壁の段（下の段が上の段より張り出している所）の上に植える
  for (let r = 1; r < ROWS; r++) { const y = -r * ROW, z = zoneOf(r);
    if (L[r] - L[r - 1] >= 8) { const n = Math.min(4, 1 + ((L[r] - L[r - 1]) / 16 | 0)); for (let i = 0; i < n; i++) plant(z, L[r - 1] + 4 + rnd() * (L[r] - L[r - 1] - 8), y, rnd() < 0.3 ? -6 - rnd() * 12 : 6 + rnd() * 34); }
    if (R[r - 1] - R[r] >= 8 && r !== 17) { const n = Math.min(4, 1 + ((R[r - 1] - R[r]) / 16 | 0)); for (let i = 0; i < n; i++) plant(z, R[r] + 4 + rnd() * (R[r - 1] - R[r] - 8), y, rnd() < 0.3 ? -6 - rnd() * 12 : 6 + rnd() * 34); }
    const b0 = Bk(r - 1), b1 = Bk(r); if (b0 !== null && b1 !== null && b0 - b1 >= 10) for (let i = 0; i < 2; i++) plant(z, L[r] + 10 + rnd() * (R[r] - L[r] - 20), y, b1 + 3 + rnd() * (b0 - b1 - 5));
    if (z === 2 && b1 !== null && rnd() < 0.4) sprite(pick(mLichen), L[r] + 30 + rnd() * (R[r] - L[r] - 60), y - 11, b1 - 0.5, rnd() < 0.5); }
  for (let i = 0; i < 34; i++) plant(0, R[17] + 12 + rnd() * (R[16] - R[17] - 20), -203.7, i < 6 ? -14 + rnd() * 10 : 8 + rnd() * rnd() * 520);       // 棚の上
  for (let i = 0; i < 26; i++) plant(0, -40 + rnd() * (R[17] + 20), -203.7, Bk(17) + 8 + rnd() * 460);                                                                  // 縦穴の口の奥
  for (let i = 0; i < 30; i++) plant(2, 60 + rnd() * 560, SEABED + 0.3, i < 5 ? -22 + rnd() * 12 : 10 + rnd() * 180);                                                // 海底
  for (const [x, D] of [[112, -74], [128, -80], [548, -86], [566, -78]]) sprite(mKelpFg, x, SEABED, D, x % 3 === 0, 10);                                                             // いちばん手前を横切る、暗い昆布
  flushSprites();
  // 海底の石
  { const m = std(tRock, { color: 0x7c7890, roughness: 0.9, flatShading: true }); for (let i = 0; i < 12; i++) { const r = 6 + rnd() * 12, g = new THREE.Mesh(new THREE.IcosahedronGeometry(r, 0), m); g.position.set(70 + rnd() * 540, SEABED + r * 0.3, -(-20 + rnd() * 200)); g.scale.y = 0.6; g.rotation.set(rnd() * 6, rnd() * 6, 0); add(g, { cast: true }); } }

  // ---- 海底の観測ビーコン（暖色の点滅。洞の青緑との対比を作る） ----
  { const bx = 340, by = SEABED, mM = std(tMetal, { roughness: 0.5, metalness: 0.4 }), mH = std(tHaz, { roughness: 0.55, metalness: 0.2 });
    box(bx - 14, bx + 14, by + 12, by + 46, 30, 58, mH, { cast: true }); box(bx - 17, bx + 17, by + 46, by + 50, 27, 61, mM, { cast: true });
    for (const [dx, dD] of [[-13, 31], [13, 31], [0, 57]]) box(bx + dx - 2, bx + dx + 2, by, by + 14, dD - 2, dD + 2, mM, { cast: true });
    box(bx - 2, bx + 2, by + 50, by + 80, 42, 46, mM, { cast: true }); box(bx - 9, bx + 9, by + 66, by + 68, 43, 45, mM);
    const tScr = makeTex(20, 14, (x, y) => (x === 0 || y === 0 || x === 19 || y === 13) ? [20, 60, 60] : (y % 2 === 0 && x > 1 && x < 3 + hash2(y, 5) * 15) ? [150, 255, 235] : [14, 40, 44], { mip: false, clamp: true });
    plane(bx - 10, bx + 10, by + 24, by + 38, 29.7, glow(tScr, 1.5), { recv: false, stretch: true });
    const lampM = glow(null, 3); S.beacon = { mat: lampM, light: point(bx, by + 84, 34, 0xffa040, 1.25, 250), halo: { x: bx, y: by + 83, D: 43, r: 54, c: [1, 0.6, 0.2], k: 0.7 } };
    plane(bx - 3, bx + 3, by + 80, by + 86, 41.8, lampM, { recv: false }); S.halos.push(S.beacon.halo); S.halos.push({ x: bx, y: by + 31, D: 29, r: 26, c: [0.2, 0.95, 0.84], k: 0.35 }); }
  // ---- 洞と縦穴の、生き物の灯り（青緑・赤紫・緑・紫） ----
  point(130, SEABED + 26, 60, 0x40e8ff, 1.2, 220); point(530, SEABED + 30, 90, 0xff50d8, 1.1, 220); point(96, -800, 30, 0x60ffb0, 0.9, 190); point(566, -716, 40, 0x9a6cff, 0.9, 200); point(214, -474, 40, 0x40d8c8, 0.6, 150);
  for (const [x, y, D, c] of [[130, SEABED + 8, 58, 0], [146, SEABED + 8, 70, 0], [112, SEABED + 8, 44, 0], [530, SEABED + 8, 88, 1], [548, SEABED + 8, 100, 1], [516, SEABED + 8, 76, 1]]) { const m = new THREE.Mesh(new THREE.PlaneGeometry(10, 22), mBulb[c]); m.position.set(x, y + 9, -D); scene.add(m); }
  S.halos.push({ x: 130, y: SEABED + 26, D: 56, r: 50, c: [0.25, 0.9, 1], k: 0.45 }, { x: 530, y: SEABED + 30, D: 86, r: 50, c: [1, 0.3, 0.85], k: 0.45 }, { x: 96, y: -800, D: 26, r: 44, c: [0.35, 1, 0.7], k: 0.35 }, { x: 566, y: -716, D: 36, r: 46, c: [0.6, 0.42, 1], k: 0.35 }, { x: 214, y: -474, D: 38, r: 36, c: [0.25, 0.85, 0.8], k: 0.3 });
  for (const [x, y, D, c, w] of [[96, -800, 0, 0, 1], [566, -716, 0, 1, 1], [214, -474, 0, 0, 0]]) { const b = w ? Bk(Math.floor(-y / ROW)) : null; for (let i = 0; i < 5; i++) { const m = new THREE.Mesh(new THREE.PlaneGeometry(48, 10), mLichen[c]); m.position.set(x + (x < 300 ? -1 : 1) * (10 + i * 3) + (rnd() - 0.5) * 60, y + (i - 2) * 12 + 2, -((b || 80) - 0.6 - i * 0.01)); scene.add(m); } }
  // くらげ：ゆっくり上下しながら、傘を縮めて泳ぐ。2つだけ本物の光を持つ
  { const JC = [[130, 220, 255], [255, 140, 220], [170, 255, 200]], mj = JC.map(c => glow(jellyTex(c), 1.35, gl));
    for (const [x, y, D, c, lit] of [[250, -640, 60, 0, 1], [420, -760, 110, 1, 1], [150, -700, 130, 2, 0], [500, -880, 40, 0, 0], [330, -930, 150, 1, 0], [230, -400, 44, 0, 0], [560, -600, 150, 2, 0]]) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(22, 30), mj[c]); scene.add(m); const h = { x, y, D: D - 1, r: 30, c: JC[c].map(v => v / 255), k: 0.4 }; S.halos.push(h);
      S.jellies.push({ m, x, y, D, ph: rnd() * 6.28, h, l: lit ? point(x, y, D, new THREE.Color(JC[c][0] / 255, JC[c][1] / 255, JC[c][2] / 255).getHex(), 0.7, 150) : null }); } }

  // ---- 水面（下から見上げる）。ゆらぐ光の網と、真上だけが明るい窓 ----
  { const m = new THREE.Mesh(new THREE.PlaneGeometry(4200, 3200), new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: SU,
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: `varying vec3 vW; uniform sampler2D tNoise; uniform float uTime, uFogD; uniform vec3 uCam, uFogC;
        void main(){ vec2 q = floor(vW.xz / 2.0) * 2.0;
          float n1 = texture2D(tNoise, q / 190.0 + vec2(uTime * 0.02, uTime * 0.011)).r, n2 = texture2D(tNoise, q / 120.0 + vec2(0.3 - uTime * 0.016, 0.7 + uTime * 0.02)).r;
          float ca = pow(clamp(1.0 - abs(n1 - n2) * 5.0, 0.0, 1.0), 2.0);
          vec3 dir = normalize(vW - uCam); float win = smoothstep(0.12, 0.62, dir.y);
          vec3 c = mix(vec3(0.05, 0.3, 0.38), vec3(0.62, 0.95, 0.9), ca * 0.75 + 0.12) * mix(0.4, 1.5, win);
          float d = length(vW - uCam) * uFogD; c = mix(uFogC * 1.1, c, exp(-d * d * 0.55));
          gl_FragColor = vec4(c, 1.0); }` }));
    m.rotation.x = -Math.PI / 2; m.position.set(330, 0, -1300); m.frustumCulled = false; scene.add(m); }
  // ---- 背景：水の色の階調（カメラの深さに合わせて、上が明るく下が暗い）と、外海の岩の影 ----
  { const N = 256, d = new Uint8Array(N * 4); for (let i = 0; i < N; i++) { const w = water(-1100 + i / (N - 1) * 1200); d[i * 4] = Math.min(255, w.fog[0] * 290); d[i * 4 + 1] = Math.min(255, w.fog[1] * 290); d[i * 4 + 2] = Math.min(255, w.fog[2] * 290); d[i * 4 + 3] = 255; }
    const t = new THREE.DataTexture(d, 1, N, THREE.RGBAFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(14000, 9000), new THREE.ShaderMaterial({ depthWrite: false, uniforms: { tRamp: { value: t }, uCam: SU.uCam },
      vertexShader: 'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
      fragmentShader: 'varying vec3 vW; uniform sampler2D tRamp; uniform vec3 uCam; void main(){ float wy = uCam.y + (vW.y - uCam.y) * 0.1; gl_FragColor = vec4(texture2D(tRamp, vec2(0.5, clamp((wy + 1100.0) / 1200.0, 0.0, 1.0))).rgb, 1.0); }' }));
    m.position.z = -2600; m.renderOrder = -10; scene.add(m); S.backdrop = m; }
  const ridge = (D, y0, h, s) => { const t = makeTex(512, 128, (x, y) => { const top = 128 - (26 + fbm(x / 64, s, 8, s) * 70 + (hash2(x >> 3, s) > 0.6 ? 8 : 0) + pnoise(x / 9, s, 57, s + 3) * 14); return y < top ? [0, 0, 0, 0] : [255, 255, 255, 255]; }, { mip: false });
    const g = new THREE.PlaneGeometry(6400, h); g.attributes.uv.array.forEach((v, i, a) => { if (i % 2 === 0) a[i] = v * (6400 / (h * 4)); });
    const mat = new THREE.MeshBasicMaterial({ map: t, fog: true, transparent: true, alphaTest: 0.5 }), m = new THREE.Mesh(g, mat); m.position.set(330, y0 + h / 2, -D); scene.add(m); S.sil.push(mat); };
  ridge(900, -560, 480, 3); ridge(1400, -700, 700, 5);

  // ---- 水面から差す光の筋、太陽のにじみ ----
  for (let i = 0; i < 15; i++) { const x = -160 + i * 66 + rnd() * 40, len = 340 + rnd() * 200; S.shafts.push({ x, y: 2, D: -40 + rnd() * rnd() * 520, bx: x + len * 0.34, w0: 8 + rnd() * 12, w1: 44 + rnd() * 60, h: len, c: [0.7, 1, 0.9], k: 0.16 + rnd() * 0.16, seed: rnd() }); }
  S.sunHalo = { x: 250, y: 6, D: 340, r: 330, c: [0.75, 1, 0.92], k: 0.5 }; S.halos.push(S.sunHalo);

  S.update = function (t) {
    for (const j of S.jellies) { const u = (t * 0.55 + j.ph) % 6.283, pulse = Math.max(0, Math.sin(u)), y = j.y + Math.sin(t * 0.21 + j.ph) * 16 + pulse * 2, x = j.x + Math.sin(t * 0.13 + j.ph * 2) * 12;
      j.m.position.set(Math.round(x), Math.round(y), -j.D); j.m.scale.set(1 - pulse * 0.1, 1 + pulse * 0.08, 1); j.h.mesh && j.h.mesh.position.set(x, y + 4, -j.D + 1); j.h.k = 0.32 + pulse * 0.14; if (j.l) { j.l.l.position.set(x, y, -j.D); j.l.l.intensity = j.l.base * (0.8 + pulse * 0.4); } }
    const bl = (t % 2.6) < 0.22 || ((t % 2.6) > 0.4 && (t % 2.6) < 0.56) ? 1 : 0.1; S.beacon.mat.color.set(0xffa040).multiplyScalar(3 * bl); S.beacon.light.l.intensity = S.beacon.light.base * bl; S.beacon.halo.k = 0.7 * bl;
  };
  S.kit = { makeTex, std, glow, add, hash2 };
  return S;
}
})(typeof globalThis !== 'undefined' ? globalThis : this);
