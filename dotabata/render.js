/* ドタバタ料理店：描画
   ・たて持ちでマップが横長のときは、キッチンを90°回して縦長に表示する（世界のデータはそのまま）
   ・床・壁・台・設備は「止まっている絵」として1枚にまとめて保存し、毎フレームはその上に動く物だけ描く
   ・食材などの絵は sprites.js（コードで描いた絵）を使う */

import { tileAt, CHEF_R } from './sim.js';
import { sprite, itemKey } from './sprites.js';

export const COLORS = ['#ff6b3d', '#2f9bff'];
const DARK = ['#c8461f', '#1b6fc0'];
const CRATE = { L: 'lettuce:raw', T: 'tomato:raw', M: 'meat:raw', B: 'bun:raw', K: 'mushroom:raw', Z: 'cheese:raw', F: 'fish:raw' };
// マップの色（指定がなければ、明るい木のキッチン）
const BASE_TH = { floor: ['#fff6e6', '#fbefdb', '#f2e2c8', '#eedbbd'], line: '#e0cba9', top: ['#e9b27a', '#d69a62'], face: '#8f5a33' };
let TH = BASE_TH;
const SOUP_COL = { soup: ['#e8462c', '#ff9a7a'], msoup: ['#9a6a3a', '#d8b48a'] };
const isSoupK = k => k === 'soup' || k === 'msoup';
const FLOOR = new Set(['.', '~', 'a', 'b']);
const BELT = { '>': 0, 'v': Math.PI / 2, '<': Math.PI, '^': -Math.PI / 2 };

