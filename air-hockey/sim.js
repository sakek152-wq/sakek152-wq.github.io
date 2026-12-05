/* エアホッケー：物理演算とルール（画面・通信に依存しない純粋なロジック）
   ・同じ state と同じ入力なら必ず同じ結果になる（乱数・時刻を内部で使わない）
     → オンライン対戦では、この step() を両端末で動かし、パックの担当を受け渡す
   ・座標系：盤面は幅 W × 高さ H。プレイヤー0 が下（y が大きい側）、プレイヤー1 が上
   ・パドルは指を追いかける「重さ無限の物体」、パックだけが跳ね返る */

export const W = 600, H = 1000;
export const PUCK_R = 28, PAD_R = 46;
export const GOAL_W = 220;
export const WIN_SCORE = 5;

const PUCK_MAX = 2500;      // パックの最高速度（盤面/秒）
const PAD_MAX = 4800;       // パドルの最高速度
const PAD_FOLLOW = 0.007;   // パドルが指に追いつくまでの時定数（秒）。小さいほど機敏
const FRICTION = 0.32;      // 空気の上を滑る程度の弱い減速（1秒あたり）
const WALL_E = 0.9;         // 壁の反発
const WALL_T = 0.97;        // 壁に当たったときの横方向の減速
const PAD_E = 0.88;         // パドルの反発
const GOAL_PAUSE = 1.3;     // 得点後、次のサーブまでの秒数
const COUNTDOWN = 3;

const RSUM = PUCK_R + PAD_R;
const GX0 = W / 2 - GOAL_W / 2, GX1 = W / 2 + GOAL_W / 2;
const POSTS = [[GX0, 0], [GX1, 0], [GX0, H], [GX1, H]];

/* パドルが動ける範囲（自陣のみ。センターラインまで） */
export function padBounds(p) {
  return p === 0
    ? { x0: PAD_R, x1: W - PAD_R, y0: H / 2 + PAD_R, y1: H - PAD_R }
    : { x0: PAD_R, x1: W - PAD_R, y0: PAD_R, y1: H / 2 - PAD_R };
}
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;

export function servePos(p) {
  return { x: W / 2, y: p === 0 ? H * 0.72 : H * 0.28 };
}

export function createState({ server = 0 } = {}) {
  const s = {
    phase: 'count',            // count → play → goal → play … → over
    timer: COUNTDOWN,
    server,                    // 次にサーブする（パックを受け取る）プレイヤー
    score: [0, 0],
    winner: -1,
    lastScorer: -1,
    puck: { x: 0, y: 0, vx: 0, vy: 0 },
    pads: [0, 1].map(p => {
      const b = padBounds(p);
      return { x: W / 2, y: p === 0 ? b.y1 - 40 : b.y0 + 40, vx: 0, vy: 0, hvx: 0, hvy: 0 };
    }),
    tick: 0,
  };
  placePuck(s, server);
  return s;
}

function placePuck(s, p) {
  const sp = servePos(p);
  Object.assign(s.puck, { x: sp.x, y: sp.y, vx: 0, vy: 0 });
  // サーブ位置にパドルが居座っていたら、横へどかす
  for (let q = 0; q < 2; q++) {
    const pad = s.pads[q], b = padBounds(q);
    let dx = pad.x - sp.x, dy = pad.y - sp.y, d = Math.hypot(dx, dy);
    if (d >= RSUM) continue;
    if (d < 1e-6) { dx = 0; dy = q === 0 ? 1 : -1; d = 1; }
    pad.x = clamp(sp.x + dx / d * (RSUM + 1), b.x0, b.x1);
    pad.y = clamp(sp.y + dy / d * (RSUM + 1), b.y0, b.y1);
    if (Math.hypot(pad.x - sp.x, pad.y - sp.y) < RSUM) pad.x = sp.x + (pad.x < sp.x ? -1 : 1) * (RSUM + 1);
  }
}

/* 描画の補間用に、位置だけを軽くコピー */
export function copyPositions(src, dst) {
  dst.puck = dst.puck || {}; dst.pads = dst.pads || [{}, {}];
  dst.puck.x = src.puck.x; dst.puck.y = src.puck.y;
  for (let i = 0; i < 2; i++) { dst.pads[i].x = src.pads[i].x; dst.pads[i].y = src.pads[i].y; }
  return dst;
}

