/* ドタバタ料理店：ルール（画面や通信に関係しない部分だけ。Node でもそのまま試せる）

   ■ 世界（world）はホストの端末が持つ。コックの位置だけは各自の端末が持つ（自分のコックは遅れなく動く）
   ■ 持ち物・台の上の物・注文・火事・時間はすべて world の中
   ■ 物（item）： { k: 種類, st: 状態, c: 中身（皿・フライパン・なべ）, p: 進み具合, b: 焦げの進み, f: 燃えるまで }
       k: lettuce tomato meat bun plate pan pot ext
       st: raw cut cooked burnt（食材）／ soup（なべの中が完成） */

import { RECIPES, mapById } from './maps.js';

export const DUR = 90;            // 1回の時間（秒）の基本。選べる長さは DURS
export const DURS = [90, 120, 180];
export const COUNT = 3;           // 始まる前のカウントダウン
const CHOP = 1.6;                 // 切るのにかかる時間（作業ボタンを押している時間）
const COOK = 5;                   // フライパンで焼ける時間
const BOIL = 7;                   // なべが煮える時間
const BURN = 6;                   // 焼けて（煮えて）から焦げるまで
const IGNITE = 4;                 // 焦げてから火が出るまで
const SPREAD = 5;                 // 火が隣へ燃え移る間隔
const PUT_OUT = 1.1;              // 消火にかかる時間
const MAX_ORDERS = 5;
const RUSH = [38, 68];            // ラッシュの時刻（秒）：90秒のとき
// 長さを変えたときのラッシュの時刻（90秒は元のまま）
const rushTimes = dur => dur <= 90 ? RUSH : dur <= 120 ? [45, 88] : [50, 100, 148];
const THROW_SPEED = 9, THROW_MAX = 7;   // 投げた物の速さ（マス/秒）と、届く距離（マス）
const THROW_OVER = 1.5;   // 投げてからこの距離までは、高く飛んでいるので台（カウンター・箱など）を飛び越える。壁（x）は越えない

/* 難しさ：「ふつう」は元のルールのまま（すべて 1 倍）。ほかは時間の長さだけを変える
   life 注文の期限 ／ every 注文の間隔 ／ burn 焦げるまで ／ ignite 火が出るまで ／ rush ラッシュで来る数 */
export const DIFF = {
  easy:   { name: 'やさしい',   life: 1.5, every: 1.35, burn: 1.8, ignite: 1.6, rush: 2 },
  normal: { name: 'ふつう',     life: 1,   every: 1,    burn: 1,   ignite: 1,   rush: 3 },
  hard:   { name: 'むずかしい', life: 0.8, every: 0.8,  burn: 0.7, ignite: 0.8, rush: 4 },
};
const D = w => DIFF[w.diff] || DIFF.normal;

export const CHOPPABLE = ['lettuce', 'tomato', 'meat', 'mushroom', 'cheese', 'fish'];
const CRATE = { L: 'lettuce', T: 'tomato', M: 'meat', B: 'bun', K: 'mushroom', Z: 'cheese', F: 'fish' };
// スープ：トマト3つ → soup ／ きのこ3つ → msoup
export const isSoup = k => k === 'soup' || k === 'msoup';
const SOUP_OF = { tomato: 'soup', mushroom: 'msoup' };
const PAN_OK = ['meat', 'fish'];
const BELT = { '>': [1, 0], '<': [-1, 0], '^': [0, -1], 'v': [0, 1] };
export const isBelt = t => !!BELT[t];
const SOLID = new Set(['#', 'x', 'L', 'T', 'M', 'B', 'K', 'Z', 'F', 'C', 'S', 'P', 'D', 'W', 'X', 'E', 'm', '>', '<', '^', 'v']);
const BELT_STEP = 0.9;   // ベルトが1マス運ぶ間隔（秒）

/* ---------- 地形 ---------- */
export function parseMap(id) {
  const m = mapById(id);
  const h = m.grid.length, w = m.grid[0].length;
  const base = [], spawn = [], portal = {};
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let c = m.grid[y][x];
    if (c === '1' || c === '2') { spawn[+c - 1] = { x: x + 0.5, y: y + 0.5 }; c = '.'; }
    if (c === 'a' || c === 'b') portal[c] = { x: x + 0.5, y: y + 0.5 };
    base.push(c);
  }
  return { m, w, h, base, spawn, portal };
}

/* その座標のマスの種類（動くカウンターの今の位置も反映） */
export function tileAt(world, x, y) {
  const L = world.L;
  if (x < 0 || y < 0 || x >= L.w || y >= L.h) return 'x';
  const i = y * L.w + x;
  const c = world.cells[i];
  if (c && c.t) return c.t;
  const b = L.base[i];
  return b === 'm' ? '.' : b;
}
export const isSolid = t => SOLID.has(t);
export const isIce = t => t === '~';

