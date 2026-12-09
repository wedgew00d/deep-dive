// 音（最小限）。水の中のこもった低い音のループと、息の泡、ライトのスイッチ。最初の操作で鳴りはじめる。M で入切。
(function (G) {
'use strict';
let c = null, master = null, on = true;
function start() { if (c) { if (c.state === 'suspended') c.resume(); return; }
  try { c = new (window.AudioContext || window.webkitAudioContext)(); master = c.createGain(); master.gain.value = on ? 1 : 0; master.connect(c.destination);
    const n = c.sampleRate * 3, buf = c.createBuffer(2, n, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); let b = 0; for (let i = 0; i < n; i++) { b = (b + (Math.random() * 2 - 1) * 0.02) * 0.995; d[i] = b * 6; } for (let i = 0; i < 2000; i++) { const k = i / 2000; d[i] *= k; d[n - 1 - i] *= k; } }
    const s = c.createBufferSource(); s.buffer = buf; s.loop = true; const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 320; const g = c.createGain(); g.gain.value = 0; g.gain.linearRampToValueAtTime(0.5, c.currentTime + 2);
    s.connect(lp); lp.connect(g); g.connect(master); s.start(); } catch (_) { c = null; } }
function blip(f0, f1, dur, vol, delay) { if (!c) return; const t = c.currentTime + (delay || 0), o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + dur); o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.02); }
function event(e) { if (!c) return;
  if (e.t === 'exhale') for (let i = 0; i < 7; i++) blip(260 + Math.random() * 240, 620 + Math.random() * 500, 0.07 + Math.random() * 0.05, 0.035, i * 0.05 + Math.random() * 0.03);
  else if (e.t === 'lamp') { blip(e.on ? 900 : 600, e.on ? 1400 : 380, 0.05, 0.05); blip(180, 120, 0.04, 0.06); }
  else if (e.t === 'boost') blip(e.on ? 300 : 460, e.on ? 620 : 240, 0.09, 0.05);
  else if (e.t === 'zone') { blip(520, 520, 0.18, 0.04); blip(780, 780, 0.3, 0.035, 0.12); } }
G.DiveAudio = { start, event, toggle() { on = !on; if (master) master.gain.value = on ? 1 : 0; return on; }, get ready() { return !!c; } };
})(typeof globalThis !== 'undefined' ? globalThis : this);
