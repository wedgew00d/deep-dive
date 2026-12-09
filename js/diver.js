// ダイバーのドット絵。night-street の主人公（js/hero.js）と同じやり方：骨組みを決めて、判を並べて線を引き、小さな板（色の番号）に描く。
// 違いは骨組み：立つ・走るの代わりに、体の傾き（lean）1つで、立ち泳ぎ・水平・潜行までを連続に作る。足場は無いので、板の中心が腰。
(function (G) {
'use strict';
const clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t;
const P = { CK0: 1, CK1: 2, CK2: 3, SC1: 4, SC2: 5, INK: 6, NV0: 7, NV1: 8, NV2: 9, SK0: 10, SK1: 11, HR0: 12, HR1: 13, HR2: 14, DUST: 15, TK0: 16, TK1: 17, FIN0: 18, FIN1: 19,
  BLW: 20, BL1: 21, BL2: 22, BL3: 23 };          // 20 以上は光る色
const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const COL = []; const setc = (k, h) => COL[P[k]] = hex(h);
setc('CK0', '#8f8794'); setc('CK1', '#d6cdb8'); setc('CK2', '#f6f0de'); setc('SC1', '#c6402c'); setc('SC2', '#f27c48'); setc('INK', '#1a1628');
setc('NV0', '#1c2440'); setc('NV1', '#2c3c68'); setc('NV2', '#4a6498'); setc('SK0', '#c08a74'); setc('SK1', '#f0c4a4');
setc('HR0', '#7c88a8'); setc('HR1', '#c4cce0'); setc('HR2', '#f4f6ff'); setc('DUST', '#8a8f9c'); setc('TK0', '#6a7480'); setc('TK1', '#b4bcc8'); setc('FIN0', '#b84a20'); setc('FIN1', '#f6944a');
setc('BLW', '#ffffff'); setc('BL1', '#a8f6ff'); setc('BL2', '#52d6ff'); setc('BL3', '#2a86d0');
const SW = 128, SH = 128, OX = 64, OY = 64, N = SW * SH;
const fb = new Uint8Array(N);
function put(x, y, c) { if (x >= 0 && y >= 0 && x < SW && y < SH) fb[y * SW + x] = c; }
function lineFB(x0, y0, x1, y1, c) { x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1);
  const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy, n = 0;
  for (; n < 200; n++) { put(x0, y0, c); if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } }
function ik(ax, ay, bx, by, l1, l2, bend) { let dx = bx - ax, dy = by - ay, d = Math.hypot(dx, dy) || 0.001; const max = l1 + l2 - 0.02;
  if (d > max) { bx = ax + dx / d * max; by = ay + dy / d * max; dx = bx - ax; dy = by - ay; d = max; }
  const a = Math.atan2(dy, dx), k = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
  return [ax + Math.cos(a - bend * k) * l1, ay + Math.sin(a - bend * k) * l1, bx, by]; }
// 髪（紐の物理）。水の中なので、重さはほぼ無く、少し浮く。速さの減りを大きくして、ゆっくり流れるようにする
function mkChain(n, seg) { return { n, seg, init: false, p: Array.from({ length: n }, () => ({ x: 0, y: 0, px: 0, py: 0 })) }; }
function simChain(ch, ax, ay, g, cur) { const p = ch.p;
  if (!ch.init) { ch.init = true; for (let i = 0; i < ch.n; i++) { p[i].x = p[i].px = ax - i * ch.seg * 0.5; p[i].y = p[i].py = ay - i * ch.seg * 0.6; } }
  p[0].x = ax; p[0].y = ay;
  for (let i = 1; i < ch.n; i++) { const q = p[i], vx = (q.x - q.px) * 0.8, vy = (q.y - q.py) * 0.8; q.px = q.x; q.py = q.y; q.x += vx + cur; q.y += vy + g; }
  for (let k = 0; k < 3; k++) for (let i = 1; i < ch.n; i++) { const a = p[i - 1], b = p[i]; let dx = b.x - a.x, dy = b.y - a.y; const d = Math.hypot(dx, dy) || 0.001, e = (d - ch.seg) / d; b.x -= dx * e; b.y -= dy * e; } }
const S3 = [[-1, -1], [0, -1], [1, -1], [-1, 0], [0, 0], [1, 0], [-1, 1], [0, 1], [1, 1]], S2 = [[0, 0], [1, 0], [0, 1], [1, 1]], S1 = [[0, 0]];
function mkActor() { return { pony: mkChain(8, 2.3), pose: null, bobT: 0, rot: false }; }

// 骨組み。座標は腰が原点、x が進む向き、y が下（画面と同じ）。d = 腰から肩への向き、b = 腹の側の向き
function skeleton(h) {
  const a = h.lean, dx = Math.sin(a), dy = -Math.cos(a), bx = Math.cos(a), by = Math.sin(a), s = h.s, idle = 1 - s;
  const sh = [dx * 10, dy * 10], ha = a * 0.4 + 0.1 + Math.max(0, a - 1.5) * 0.75;                      // 頭は体ほど倒さない（前を見る）
  const hd = [sh[0] + Math.sin(ha) * 5.2 + 0.6, sh[1] - Math.cos(ha) * 5.2];
  const k = Math.sin(h.ph) * (0.9 + 3.4 * s), kv = Math.cos(h.ph) * (0.9 + 3.4 * s), reach = 12.6 - idle * 1.8, sp = idle * 2.4;
  const f1 = [-dx * reach + bx * (k + sp), -dy * reach + by * (k + sp)], f2 = [-dx * reach + bx * (-k - sp * 0.2), -dy * reach + by * (-k - sp * 0.2)];
  const legF = ik(bx * 0.9, by * 0.9, f1[0], f1[1], 6.9, 6.9, 1), legB = ik(-bx * 0.9, -by * 0.9, f2[0], f2[1], 6.9, 6.9, 1);
  // フィン：すねの向きの先へ伸ばし、蹴りに遅れてしなる
  const fin = (leg, v) => { let ux = leg[2] - leg[0], uy = leg[3] - leg[1]; const l = Math.hypot(ux, uy) || 1; ux /= l; uy /= l; return [leg[2] + ux * 6.5 - bx * v * 0.75, leg[3] + uy * 6.5 - by * v * 0.75]; };
  const as = -h.aim, hand = [sh[0] + Math.cos(as) * 8.7, sh[1] + Math.sin(as) * 8.7];           // 手前の腕：ライトを向ける
  const armF = ik(sh[0], sh[1], hand[0], hand[1], 4.8, 4.8, -1);
  const tb = [sh[0] + lerp(-1.5 + Math.sin(h.t * 0.06) * 1.2, -dx * 8 + bx * 2.6, s), sh[1] + lerp(8.2, -dy * 8 + by * 2.6, s)];     // 奥の腕：泳ぐ間は体に沿わせ、止まると下へ下ろして水をかく
  const armB = ik(sh[0], sh[1], tb[0], tb[1], 4.8, 4.6, 1);
  return { sh, hd, legF, legB, finF: fin(legF, kv), finB: fin(legB, -kv), armF, armB, d: [dx, dy], b: [bx, by], as };
}
function drawDiver(A, h, cx, cy) {
  const sk = skeleton(h), f = h.face, X0 = Math.round(h.x) - cx, Y0 = Math.round(h.y) - cy + h.bob, r = Math.round;
  const pen = (lx, ly, c) => put(X0 + f * lx, Y0 + ly, c);
  const seg = (x0, y0, x1, y1, st, c, c2, cut) => { x0 = r(x0); y0 = r(y0); x1 = r(x1); y1 = r(y1);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0), sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1; let e = dx + dy, n = 0; const tot = Math.max(dx, -dy) || 1;
    for (; n < 60; n++) { const col = (c2 && n / tot >= cut) ? c2 : c; for (const o of st) pen(x0 + o[0], y0 + o[1], col);
      if (x0 === x1 && y0 === y1) break; const e2 = 2 * e; if (e2 >= dy) { e += dy; x0 += sx; } if (e2 <= dx) { e += dx; y0 += sy; } } };
  // 幅のある帯（体の向きがどの角度でも、同じ太さになるように、腹の向きへずらして塗る）
  const band = (ax, ay, bx, by, o0, o1, cf) => { const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) || 1;
    for (let i = 0; i <= n; i++) { const u = i / n, x = lerp(ax, bx, u), y = lerp(ay, by, u); for (let o = o0; o <= o1; o += 0.5) pen(r(x + sk.b[0] * o), r(y + sk.b[1] * o), cf(u, o)); } };
  const sx = sk.sh[0], sy = sk.sh[1], kx = r(sx) + r(sk.hd[0] - sx), ky = r(sy) + r(sk.hd[1] - sy) + 1, D = sk.d;
  // 奥の腕、奥の脚とフィン
  seg(sx, sy, sk.armB[0], sk.armB[1], S2, P.NV0); seg(sk.armB[0], sk.armB[1], sk.armB[2], sk.armB[3], S2, P.NV0); pen(r(sk.armB[2]), r(sk.armB[3]), P.SK0);
  seg(-sk.b[0], -sk.b[1], sk.legB[0], sk.legB[1], S3, P.NV0); seg(sk.legB[0], sk.legB[1], sk.legB[2], sk.legB[3], S2, P.NV0);
  seg(sk.legB[2], sk.legB[3], sk.finB[0], sk.finB[1], S2, P.FIN0);
  // 背中のタンク（腹の反対側）
  band(sx - D[0] * 0.5, sy - D[1] * 0.5, D[0] * 2.2, D[1] * 2.2, -5.5, -3, (u, o) => u < 0.16 ? P.SC1 : o <= -5 ? P.TK0 : P.TK1);
  pen(r(sx - D[0] * 0.5 - sk.b[0] * 5.5), r(sy - D[1] * 0.5 - sk.b[1] * 5.5), P.BL1);      // タンクの上の小さな灯（暗い所での目印）
  // 髪（世界の座標で持つので pen を通さない）
  { const pp = A.pony.p; for (let i = 1; i < A.pony.n; i++) { lineFB(pp[i - 1].x - cx, pp[i - 1].y - cy + h.bob, pp[i].x - cx, pp[i].y - cy + h.bob, i > 5 ? P.HR2 : P.HR1);
      if (i < 6) lineFB(pp[i - 1].x - cx, pp[i - 1].y - cy + 1 + h.bob, pp[i].x - cx, pp[i].y - cy + 1 + h.bob, P.HR0); } }
  // 首、胴（ウェットスーツ。腹の側が明るく、背の側が暗い。胸から上に明るい切り替え）
  seg(sx, sy, kx, ky, S2, P.SK0);
  band(0, 0, sx, sy, -2, 2, (u, o) => u > 0.62 ? (o >= 1.5 ? P.CK2 : o <= -1.5 ? P.CK0 : P.CK1) : (o >= 1.5 ? P.NV2 : o <= -1.5 ? P.NV0 : P.NV1));
  band(D[0] * 6.1, D[1] * 6.1, D[0] * 6.3, D[1] * 6.3, -2, 2, () => P.INK);
  band(D[0] * 6.6, D[1] * 6.6, D[0] * 8.4, D[1] * 8.4, 2.5, 3, () => P.CK2);            // 胸
  band(-D[0] * 1.2, -D[1] * 1.2, D[0] * 0.8, D[1] * 0.8, -2, 2, (u, o) => o <= -1.5 ? P.NV0 : P.NV1);
  // 手前の脚（腿に水色のライン）とフィン
  seg(sk.b[0], sk.b[1], sk.legF[0], sk.legF[1], S3, P.NV1); seg(sk.b[0], sk.b[1], sk.legF[0], sk.legF[1], S1, P.BL2);
  seg(sk.legF[0], sk.legF[1], sk.legF[2], sk.legF[3], S2, P.NV1, P.NV2, 0.5);
  seg(sk.legF[2], sk.legF[3], sk.finF[0], sk.finF[1], S2, P.FIN1); seg(lerp(sk.legF[2], sk.finF[0], 0.55), lerp(sk.legF[3], sk.finF[1], 0.55), sk.finF[0], sk.finF[1], S3, P.FIN1); pen(r(sk.finF[0]), r(sk.finF[1]), P.FIN0);
  // 急な潜行では、頭を 90 度回して描く（頭頂が進む向き、顔が下）。ドットの絵は 90 度なら崩れない
  const hp = (dx, dy, c) => h.rot ? pen(kx - dy, ky + dx, c) : pen(kx + dx, ky + dy, c);
  // 頭：銀の髪、顔は前側だけ肌。目はマスクのガラス（光る色）
  for (let dy = -3; dy <= 3; dy++) for (let dx = -3; dx <= 3; dx++) { if (dx * dx + dy * dy > 11) continue;
    let c = P.HR1; if (dy <= -2 && dx <= 1 || dy === -3) c = P.HR2; if (dx <= -2 && dy >= 1) c = P.HR0;
    if (dx >= 0 && dy >= 0) c = dy === 3 ? P.SK0 : P.SK1; if (dx === 3 && dy === -1) c = P.SK1;
    hp(dx, dy, c); }
  hp(2, -1, P.HR1); hp(1, -1, P.HR1); hp(3, -1, P.HR1); hp(-1, 2, P.HR1);
  for (let i = -3; i <= 0; i++) hp(i, 0, P.NV0);                                     // マスクのバンド
  hp(1, 0, P.INK); hp(2, 0, P.BL1); hp(3, 0, P.BL2); hp(2, 1, P.BL2); hp(1, 1, P.INK);
  hp(3, 2, P.DUST); hp(4, 2, P.TK0); hp(2, 3, P.INK); hp(1, 4, P.INK);        // レギュレーターとホース
  hp(-3, -2, P.SC1); hp(-4, -2, P.SC1);                                   // 髪留め
  // 手前の腕（上腕に赤い腕章）と、ライト
  seg(sx, sy, sk.armF[0], sk.armF[1], S2, P.CK1, P.SC1, 0.55); seg(sk.armF[0], sk.armF[1], sk.armF[2], sk.armF[3], S2, P.NV1);
  const ax = sk.armF[2], ay = sk.armF[3], ca = Math.cos(sk.as), sa = Math.sin(sk.as);
  for (const o of S2) pen(r(ax) + o[0], r(ay) + o[1], P.SK1);
  seg(ax + ca * 1.5, ay + sa * 1.5, ax + ca * 4, ay + sa * 4, S2, P.TK0); for (const o of S2) pen(r(ax + ca * 5) + o[0], r(ay + sa * 5) + o[1], h.lamp ? P.BLW : P.DUST);
  return { sk, lampAt: [X0 + f * (ax + ca * 6), Y0 + ay + sa * 6], headAt: [X0 + f * kx, Y0 + ky] };
}
// 毎コマの更新（髪の紐）。p はルール側のダイバー（y は上が正なので、ここで画面の向きに返す）
function step(A, p) {
  const s = clamp(p.spd / 1.6, 0, 1); A.bobT += 0.045;
  if (p.lean > 2.0) A.rot = true; else if (p.lean < 1.72) A.rot = false;      // 切り替えの境目に幅を持たせる（行き来でちらつかない）
  const pose = { rot: A.rot, x: p.x, y: -p.y, face: p.face, lean: p.lean, ph: p.ph, s, aim: p.aim, t: p.t, lamp: p.lamp, bob: Math.round(Math.sin(A.bobT) * 1.4 * (1 - s)) };
  A.pose = pose; const sk = skeleton(pose), hx = Math.round(sk.sh[0]) + Math.round(sk.hd[0] - sk.sh[0]), hy = Math.round(sk.sh[1]) + Math.round(sk.hd[1] - sk.sh[1]) + 1;
  simChain(A.pony, pose.x + p.face * (hx + (A.rot ? 1.5 : -3.5)), pose.y + hy + (A.rot ? -3.5 : -1.5), 0.012 + Math.sin(p.t * 0.031) * 0.02, Math.sin(p.t * 0.05) * 0.03 - p.face * 0.05);
}
// 板の中身：色（RGBA。A は 体=255、光る色=100）と、面の向き（R,G=向き、B=光る色、A=縁の強さ）。night-street と同じ形式
const texA = new Uint8Array(N * 4), texB = new Uint8Array(N * 4);
const out = { a: texA, b: texB, x: 0, y: 0, lamp: null, head: null, SW, SH, OX, OY };
function render(A, p) {
  const cx = Math.round(p.x) - OX, cy = Math.round(-p.y) - OY;
  fb.fill(0); const q = drawDiver(A, A.pose, cx, cy);
  texA.fill(0); texB.fill(0);
  const solid = i => { const c = fb[i]; return c > 0 && c < 20; };
  for (let y = 0; y < SH; y++) for (let x = 0; x < SW; x++) { const i = y * SW + x, c = fb[i]; if (!c) continue;
    const o = i * 4, rgb = COL[c], em = c >= 20;
    texA[o] = rgb[0]; texA[o + 1] = rgb[1]; texA[o + 2] = rgb[2]; texA[o + 3] = em ? 100 : 255;
    if (em) { texB[o] = texB[o + 1] = 128; texB[o + 2] = 255; continue; }
    let sx = 0, sy = 0;
    for (let dy = -2; dy <= 2; dy++) { const yy = y + dy; if (yy < 0 || yy >= SH) continue; for (let dx = -2; dx <= 2; dx++) { const xx = x + dx; if (xx < 0 || xx >= SW) continue; if (solid(yy * SW + xx)) { sx += dx; sy += dy; } } }
    const m = Math.hypot(sx, sy), e = m < 0.01 ? 0 : clamp(m / 11, 0, 1), nx = m < 0.01 ? 0 : -sx / m * e, ny = m < 0.01 ? 0 : sy / m * e;
    texB[o] = Math.round(nx * 127 + 128); texB[o + 1] = Math.round(ny * 127 + 128); texB[o + 2] = 0; texB[o + 3] = Math.round(e * 255); }
  out.x = Math.round(p.x); out.y = -Math.round(-p.y);
  out.lamp = { x: cx + q.lampAt[0], y: -(cy + q.lampAt[1]), dx: p.face * Math.cos(p.aim), dy: Math.sin(p.aim) };
  out.head = { x: cx + q.headAt[0], y: -(cy + q.headAt[1]) };
  return out;
}
G.Diver = { P, COL, mkActor, step, render, skeleton, SW, SH, OX, OY };
})(typeof globalThis !== 'undefined' ? globalThis : this);