/* ---------- 世界をつくる ---------- */
export function createWorld(mapId, seed = 1, diff = 'normal', tut = false, dur = DUR) {
  const L = parseMap(mapId);
  const cells = Array.from({ length: L.w * L.h }, () => null);
  const world = {
    v: 1, map: L.m.id, L, cells,
    phase: 'count', t: -COUNT, served: 0, failed: 0, wrong: 0,
    orders: [], oid: 0, nextOrder: 0, rushDone: 0,
    held: [null, null],
    moveSide: 0, moveAt: L.m.moves ? L.m.moves.every : 0,
    seq: 0, rnd: seed >>> 0 || 1, ev: [], evn: 0, gid: seed, diff: DIFF[diff] ? diff : 'normal', tut: !!tut, money: 0, beltT: 0, darkOn: false, dur: DURS.includes(dur) ? dur : DUR, fly: [], floor: [],
    st: [newStat(), newStat()], gack: 0,
  };
  for (let y = 0; y < L.h; y++) for (let x = 0; x < L.w; x++) {
    const i = y * L.w + x, b = L.base[i];
    if (b === 'm' || b === 'a' || b === 'b') continue;
    if (!isSolid(b)) continue;
    const c = { t: b, item: null, prog: 0, fire: 0 };
    if (b === 'S') c.item = { k: 'pan', c: [], p: 0, b: 0, f: 0 };
    if (b === 'P') c.item = { k: 'pot', c: [], p: 0, b: 0, f: 0 };
    if (b === 'E') c.item = { k: 'ext' };
    cells[i] = c;
  }
  if (L.m.moves) for (const [x, y] of L.m.moves.a) cells[y * L.w + x] = { t: 'm', item: null, prog: 0, fire: 0 };
  return world;
}

function rand(w) { w.rnd = (w.rnd * 1664525 + 1013904223) >>> 0; return w.rnd / 4294967296; }
/* 2人それぞれの活躍（リザルトとMVP用。ルールには関係しない） */
const newStat = () => ({ money: 0, n: 0, cut: 0, pass: 0, fire: 0, take: 0 });
function stat(w, who) { if (who !== 0 && who !== 1) return null; if (!w.st) w.st = [newStat(), newStat()]; return w.st[who]; }
function emit(w, e) { e.id = w.evn = (w.evn || 0) + 1; w.ev.push(e); if (w.ev.length > 30) w.ev.shift(); }

/* ---------- 注文 ---------- */
function addOrder(w) {
  if (w.orders.length >= MAX_ORDERS + (w.rushDone ? 1 : 0)) return;
  const list = w.tut ? ['salad'] : w.L.m.recipes;
  const r = list[Math.floor(rand(w) * list.length)];
  w.orders.push({ id: ++w.oid, r, t0: w.t, life: RECIPES[r].life * D(w).life });
}

/* ---------- 物の判定 ---------- */
export const ingKey = it => isSoup(it.k) ? it.k : `${it.k}:${it.st}`;
const PLATEABLE = new Set(['lettuce:cut', 'tomato:cut', 'bun:raw', 'meat:cooked', 'cheese:cut', 'fish:cooked']);
function canPlate(plate, it) {
  if (!plate || plate.k !== 'plate' || !it) return false;
  if (plate.c.some(x => isSoup(x.k))) return false;
  if (isSoup(it.k)) return plate.c.length === 0;
  const key = ingKey(it);
  return PLATEABLE.has(key) && !plate.c.some(x => x.k === it.k);
}
function plateMatches(plate, r) {
  const need = RECIPES[r].need, have = plate.c.map(ingKey);
  return need.length === have.length && need.every(n => have.includes(n));
}
const potReady = p => p && p.k === 'pot' && p.c.length && isSoup(p.c[0].k);
const panReady = p => p && p.k === 'pan' && p.c.length && p.c[0].st === 'cooked';

/* 手に持っている物 a と、置いてある物 b を合わせる。結果 { hand, cell } を返す（合わせられなければ null） */
function combine(a, b) {
  // 食材 → 皿・フライパン・なべ
  if (a.k !== 'plate' && a.k !== 'pan' && a.k !== 'pot' && a.k !== 'ext') {
    if (b.k === 'plate' && canPlate(b, a)) { b.c.push(strip(a)); return { hand: null, cell: b }; }
    if (b.k === 'pan' && !b.c.length && PAN_OK.includes(a.k) && a.st === 'cut') { b.c.push(strip(a)); b.p = 0; b.b = 0; b.f = 0; return { hand: null, cell: b }; }
    if (b.k === 'pot' && b.c.length < 3 && SOUP_OF[a.k] && a.st === 'cut' && !potReady(b) && !b.c.some(x => x.st === 'burnt') && (!b.c.length || b.c[0].k === a.k)) { b.c.push(strip(a)); b.p = 0; return { hand: null, cell: b }; }
    return null;
  }
  // 皿を持っている → 置いてある食材・フライパン・なべ・皿の中身をのせる
  if (a.k === 'plate') {
    if (b.k === 'pan' && panReady(b) && canPlate(a, b.c[0])) { a.c.push(b.c.pop()); b.p = b.b = b.f = 0; return { hand: a, cell: b }; }
    if (b.k === 'pot' && potReady(b) && canPlate(a, { k: b.c[0].k })) { a.c.push({ k: b.c[0].k }); b.c = []; b.p = b.b = b.f = 0; return { hand: a, cell: b }; }
    if (!['plate', 'pan', 'pot', 'ext'].includes(b.k) && canPlate(a, b)) { a.c.push(strip(b)); return { hand: a, cell: null }; }
    return null;
  }
  // フライパン・なべを持っている → 置いてある皿へ盛る
  if (a.k === 'pan' && b.k === 'plate' && panReady(a) && canPlate(b, a.c[0])) { b.c.push(a.c.pop()); a.p = a.b = a.f = 0; return { hand: a, cell: b }; }
  if (a.k === 'pot' && b.k === 'plate' && potReady(a) && canPlate(b, { k: a.c[0].k })) { b.c.push({ k: a.c[0].k }); a.c = []; a.p = a.b = a.f = 0; return { hand: a, cell: b }; }
  return null;
}
const strip = it => isSoup(it.k) ? { k: it.k } : { k: it.k, st: it.st };