/* パドルを指の位置へ寄せる */
function movePad(pad, p, input, dt) {
  const b = padBounds(p);
  const x0 = pad.x, y0 = pad.y;
  if (input && input.active && input.direct) {
    // オンライン対戦の相手のパドル：受信して補間した位置にそのまま置く
    pad.x = input.x; pad.y = input.y;
  } else if (input && input.active) {
    const tx = clamp(input.x, b.x0, b.x1), ty = clamp(input.y, b.y0, b.y1);
    let dx = tx - pad.x, dy = ty - pad.y;
    // 時定数 PAD_FOLLOW で追従（指の更新間隔のガタつきをならし、速度を連続にする）
    const k = 1 - Math.exp(-dt / PAD_FOLLOW);
    dx *= k; dy *= k;
    const d = Math.hypot(dx, dy), m = PAD_MAX * dt;
    if (d > m) { dx *= m / d; dy *= m / d; }
    pad.x += dx; pad.y += dy;
  }
  pad.x = clamp(pad.x, b.x0, b.x1); pad.y = clamp(pad.y, b.y0, b.y1);
  pad.vx = (pad.x - x0) / dt; pad.vy = (pad.y - y0) / dt;
  // 打撃用の速度：ここ数ミリ秒の平均（瞬間値のブレを抑える）
  const a = 1 - Math.exp(-dt / 0.012);
  pad.hvx += (pad.vx - pad.hvx) * a; pad.hvy += (pad.vy - pad.hvy) * a;
  return { x0, y0 };
}

function capSpeed(pk) {
  const sp = Math.hypot(pk.vx, pk.vy);
  if (sp > PUCK_MAX) { pk.vx *= PUCK_MAX / sp; pk.vy *= PUCK_MAX / sp; }
}

/* パドルとパックの衝突応答（パドルは重さ無限） */
function bounceOffPad(pk, pad, nx, ny, ev, p) {
  // 速い方の速度を使う：振り抜いた瞬間の勢いを取りこぼさない
  const vpx = Math.abs(pad.vx) + Math.abs(pad.vy) > Math.abs(pad.hvx) + Math.abs(pad.hvy) ? pad.vx : pad.hvx;
  const vpy = Math.abs(pad.vx) + Math.abs(pad.vy) > Math.abs(pad.hvx) + Math.abs(pad.hvy) ? pad.vy : pad.hvy;
  const rvx = pk.vx - vpx, rvy = pk.vy - vpy;
  const vn = rvx * nx + rvy * ny;
  if (vn < 0) {
    pk.vx -= (1 + PAD_E) * vn * nx;
    pk.vy -= (1 + PAD_E) * vn * ny;
    capSpeed(pk);
    if (-vn > 40) ev.push({ type: 'hit', p, speed: -vn, x: pk.x - nx * PUCK_R, y: pk.y - ny * PUCK_R });
  }
}

/* 壁・ゴールポストとの衝突 */
function collideWalls(pk, ev) {
  let hit = 0;
  if (pk.x < PUCK_R) { pk.x = PUCK_R; if (pk.vx < 0) { hit = Math.max(hit, -pk.vx); pk.vx = -pk.vx * WALL_E; pk.vy *= WALL_T; } }
  if (pk.x > W - PUCK_R) { pk.x = W - PUCK_R; if (pk.vx > 0) { hit = Math.max(hit, pk.vx); pk.vx = -pk.vx * WALL_E; pk.vy *= WALL_T; } }
  const inMouth = pk.x > GX0 && pk.x < GX1;
  if (!inMouth) {
    if (pk.y < PUCK_R) { pk.y = PUCK_R; if (pk.vy < 0) { hit = Math.max(hit, -pk.vy); pk.vy = -pk.vy * WALL_E; pk.vx *= WALL_T; } }
    if (pk.y > H - PUCK_R) { pk.y = H - PUCK_R; if (pk.vy > 0) { hit = Math.max(hit, pk.vy); pk.vy = -pk.vy * WALL_E; pk.vx *= WALL_T; } }
  } else {
    // ゴールの中では、ゴールの左右の幅からはみ出さない
    if (pk.y < 0 || pk.y > H) pk.x = clamp(pk.x, GX0 + PUCK_R * 0.5, GX1 - PUCK_R * 0.5);
  }
  for (const [px, py] of POSTS) {
    const dx = pk.x - px, dy = pk.y - py, d2 = dx * dx + dy * dy;
    if (d2 < PUCK_R * PUCK_R && d2 > 1e-6) {
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
      pk.x = px + nx * PUCK_R; pk.y = py + ny * PUCK_R;
      const vn = pk.vx * nx + pk.vy * ny;
      if (vn < 0) { hit = Math.max(hit, -vn); pk.vx -= (1 + WALL_E) * vn * nx; pk.vy -= (1 + WALL_E) * vn * ny; }
    }
  }
  if (hit > 80) ev.push({ type: 'wall', speed: hit, x: pk.x, y: pk.y });
}

