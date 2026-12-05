/* エアホッケー：描画
   ・縦画面：盤面をそのまま縦に。プレイヤー0が下、1が上
   ・横画面：盤面を90度回して横長に。プレイヤー0が右、1が左
   ・盤面の静止部分（床・線・ゴール）は画面サイズが変わったときだけ別キャンバスに描いておき、毎フレームはそれを貼るだけ */

import { W, H, PUCK_R, PAD_R, GOAL_W } from './sim.js';

export const COLORS = ['#ff6b3d', '#38c7ff'];   // プレイヤー0（下）／1（上）
const GLOW = ['rgba(255,107,61,', 'rgba(56,199,255,'];
const RAIL = 16;                                 // 盤面の縁の太さ（盤面座標）
const FONT = '"Dela Gothic One", "M PLUS Rounded 1c", system-ui, sans-serif';

export function createRenderer(canvas) {
  const ctx = canvas.getContext('2d', { alpha: false, desynchronized: true });
  const table = document.createElement('canvas');
  const tctx = table.getContext('2d');
  const view = { landscape: false, flip: false, s: 1, ox: 0, oy: 0, w: 0, h: 0, dpr: 1 };
  const trail = [];
  const sparks = [];
  let flash = null, shake = 0, pop = null;
  let labels = { only: null };   // オンラインでは自分の向きの文字だけ出す
  const sides = () => labels.only == null ? [0, 1] : [labels.only];

  function layout(cssW, cssH) {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    view.dpr = dpr; view.w = cssW; view.h = cssH;
    view.landscape = cssW > cssH * 1.05;
    const tw = W + RAIL * 2 + 24, th = H + RAIL * 2 + 24;   // 余白込み
    const [aw, ah] = view.landscape ? [th, tw] : [tw, th];
    view.s = Math.min(cssW / aw, cssH / ah);
    const sw = (view.landscape ? H : W) * view.s, sh = (view.landscape ? W : H) * view.s;
    view.ox = (cssW - sw) / 2; view.oy = (cssH - sh) / 2;
    canvas.width = Math.round(cssW * dpr); canvas.height = Math.round(cssH * dpr);
    canvas.style.width = cssW + 'px'; canvas.style.height = cssH + 'px';
    table.width = canvas.width; table.height = canvas.height;
    drawTable();
  }

  /* 盤面座標 → 画面に描くための変換 */
  /* view.flip = true のときは盤面を180度回す（オンライン対戦で、上側のプレイヤーが自分を手前に見るため） */
  function setWorld(c, k = 1) {
    const s = view.s * view.dpr * k, d = view.dpr, f = view.flip;
    if (view.landscape) {
      if (f) c.setTransform(0, s, -s, 0, (view.ox + H * view.s) * d, view.oy * d);
      else c.setTransform(0, -s, s, 0, view.ox * d, (view.oy + W * view.s) * d);
    } else {
      if (f) c.setTransform(-s, 0, 0, -s, (view.ox + W * view.s) * d, (view.oy + H * view.s) * d);
      else c.setTransform(s, 0, 0, s, view.ox * d, view.oy * d);
    }
  }
  /* 画面座標（CSS px） → 盤面座標 */
  function toWorld(cx, cy) {
    const x = (cx - view.ox) / view.s, y = (cy - view.oy) / view.s;
    const w = view.landscape ? { x: W - y, y: x } : { x, y };
    return view.flip ? { x: W - w.x, y: H - w.y } : w;
  }
  function setFlip(f) { if (view.flip !== !!f) { view.flip = !!f; drawTable(); } }

  function drawTable() {
    const c = tctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#07080d'; c.fillRect(0, 0, table.width, table.height);
    setWorld(c);
    // 縁（レール）
    roundRect(c, -RAIL, -RAIL, W + RAIL * 2, H + RAIL * 2, 34);
    c.fillStyle = '#1b1d29'; c.fill();
    // 床
    const g = c.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, '#0b1a24'); g.addColorStop(0.5, '#0e1420'); g.addColorStop(1, '#1d1214');
    roundRect(c, 0, 0, W, H, 22); c.fillStyle = g; c.fill();
    // 空気穴
    c.fillStyle = 'rgba(255,255,255,0.05)';
    for (let y = 20; y < H; y += 30) for (let x = 20 + ((y / 30) % 2) * 15; x < W; x += 30) { c.beginPath(); c.arc(x, y, 1.6, 0, 7); c.fill(); }
    // センターライン・円
    c.lineWidth = 4; c.strokeStyle = 'rgba(244,239,228,0.18)';
    c.beginPath(); c.moveTo(0, H / 2); c.lineTo(W, H / 2); c.stroke();
    c.beginPath(); c.arc(W / 2, H / 2, 86, 0, 7); c.stroke();
    c.fillStyle = 'rgba(244,239,228,0.18)'; c.beginPath(); c.arc(W / 2, H / 2, 8, 0, 7); c.fill();
    // ゴール前の半円（守る側の色）
    for (const p of [0, 1]) {
      const gy = p === 0 ? H : 0;
      c.strokeStyle = GLOW[p] + '0.45)'; c.lineWidth = 5;
      c.beginPath(); c.arc(W / 2, gy, GOAL_W / 2 + 40, p === 0 ? Math.PI : 0, p === 0 ? 2 * Math.PI : Math.PI); c.stroke();
      // ゴールの口（縁を切り欠いて光らせる）
      c.fillStyle = '#05060a';
      c.fillRect(W / 2 - GOAL_W / 2, p === 0 ? H : -RAIL - 2, GOAL_W, RAIL + 2);
      c.shadowColor = COLORS[p]; c.shadowBlur = 18;
      c.fillStyle = COLORS[p];
      c.fillRect(W / 2 - GOAL_W / 2, p === 0 ? H + RAIL - 5 : -RAIL, GOAL_W, 5);
      c.shadowBlur = 0;
    }
    // 縁の内側の光るライン（上半分は青、下半分は橙）
    for (const p of [0, 1]) {
      c.save();
      c.beginPath(); c.rect(-RAIL * 2, p === 0 ? H / 2 : -RAIL * 2, W + RAIL * 4, H / 2 + RAIL * 2); c.clip();
      roundRect(c, -3, -3, W + 6, H + 6, 24);
      c.strokeStyle = COLORS[p]; c.lineWidth = 3; c.shadowColor = COLORS[p]; c.shadowBlur = 14; c.stroke();
      c.restore();
    }
    // ゴールの口の上は縁のラインを消す
    c.fillStyle = '#05060a';
    c.fillRect(W / 2 - GOAL_W / 2, -6, GOAL_W, 4);
    c.fillRect(W / 2 - GOAL_W / 2, H + 2, GOAL_W, 4);
  }

  /* 文字をプレイヤーpの向きで描く（p=1 は上下逆さま） */
  function text(c, str, x, y, size, color, p, alpha = 1) {
    c.save();
    c.translate(x, y);
    if (p === 1) c.rotate(Math.PI);
    c.globalAlpha = alpha;
    c.font = `400 ${size}px ${FONT}`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillStyle = color;
    c.fillText(str, 0, 0);
    c.restore();
  }

  function drawPad(c, x, y, p) {
    c.save();
    c.shadowColor = COLORS[p]; c.shadowBlur = 22;
    c.beginPath(); c.arc(x, y, PAD_R, 0, 7);
    c.fillStyle = COLORS[p]; c.fill();
    c.shadowBlur = 0;
    c.beginPath(); c.arc(x, y, PAD_R * 0.74, 0, 7);
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fill();
    const g = c.createRadialGradient(x - 6, y - 8, 2, x, y, PAD_R * 0.46);
    g.addColorStop(0, '#fff'); g.addColorStop(0.35, COLORS[p]); g.addColorStop(1, shade(p));
    c.beginPath(); c.arc(x, y, PAD_R * 0.46, 0, 7); c.fillStyle = g; c.fill();
    c.restore();
  }

  function drawPuck(c, x, y, speed) {
    // 速いほど長く光る軌跡
    trail.push({ x, y });
    while (trail.length > 10) trail.shift();
    if (speed > 300) {
      for (let i = 0; i < trail.length - 1; i++) {
        const t = trail[i], a = (i / trail.length) * Math.min(1, speed / 1800) * 0.5;
        c.beginPath(); c.arc(t.x, t.y, PUCK_R * (0.5 + 0.5 * i / trail.length), 0, 7);
        c.fillStyle = `rgba(244,239,228,${a})`; c.fill();
      }
    }
    c.save();
    c.shadowColor = '#fff'; c.shadowBlur = 16 + Math.min(20, speed / 100);
    c.beginPath(); c.arc(x, y, PUCK_R, 0, 7); c.fillStyle = '#f4efe4'; c.fill();
    c.shadowBlur = 0;
    c.beginPath(); c.arc(x, y, PUCK_R * 0.62, 0, 7); c.strokeStyle = 'rgba(20,18,27,0.35)'; c.lineWidth = 3; c.stroke();
    c.restore();
  }

  function frame(state, prev, alpha, dt, puckOff) {
    const c = ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    // 画面揺れ（得点時）
    let sx = 0, sy = 0;
    if (shake > 0) { shake = Math.max(0, shake - dt * 3); sx = (Math.random() - 0.5) * 14 * shake; sy = (Math.random() - 0.5) * 14 * shake; }
    c.drawImage(table, sx * view.dpr, sy * view.dpr);
    setWorld(c);
    if (shake > 0) c.translate(sx / view.s, sy / view.s);

    const lerp = (a, b) => a + (b - a) * alpha;

    // 得点を各陣地に大きく薄く
    text(c, String(state.score[0]), W / 2, H * 0.75, 170, COLORS[0], 0, 0.1);
    text(c, String(state.score[1]), W / 2, H * 0.25, 170, COLORS[1], 1, 0.1);

    // 得点時の光
    if (flash) {
      flash.t -= dt;
      if (flash.t <= 0) flash = null;
      else {
        const a = Math.min(1, flash.t / 0.9) * 0.35;
        // 得点した側の陣地を、その人の色で光らせる
        c.fillStyle = GLOW[flash.p] + a + ')';
        c.fillRect(0, flash.p === 0 ? H / 2 : 0, W, H / 2);
      }
    }

    // パドル
    for (let p = 0; p < 2; p++) drawPad(c, lerp(prev.pads[p].x, state.pads[p].x), lerp(prev.pads[p].y, state.pads[p].y), p);

    // パック（得点後の待ち時間は表示しない）
    if (state.phase === 'play' || state.phase === 'count') {
      const sp = Math.hypot(state.puck.vx, state.puck.vy);
      const ox = puckOff ? puckOff.x : 0, oy = puckOff ? puckOff.y : 0;
      drawPuck(c, lerp(prev.puck.x, state.puck.x) + ox, lerp(prev.puck.y, state.puck.y) + oy, sp);
    } else trail.length = 0;

    // 火花
    for (let i = sparks.length - 1; i >= 0; i--) {
      const k = sparks[i];
      k.t -= dt; if (k.t <= 0) { sparks.splice(i, 1); continue; }
      k.x += k.vx * dt; k.y += k.vy * dt;
      c.globalAlpha = Math.min(1, k.t / 0.25);
      c.fillStyle = k.c; c.fillRect(k.x - 3, k.y - 3, 6, 6);
    }
    c.globalAlpha = 1;

    // カウントダウン・メッセージ（両プレイヤーの向きに）
    if (state.phase === 'count') {
      const n = Math.ceil(state.timer);
      const big = 1 + (state.timer % 1) * 0.25;
      for (const p of sides()) text(c, String(n), W / 2, p === 0 ? H * 0.62 : H * 0.38, 110 * big, '#f4efe4', p, 0.9);
    }
    if (pop) {
      pop.t -= dt;
      if (pop.t <= 0) pop = null;
      else {
        const a = Math.min(1, pop.t / 0.3), k = 1 + (1 - Math.min(1, (pop.dur - pop.t) / 0.18)) * 0.6;
        for (const p of sides()) {
          const mine = pop.p === p;
          text(c, mine ? pop.mine : pop.other, W / 2, p === 0 ? H * 0.6 : H * 0.4, (mine ? 76 : 46) * k, mine ? COLORS[p] : 'rgba(244,239,228,0.7)', p, a);
        }
      }
    }
    if (state.phase === 'over') {
      for (const p of sides()) {
        const win = state.winner === p;
        // 中央には「もう一度」ボタンが出るので、文字は少し自陣寄りに
        text(c, win ? 'WIN!' : 'LOSE', W / 2, p === 0 ? H * 0.75 : H * 0.25, win ? 96 : 64, win ? COLORS[p] : 'rgba(244,239,228,0.55)', p);
        text(c, `${state.score[p]} - ${state.score[1 - p]}`, W / 2, p === 0 ? H * 0.87 : H * 0.13, 40, 'rgba(244,239,228,0.75)', p);
      }
    }
  }

  return {
    view, layout, toWorld, frame, setFlip,
    /* オンライン対戦用：文字を「自分」「相手」で出し分ける */
    setLabels(l) { labels = l; },
    spark(x, y, color, n = 10, speed = 300) {
      for (let i = 0; i < n; i++) {
        const a = Math.random() * Math.PI * 2, v = speed * (0.4 + Math.random() * 0.8);
        sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0.25 + Math.random() * 0.25, c: color });
      }
      if (sparks.length > 160) sparks.splice(0, sparks.length - 160);
    },
    goal(scorer) {
      flash = { p: scorer, t: 0.9 }; shake = 1;
      pop = { p: scorer, mine: 'GOAL!', other: '取られた…', t: 1.1, dur: 1.1 };
    },
    clearFx() { flash = null; pop = null; shake = 0; sparks.length = 0; trail.length = 0; },
  };
}

function shade(p) { return p === 0 ? '#a8381a' : '#126b93'; }
function roundRect(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