/* ---------- コックの目の前のマス ----------
   t（{x,y}）があれば、それが手の届く台ならそこを使う（各自の端末で選んだ狙い） */
export const REACH = 0.62;   // 体の中心から台のいちばん近い点まで、この距離なら触れる
export const cellDist = (x, y, cx, cy) => Math.hypot(x - Math.max(cx, Math.min(x, cx + 1)), y - Math.max(cy, Math.min(y, cy + 1)));
export function facing(world, x, y, dx, dy, t) {
  if (t && t.x >= 0 && isSolid(tileAt(world, t.x, t.y)) && cellDist(x, y, t.x, t.y) <= REACH + 0.2) return { x: t.x, y: t.y };
  const fx = Math.floor(x + dx * 0.8), fy = Math.floor(y + dy * 0.8);
  if (isSolid(tileAt(world, fx, fy))) return { x: fx, y: fy };
  // 斜めを向いているときは、近いほうの縦・横のマスも見る
  const cx = Math.floor(x), cy = Math.floor(y);
  const cand = Math.abs(dx) >= Math.abs(dy)
    ? [[cx + Math.sign(dx || 1), cy], [cx, cy + Math.sign(dy || 1)]]
    : [[cx, cy + Math.sign(dy || 1)], [cx + Math.sign(dx || 1), cy]];
  for (const [ax, ay] of cand) if (isSolid(tileAt(world, ax, ay))) return { x: ax, y: ay };
  return null;
}
/* 狙う台を選ぶ：向いている方向をいちばん大事にする（自分が狙った台を勝手に変えない）。
   ・手が届き、向きから60度以内の台だけが候補
   ・向きにいちばん合う台を選ぶ。距離は少しだけ見る
   ・「使える台か」と「前に選んだ台か」は、ほぼ同じくらいの台どうしで迷ったときだけ効く
   useful(x, y) → その台でいま何かできるか */
const NOUSE = new Set(['x']);   // x は壁。# はカウンター（狙える）
export function pickTarget(world, ch, prev, useful) {
  const cx = Math.floor(ch.x), cy = Math.floor(ch.y);
  let best = null, bs = 1e9;
  for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
    const t = tileAt(world, xx, yy);
    if (!isSolid(t) || NOUSE.has(t)) continue;
    const d = cellDist(ch.x, ch.y, xx, yy);
    if (d > REACH) continue;
    const vx = xx + 0.5 - ch.x, vy = yy + 0.5 - ch.y, vm = Math.hypot(vx, vy) || 1;
    const dot = (vx * ch.dx + vy * ch.dy) / vm;
    if (dot < 0.5) continue;
    let sc = (1 - dot) * 2 + d * 0.6;
    if (prev && prev.x === xx && prev.y === yy) sc -= 0.06;
    if (useful && useful(xx, yy)) sc -= 0.04;
    if (sc < bs) { bs = sc; best = { x: xx, y: yy }; }
  }
  return best;
}

/* ---------- つかむ・置く（A ボタン） ---------- */
export function grab(world, who, x, y, dx, dy, t) {
  if (world.phase !== 'play') return false;
  // 手が空いていて、目の前（足元）に落ちている物があれば拾う
  if (!world.held[who] && world.floor && world.floor.length) {
    const px = x + dx * 0.55, py = y + dy * 0.55;
    let best = -1, bd = 0.75;
    world.floor.forEach((f, k) => { const d = Math.min(Math.hypot(f.x - px, f.y - py), Math.hypot(f.x - x, f.y - y)); if (d < bd) { bd = d; best = k; } });
    if (best >= 0) { const f = world.floor.splice(best, 1)[0]; world.held[who] = f.it; world.seq++; emit(world, { k: 'take', who, x: Math.floor(f.x), y: Math.floor(f.y) }); return true; }
  }
  const f = facing(world, x, y, dx, dy, t); if (!f) return false;
  const i = f.y * world.L.w + f.x, c = world.cells[i]; if (!c) return false;
  if (c.fire > 0) { emit(world, { k: 'hot', who }); return false; }
  const hand = world.held[who];
  const done = (k, extra) => { world.seq++; emit(world, { k, who, x: f.x, y: f.y, ...extra }); return true; };

  if (!hand) {
    if (CRATE[c.t] && !c.item) { world.held[who] = { k: CRATE[c.t], st: 'raw' }; return done('take'); }
    if (c.t === 'D' && !c.item) { world.held[who] = { k: 'plate', c: [] }; return done('take'); }
    if (c.item) { world.held[who] = c.item; c.item = null; c.prog = 0; return done('take'); }
    return false;
  }
  if (c.t === 'X') {   // ゴミ箱：中身を捨てる（皿・フライパン・なべは空にして手元に残る）
    if (hand.k === 'ext') return false;
    if (['plate', 'pan', 'pot'].includes(hand.k)) { if (!hand.c.length) return false; hand.c = []; hand.p = hand.b = hand.f = 0; }
    else world.held[who] = null;
    return done('trash');
  }
  if (c.t === 'W') {   // 提供口
    if (hand.k !== 'plate' || !hand.c.length) return false;
    const o = world.orders.find(o => plateMatches(hand, o.r));
    if (!o) { world.wrong++; return done('wrong'); }
    world.orders = world.orders.filter(x => x !== o);
    world.served++; world.money = (world.money || 0) + RECIPES[o.r].price; (world.sold || (world.sold = [])).push(o.r); world.held[who] = null;
    { const s = stat(world, who); if (s) { s.n++; s.money += RECIPES[o.r].price; } }
    return done('serve', { r: o.r, price: RECIPES[o.r].price });
  }
  if (c.t === 'D' && !c.item) return false;
  if (!c.item) {
    if ((c.t === 'S' || c.t === 'P') && hand.k !== (c.t === 'S' ? 'pan' : 'pot')) return false;   // コンロには道具だけ
    if (hand.k === 'plate') hand.by = who;   // 誰がのせた皿か（ベルトで売れたときの手柄）
    c.item = hand; c.prog = 0; world.held[who] = null;
    return done('put');
  }
  const r = combine(hand, c.item);
  if (!r) return false;
  world.held[who] = r.hand; c.item = r.cell; c.prog = 0;
  return done('plate');
}