export function createRenderer(canvas) {
  const g = canvas.getContext('2d');
  let ts = 40, ox = 0, oy = 0, dpr = 1, W = 0, H = 0, rot = false, L = null;
  let bg = null, bgKey = '';
  const floats = [], bursts = [];
  const walk = [{ d: 0, x: 0, y: 0 }, { d: 0, x: 0, y: 0 }];
  let darkA = 0, dk = null;

  /* 世界の座標 → 画面の座標（px） */
  const toS = (wx, wy) => rot ? { x: ox + (L.h - wy) * ts, y: oy + wx * ts } : { x: ox + wx * ts, y: oy + wy * ts };
  const tileS = (tx, ty) => rot ? { x: ox + (L.h - 1 - ty) * ts, y: oy + tx * ts } : { x: ox + tx * ts, y: oy + ty * ts };
  const dirS = (dx, dy) => rot ? { x: -dy, y: dx } : { x: dx, y: dy };

  function fit(world, cw, ch, portrait) {
    L = world.L;
    dpr = Math.min(3, devicePixelRatio || 1);
    W = cw; H = ch;
    canvas.width = Math.round(cw * dpr); canvas.height = Math.round(ch * dpr);
    canvas.style.width = cw + 'px'; canvas.style.height = ch + 'px';
    rot = !!portrait && L.w > L.h;
    const cols = rot ? L.h : L.w, rows = rot ? L.w : L.h;
    ts = Math.floor(Math.min(cw / cols, (ch - 6) / rows));
    ox = Math.floor((cw - ts * cols) / 2); oy = Math.floor((ch - ts * rows) / 2);
    bgKey = '';
  }

  const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); };
  const spr = (key, cx, cy, size) => { const im = sprite(key, size, dpr); g.drawImage(im, cx - size / 2, cy - size / 2, size, size); };

  /* ---------- 止まっている絵（床・壁・台・設備） ---------- */
  function buildBg(world) {
    const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height;
    const b = c.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = ts;
    TH = Object.assign({}, BASE_TH, L.m.theme || {});
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y), p = tileS(x, y);
      if (tt === '~') {
        const gr = b.createLinearGradient(p.x, p.y, p.x + t, p.y + t); gr.addColorStop(0, '#d9f3ff'); gr.addColorStop(1, '#a9dcf5');
        b.fillStyle = gr; b.fillRect(p.x, p.y, t, t);
        b.strokeStyle = '#ffffffb0'; b.lineWidth = 2.5; b.beginPath(); b.moveTo(p.x + t * 0.2, p.y + t * 0.75); b.lineTo(p.x + t * 0.55, p.y + t * 0.35); b.moveTo(p.x + t * 0.5, p.y + t * 0.8); b.lineTo(p.x + t * 0.7, p.y + t * 0.55); b.stroke();
      } else {
        const odd = (x + y) % 2, F = TH.floor;
        const gr = b.createLinearGradient(p.x, p.y, p.x + t, p.y + t); gr.addColorStop(0, odd ? F[0] : F[1]); gr.addColorStop(1, odd ? F[2] : F[3]);
        b.fillStyle = gr; b.fillRect(p.x, p.y, t, t);
      }
      b.strokeStyle = TH.line; b.lineWidth = 1; b.strokeRect(p.x + 0.5, p.y + 0.5, t - 1, t - 1);
    }
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y); if (FLOOR.has(tt) || tt === 'x') continue;
      const p = tileS(x, y); b.fillStyle = 'rgba(80,45,20,.18)'; rr(b, p.x + 3, p.y + 6, t, t, 6); b.fill();
    }
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y); if (FLOOR.has(tt)) continue;
      const p = tileS(x, y);
      if (tt === 'x') { const gr = b.createLinearGradient(0, p.y, 0, p.y + t); gr.addColorStop(0, '#6a4846'); gr.addColorStop(1, '#3f2a2a'); b.fillStyle = gr; b.fillRect(p.x, p.y, t, t); b.fillStyle = '#ffffff14'; b.fillRect(p.x, p.y, t, 3); continue; }
      counter(b, p.x, p.y, t, tt);
    }
    return c;
  }
  function counter(b, x, y, t, tt) {
    const top = t * 0.8;
    b.fillStyle = tt === 'm' ? '#8d6a2e' : TH.face; rr(b, x + 1, y + 2, t - 2, t - 3, 6); b.fill();
    if (tt === 'm') { for (let k = 0; k < 5; k++) { b.fillStyle = k % 2 ? '#2b2b2b' : '#f3c21b'; b.fillRect(x + 3 + k * (t - 6) / 5, y + top + 1, (t - 6) / 5, t - top - 4); } }
    const gr = b.createLinearGradient(x, y, x, y + top); gr.addColorStop(0, tt === 'm' ? '#f2cf86' : TH.top[0]); gr.addColorStop(1, tt === 'm' ? '#ddb15f' : TH.top[1]);
    b.fillStyle = gr; rr(b, x + 1, y + 1, t - 2, top, 6); b.fill();
    b.strokeStyle = 'rgba(150,90,45,.25)'; b.lineWidth = 1.2;
    for (let k = 1; k < 4; k++) { b.beginPath(); b.moveTo(x + 4, y + top * k / 4 + Math.sin(x + k) * 1.5); b.bezierCurveTo(x + t * 0.4, y + top * k / 4 - 2, x + t * 0.6, y + top * k / 4 + 2, x + t - 4, y + top * k / 4); b.stroke(); }
    b.fillStyle = '#ffffff40'; rr(b, x + 3, y + 2, t - 6, 3, 2); b.fill();
    const cx = x + t / 2, cy = y + top / 2 + 1, s = t;
    if (CRATE[tt]) {
      rr(b, x + t * 0.1, y + t * 0.08, t * 0.8, top * 0.84, 5); b.fillStyle = '#8a5a2f'; b.fill(); b.strokeStyle = '#5e3518'; b.lineWidth = 2; b.stroke();
      b.strokeStyle = '#a8703f'; b.lineWidth = 2; b.beginPath(); b.moveTo(x + t * 0.14, y + t * 0.3); b.lineTo(x + t * 0.86, y + t * 0.3); b.stroke();
      const im = sprite(CRATE[tt], s * 0.62, dpr); b.drawImage(im, cx - s * 0.31, cy - s * 0.31, s * 0.62, s * 0.62);
    }
    if (tt === 'C') {
      rr(b, x + t * 0.12, y + t * 0.1, t * 0.76, top * 0.78, 6); const bg2 = b.createLinearGradient(0, y, 0, y + top); bg2.addColorStop(0, '#fff8ea'); bg2.addColorStop(1, '#ecdcc0'); b.fillStyle = bg2; b.fill(); b.strokeStyle = '#c9ab82'; b.lineWidth = 2; b.stroke();
      b.save(); b.translate(x + t * 0.72, y + t * 0.22); b.rotate(0.7); b.fillStyle = '#d7dde5'; rr(b, -2, 0, 5, t * 0.22, 2); b.fill(); b.fillStyle = '#5a3a24'; rr(b, -2.5, -t * 0.12, 6, t * 0.13, 2); b.fill(); b.restore();
    }
    if (tt === 'S' || tt === 'P') {
      rr(b, x + 2, y + 2, t - 4, top - 2, 6); const sg = b.createLinearGradient(0, y, 0, y + top); sg.addColorStop(0, '#6d717b'); sg.addColorStop(1, '#41444c'); b.fillStyle = sg; b.fill();
      b.strokeStyle = '#2a2c31'; b.lineWidth = 3; b.beginPath(); b.arc(cx, cy, t * 0.3, 0, Math.PI * 2); b.stroke();
      b.fillStyle = '#ffffff22'; b.fillRect(x + 4, y + 4, t - 8, 2);
    }
    if (BELT[tt] != null) { rr(b, x + 2, y + 3, t - 4, top - 4, 5); b.fillStyle = '#3c3f46'; b.fill(); b.fillStyle = '#ffffff18'; b.fillRect(x + 4, y + 5, t - 8, 2); }
    if (tt === 'D') { for (let k = 0; k < 3; k++) { const im = sprite('plate', s * 0.7, dpr); b.drawImage(im, cx - s * 0.35, cy - s * 0.35 + 4 - k * 3.5, s * 0.7, s * 0.7); } }
    if (tt === 'W') {
      rr(b, x + 3, y + 3, t - 6, top - 4, 7); const wg = b.createLinearGradient(0, y, 0, y + top); wg.addColorStop(0, '#6fe7a6'); wg.addColorStop(1, '#27b569'); b.fillStyle = wg; b.fill();
      b.fillStyle = '#ffd34d'; b.beginPath(); b.arc(cx, cy + 3, t * 0.18, Math.PI, 0); b.fill(); b.strokeStyle = '#4a2c1a'; b.lineWidth = 2; b.stroke(); b.fillRect(cx - t * 0.22, cy + 3, t * 0.44, 3);
      b.fillStyle = '#fff'; b.font = `800 ${Math.max(9, t * 0.22)}px "M PLUS Rounded 1c",sans-serif`; b.textAlign = 'center'; b.textBaseline = 'middle'; b.fillText('出す', cx, y + top * 0.22);
    }
    if (tt === 'X') {
      rr(b, x + t * 0.22, y + t * 0.16, t * 0.56, top * 0.74, 6); b.fillStyle = '#7b8693'; b.fill(); b.strokeStyle = '#4a525c'; b.lineWidth = 2; b.stroke();
      rr(b, x + t * 0.18, y + t * 0.1, t * 0.64, t * 0.1, 3); b.fillStyle = '#5b6570'; b.fill();
      b.strokeStyle = '#ffffff55'; b.lineWidth = 2; for (let k = 0; k < 3; k++) { b.beginPath(); b.moveTo(x + t * (0.34 + k * 0.12), y + t * 0.28); b.lineTo(x + t * (0.34 + k * 0.12), y + top * 0.8); b.stroke(); }
    }
  }

  function star(x, y, r, col) { g.fillStyle = col; g.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5, rr2 = k % 2 ? r * 0.45 : r; g.lineTo(x + Math.cos(a) * rr2, y + Math.sin(a) * rr2); } g.closePath(); g.fill(); }
  function flame(cx, cy, s, now, k) {
    const f = (a, b2) => 1 + 0.12 * Math.sin(now / a + k * b2);
    const layer = (w, h, c1, c2, off) => {
      g.save(); g.translate(cx, cy + s * 0.25); g.scale(f(90, 1.3) * w, f(70, 2.1) * h);
      const gr = g.createLinearGradient(0, -s * 0.9, 0, 0); gr.addColorStop(0, c1); gr.addColorStop(1, c2);
      g.fillStyle = gr; g.beginPath(); g.moveTo(0, -s * 0.85 + off); g.bezierCurveTo(s * 0.5, -s * 0.4, s * 0.45, 0, 0, 0); g.bezierCurveTo(-s * 0.45, 0, -s * 0.5, -s * 0.4, 0, -s * 0.85 + off); g.fill(); g.restore();
    };
    layer(1, 1, '#ff6a00', '#e0290f', 0); layer(0.7, 0.75, '#ffd34d', '#ff8a00', 6); layer(0.35, 0.45, '#fff7c2', '#ffd34d', 10);
  }
  function ring(cx, cy, r, p, col, bgc = 'rgba(40,25,15,.55)') {
    g.fillStyle = bgc; g.beginPath(); g.arc(cx, cy, r + 3, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#ffffff40'; g.lineWidth = 3.5; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.stroke();
    g.strokeStyle = col; g.lineWidth = 3.5; g.beginPath(); g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * Math.min(1, p)); g.stroke();
  }
  function badge(cx, cy, r, col, text) {
    g.fillStyle = col; g.beginPath(); g.arc(cx, cy, r, 0, Math.PI * 2); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#fff'; g.font = `900 ${r * 1.4}px sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, cx, cy + 1);
  }

  function item(it, cx, cy, s, now) {
    if (!it) return;
    if (it.k === 'plate') {
      spr('plate', cx, cy, s);
      const n = it.c.length;
      it.c.forEach((x, k) => { const a = n === 1 ? 0 : (k / n) * Math.PI * 2 - Math.PI / 2, r = n === 1 ? 0 : s * 0.17; spr(itemKey(x), cx + Math.cos(a) * r, cy + Math.sin(a) * r * 0.85, s * (n === 1 ? 0.62 : 0.46)); });
      return;
    }
    if (it.k === 'pan' || it.k === 'pot') {
      spr(it.k, cx, cy, s);
      if (it.k === 'pot') {
        if (it.c[0] && isSoupK(it.c[0].k)) { const sc = SOUP_COL[it.c[0].k]; g.fillStyle = sc[0]; g.beginPath(); g.arc(cx, cy, s * 0.26, 0, Math.PI * 2); g.fill(); g.fillStyle = sc[1]; g.beginPath(); g.arc(cx - s * 0.08, cy - s * 0.06, s * 0.06, 0, Math.PI * 2); g.fill(); }
        else if (it.c[0] && it.c[0].st === 'burnt') spr('burnt', cx, cy, s * 0.6);
        else { it.c.forEach((x, k) => spr(`${x.k}:cut`, cx + (k - 1) * s * 0.14, cy, s * 0.36)); }
        if (!(it.c[0] && (isSoupK(it.c[0].k) || it.c[0].st === 'burnt'))) for (let k = 0; k < 3; k++) { g.fillStyle = k < it.c.length ? (it.c[0] && it.c[0].k === 'mushroom' ? '#b07a45' : '#ef4b3c') : '#ffffffaa'; g.strokeStyle = '#4a2c1a'; g.lineWidth = 1.5; g.beginPath(); g.arc(cx + (k - 1) * s * 0.2, cy + s * 0.5, s * 0.07, 0, Math.PI * 2); g.fill(); g.stroke(); }
      } else if (it.c[0]) spr(itemKey(it.c[0]), cx - s * 0.06, cy, s * 0.56);
      return;
    }
    spr(itemKey(it), cx, cy, s);
  }

  function chef(ch, k, me, now) {
    const p = toS(ch.x, ch.y), d = dirS(ch.dx, ch.dy), r = CHEF_R * ts;
    const wk = walk[k]; const mv = Math.hypot(ch.x - wk.x, ch.y - wk.y); wk.d += Math.min(mv, 0.5); wk.x = ch.x; wk.y = ch.y;
    const bob = Math.abs(Math.sin(wk.d * 9)) * r * 0.18;
    g.fillStyle = 'rgba(60,30,10,.25)'; g.beginPath(); g.ellipse(p.x, p.y + r * 0.85, r * 0.95, r * 0.42, 0, 0, Math.PI * 2); g.fill();
    const by = p.y - bob;
    g.fillStyle = COLORS[k]; g.strokeStyle = '#4a2c1a'; g.lineWidth = 2.2;
    g.beginPath(); g.ellipse(p.x, by + r * 0.15, r * 0.9, r * 0.82, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    g.fillStyle = DARK[k]; g.beginPath(); g.ellipse(p.x, by + r * 0.55, r * 0.75, r * 0.32, 0, 0, Math.PI); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.ellipse(p.x + d.x * r * 0.25, by + r * 0.25 + d.y * r * 0.15, r * 0.48, r * 0.5, 0, 0, Math.PI * 2); g.fill();
    const hx = p.x + d.x * r * 0.18, hy = by - r * 0.55 + d.y * r * 0.12;
    g.fillStyle = '#ffd9b5'; g.beginPath(); g.arc(hx, hy, r * 0.55, 0, Math.PI * 2); g.fill(); g.stroke();
    if (d.y > -0.6) {
      g.fillStyle = '#2a1a10'; [-1, 1].forEach(sd => { g.beginPath(); g.ellipse(hx + d.x * r * 0.22 + sd * r * 0.2 * (1 - Math.abs(d.x) * 0.6), hy + d.y * r * 0.12 + r * 0.05, r * 0.08, r * 0.11, 0, 0, Math.PI * 2); g.fill(); });
      g.fillStyle = '#ff9a8a88'; [-1, 1].forEach(sd => { g.beginPath(); g.arc(hx + sd * r * 0.32 + d.x * r * 0.15, hy + r * 0.22, r * 0.09, 0, Math.PI * 2); g.fill(); });
    }
    g.fillStyle = '#fff'; g.beginPath();
    g.arc(hx - r * 0.28, hy - r * 0.58, r * 0.3, 0, Math.PI * 2); g.arc(hx + r * 0.28, hy - r * 0.58, r * 0.3, 0, Math.PI * 2); g.arc(hx, hy - r * 0.75, r * 0.34, 0, Math.PI * 2); g.fill();
    g.fillRect(hx - r * 0.42, hy - r * 0.55, r * 0.84, r * 0.26); g.strokeStyle = '#d8d0c4'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(hx - r * 0.42, hy - r * 0.3); g.lineTo(hx + r * 0.42, hy - r * 0.3); g.stroke();
    if (ch.held) item(ch.held, p.x + d.x * r * 1.05, by + r * 0.1 + d.y * r * 0.85 - r * 0.15, ts * 0.72, now);
    if (ch.chopping) {
      const a = Math.sin(now / 45) * 0.6;
      g.save(); g.translate(p.x + d.x * r * 1.2, by + d.y * r * 1.0 - r * 0.2); g.rotate(a); g.fillStyle = '#e6ebf2'; g.strokeStyle = '#4a2c1a'; g.lineWidth = 1.5; rr(g, -2, -r * 0.9, r * 0.32, r * 0.7, 2); g.fill(); g.stroke(); g.fillStyle = '#5a3a24'; rr(g, -2, -r * 0.2, r * 0.3, r * 0.35, 2); g.fill(); g.restore();
    }
    if (ch.held && ch.held.k === 'ext' && ch.work) for (let q = 0; q < 7; q++) { const dd = (now / 6 + q * 13) % 60 / 60; g.fillStyle = `rgba(255,255,255,${0.85 - dd * 0.7})`; g.beginPath(); g.arc(p.x + d.x * ts * (0.5 + dd * 1.6) + Math.sin(q * 7 + now / 50) * 6 * dd, by + d.y * ts * (0.5 + dd * 1.6) + Math.cos(q * 5 + now / 60) * 6 * dd, 4 + dd * 9, 0, Math.PI * 2); g.fill(); }
    if (ch.name) {
      g.font = '800 11px "M PLUS Rounded 1c",sans-serif'; const tw = g.measureText(ch.name).width + 12;
      g.fillStyle = COLORS[k]; rr(g, p.x - tw / 2, p.y + r + 2, tw, 16, 8); g.fill();
      if (k === me) { g.strokeStyle = '#fff'; g.lineWidth = 2; g.stroke(); }
      g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(ch.name, p.x, p.y + r + 10.5);
    }
  }

  function draw(world, chefs, me, now, aim, hints, tAim) {
    if (!L || world.L !== L) { L = world.L; bgKey = ''; }
    const key = world.map + ':' + (world.moveSide || 0) + ':' + ts + ':' + rot + ':' + canvas.width;
    if (key !== bgKey) { bg = buildBg(world); bgKey = key; }
    g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
    g.drawImage(bg, 0, 0);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const t = ts;
    // ベルトの矢印（流れて見えるように動かす）・ワープの床（くるくる回る）
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const tt = tileAt(world, x, y), p = tileS(x, y);
      if (BELT[tt] != null) {
        const ang = BELT[tt] + (rot ? Math.PI / 2 : 0), off = (now / 900 % 1) * t * 0.5;
        g.save(); g.beginPath(); g.rect(p.x + 3, p.y + 4, t - 6, t * 0.8 - 6); g.clip(); g.translate(p.x + t / 2, p.y + t * 0.4); g.rotate(ang);
        g.strokeStyle = '#f3c21b'; g.lineWidth = 3; for (let k = -2; k <= 2; k++) { const xx = k * t * 0.5 + off - t * 0.25; g.beginPath(); g.moveTo(xx - 5, -7); g.lineTo(xx + 2, 0); g.lineTo(xx - 5, 7); g.stroke(); }
        g.restore();
      }
      if (tt === 'a' || tt === 'b') {
        const cx = p.x + t / 2, cy = p.y + t / 2, col = tt === 'a' ? [155, 107, 255] : [47, 200, 230];
        const gr = g.createRadialGradient(cx, cy, 2, cx, cy, t * 0.48); gr.addColorStop(0, `rgba(${col},0.9)`); gr.addColorStop(1, `rgba(${col},0.05)`);
        g.fillStyle = gr; g.beginPath(); g.arc(cx, cy, t * 0.46, 0, Math.PI * 2); g.fill();
        g.strokeStyle = '#fff'; g.lineWidth = 2.5; for (let k = 0; k < 3; k++) { const a0 = now / 400 + k * 2.1; g.beginPath(); g.arc(cx, cy, t * (0.18 + k * 0.09), a0, a0 + 1.6); g.stroke(); }
        g.fillStyle = '#fff'; g.font = `800 ${Math.round(t * 0.22)}px "M PLUS Rounded 1c",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ワープ', cx, p.y + t * 0.9);
      }
    }
    if (hints && hints.length) {
      const a = 0.5 + 0.5 * Math.sin(now / 180);
      hints.forEach(h => { const p = tileS(h.x, h.y); g.save(); g.shadowColor = '#ffd34d'; g.shadowBlur = 14 + a * 10; g.strokeStyle = `rgba(255,211,77,${0.6 + a * 0.4})`; g.lineWidth = 3.5; rr(g, p.x + 2, p.y + 2, t - 4, t - 4, 8); g.stroke(); g.restore(); });
    }
    for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
      const c = world.cells[y * L.w + x]; if (!c) continue;
      const p = tileS(x, y), cx = p.x + t / 2, cy = p.y + t * 0.4;
      const it = c.item, stove = c.t === 'S' || c.t === 'P';
      const cooking = stove && it && it.c && it.c.length && !(it.k === 'pot' && it.c.length < 3 && !(it.c[0] && isSoupK(it.c[0].k))) && !(it.c[0] && it.c[0].st === 'burnt');
      if (stove && cooking) { g.save(); g.shadowColor = '#ff7a00'; g.shadowBlur = 12; g.strokeStyle = `rgba(255,${130 + 50 * Math.sin(now / 100 + x)},40,.95)`; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, t * 0.3, 0, Math.PI * 2); g.stroke(); g.restore(); }
      if (it && c.t !== 'D') item(it, cx, cy, t * 0.78, now);
      if (c.t === 'C' && c.prog > 0) ring(p.x + t - 9, p.y + 9, 7, c.prog, '#3ddc84');
      if (it && stove && it.c && it.c.length) {
        const done = it.k === 'pan' ? it.c[0].st === 'cooked' : isSoupK(it.c[0].k);
        const burnt = it.c[0].st === 'burnt';
        if (!done && !burnt && it.p > 0) ring(p.x + t - 9, p.y + 9, 7, it.p, '#ffcf3d');
        if (done) {
          if (it.b < 0.35) { const a = 0.5 + 0.5 * Math.sin(now / 160); g.save(); g.shadowColor = '#3ddc84'; g.shadowBlur = 10 + 8 * a; g.strokeStyle = '#3ddc84'; g.lineWidth = 3; rr(g, p.x + 3, p.y + 3, t - 6, t * 0.8 - 4, 7); g.stroke(); g.restore(); badge(p.x + t - 9, p.y + 9, 8, '#21b35f', '✓'); }
          else { const sp = 120 - it.b * 90; if (Math.floor(now / sp) % 2) badge(p.x + t - 9, p.y + 9, 8, '#e5484d', '!'); ring(p.x + 9, p.y + 9, 6, 1 - it.b, '#ff5a4f'); }
        }
        if (burnt) for (let q = 0; q < 3; q++) { const dd = ((now / 900) + q / 3) % 1; g.fillStyle = `rgba(110,110,120,${0.6 - dd * 0.6})`; g.beginPath(); g.arc(cx + Math.sin(q * 3 + now / 300) * 5, cy - dd * t * 0.8, 4 + dd * 8, 0, Math.PI * 2); g.fill(); }
      }
    }
    if (aim) { const p = tileS(aim.x, aim.y); g.strokeStyle = aim.ok ? '#ffffff' : '#ffffff70'; g.lineWidth = 3; g.setLineDash([7, 5]); rr(g, p.x + 3, p.y + 3, t - 6, t - 6, 7); g.stroke(); g.setLineDash([]); }
    // 投げたら落ちる場所（食材を持っているとき）
    if (tAim && tAim.pts) {
      const col = { catch: '#7dffb0', land: '#ffffff', trash: '#ff9b8a', floor: '#ffe08a' }[tAim.k] || '#fff';
      g.save(); g.globalAlpha = 0.85; g.fillStyle = col;
      tAim.pts.forEach((q, k) => { if (!q || k === 0) return; const p = toS(q.x, q.y), r = 2.2; g.beginPath(); g.arc(p.x, p.y, r, 0, Math.PI * 2); g.fill(); });
      const e = toS(tAim.x, tAim.y), pul = 1 + Math.sin(now / 160) * 0.08;
      g.strokeStyle = col; g.lineWidth = 3; g.beginPath(); g.ellipse(e.x, e.y, t * 0.3 * pul, t * 0.3 * pul, 0, 0, Math.PI * 2); g.stroke();
      g.beginPath(); g.moveTo(e.x - t * 0.12, e.y); g.lineTo(e.x + t * 0.12, e.y); g.moveTo(e.x, e.y - t * 0.12); g.lineTo(e.x, e.y + t * 0.12); g.stroke();
      g.restore();
    }
    // 床に落ちている物
    (world.floor || []).forEach(f => { const p = toS(f.x, f.y); g.fillStyle = 'rgba(60,30,10,.22)'; g.beginPath(); g.ellipse(p.x, p.y + t * 0.18, t * 0.26, t * 0.1, 0, 0, Math.PI * 2); g.fill(); item(f.it, p.x, p.y, t * 0.62, now); });
    chefs.map((c, k) => c && { c, k, y: toS(c.x, c.y).y }).filter(Boolean).sort((a, b) => a.y - b.y).forEach(o => chef(o.c, o.k, me, now));
    // 飛んでいる物（山なりに・くるくる回る）
    (world.fly || []).forEach(f => {
      const p = toS(f.x, f.y), h = Math.sin(Math.min(1, f.d / 3) * Math.PI) * t * 0.45 + t * 0.15;
      g.fillStyle = 'rgba(60,30,10,.2)'; g.beginPath(); g.ellipse(p.x, p.y + t * 0.15, t * 0.22, t * 0.08, 0, 0, Math.PI * 2); g.fill();
      g.save(); g.translate(p.x, p.y - h); g.rotate(f.d * 4); item(f.it, 0, 0, t * 0.62, now); g.restore();
    });
    for (let i = 0; i < world.cells.length; i++) {
      const c = world.cells[i]; if (!c || !c.fire) continue;
      const p = tileS(i % L.w, Math.floor(i / L.w));
      g.fillStyle = `rgba(255,${100 + 40 * Math.sin(now / 90 + i)},0,.28)`; rr(g, p.x - 3, p.y - 3, t + 6, t + 6, 10); g.fill();
      flame(p.x + t / 2, p.y + t * 0.42, t * 0.95 * (0.6 + 0.4 * c.fire), now, i);
    }
    darkA += ((world.darkOn ? 1 : 0) - darkA) * 0.08;
    if (darkA > 0.02) {
      if (!dk || dk.width !== canvas.width || dk.height !== canvas.height) { dk = document.createElement('canvas'); dk.width = canvas.width; dk.height = canvas.height; }
      const m = dk.getContext('2d'); m.setTransform(1, 0, 0, 1, 0, 0); m.globalCompositeOperation = 'source-over'; m.clearRect(0, 0, dk.width, dk.height);
      m.fillStyle = `rgba(12,8,24,${0.88 * darkA})`; m.fillRect(0, 0, dk.width, dk.height);
      m.setTransform(dpr, 0, 0, dpr, 0, 0); m.globalCompositeOperation = 'destination-out';
      const hole = (x, y, r) => { const gr = m.createRadialGradient(x, y, r * 0.25, x, y, r); gr.addColorStop(0, 'rgba(0,0,0,1)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); m.fillStyle = gr; m.beginPath(); m.arc(x, y, r, 0, Math.PI * 2); m.fill(); };
      chefs.forEach(c => { if (c) { const p = toS(c.x, c.y); hole(p.x, p.y, t * (2 + Math.sin(now / 300) * 0.05)); } });
      world.cells.forEach((c, i) => { if (!c) return; const p = tileS(i % L.w, Math.floor(i / L.w)); if (c.fire) hole(p.x + t / 2, p.y + t / 2, t * 1.3); else if ((c.t === 'S' || c.t === 'P') && c.item && c.item.c && c.item.c.length) hole(p.x + t / 2, p.y + t / 2, t * 0.75); });
      g.setTransform(1, 0, 0, 1, 0, 0); g.drawImage(dk, 0, 0); g.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    for (let k = bursts.length - 1; k >= 0; k--) {
      const b = bursts[k], a = (now - b.t0) / 600; if (a >= 1) { bursts.splice(k, 1); continue; }
      const p = toS(b.x, b.y);
      if (b.big) { g.strokeStyle = `rgba(125,255,176,${1 - a})`; g.lineWidth = 4 * (1 - a) + 1; g.beginPath(); g.arc(p.x, p.y, t * (0.3 + a * 0.9), 0, Math.PI * 2); g.stroke();
        for (let q = 0; q < 5; q++) { const ang = q / 5 * Math.PI * 2 + a * 2, rr2 = t * (0.4 + a * 0.7); star(p.x + Math.cos(ang) * rr2, p.y + Math.sin(ang) * rr2, 6 * (1 - a) + 2, `rgba(255,224,102,${1 - a})`); } }
      for (let q = 0; q < 8; q++) { const ang = q / 8 * Math.PI * 2, rr2 = t * (0.25 + a * 0.6); g.fillStyle = `rgba(255,${q % 2 ? 230 : 255},${q % 2 ? 80 : 255},${1 - a})`; g.beginPath(); g.arc(p.x + Math.cos(ang) * rr2, p.y + Math.sin(ang) * rr2, 3.5 * (1 - a) + 1, 0, Math.PI * 2); g.fill(); }
    }
    for (let k = floats.length - 1; k >= 0; k--) {
      const f = floats[k], a = (now - f.t0) / 1200; if (a >= 1) { floats.splice(k, 1); continue; }
      const p = toS(f.x, f.y), s = Math.min(1, a * 6);
      g.globalAlpha = 1 - Math.max(0, a - 0.6) / 0.4;
      g.font = `400 ${Math.round(t * 0.5 * (0.6 + 0.4 * s))}px "Dela Gothic One",sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
      const yy = p.y - a * t * 0.9;
      g.lineWidth = 5; g.strokeStyle = '#4a2c1a'; g.strokeText(f.text, p.x, yy); g.fillStyle = f.col; g.fillText(f.text, p.x, yy);
      g.globalAlpha = 1;
    }
  }

  return {
    fit, draw,
    float(x, y, text, col = '#fff') { floats.push({ x, y, text, col, t0: performance.now() }); },
    burst(x, y, big) { bursts.push({ x, y, big, t0: performance.now() }); },
    get tile() { return ts; },
    get rot() { return rot; },
    stickToWorld(sx, sy) { return rot ? { x: sy, y: -sx } : { x: sx, y: sy }; },
    toScreen: toS,
  };
}
