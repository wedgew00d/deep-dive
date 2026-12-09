// 深海ルック試作：ルール側（地形の当たり判定、遊泳、泡、魚の群れ）。画面を触らない。
// 単位は night-street と同じ（1 = 遊ぶ面での 1 画素）。x=横、y=上が正。水面が y=0、下へ行くほど負。
(function (G) {
'use strict';
const ROW = 12, ROWS = 87, SEABED = -ROWS * ROW, TOP = -10, M_PER_UNIT = 0.25;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
function hash(n, s) { let h = Math.imul(n | 0, 374761393) + Math.imul(s | 0, 668265263) | 0; h = Math.imul(h ^ h >>> 13, 1274126177); return ((h ^ h >>> 16) >>> 0) / 4294967296; }
function vn(x, s) { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return hash(i, s) * (1 - u) + hash(i + 1, s) * u; }
function mulberry(a) { return function () { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

// 縦穴の形：深さごとの左右の壁（y, 左, 右）。浅瀬の入り江 → 右に棚 → 細い縦穴 → 広い洞
const KEYS = [[0, 60, 600], [-120, 80, 590], [-203, 90, 566], [-205, 92, 330], [-330, 120, 310], [-420, 168, 300], [-520, 150, 330], [-566, 76, 430], [-700, 40, 600], [-900, 52, 612], [-1010, 72, 600], [-1100, 72, 600]];
function prof(y) { for (let i = 1; i < KEYS.length; i++) if (y >= KEYS[i][0]) { const a = KEYS[i - 1], b = KEYS[i], t = (y - a[0]) / (b[0] - a[0]); return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; } return [72, 600]; }
const L = new Int16Array(ROWS), R = new Int16Array(ROWS);
for (let r = 0; r < ROWS; r++) { const q = prof(-(r + 0.5) * ROW);
  L[r] = Math.round((q[0] + (vn(r * 0.33, 1) - 0.5) * 34 + (hash(r, 5) - 0.5) * 12) / 4) * 4;
  R[r] = Math.round((q[1] + (vn(r * 0.29, 2) - 0.5) * 34 + (hash(r, 6) - 0.5) * 12) / 4) * 4;
  if (R[r] - L[r] < 116) { const m = (L[r] + R[r]) / 2; L[r] = Math.round((m - 58) / 4) * 4; R[r] = L[r] + 116; } }
function solid(x, y) { if (y <= SEABED) return true; if (y >= 0) return false; const r = Math.min(ROWS - 1, Math.floor(-y / ROW)); return x < L[r] || x > R[r]; }
const ZONES = [{ y: 0, name: '有光層', en: 'SUNLIGHT ZONE' }, { y: -215, name: '薄明層', en: 'TWILIGHT ZONE' }, { y: -566, name: '無光層', en: 'MIDNIGHT ZONE' }];
const zoneAt = y => y > ZONES[1].y ? 0 : y > ZONES[2].y ? 1 : 2;

// 魚の群れ（1種を2か所）。箱は [x0, x1, y0, y1, D0, D1]
const SCHOOLS = [{ n: 46, box: [120, 540, -186, -52, -8, 170] }, { n: 34, box: [100, 570, -960, -650, 0, 170] }];

function create() {
  const rnd = mulberry(20261209), s = { p: { x: 300, y: -48, vx: 0, vy: 0, face: 1, lean: 0.3, aim: -0.1, ph: 0, spd: 0, boost: false, lamp: true, t: 0, breath: 50, exh: 0, lampWas: false },
    bubbles: [], fish: [], events: [], rnd, frame: 0 };
  SCHOOLS.forEach((sc, k) => { const b = sc.box; for (let i = 0; i < sc.n; i++) { const a = rnd() * 6.283;
    s.fish.push({ k, x: b[0] + (b[1] - b[0]) * (0.3 + rnd() * 0.4), y: b[2] + (b[3] - b[2]) * (0.3 + rnd() * 0.4), d: b[4] + (b[5] - b[4]) * rnd(), vx: Math.cos(a), vy: Math.sin(a) * 0.3, vd: 0, ph: rnd() * 6.283, sz: 0.85 + rnd() * 0.4, fear: 0 }); } });
  return s;
}
const hitBody = (x, y) => solid(x - 6, y - 7) || solid(x + 6, y - 7) || solid(x - 6, y + 7) || solid(x + 6, y + 7) || solid(x - 6, y) || solid(x + 6, y);
function bubble(s, x, y, big) { if (s.bubbles.length > 110) return; const r = s.rnd; s.bubbles.push({ x: x + (r() - 0.5) * 3, y, vx: (r() - 0.5) * 0.4, vy: 0.25 + r() * 0.2, r: big ? (r() < 0.3 ? 3 : 2) : (r() < 0.25 ? 2 : 1), w: r() * 6.283, life: 520 }); }

function step(s, inp) {
  const p = s.p; p.t++; s.frame++;
  let ax = inp.ax !== undefined ? inp.ax : (inp.right ? 1 : 0) - (inp.left ? 1 : 0), ay = inp.ay !== undefined ? inp.ay : (inp.up ? 1 : 0) - (inp.down ? 1 : 0);
  const m = Math.hypot(ax, ay); if (m > 1) { ax /= m; ay /= m; }
  p.boost = !!inp.boost && m > 0.15;
  const acc = p.boost ? 0.17 : 0.1;                       // 慣性：加速して、水の抵抗で減速する（終速は 約1.6、ブーストで 約2.7）
  p.vx = (p.vx + ax * acc) * 0.94; p.vy = (p.vy + ay * acc) * 0.94;
  if (Math.abs(ax) > 0.2) p.face = ax > 0 ? 1 : -1;
  const nx = p.x + p.vx; if (hitBody(nx, p.y)) p.vx = 0; else p.x = nx;
  let ny = p.y + p.vy; if (ny > TOP) { ny = TOP; p.vy = Math.min(p.vy, 0); } if (hitBody(p.x, ny)) p.vy = 0; else p.y = ny;
  if (inp.lamp && !p.lampWas) { p.lamp = !p.lamp; s.events.push({ t: 'lamp', on: p.lamp }); } p.lampWas = !!inp.lamp;
  p.spd = Math.hypot(p.vx, p.vy);
  // 体の傾き（0 = 立ち泳ぎ、π/2 = 水平、それ以上 = 頭が下）と、ライトの向き（進む向きへ遅れて付いていく）
  let tl = 0.3, ta = -0.14;
  if (p.spd > 0.25) { const el = Math.atan2(p.vy, Math.abs(p.vx)); tl = clamp((Math.PI / 2 - el) * 0.9, 0.06, 2.45); ta = el * 0.8; }
  p.lean += (tl - p.lean) * 0.1; p.aim += (ta - p.aim) * 0.08; p.ph += 0.05 + p.spd * 0.2;
  // 息の泡（一定の間隔でまとめて吐く）と、ブースト中のフィンの泡
  const hx = p.x + p.face * Math.sin(p.lean) * 15, hy = p.y + Math.cos(p.lean) * 15;
  if (--p.breath <= 0) { p.breath = 150 + (s.rnd() * 70 | 0); p.exh = 20; s.events.push({ t: 'exhale' }); }
  if (p.exh > 0) { p.exh--; if (p.exh % 3 === 0) bubble(s, hx + p.face * 3, hy - 1, true); }
  if (p.boost && p.t % 4 === 0) bubble(s, p.x - p.face * Math.sin(p.lean) * 14, p.y - Math.cos(p.lean) * 14, false);
  for (let i = s.bubbles.length - 1; i >= 0; i--) { const b = s.bubbles[i]; b.vy = Math.min(b.vy + 0.02, 0.65 + b.r * 0.22); b.vx *= 0.95; b.x += b.vx + Math.sin(p.t * 0.16 + b.w) * 0.22; b.y += b.vy;
    if (--b.life <= 0 || b.y > -1.5 || solid(b.x, b.y + 1)) s.bubbles.splice(i, 1); }
  // 魚の群れ：近くの仲間に寄る・向きを合わせる・ぶつからない。箱から出たら戻る。ダイバーから逃げる
  const F = s.fish;
  for (const sc of SCHOOLS) sc.cx = sc.cy = sc.cd = sc.ax = sc.ay = sc.c = 0;
  for (const f of F) { const sc = SCHOOLS[f.k]; sc.cx += f.x; sc.cy += f.y; sc.cd += f.d; sc.ax += f.vx; sc.ay += f.vy; sc.c++; }
  for (const sc of SCHOOLS) { sc.cx /= sc.c; sc.cy /= sc.c; sc.cd /= sc.c; sc.ax /= sc.c; sc.ay /= sc.c;
    sc.wx = (sc.box[0] + sc.box[1]) / 2 + Math.sin(p.t * 0.0041 + sc.n) * (sc.box[1] - sc.box[0]) * 0.36; sc.wy = (sc.box[2] + sc.box[3]) / 2 + Math.sin(p.t * 0.0067 + sc.n * 2) * (sc.box[3] - sc.box[2]) * 0.3; }
  for (let i = 0; i < F.length; i++) { const f = F[i], sc = SCHOOLS[f.k], b = sc.box;
    let fx = (sc.cx - f.x) * 0.0016 + (sc.ax - f.vx) * 0.04 + (sc.wx - f.x) * 0.0012, fy = (sc.cy - f.y) * 0.0022 + (sc.ay - f.vy) * 0.04 + (sc.wy - f.y) * 0.0014, fd = (sc.cd - f.d) * 0.001;
    for (let j = (i * 7) % 3; j < F.length; j += 3) { const g = F[j]; if (g === f || g.k !== f.k) continue; const dx = f.x - g.x, dy = f.y - g.y, dd = (f.d - g.d) * 0.5, q = dx * dx + dy * dy + dd * dd; if (q < 110 && q > 0.01) { const k = 0.5 / q; fx += dx * k; fy += dy * k; fd += dd * k; } }
    if (f.x < b[0]) fx += 0.05; if (f.x > b[1]) fx -= 0.05; if (f.y < b[2]) fy += 0.05; if (f.y > b[3]) fy -= 0.05; if (f.d < b[4]) fd += 0.03; if (f.d > b[5]) fd -= 0.03;
    const px = f.x - p.x, py = f.y - p.y, pq = px * px + py * py + f.d * f.d * 0.6;
    if (pq < 3600) { const k = (1 - pq / 3600) * 0.34 / (Math.sqrt(pq) + 1); fx += px * k * 6; fy += py * k * 6; fd += (f.d >= 0 ? 1 : -1) * k * 2; f.fear = 1; } else f.fear *= 0.97;
    f.vx += fx; f.vy += fy; f.vd = (f.vd + fd) * 0.93;
    const sp = Math.hypot(f.vx, f.vy), lo = 0.55, hi = 1.15 + f.fear * 1.5; if (sp > hi) { f.vx *= hi / sp; f.vy *= hi / sp; } else if (sp < lo) { f.vx *= lo / (sp + 0.001); f.vy *= lo / (sp + 0.001); if (sp < 0.01) f.vx = lo; }
    f.vy *= 0.985;
    if (f.d < 26 && solid(f.x + f.vx * 8, f.y)) f.vx = -f.vx * 0.7; if (f.d < 26 && solid(f.x, f.y + f.vy * 8)) f.vy = -f.vy * 0.7;
    f.x += f.vx; f.y += f.vy; f.d += f.vd; if (f.y > -8) { f.y = -8; f.vy = -Math.abs(f.vy); }
    f.ph += 0.2 + sp * 0.35; }
}
G.DiveSim = { create, step, solid, L, R, ROW, ROWS, SEABED, TOP, ZONES, zoneAt, SCHOOLS, M_PER_UNIT, hash, vn, mulberry };
})(typeof globalThis !== 'undefined' ? globalThis : this);