/* ---------- 投げる（食材だけ） ----------
   向いている方へ飛び、最初にぶつかった台に置かれる（皿・フライパン・なべに入るものは入る）。
   置けないときは手前の床に落ちる。途中で手が空いているコックに当たると、その人がキャッチする */
export const THROWABLE = it => !!it && !['plate', 'pan', 'pot', 'ext'].includes(it.k);
export function throwItem(world, who, x, y, dx, dy) {
  if (world.phase !== 'play') return false;
  const it = world.held[who]; if (!THROWABLE(it)) return false;
  const m = Math.hypot(dx, dy) || 1;
  world.held[who] = null;
  (world.fly || (world.fly = [])).push({ it, x, y, dx: dx / m, dy: dy / m, d: 0, who });
  world.seq++; emit(world, { k: 'throw', who });
  return true;
}
/* 投げたらどこに落ちるか（stepFly と同じ飛び方を、世界を変えずになぞる）。
   返り値 { pts: [{x,y}...]（線を描く点。ワープで途切れるところは null）, x, y, k }
   k: 'catch'（相手が受け取る）'land'（台にのる）'trash'（ゴミ箱）'floor'（床に落ちる） */
export function predictThrow(w, who, x, y, dx, dy, chefs) {
  const it = w.held[who]; if (!THROWABLE(it)) return null;
  const m = Math.hypot(dx, dy) || 1, f = { x, y, dx: dx / m, dy: dy / m, d: 0, warp: null };
  const pts = [{ x, y }], h = 1 / 60, step = THROW_SPEED * h;
  for (let n = 0; n < 2000; n++) {
    const px = f.x, py = f.y;
    f.x += f.dx * step; f.y += f.dy * step; f.d += step;
    if (n % 3 === 2) pts.push({ x: f.x, y: f.y });
    const ci = chefs ? chefs.findIndex((ch, k) => ch && k !== who && !w.held[k] && Math.hypot(ch.x - f.x, ch.y - f.y) < 0.5) : -1;
    if (ci >= 0) { pts.push({ x: f.x, y: f.y }); return { pts, x: f.x, y: f.y, k: 'catch' }; }
    const tx = Math.floor(f.x), ty = Math.floor(f.y), pt = tileAt(w, tx, ty), P = w.L.portal;
    if ((pt === 'a' || pt === 'b') && P.a && P.b && f.warp !== pt) { const to = P[pt === 'a' ? 'b' : 'a']; f.x = to.x; f.y = to.y; f.warp = pt === 'a' ? 'b' : 'a'; pts.push(null, { x: f.x, y: f.y }); continue; }
    if (pt !== 'a' && pt !== 'b') f.warp = null;
    if (isSolid(pt) && f.d < THROW_OVER && pt !== 'x') continue;
    if (isSolid(pt)) {
      const c = inMap(w, tx, ty) ? w.cells[ty * w.L.w + tx] : null;
      if (c && !c.fire) {
        if (c.t === 'X') return { pts, x: tx + 0.5, y: ty + 0.5, k: 'trash' };
        if (!c.item && !['S', 'P', 'D', 'W'].includes(c.t)) return { pts, x: tx + 0.5, y: ty + 0.5, k: 'land' };
        if (c.item) { const r = combine(JSON.parse(JSON.stringify(it)), JSON.parse(JSON.stringify(c.item))); if (r && r.hand === null) return { pts, x: tx + 0.5, y: ty + 0.5, k: 'land' }; }
      }
      const sp = floorSpot(w, px, py);
      pts.push(sp); return { pts, x: sp.x, y: sp.y, k: 'floor' };
    }
    if (f.d >= THROW_MAX) { pts.push({ x: f.x, y: f.y }); return { pts, x: f.x, y: f.y, k: 'floor' }; }
  }
  return null;
}
const inMap = (w, x, y) => x >= 0 && y >= 0 && x < w.L.w && y < w.L.h;
// 床に落ちる位置：台や壁の上だったら、いちばん近い床のマスへ
function floorSpot(w, x, y) {
  if (!isSolid(tileAt(w, Math.floor(x), Math.floor(y)))) return { x, y };
  let best = null, bd = 1e9;
  const cx = Math.floor(x), cy = Math.floor(y);
  for (let yy = cy - 2; yy <= cy + 2; yy++) for (let xx = cx - 2; xx <= cx + 2; xx++) {
    const t = tileAt(w, xx, yy); if (isSolid(t) || t === 'a' || t === 'b') continue;
    const px = Math.max(xx + 0.3, Math.min(x, xx + 0.7)), py = Math.max(yy + 0.3, Math.min(y, yy + 0.7));
    const d = Math.hypot(px - x, py - y); if (d < bd) { bd = d; best = { x: px, y: py }; }
  }
  return best || { x: Math.floor(x) + 0.5, y: Math.floor(y) + 0.5 };
}
function dropFloor(w, it, x, y) {
  // 壁や台の中に落ちないよう、近くの床に収める
  const sp = floorSpot(w, x, y), fx = sp.x, fy = sp.y;
  (w.floor || (w.floor = [])).push({ it, x: fx, y: fy });
  if (w.floor.length > 12) w.floor.shift();
  w.seq++; emit(w, { k: 'drop', x: Math.floor(fx), y: Math.floor(fy) });
}
function stepFly(w, dt, chefs) {
  if (!w.fly || !w.fly.length) return;
  for (const f of w.fly.slice()) {
    const step = THROW_SPEED * dt, px = f.x, py = f.y;
    f.x += f.dx * step; f.y += f.dy * step; f.d += step;
    // キャッチ
    const ci = chefs.findIndex((ch, k) => ch && k !== f.who && !w.held[k] && Math.hypot(ch.x - f.x, ch.y - f.y) < 0.5);
    if (ci >= 0) { w.held[ci] = f.it; w.fly = w.fly.filter(x => x !== f); w.seq++; emit(w, { k: 'catch', who: ci, by: f.who }); const s = stat(w, f.who); if (s) s.pass++; continue; }
    const tx = Math.floor(f.x), ty = Math.floor(f.y);
    const pt = tileAt(w, tx, ty), P = w.L.portal;
    if ((pt === 'a' || pt === 'b') && P.a && P.b && f.warp !== pt) {
      const to = P[pt === 'a' ? 'b' : 'a']; f.x = to.x; f.y = to.y; f.warp = pt === 'a' ? 'b' : 'a'; w.seq++; emit(w, { k: 'warp', x: tx, y: ty }); continue;
    }
    if (pt !== 'a' && pt !== 'b') f.warp = null;
    if (isSolid(pt) && f.d < THROW_OVER && pt !== 'x') continue;   // 近くの台は飛び越える（壁 x は越えない）
    if (isSolid(pt)) {
      w.fly = w.fly.filter(x => x !== f);
      const c = inMap(w, tx, ty) ? w.cells[ty * w.L.w + tx] : null;   // マップの外は壁（反対側の端の台に出てこないように）
      if (c && !c.fire) {
        if (c.t === 'X') { w.seq++; emit(w, { k: 'trash', who: f.who, x: tx, y: ty }); continue; }
        if (!c.item && !['S', 'P', 'D', 'W'].includes(c.t)) { c.item = f.it; c.prog = 0; w.seq++; emit(w, { k: 'land', x: tx, y: ty }); continue; }
        if (c.item) { const r = combine(f.it, c.item); if (r && r.hand === null) { c.item = r.cell; w.seq++; emit(w, { k: 'land', x: tx, y: ty }); continue; } }
      }
      dropFloor(w, f.it, px, py); continue;
    }
    if (f.d >= THROW_MAX) { w.fly = w.fly.filter(x => x !== f); dropFloor(w, f.it, f.x, f.y); }
  }
}

