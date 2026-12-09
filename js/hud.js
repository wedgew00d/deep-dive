// HUD（Canvas 2D。ドットにしない）。上の中央に、深度の数字と流れる目盛り、層の名前、ライトの状態。層が変わると、名前を大きく出す。
// 置き場所は「スマホ横持ちで空いているのは上の中央」という night-street の結果に合わせた。文字は 11px 以上。
(function (G) {
'use strict';
G.Hud = { build };
function build(o) {
  const cv = o.canvas, cx = cv.getContext('2d'), H = { depth: 0, zone: 0, lamp: true, glow: true, call: null, t: 0, zones: o.zones };
  let W = 0, Hh = 0, dpr = 1;
  H.resize = function () { const fw = o.frame.clientWidth, fh = o.frame.clientHeight; dpr = Math.min(2, window.devicePixelRatio || 1); if (!fw || !fh) return; W = fw; Hh = fh; cv.width = Math.round(fw * dpr); cv.height = Math.round(fh * dpr); cv.style.width = fw + 'px'; cv.style.height = fh + 'px'; };
  H.tick = function (dt) { H.t += dt; if (H.call) { H.call.t += dt; if (H.call.t > 4.2) H.call = null; } };
  H.setZone = function (z, quiet) { if (z === H.zone) return; H.zone = z; if (!quiet) H.call = { z, t: 0 }; };
  const C = 'rgba(168,246,255,', A = 'rgba(255,196,110,';
  const sp = (px) => { if ('letterSpacing' in cx) cx.letterSpacing = px + 'px'; };
  H.draw = function () {
    if (!W) return; cx.setTransform(dpr, 0, 0, dpr, 0, 0); cx.clearRect(0, 0, W, Hh);
    const compact = o.compact(), mx = W / 2, top = o.top ? o.top() : (compact ? 8 : 14), bw = compact ? 190 : 230;
    cx.save(); if (H.glow) { cx.shadowColor = 'rgba(82,214,255,0.7)'; cx.shadowBlur = 8; }
    // 枠の角と、流れる目盛り（深度に合わせて横へ動く。5m ごとに長い線）
    cx.strokeStyle = C + '0.75)'; cx.lineWidth = 1; cx.beginPath();
    for (const s of [-1, 1]) { cx.moveTo(mx + s * bw / 2, top + 6); cx.lineTo(mx + s * bw / 2, top); cx.lineTo(mx + s * (bw / 2 - 12), top); }
    cx.stroke();
    const ty = top + (compact ? 48 : 56); cx.save(); cx.beginPath(); cx.rect(mx - bw / 2 + 4, ty - 8, bw - 8, 16); cx.clip(); cx.beginPath();
    const pxPerM = 6, d0 = H.depth; for (let m = Math.floor(d0 - bw / 2 / pxPerM); m <= d0 + bw / 2 / pxPerM; m++) { if (m < 0) continue; const x = Math.round(mx + (m - d0) * pxPerM) + 0.5, big = m % 5 === 0; cx.moveTo(x, ty); cx.lineTo(x, ty - (big ? 6 : 3)); }
    cx.strokeStyle = C + '0.5)'; cx.stroke(); cx.restore();
    cx.fillStyle = A + '0.95)'; cx.beginPath(); cx.moveTo(mx, ty + 1); cx.lineTo(mx - 4, ty + 7); cx.lineTo(mx + 4, ty + 7); cx.fill();
    // 数字
    cx.textBaseline = 'alphabetic'; cx.fillStyle = C + '0.95)'; cx.textAlign = 'right'; sp(1); cx.font = '600 ' + (compact ? 20 : 24) + 'px ui-monospace,Menlo,Consolas,monospace';
    const num = H.depth.toFixed(1), ny = top + (compact ? 35 : 40); cx.fillText(num, mx + 30, ny);
    cx.textAlign = 'left'; cx.font = '600 11px ui-monospace,Menlo,Consolas,monospace'; sp(2); cx.fillText('m', mx + 34, ny);
    cx.fillStyle = C + '0.7)'; cx.fillText('DEPTH', mx - bw / 2 + 8, top + 13);
    if (H.boost) { cx.fillStyle = A + '0.95)'; cx.fillText('BOOST', mx - bw / 2 + 8, ny); cx.fillRect(mx - bw / 2 + 8, ny + 4, 38, 1.5); }      // 右クリックで入れっぱなしにしている間だけ出す
    cx.textAlign = 'right'; cx.fillStyle = H.lamp ? A + '0.95)' : C + '0.4)'; cx.fillText(H.lamp ? 'LAMP ON' : 'LAMP OFF', mx + bw / 2 - 8, top + 13);
    // 層の名前（いつも小さく出す）
    const z = H.zones[H.zone]; cx.textAlign = 'center'; cx.fillStyle = C + '0.8)'; sp(2); cx.font = '600 11px ui-monospace,Menlo,Consolas,monospace';
    cx.fillText('ZONE 0' + (H.zone + 1) + ' // ' + z.en, mx, ty + 22);
    // 層が変わった瞬間の呼び出し：線が左右へ伸びて、名前が出る
    if (H.call) { const q = H.call, k = Math.min(1, q.t / 0.5), out = Math.max(0, (q.t - 3.5) / 0.7), a = (1 - out) * Math.min(1, q.t / 0.25), zz = H.zones[q.z], cy = ty + (compact ? 52 : 64), e = 1 - Math.pow(1 - k, 3), hw = (compact ? 120 : 170) * e;
      cx.globalAlpha = a; cx.strokeStyle = C + '0.9)'; cx.beginPath(); cx.moveTo(mx - hw, cy + 8.5); cx.lineTo(mx + hw, cy + 8.5); cx.stroke();
      cx.fillStyle = A + '0.95)'; cx.fillRect(mx - hw, cy + 6, 3, 5); cx.fillRect(mx + hw - 3, cy + 6, 3, 5);
      if (k > 0.5) { cx.fillStyle = 'rgba(236,252,255,0.97)'; sp(6); cx.font = '600 ' + (compact ? 15 : 18) + 'px "Hiragino Sans","Noto Sans JP","Yu Gothic UI",sans-serif'; cx.fillText(zz.name, mx + 3, cy);
        cx.fillStyle = C + '0.85)'; sp(3); cx.font = '600 11px ui-monospace,Menlo,Consolas,monospace'; cx.fillText(zz.en + '  ' + zz.from, mx + 1, cy + 24); }
      cx.globalAlpha = 1; }
    sp(0); cx.restore();
  };
  return H;
}
})(typeof globalThis !== 'undefined' ? globalThis : this);
