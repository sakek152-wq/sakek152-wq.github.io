/* ドタバタ料理店：描画（上から見たキッチン）
   マスの大きさは画面に合わせて決める。食材などは絵文字で描く（端末の絵文字がそのまま使える） */

import { tileAt, CHEF_R } from './sim.js';

export const COLORS = ['#ff6b3d', '#38a8ff'];
const EMO = { lettuce: '🥬', tomato: '🍅', meat: '🥩', bun: '🍞', ext: '🧯', soup: '🍲' };
const CRATE = { L: 'lettuce', T: 'tomato', M: 'meat', B: 'bun' };

export function createRenderer(canvas) {
  const g = canvas.getContext('2d');
  let ts = 40, ox = 0, oy = 0, dpr = 1, W = 0, H = 0;
  const floats = [];   // 浮かぶ文字（+1 など）

  function fit(world, cw, ch) {
    dpr = Math.min(2.5, devicePixelRatio || 1);
    W = cw; H = ch;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
    const L = world.L;
    ts = Math.floor(Math.min(cw / L.w, ch / L.h));
    ox = Math.floor((cw - ts * L.w) / 2); oy = Math.floor((ch - ts * L.h) / 2);
  }

  const emoji = (e, x, y, size) => { g.fillStyle = '#000'; g.font = `${Math.round(size)}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(e, x, y); };
  const rr = (x, y, w, h, r) => { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); };

  /* 食材・皿・道具を (cx, cy) に大きさ s で描く */
  function item(it, cx, cy, s, now) {
    if (!it) return;
    if (it.k === 'plate') {
      g.fillStyle = '#fff'; g.beginPath(); g.ellipse(cx, cy, s * 0.42, s * 0.36, 0, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#d9d2c3'; g.lineWidth = s * 0.05; g.beginPath(); g.ellipse(cx, cy, s * 0.3, s * 0.25, 0, 0, Math.PI * 2); g.stroke();
      const n = it.c.length;
      it.c.forEach((x, k) => { const a = n === 1 ? 0 : (k / n) * Math.PI * 2 - Math.PI / 2, r = n === 1 ? 0 : s * 0.16; food(x, cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.9, s * (n === 1 ? 0.5 : 0.36)); });
      return;
    }
    if (it.k === 'pan' || it.k === 'pot') {
      const pot = it.k === 'pot';
      g.fillStyle = pot ? '#8d96a3' : '#2b2b30';
      if (!pot) { g.save(); g.translate(cx, cy); g.fillRect(s * 0.3, -s * 0.06, s * 0.32, s * 0.12); g.restore(); }
      g.beginPath(); g.arc(cx, cy, s * 0.36, 0, Math.PI * 2); g.fill();
      g.fillStyle = pot ? '#5d6570' : '#3e3e46'; g.beginPath(); g.arc(cx, cy, s * 0.29, 0, Math.PI * 2); g.fill();
      if (pot && it.c.length && it.c[0].k === 'soup') { g.fillStyle = '#e04a2a'; g.beginPath(); g.arc(cx, cy, s * 0.26, 0, Math.PI * 2); g.fill(); emoji('🍲', cx, cy, s * 0.36); }
      else it.c.forEach((x, k) => food(x, cx + (it.c.length > 1 ? (k - (it.c.length - 1) / 2) * s * 0.16 : 0), cy, s * 0.36));
      return;
    }
    if (it.k === 'ext') { emoji('🧯', cx, cy, s * 0.62); return; }
    food(it, cx, cy, s * 0.62);
  }
  function food(x, cx, cy, s) {
    if (x.k === 'soup') { emoji('🍲', cx, cy, s); return; }
    if (x.st === 'burnt') { g.fillStyle = '#1d1712'; g.beginPath(); g.arc(cx, cy, s * 0.4, 0, Math.PI * 2); g.fill(); emoji('💨', cx + s * 0.25, cy - s * 0.3, s * 0.5); return; }
    if (x.k === 'meat' && x.st === 'cooked') { g.fillStyle = '#7a4320'; g.beginPath(); g.ellipse(cx, cy, s * 0.42, s * 0.32, 0, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#4e2810'; g.lineWidth = s * 0.06; g.beginPath(); g.moveTo(cx - s * 0.25, cy); g.lineTo(cx + s * 0.25, cy); g.stroke(); return; }
    const e = EMO[x.k] || '❔';
    if (x.st === 'cut') {   // 切ったもの：小さく3つ
      emoji(e, cx - s * 0.22, cy + s * 0.1, s * 0.5); emoji(e, cx + s * 0.22, cy + s * 0.1, s * 0.5); emoji(e, cx, cy - s * 0.18, s * 0.5);
      return;
    }
    emoji(e, cx, cy, s);
  }
  function bar(cx, y, w, p, col) {
    g.fillStyle = '#000a'; rr(cx - w / 2 - 2, y - 2, w + 4, 9, 4); g.fill();
    g.fillStyle = col; rr(cx - w / 2, y, Math.max(0, Math.min(1, p)) * w, 5, 3); g.fill();
  }

  function draw(world, chefs, me, now, aim) {
    const L = world.L, t = ts;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    // 床
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y), px = ox + x * t, py = oy + y * t;
      if (tt === '~') { g.fillStyle = (x + y) % 2 ? '#bfe6f7' : '#d3f0fb'; g.fillRect(px, py, t, t); g.strokeStyle = '#fff9'; g.lineWidth = 2; g.beginPath(); g.moveTo(px + t * 0.2, py + t * 0.7); g.lineTo(px + t * 0.5, py + t * 0.4); g.stroke(); }
      else { g.fillStyle = (x + y) % 2 ? '#efe3cf' : '#f6ecdc'; g.fillRect(px, py, t, t); }
    }
    // 台
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y); if (tt === '.' || tt === '~') continue;
      const px = ox + x * t, py = oy + y * t, cx = px + t / 2, cy = py + t / 2;
      if (tt === 'x') { g.fillStyle = '#3a2f3d'; g.fillRect(px, py, t, t); continue; }
      const c = world.cells[y * L.w + x];
      // 台の土台（手前が少し暗い）
      g.fillStyle = tt === 'm' ? '#b7884f' : '#a06a3d'; g.fillRect(px, py, t, t);
      g.fillStyle = tt === 'm' ? '#e6b565' : '#d39a5f'; g.fillRect(px + 1, py + 1, t - 2, t - 6);
      if (tt === 'm') { g.fillStyle = '#2b2b2b'; for (let k = 0; k < 4; k++) { g.save(); g.beginPath(); g.rect(px, py + t - 6, t, 5); g.clip(); g.fillStyle = k % 2 ? '#f3c21b' : '#2b2b2b'; g.fillRect(px + k * t / 4, py + t - 6, t / 4, 5); g.restore(); } }
      if (CRATE[tt]) { g.fillStyle = '#8a5a2f'; rr(px + t * 0.1, py + t * 0.1, t * 0.8, t * 0.72, 5); g.fill(); g.strokeStyle = '#6a4220'; g.lineWidth = 2; g.stroke(); emoji(EMO[CRATE[tt]], cx, cy - t * 0.04, t * 0.52); }
      if (tt === 'C') { g.fillStyle = '#f3e7cf'; rr(px + t * 0.12, py + t * 0.14, t * 0.76, t * 0.62, 6); g.fill(); g.strokeStyle = '#c9b48d'; g.lineWidth = 2; g.stroke(); if (!c || !c.item) emoji('🔪', cx + t * 0.18, cy - t * 0.12, t * 0.3); }
      if (tt === 'S' || tt === 'P') {
        const hot = c && c.item && c.item.c && c.item.c.length && !(c.item.k === 'pot' && c.item.c.length < 3 && c.item.c[0].k !== 'soup');
        g.fillStyle = '#34343b'; rr(px + 2, py + 2, t - 4, t - 8, 5); g.fill();
        g.strokeStyle = hot ? `rgba(255,${120 + 60 * Math.sin(now / 120)},40,.95)` : '#55555e'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy - 2, t * 0.34, 0, Math.PI * 2); g.stroke();
      }
      if (tt === 'D') { for (let k = 0; k < 3; k++) { g.fillStyle = '#fff'; g.strokeStyle = '#d9d2c3'; g.lineWidth = 1.5; g.beginPath(); g.ellipse(cx, cy + 4 - k * 4, t * 0.34, t * 0.26, 0, 0, Math.PI * 2); g.fill(); g.stroke(); } }
      if (tt === 'W') { g.fillStyle = '#3ddc84'; rr(px + 3, py + 3, t - 6, t - 10, 6); g.fill(); emoji('🛎️', cx, cy - 3, t * 0.42); }
      if (tt === 'X') { g.fillStyle = '#555c66'; rr(px + t * 0.18, py + t * 0.14, t * 0.64, t * 0.64, 8); g.fill(); emoji('🗑️', cx, cy - 2, t * 0.42); }
      if (!c) continue;
      item(c.item, cx, cy - 3, t, now);
      // 進み具合（切る・焼く・煮る）と、焦げそうな合図
      if (tt === 'C' && c.prog > 0) bar(cx, py + 2, t * 0.7, c.prog, '#3ddc84');
      const it = c.item;
      if (it && (it.k === 'pan' || it.k === 'pot') && (tt === 'S' || tt === 'P') && it.c.length) {
        const done = it.k === 'pan' ? it.c[0].st === 'cooked' : it.c[0].k === 'soup';
        const burnt = it.c[0].st === 'burnt';
        if (!done && !burnt && it.p > 0) bar(cx, py + 2, t * 0.7, it.p, '#3ddc84');
        if (done && it.b > 0.35 && Math.floor(now / 200) % 2) { g.fillStyle = '#e5484d'; g.beginPath(); g.arc(px + t - 8, py + 8, 8, 0, Math.PI * 2); g.fill(); g.fillStyle = '#fff'; g.font = 'bold 12px sans-serif'; g.textAlign = 'center'; g.fillText('!', px + t - 8, py + 9); }
        if (done && it.b <= 0.35) emoji('✅', px + t - 9, py + 9, 14);
        if (burnt) emoji('💨', cx + Math.sin(now / 300) * 4, py + 4, t * 0.36);
      }
      if (c.fire > 0) {
        g.fillStyle = `rgba(255,${90 + 50 * Math.sin(now / 90 + x)},0,.35)`; g.fillRect(px - 4, py - 4, t + 8, t + 8);
        emoji('🔥', cx + Math.sin(now / 110 + y) * 2, cy - 4, t * (0.75 + 0.1 * Math.sin(now / 80 + x)) * (0.6 + 0.4 * c.fire));
      }
    }
    // 目の前のマス（自分）
    if (aim) { g.strokeStyle = '#fff'; g.lineWidth = 3; g.setLineDash([6, 4]); rr(ox + aim.x * t + 2, oy + aim.y * t + 2, t - 4, t - 4, 6); g.stroke(); g.setLineDash([]); }
    // コック
    chefs.forEach((ch, k) => {
      if (!ch) return;
      const cx = ox + ch.x * t, cy = oy + ch.y * t, r = CHEF_R * t;
      g.fillStyle = '#0003'; g.beginPath(); g.ellipse(cx, cy + r * 0.8, r, r * 0.45, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = COLORS[k]; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill();
      g.strokeStyle = k === me ? '#fff' : '#0006'; g.lineWidth = k === me ? 3 : 2; g.stroke();
      // 目（向いている方）
      const ex = ch.dx * r * 0.45, ey = ch.dy * r * 0.45;
      g.fillStyle = '#fff'; [-1, 1].forEach(sd => { g.beginPath(); g.arc(cx + ex - ch.dy * sd * r * 0.32, cy + ey + ch.dx * sd * r * 0.32, r * 0.18, 0, Math.PI * 2); g.fill(); });
      g.fillStyle = '#222'; [-1, 1].forEach(sd => { g.beginPath(); g.arc(cx + ex * 1.25 - ch.dy * sd * r * 0.32, cy + ey * 1.25 + ch.dx * sd * r * 0.32, r * 0.09, 0, Math.PI * 2); g.fill(); });
      // コック帽
      g.fillStyle = '#fff'; g.beginPath(); g.arc(cx - r * 0.3, cy - r * 0.95, r * 0.32, 0, Math.PI * 2); g.arc(cx + r * 0.3, cy - r * 0.95, r * 0.32, 0, Math.PI * 2); g.arc(cx, cy - r * 1.1, r * 0.36, 0, Math.PI * 2); g.fill();
      // 持っている物
      if (ch.held) item(ch.held, cx + ch.dx * r * 1.1, cy + ch.dy * r * 1.1, t * 0.8, now);
      // 消火器を使っているとき
      if (ch.held && ch.held.k === 'ext' && ch.work) for (let q = 0; q < 6; q++) { const d = (now / 6 + q * 13) % 60 / 60; g.fillStyle = `rgba(255,255,255,${0.8 - d * 0.7})`; g.beginPath(); g.arc(cx + ch.dx * t * (0.6 + d * 1.6) + Math.sin(q * 7 + now / 50) * 6 * d, cy + ch.dy * t * (0.6 + d * 1.6) + Math.cos(q * 5 + now / 60) * 6 * d, 4 + d * 8, 0, Math.PI * 2); g.fill(); }
      if (ch.name) { g.font = '800 11px "M PLUS Rounded 1c",sans-serif'; g.textAlign = 'center'; g.fillStyle = '#000a'; g.fillText(ch.name, cx + 1, cy + r + 13); g.fillStyle = '#fff'; g.fillText(ch.name, cx, cy + r + 12); }
    });
    // 浮かぶ文字
    for (let k = floats.length - 1; k >= 0; k--) {
      const f = floats[k], a = (now - f.t0) / 1100; if (a >= 1) { floats.splice(k, 1); continue; }
      g.globalAlpha = 1 - a; g.font = `400 ${Math.round(t * 0.6)}px "Dela Gothic One",sans-serif`; g.textAlign = 'center';
      g.lineWidth = 5; g.strokeStyle = '#0009'; g.strokeText(f.text, ox + f.x * t, oy + f.y * t - a * t); g.fillStyle = f.col; g.fillText(f.text, ox + f.x * t, oy + f.y * t - a * t);
      g.globalAlpha = 1;
    }
  }

  return {
    fit, draw,
    float(x, y, text, col = '#fff') { floats.push({ x, y, text, col, t0: performance.now() }); },
    get tile() { return ts; },
  };
}