/* ---------- 毎ステップ ----------
   chefs: [{ x, y, dx, dy, work }]（work = 作業ボタンを押しているか） */
export function step(world, dt, chefs) {
  const w = world;
  if (w.phase === 'count') {
    w.t += dt;
    if (w.t >= 0) { w.t = 0; w.phase = 'play'; addOrder(w); if (!w.tut) addOrder(w); w.nextOrder = w.L.m.every * D(w).every * 0.6; w.seq++; emit(w, { k: 'go' }); }
    return;
  }
  if (w.phase !== 'play') return;
  w.t += dt;
  stepFly(w, dt, chefs);

  // 作業：切る・消火
  chefs.forEach((ch, who) => {
    if (!ch || !ch.work) return;
    const hand = w.held[who];
    if (hand && hand.k === 'ext') {
      // 消火器：目の前2マスまで
      for (let d = 1; d <= 2; d++) {
        const fx = Math.floor(ch.x + ch.dx * (0.8 + (d - 1))), fy = Math.floor(ch.y + ch.dy * (0.8 + (d - 1)));
        const c = w.cells[fy * w.L.w + fx];
        if (c && c.fire > 0) { c.fire = Math.max(0, c.fire - dt / PUT_OUT); if (!c.fire) { w.seq++; emit(w, { k: 'out', x: fx, y: fy, who }); const s = stat(w, who); if (s) s.fire++; } }
      }
      return;
    }
    if (hand) return;
    const f = facing(w, ch.x, ch.y, ch.dx, ch.dy, ch.t); if (!f) return;
    const c = w.cells[f.y * w.L.w + f.x];
    if (!c || c.t !== 'C' || !c.item || c.fire > 0) return;
    const it = c.item;
    if (!CHOPPABLE.includes(it.k) || it.st !== 'raw') return;
    c.prog += dt / CHOP;
    if (c.prog >= 1) { c.prog = 0; it.st = 'cut'; w.seq++; emit(w, { k: 'cut', x: f.x, y: f.y, who }); const s = stat(w, who); if (s) s.cut++; }
  });

  // コンロ：焼く・煮る・焦げる・火が出る
  for (let i = 0; i < w.cells.length; i++) {
    const c = w.cells[i]; if (!c || !c.item) continue;
    const it = c.item, on = c.t === 'S' || c.t === 'P';
    if (!on || (it.k !== 'pan' && it.k !== 'pot') || !it.c.length) continue;
    if (it.k === 'pan') {
      const m = it.c[0];
      if (m.st === 'cut') { it.p += dt / COOK; if (it.p >= 1) { m.st = 'cooked'; it.p = 1; it.b = 0; w.seq++; emit(w, { k: 'done', i }); } }
      else if (m.st === 'cooked') { it.b += dt / (BURN * D(w).burn); if (it.b >= 1) { m.st = 'burnt'; it.f = 0; w.seq++; emit(w, { k: 'burnt', i }); } }
      else if (m.st === 'burnt') { it.f += dt / (IGNITE * D(w).ignite); if (it.f >= 1 && !c.fire) ignite(w, i); }
    } else {
      const full = it.c.length >= 3;
      if (!potReady(it) && !it.c.some(x => x.st === 'burnt')) {
        if (full) { it.p += dt / BOIL; if (it.p >= 1) { it.c = [{ k: SOUP_OF[it.c[0].k] || 'soup' }]; it.p = 1; it.b = 0; w.seq++; emit(w, { k: 'done', i }); } }
      } else if (potReady(it)) { it.b += dt / (BURN * D(w).burn); if (it.b >= 1) { it.c = [{ k: 'tomato', st: 'burnt' }]; it.f = 0; w.seq++; emit(w, { k: 'burnt', i }); } }
      else { it.f += dt / (IGNITE * D(w).ignite); if (it.f >= 1 && !c.fire) ignite(w, i); }
    }
  }
  // 火が燃え広がる
  for (let i = 0; i < w.cells.length; i++) {
    const c = w.cells[i]; if (!c || !c.fire) continue;
    c.spread = (c.spread || 0) + dt;
    if (c.spread >= SPREAD) {
      c.spread = 0;
      const x = i % w.L.w, y = Math.floor(i / w.L.w);
      const nb = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([a, b]) => (y + b) * w.L.w + (x + a))
        .filter(j => { const d = w.cells[j]; return d && !d.fire && d.t !== 'W' && d.t !== 'X'; });
      if (nb.length) ignite(w, nb[Math.floor(rand(w) * nb.length)]);
    }
  }

  // 注文：時間切れ・追加・ラッシュ
  // チュートリアル：時間切れ・追加の注文・ラッシュ・終わりはない（1品ずつ）
  if (w.tut) { if (!w.orders.length) { addOrder(w); w.seq++; } return; }
  for (const o of w.orders.slice()) if (w.t - o.t0 > o.life) { w.orders = w.orders.filter(x => x !== o); w.failed++; w.seq++; emit(w, { k: 'expire', r: o.r }); }
  if (w.t >= w.nextOrder) { addOrder(w); w.nextOrder = w.t + w.L.m.every * D(w).every; w.seq++; }
  const RT = rushTimes(w.dur || DUR);
  if (w.rushDone < RT.length && w.t >= RT[w.rushDone]) {
    w.rushDone++; for (let k = 0; k < D(w).rush; k++) addOrder(w);
    w.nextOrder = w.t + w.L.m.every * D(w).every; w.seq++; emit(w, { k: 'rush' });
  }
  if (!w.orders.length && w.t < (w.dur || DUR) - 3) { addOrder(w); w.seq++; }

  // ベルトコンベア：一定の間隔で、のせた物を1マス進める
  w.beltT = (w.beltT || 0) + dt;
  if (w.beltT >= BELT_STEP) { w.beltT -= BELT_STEP; stepBelts(w); }
  // 停電
  const dk = w.L.m.dark;
  if (dk) {
    const on = w.t >= dk.first && ((w.t - dk.first) % dk.every) < dk.len;
    if (on !== !!w.darkOn) { w.darkOn = on; w.seq++; emit(w, { k: on ? 'dark' : 'light' }); }
  }

  // 動くカウンター
  const mv = w.L.m.moves;
  if (mv && w.t >= w.moveAt) {
    w.moveAt += mv.every;
    const from = w.moveSide ? mv.b : mv.a, to = w.moveSide ? mv.a : mv.b;
    const moving = from.map(([x, y]) => w.cells[y * w.L.w + x]);
    from.forEach(([x, y]) => { w.cells[y * w.L.w + x] = null; });
    to.forEach(([x, y], k) => { w.cells[y * w.L.w + x] = moving[k] || { t: 'm', item: null, prog: 0, fire: 0 }; });
    w.moveSide = 1 - w.moveSide; w.seq++; emit(w, { k: 'move' });
  }

  if (w.t >= (w.dur || DUR)) { w.t = w.dur || DUR; w.phase = 'over'; w.seq++; emit(w, { k: 'over' }); }
}