/* パックを dt 秒動かす。パドルとの衝突は「連続衝突判定」で、速くてもすり抜けない */
function stepPuck(s, dt, prev, ev, ghost = -1) {
  const pk = s.puck;
  // 最初に当たるパドルを探す（パドルもこのステップ中に動いている前提で、相対運動で解く）
  let best = 1.01, bp = -1;
  for (let p = 0; p < 2; p++) {
    if (p === ghost) continue;
    const pad = s.pads[p], a0x = prev[p].x0, a0y = prev[p].y0;
    const d0x = pk.x - a0x, d0y = pk.y - a0y;
    const Dx = pk.vx * dt - (pad.x - a0x), Dy = pk.vy * dt - (pad.y - a0y);
    const c = d0x * d0x + d0y * d0y - RSUM * RSUM;
    if (c < 0) { if (best > 0) { best = 0; bp = p; } continue; }
    const a = Dx * Dx + Dy * Dy;
    if (a < 1e-9) continue;
    const b = 2 * (d0x * Dx + d0y * Dy);
    if (b >= 0) continue; // 離れていく
    const disc = b * b - 4 * a * c;
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t >= 0 && t <= 1 && t < best) { best = t; bp = p; }
  }

  if (bp >= 0) {
    const pad = s.pads[bp], a0 = prev[bp];
    const t = best;
    pk.x += pk.vx * dt * t; pk.y += pk.vy * dt * t;
    const hx = a0.x0 + (pad.x - a0.x0) * t, hy = a0.y0 + (pad.y - a0.y0) * t;
    let nx = pk.x - hx, ny = pk.y - hy, d = Math.hypot(nx, ny);
    if (d < 1e-6) { nx = 0; ny = bp === 0 ? -1 : 1; d = 1; }
    nx /= d; ny /= d;
    bounceOffPad(pk, pad, nx, ny, ev, bp);
    const rest = dt * (1 - t);
    pk.x += pk.vx * rest; pk.y += pk.vy * rest;
  } else {
    pk.x += pk.vx * dt; pk.y += pk.vy * dt;
  }

  // ステップ終わりの重なり解消（パドルが追いかけて重なった場合など）
  for (let p = 0; p < 2; p++) if (p !== ghost) separate(s, p, ev);
  collideWalls(pk, ev);
  // 壁とパドルに挟まれたら、パドルの方を押し戻す
  for (let p = 0; p < 2; p++) {
    if (p === ghost) continue;
    const pad = s.pads[p];
    const dx = pk.x - pad.x, dy = pk.y - pad.y, d = Math.hypot(dx, dy);
    if (d < RSUM && d > 1e-6) {
      const b = padBounds(p);
      pad.x = clamp(pk.x - dx / d * RSUM, b.x0, b.x1);
      pad.y = clamp(pk.y - dy / d * RSUM, b.y0, b.y1);
      // パドルも動けない（センターラインや壁際）ときは、パックを壁沿いに滑らせて逃がす
      const ex = pk.x - pad.x, ey = pk.y - pad.y;
      if (ex * ex + ey * ey < RSUM * RSUM - 0.5) {
        const alongY = Math.sqrt(Math.max(0, RSUM * RSUM - ex * ex)) + 0.1;
        const alongX = Math.sqrt(Math.max(0, RSUM * RSUM - ey * ey)) + 0.1;
        const ny = pad.y + (ey >= 0 ? alongY : -alongY);
        const nx = pad.x + (ex >= 0 ? alongX : -alongX);
        if (Math.abs(ny - pk.y) <= Math.abs(nx - pk.x) && ny > PUCK_R && ny < H - PUCK_R) pk.y = ny;
        else if (nx > PUCK_R && nx < W - PUCK_R) pk.x = nx;
        else pk.y = ny;
      }
    }
  }
}

function separate(s, p, ev) {
  const pk = s.puck, pad = s.pads[p];
  let nx = pk.x - pad.x, ny = pk.y - pad.y;
  const d = Math.hypot(nx, ny);
  if (d >= RSUM) return;
  if (d < 1e-6) { nx = 0; ny = p === 0 ? -1 : 1; } else { nx /= d; ny /= d; }
  pk.x = pad.x + nx * RSUM; pk.y = pad.y + ny * RSUM;
  bounceOffPad(pk, pad, nx, ny, ev, p);
}

