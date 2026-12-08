/* ドタバタ料理店：絵（すべてコードで描く。絵文字は使わない）
   ・「ステッカー風」でそろえる：こげ茶のふち線＋ベタ塗り＋白いハイライト
   ・一度描いたものは大きさごとに保存して使い回す（毎フレーム描き直さない） */

const INK = '#4a2c1a';
const cache = new Map();

/* key（何の絵か）と大きさ px から、描いた画像（canvas）を返す */
export function sprite(key, px, dpr = 1) {
  const k = key + '@' + Math.round(px) + 'x' + dpr;
  let c = cache.get(k);
  if (c) return c;
  c = document.createElement('canvas');
  const n = Math.max(1, Math.round(px * dpr));
  c.width = c.height = n;
  const g = c.getContext('2d');
  g.scale(n / 100, n / 100);   // 100×100 の座標で描く
  g.lineJoin = 'round'; g.lineCap = 'round';
  (ART[key] || ART.unknown)(g);
  cache.set(k, c);
  if (cache.size > 600) cache.delete(cache.keys().next().value);
  return c;
}
/* 画面の部品（注文カードなど）用：画像の URL */
const urls = new Map();
export function spriteURL(key, px = 64) {
  if (!urls.has(key)) urls.set(key, sprite(key, px, 2).toDataURL());
  return urls.get(key);
}

/* ---------- 描くための道具 ---------- */
function fillStroke(g, fill, lw = 5) { g.fillStyle = fill; g.fill(); g.strokeStyle = INK; g.lineWidth = lw; g.stroke(); }
function circle(g, x, y, r) { g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); }
function ellipse(g, x, y, rx, ry, rot = 0) { g.beginPath(); g.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2); }
function shine(g, x, y, rx, ry, a = 0.55) { g.fillStyle = `rgba(255,255,255,${a})`; ellipse(g, x, y, rx, ry, -0.5); g.fill(); }
function rrect(g, x, y, w, h, r) { g.beginPath(); g.roundRect ? g.roundRect(x, y, w, h, r) : g.rect(x, y, w, h); }