function stepBelts(w) {
  const moves = [];
  for (let i = 0; i < w.cells.length; i++) {
    const c = w.cells[i]; if (!c || !BELT[c.t] || !c.item || c.fire) continue;
    const [dx, dy] = BELT[c.t], x = i % w.L.w + dx, y = Math.floor(i / w.L.w) + dy;
    if (x < 0 || y < 0 || x >= w.L.w || y >= w.L.h) continue;
    const j = y * w.L.w + x, d = w.cells[j]; if (!d || d.fire) continue;
    moves.push([i, j]);
  }
  let moved = false;
  for (const [i, j] of moves) {
    const c = w.cells[i], d = w.cells[j]; if (!c.item) continue;
    if (d.t === 'W') {   // 提供口へ流れ着いた
      const it = c.item, X = j % w.L.w, Y = Math.floor(j / w.L.w);
      const o = it.k === 'plate' && it.c.length ? w.orders.find(o => plateMatches(it, o.r)) : null;
      if (!o) {   // 注文にない物は捨てる（フライパン・なべは中身だけ捨てて、ベルトの端に残す。消火器は残す）
        if (it.k === 'ext') continue;
        if (it.k === 'pan' || it.k === 'pot') { if (!it.c.length) continue; it.c = []; it.p = it.b = it.f = 0; }
        else { c.item = null; c.prog = 0; }
        w.seq++; emit(w, { k: 'trash', who: -1, x: X, y: Y }); continue;
      }
      w.orders = w.orders.filter(x => x !== o); w.served++; w.money = (w.money || 0) + RECIPES[o.r].price; (w.sold || (w.sold = [])).push(o.r); c.item = null; c.prog = 0;
      { const s = stat(w, it.by); if (s) { s.n++; s.money += RECIPES[o.r].price; } }
      w.seq++; emit(w, { k: 'serve', who: -1, x: j % w.L.w, y: Math.floor(j / w.L.w), r: o.r, price: RECIPES[o.r].price }); continue;
    }
    if (d.t === 'X') { c.item = null; w.seq++; emit(w, { k: 'trash', who: -1, x: j % w.L.w, y: Math.floor(j / w.L.w) }); continue; }
    if (d.item || ['S', 'P', 'D'].includes(d.t)) continue;
    d.item = c.item; d.prog = 0; c.item = null; c.prog = 0; moved = true;
  }
  if (moved) w.seq++;
}
/* 停電中か（描画用） */
export const isDark = w => !!w.darkOn;