/* 1ステップ進める。inputs[p] = { active, x, y, direct? }（盤面座標）。発生したイベントの配列を返す
   opt.goals = false のとき：ゴール判定をしない（オンライン対戦で、パックの担当でない側）。
   パックがゴールの奥に入っても、担当側からの知らせが来るまでゴールの口で止めておく */
export function step(s, inputs, dt, opt) {
  const judgeGoals = !opt || opt.goals !== false;
  const ev = [];
  s.tick++;
  const prev = [movePad(s.pads[0], 0, inputs[0], dt), movePad(s.pads[1], 1, inputs[1], dt)];

  if (s.phase === 'count') {
    s.timer -= dt;
    // カウント中もパドルは動かせる。パックに触れないよう押しのけるだけ
    for (let p = 0; p < 2; p++) {
      const pad = s.pads[p], pk = s.puck, dx = pad.x - pk.x, dy = pad.y - pk.y, d = Math.hypot(dx, dy);
      if (d < RSUM && d > 1e-6) { const b = padBounds(p); pad.x = clamp(pk.x + dx / d * RSUM, b.x0, b.x1); pad.y = clamp(pk.y + dy / d * RSUM, b.y0, b.y1); }
    }
    if (s.timer <= 0) { s.phase = 'play'; s.timer = 0; ev.push({ type: 'start' }); }
    return ev;
  }

  if (s.phase === 'goal') {
    s.timer -= dt;
    if (s.timer <= 0) {
      if (s.winner >= 0) { s.phase = 'over'; ev.push({ type: 'over', winner: s.winner }); }
      else { s.phase = 'play'; placePuck(s, s.server); ev.push({ type: 'serve', p: s.server }); }
    }
    return ev;
  }

  if (s.phase !== 'play') return ev;

  const pk = s.puck;
  // opt.ghost：このパドルはパックに当たらない（担当でない側の予測では、相手のパドルとの衝突は担当に任せる）
  stepPuck(s, dt, prev, ev, opt && opt.ghost != null ? opt.ghost : -1);
  const f = Math.exp(-FRICTION * dt);
  pk.vx *= f; pk.vy *= f;
  if (Math.abs(pk.vx) + Math.abs(pk.vy) < 1.5) { pk.vx = 0; pk.vy = 0; }

  // ゴール判定：パックの中心がゴールラインを越えて奥へ入ったら得点
  const deep = PUCK_R * 0.4;
  let scorer = -1;
  if (pk.y < -deep) scorer = 0;          // 上のゴール → 下のプレイヤー0の得点
  else if (pk.y > H + deep) scorer = 1;  // 下のゴール → 上のプレイヤー1の得点
  if (scorer >= 0) {
    if (judgeGoals) {
      applyGoal(s, scorer);
      ev.push({ type: 'goal', scorer, score: s.score.slice() });
    } else {
      pk.y = scorer === 0 ? -deep : H + deep; pk.vx = 0; pk.vy = 0;
    }
  }
  return ev;
}

/* 得点を記録して「得点後の待ち時間」に入る（オンラインでは相手から知らせが来たときにも呼ぶ）
   score を渡すと、その値に合わせる（担当側の記録を正とする） */
export function applyGoal(s, scorer, score) {
  if (score) s.score = score.slice(); else s.score[scorer]++;
  s.lastScorer = scorer;
  s.server = 1 - scorer;                 // 決められた側がサーブ
  s.winner = s.score[0] >= WIN_SCORE ? 0 : s.score[1] >= WIN_SCORE ? 1 : -1;
  s.phase = 'goal'; s.timer = GOAL_PAUSE;
  s.puck.vx = 0; s.puck.vy = 0;
}

/* パドルを無視して、パックだけを dt 秒進める（壁・摩擦あり、ゴール判定なし）
   受け取ったパックの状態を「今この瞬間」まで進めて、通信の遅れを埋めるのに使う */
export function advanceFree(pk, dt) {
  const n = Math.min(240, Math.ceil(Math.max(0, dt) * 240));
  if (!n) return pk;
  const h = dt / n, ev = [], f = Math.exp(-FRICTION * h), deep = PUCK_R * 0.4;
  for (let i = 0; i < n; i++) {
    pk.x += pk.vx * h; pk.y += pk.vy * h;
    collideWalls(pk, ev);
    pk.vx *= f; pk.vy *= f;
    if (pk.y < -deep) { pk.y = -deep; pk.vx = pk.vy = 0; }
    if (pk.y > H + deep) { pk.y = H + deep; pk.vx = pk.vy = 0; }
  }
  return pk;
}

export const CONST = { W, H, PUCK_R, PAD_R, GOAL_W, WIN_SCORE, PUCK_MAX, GOAL_PAUSE, COUNTDOWN };