const ART = {
  unknown(g) { circle(g, 50, 50, 30); fillStroke(g, '#ccc'); },

  /* ---- 食材 ---- */
  'lettuce:raw'(g) {
    circle(g, 50, 54, 36); fillStroke(g, '#5fbf3f');
    g.fillStyle = '#8fdc5a'; circle(g, 46, 48, 24); g.fill();
    g.strokeStyle = '#3f8f2a'; g.lineWidth = 4;
    g.beginPath(); g.moveTo(50, 84); g.quadraticCurveTo(46, 60, 54, 30); g.moveTo(50, 62); g.quadraticCurveTo(34, 56, 26, 44); g.moveTo(52, 52); g.quadraticCurveTo(66, 44, 72, 34); g.stroke();
    shine(g, 36, 36, 10, 6);
  },
  'lettuce:cut'(g) {
    [[30, 40, -0.6], [56, 34, 0.4], [42, 62, 0.2], [68, 60, -0.3], [52, 48, 1.2]].forEach(([x, y, r], i) => {
      g.save(); g.translate(x, y); g.rotate(r);
      ellipse(g, 0, 0, 22, 10); fillStroke(g, i % 2 ? '#8fdc5a' : '#5fbf3f', 4);
      g.strokeStyle = '#3f8f2a'; g.lineWidth = 2.5; g.beginPath(); g.moveTo(-14, 0); g.lineTo(14, 0); g.stroke();
      g.restore();
    });
  },
  'tomato:raw'(g) {
    circle(g, 50, 56, 34); fillStroke(g, '#ef4b3c');
    shine(g, 37, 44, 10, 7);
    g.beginPath(); for (let k = 0; k < 5; k++) { const a = -Math.PI / 2 + k * Math.PI * 2 / 5; g.lineTo(50 + Math.cos(a) * 16, 26 + Math.sin(a) * 8); g.lineTo(50 + Math.cos(a + 0.63) * 5, 26 + Math.sin(a + 0.63) * 4); }
    g.closePath(); fillStroke(g, '#4cae3a', 3.5);
  },
  'tomato:cut'(g) {
    [[32, 44], [64, 42], [48, 68]].forEach(([x, y]) => {
      circle(g, x, y, 19); fillStroke(g, '#ef4b3c', 4);
      g.fillStyle = '#ff9a7a'; circle(g, x, y, 12); g.fill();
      g.fillStyle = '#ffe08a'; [[-5, -3], [4, -4], [0, 5]].forEach(([a, b]) => { circle(g, x + a, y + b, 2.6); g.fill(); });
    });
  },
  'tomato:burnt'(g) { ART['burnt'](g); },
  'meat:raw'(g) {
    g.beginPath(); g.moveTo(20, 50); g.bezierCurveTo(18, 22, 70, 14, 82, 36); g.bezierCurveTo(92, 58, 72, 84, 46, 80); g.bezierCurveTo(28, 78, 22, 66, 20, 50); g.closePath();
    fillStroke(g, '#e8607a');
    g.strokeStyle = '#fff2f2'; g.lineWidth = 5; g.beginPath(); g.moveTo(32, 46); g.quadraticCurveTo(50, 36, 70, 44); g.moveTo(36, 62); g.quadraticCurveTo(54, 56, 68, 62); g.stroke();
    shine(g, 40, 32, 9, 5, 0.4);
  },
  'meat:cut'(g) {   // ひき肉のパティ（生）
    ellipse(g, 50, 54, 34, 26); fillStroke(g, '#ec7b8f');
    g.fillStyle = '#f7a8b5'; [[38, 46], [58, 50], [46, 62], [64, 62], [52, 40]].forEach(([x, y]) => { circle(g, x, y, 4); g.fill(); });
  },
  'meat:cooked'(g) {
    ellipse(g, 50, 54, 34, 26); fillStroke(g, '#8a4a22');
    g.strokeStyle = '#4e2810'; g.lineWidth = 5; [-12, 0, 12].forEach(d => { g.beginPath(); g.moveTo(30, 54 + d - 6); g.lineTo(70, 54 + d + 6); g.stroke(); });
    shine(g, 38, 42, 8, 4, 0.35);
  },
  'meat:burnt'(g) { ART['burnt'](g); },
  'bun:raw'(g) {
    g.beginPath(); g.moveTo(16, 66); g.bezierCurveTo(16, 24, 84, 24, 84, 66); g.closePath(); fillStroke(g, '#f2b04a');
    rrect(g, 16, 62, 68, 14, 7); fillStroke(g, '#f7d48c', 4);
    g.fillStyle = '#fff5dc'; [[36, 42], [50, 36], [64, 44], [44, 52], [58, 54]].forEach(([x, y]) => { ellipse(g, x, y, 3.2, 2); g.fill(); });
    shine(g, 32, 40, 8, 5, 0.4);
  },
  burnt(g) {
    ellipse(g, 50, 58, 32, 24); fillStroke(g, '#2b2420');
    g.fillStyle = '#4a3a32'; circle(g, 42, 52, 6); g.fill(); circle(g, 60, 60, 5); g.fill();
    g.fillStyle = '#9a9aa2cc'; circle(g, 62, 24, 10); g.fill(); circle(g, 72, 16, 8); g.fill(); circle(g, 54, 16, 7); g.fill();
  },
  soup(g) {
    g.beginPath(); g.moveTo(12, 46); g.lineTo(88, 46); g.bezierCurveTo(86, 82, 14, 82, 12, 46); g.closePath(); fillStroke(g, '#fff');
    ellipse(g, 50, 46, 38, 12); fillStroke(g, '#e8462c', 4);
    g.fillStyle = '#ffb08a'; circle(g, 40, 44, 3.5); g.fill(); circle(g, 58, 47, 3); g.fill();
    g.strokeStyle = '#ffffffaa'; g.lineWidth = 3; g.beginPath(); g.moveTo(40, 30); g.quadraticCurveTo(36, 22, 42, 14); g.moveTo(56, 30); g.quadraticCurveTo(52, 20, 58, 12); g.stroke();
  },

  /* ---- 道具 ---- */
  plate(g) { ellipse(g, 50, 54, 42, 34); fillStroke(g, '#ffffff'); g.strokeStyle = '#e3d8c6'; g.lineWidth = 4; ellipse(g, 50, 54, 30, 23); g.stroke(); },
  pan(g) {
    g.save(); g.translate(50, 50); rrect(g, 26, -6, 30, 12, 6); fillStroke(g, '#5a3a24', 4); g.restore();
    circle(g, 44, 50, 34); fillStroke(g, '#3a3d44'); g.fillStyle = '#23252b'; circle(g, 44, 50, 26); g.fill(); shine(g, 30, 36, 8, 4, 0.25);
  },
  pot(g) {
    rrect(g, 4, 42, 16, 10, 5); fillStroke(g, '#5c636e', 4); rrect(g, 80, 42, 16, 10, 5); fillStroke(g, '#5c636e', 4);
    circle(g, 50, 50, 34); fillStroke(g, '#aeb6c1'); g.fillStyle = '#6d7581'; circle(g, 50, 50, 27); g.fill(); shine(g, 36, 34, 9, 5, 0.45);
  },
  ext(g) {
    rrect(g, 34, 26, 32, 62, 12); fillStroke(g, '#e23b3b');
    rrect(g, 40, 14, 20, 14, 4); fillStroke(g, '#333', 4);
    g.strokeStyle = INK; g.lineWidth = 5; g.beginPath(); g.moveTo(58, 20); g.quadraticCurveTo(80, 18, 80, 36); g.stroke();
    rrect(g, 38, 46, 24, 14, 3); g.fillStyle = '#fff'; g.fill();
    shine(g, 42, 36, 4, 10, 0.5);
  },
  /* 料理（注文カード用） */
  'dish:salad'(g) {
    g.beginPath(); g.moveTo(10, 50); g.lineTo(90, 50); g.bezierCurveTo(86, 90, 14, 90, 10, 50); g.closePath(); fillStroke(g, '#fff');
    [[30, 44, '#5fbf3f'], [50, 38, '#8fdc5a'], [70, 44, '#5fbf3f'], [40, 48, '#8fdc5a'], [62, 48, '#5fbf3f']].forEach(([x, y, c]) => { ellipse(g, x, y, 14, 9); fillStroke(g, c, 3.5); });
    [[38, 40], [62, 38]].forEach(([x, y]) => { circle(g, x, y, 8); fillStroke(g, '#ef4b3c', 3.5); });
  },
  'dish:soup'(g) { ART.soup(g); },
  'dish:burger'(g) {
    g.beginPath(); g.moveTo(16, 46); g.bezierCurveTo(16, 12, 84, 12, 84, 46); g.closePath(); fillStroke(g, '#f2b04a');
    g.fillStyle = '#fff5dc'; [[36, 28], [50, 22], [64, 30]].forEach(([x, y]) => { ellipse(g, x, y, 3, 2); g.fill(); });
    g.beginPath(); g.moveTo(12, 50); for (let x = 12; x <= 88; x += 8) g.lineTo(x, 50 + (x / 8 % 2 ? 6 : 0)); g.lineTo(88, 48); g.closePath(); fillStroke(g, '#5fbf3f', 3.5);
    rrect(g, 14, 54, 72, 14, 7); fillStroke(g, '#8a4a22', 4);
    rrect(g, 16, 70, 68, 14, 7); fillStroke(g, '#f2b04a', 4);
  },
};
ART['bun:cut'] = ART['bun:raw'];

/* 食材・料理のキー */
export const itemKey = it => it.k === 'soup' ? 'soup' : it.st ? `${it.k}:${it.st}` : it.k;