function ignite(w, i) {
  const c = w.cells[i]; if (!c || c.fire) return;
  c.fire = 1; c.spread = 0; c.prog = 0; w.seq++; emit(w, { k: 'fire', i });
  if (c.item && c.item.f != null) c.item.f = -1e9;   // 一度火が出た焦げは、消したあとまた燃え出さない（ゴミ箱へ）
}

/* ---------- コックの移動（各自の端末で計算） ----------
   ch: { x, y, vx, vy, dx, dy }、inp: { x, y }（スティック -1〜1） */
export const CHEF_R = 0.32, SPEED = 3.7;
export function moveChef(world, ch, inp, dt, other) {
  const ice = isIce(tileAt(world, Math.floor(ch.x), Math.floor(ch.y)));
  const k = ice ? 2.2 : 40;   // ふつうの床はほぼ遅れなし（約25ms）。氷の上だけすべる
  const tx = inp.x * SPEED, ty = inp.y * SPEED;
  ch.vx += (tx - ch.vx) * Math.min(1, k * dt);
  ch.vy += (ty - ch.vy) * Math.min(1, k * dt);
  if (Math.hypot(inp.x, inp.y) > 0.2) { const m = Math.hypot(inp.x, inp.y); ch.dx = inp.x / m; ch.dy = inp.y / m; }
  laneAssist(world, ch, inp, dt);
  // 速いときは細かく分けて動かす（すり抜け防止）
  const n = Math.max(1, Math.ceil(Math.hypot(ch.vx, ch.vy) * dt / (CHEF_R * 0.5)));
  for (let q = 0; q < n; q++) { ch.x += ch.vx * dt / n; ch.y += ch.vy * dt / n; collide(world, ch); }
  if (other) {   // 相手のコックとはぶつかる（押し合う。押される量は少しずつ）
    const ddx = ch.x - other.x, ddy = ch.y - other.y, d = Math.hypot(ddx, ddy), min = CHEF_R * 2;
    if (d > 0.0001 && d < min) { const push = Math.min(min - d, 0.08); ch.x += ddx / d * push; ch.y += ddy / d * push; collide(world, ch); }
  }
  unstick(world, ch);
  // ワープの床：乗った瞬間にもう片方へ（着いた床から一度降りるまでは戻らない）
  const P = world.L.portal, here = tileAt(world, Math.floor(ch.x), Math.floor(ch.y));
  if ((here === 'a' || here === 'b') && P && P.a && P.b) {
    if (ch.warpLock !== here) { const to = P[here === 'a' ? 'b' : 'a']; ch.x = to.x; ch.y = to.y; ch.warpLock = here === 'a' ? 'b' : 'a'; ch.warped = (ch.warped || 0) + 1; }
  } else ch.warpLock = null;
}
// 角よけ・通路の真ん中寄せ：まっすぐ進もうとしているのに、体の端だけが台の角にかかるときは
// 横へ少しずらして通す。入力が斜めのときは何もしない（プレイヤーの操作を優先）
function laneAssist(world, ch, inp, dt) {
  const m = Math.hypot(inp.x, inp.y); if (m < 0.3) return;
  const horiz = Math.abs(inp.x) >= Math.abs(inp.y);
  const main = horiz ? inp.x : inp.y, perp = horiz ? inp.y : inp.x;
  if (Math.abs(perp) > 0.5 * Math.abs(main)) return;
  const s = Math.sign(main), along = horiz ? ch.x : ch.y, across = horiz ? ch.y : ch.x;
  const T = (a, b) => isSolid(horiz ? tileAt(world, a, b) : tileAt(world, b, a));
  const front = Math.floor(along + s * (CHEF_R + 0.25));
  if (front === Math.floor(along)) return;   // まだ次のマスの手前ではない
  const row = Math.floor(across), off = across - (row + 0.5);
  let to = null;
  if (!T(front, row)) {
    const lo = Math.floor(across - CHEF_R + 0.02), hi = Math.floor(across + CHEF_R - 0.02);
    if ((lo !== row && T(front, lo)) || (hi !== row && T(front, hi))) to = row + 0.5;   // 角に肩が当たる → 真ん中へ
  } else if (Math.abs(off) > 0.15) {
    const nb = off > 0 ? row + 1 : row - 1;
    if (!T(front, nb) && !T(Math.floor(along), nb)) to = nb + 0.5;   // 正面は台、となりの列は空いている → そちらへ
  }
  if (to == null) return;
  const d = to - across, mv = Math.sign(d) * Math.min(Math.abs(d), SPEED * 0.9 * m * dt);
  if (horiz) ch.y += mv; else ch.x += mv;
}
// 壁・台とのぶつかり：重なった分だけ、いちばん近い向きへ押し戻す（大きく飛ばされない）。
// 壁に沿ってはすべるように、壁に向かう速さだけを消す
function collide(world, ch) {
  const r = CHEF_R;
  for (let it = 0; it < 4; it++) {
    let moved = false;
    for (let yy = Math.floor(ch.y - r); yy <= Math.floor(ch.y + r); yy++) for (let xx = Math.floor(ch.x - r); xx <= Math.floor(ch.x + r); xx++) {
      if (!isSolid(tileAt(world, xx, yy))) continue;
      const nx = Math.max(xx, Math.min(ch.x, xx + 1)), ny = Math.max(yy, Math.min(ch.y, yy + 1));
      const dx = ch.x - nx, dy = ch.y - ny, d = Math.hypot(dx, dy);
      if (d >= r - 1e-6) continue;
      if (d > 1e-6) {
        const push = r - d; ch.x += dx / d * push; ch.y += dy / d * push;
        const vn = (ch.vx * dx + ch.vy * dy) / d; if (vn < 0) { ch.vx -= vn * dx / d; ch.vy -= vn * dy / d; }
      } else {
        // 体の中心が台の中に入ってしまった（動く台など）：いちばん近い辺の外へ
        const L = ch.x - xx, Rr = xx + 1 - ch.x, T = ch.y - yy, B = yy + 1 - ch.y, m = Math.min(L, Rr, T, B);
        if (m === L) ch.x = xx - r; else if (m === Rr) ch.x = xx + 1 + r; else if (m === T) ch.y = yy - r; else ch.y = yy + 1 + r;
      }
      moved = true;
    }
    if (!moved) break;
  }
}
// それでも台の中にいるとき（動く台に挟まれた等）：となりの床へ、いちばん近い位置に出す
function unstick(world, ch) {
  const cx = Math.floor(ch.x), cy = Math.floor(ch.y);
  if (!isSolid(tileAt(world, cx, cy))) return;
  let best = null, bd = 1e9;
  for (let yy = cy - 1; yy <= cy + 1; yy++) for (let xx = cx - 1; xx <= cx + 1; xx++) {
    if (isSolid(tileAt(world, xx, yy))) continue;
    const px = Math.max(xx + CHEF_R, Math.min(ch.x, xx + 1 - CHEF_R)), py = Math.max(yy + CHEF_R, Math.min(ch.y, yy + 1 - CHEF_R));
    const d = Math.hypot(px - ch.x, py - ch.y); if (d < bd) { bd = d; best = [px, py]; }
  }
  if (!best) for (let yy = cy - 2; yy <= cy + 2; yy++) for (let xx = cx - 2; xx <= cx + 2; xx++) {
    if (isSolid(tileAt(world, xx, yy))) continue;
    const d = Math.hypot(xx + 0.5 - ch.x, yy + 0.5 - ch.y); if (d < bd) { bd = d; best = [xx + 0.5, yy + 0.5]; }
  }
  if (best) { ch.x = best[0]; ch.y = best[1]; ch.vx = ch.vy = 0; }
}

/* ---------- 通信用：送るときは地形（L）を除く ---------- */
export function pack(w) { const { L, ...rest } = w; return rest; }
export function unpack(o) { return { ...o, L: parseMap(o.map) }; }
export const remain = w => Math.max(0, (w.dur || DUR) - Math.max(0, w.t));
