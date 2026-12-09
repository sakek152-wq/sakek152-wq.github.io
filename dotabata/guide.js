/* ドタバタ料理店：案内（世界を読むだけ。書きかえない）
   ・ボタンのラベル（取る／置く／のせる／出す、切る／消火）と、使えるかどうか
   ・押しても何も起きないときの理由
   ・「次にやること」のひと言と、光らせる台
   ・注文カードの工程の進み具合 */

import { grab, facing, pickTarget, tileAt, isSolid, CHOPPABLE, THROWABLE, isSoup, ingKey } from './sim.js';
import { RECIPES } from './maps.js';

const NAME = { lettuce: 'レタス', tomato: 'トマト', meat: '肉', bun: 'バンズ', soup: 'スープ', mushroom: 'きのこ', cheese: 'チーズ', fish: '魚', msoup: 'きのこスープ' };
const CRATE_OF = { lettuce: 'L', tomato: 'T', meat: 'M', bun: 'B', mushroom: 'K', cheese: 'Z', fish: 'F' };
const SOUP_ING = { soup: 'tomato', msoup: 'mushroom' };
const clone = o => o == null ? o : JSON.parse(JSON.stringify(o));
const idx = (w, x, y) => y * w.L.w + x;
const cellsWhere = (w, f) => { const r = []; for (let i = 0; i < w.cells.length; i++) { const c = w.cells[i]; if (c && f(c, i)) r.push({ x: i % w.L.w, y: Math.floor(i / w.L.w), c }); } return r; };

/* ---------- つかむ・置く を試す（世界の写しで） ---------- */
export function tryGrab(world, who, ch) {
  if (!world.held[who] && world.floor && world.floor.some(fl => Math.min(Math.hypot(fl.x - ch.x - ch.dx * 0.55, fl.y - ch.y - ch.dy * 0.55), Math.hypot(fl.x - ch.x, fl.y - ch.y)) < 0.75)) return { ok: true, label: '拾う', kind: 'take' };
  const t = ch.t || null;
  const f = facing(world, ch.x, ch.y, ch.dx, ch.dy, t);
  if (!f) return { ok: false, label: 'つかむ', why: '目の前に台がない' };
  const i = idx(world, f.x, f.y), c = world.cells[i];
  if (!c) return { ok: false, label: 'つかむ', why: '目の前に台がない', f };
  const w2 = { ...world, cells: world.cells.slice(), held: world.held.map(clone), orders: world.orders.slice(), ev: [], sold: (world.sold || []).slice() };
  w2.cells[i] = clone(c);
  const ok = grab(w2, who, ch.x, ch.y, ch.dx, ch.dy, f);
  const e = w2.ev[w2.ev.length - 1];
  if (ok && e) {
    const label = { take: '取る', put: '置く', plate: 'のせる', trash: '捨てる', serve: '出す', wrong: '出す' }[e.k] || 'つかむ';
    return { ok: true, label, kind: e.k, f, warn: e.k === 'wrong' ? '注文にない料理' : '' };
  }
  return { ok: false, label: world.held[who] ? '置く' : '取る', why: whyNot(world, who, c), f };
}
function whyNot(w, who, c) {
  const h = w.held[who], it = c.item;
  if (c.fire > 0) return '火事で触れない！ 消火器で消そう';
  if (!h) return it ? '' : c.t === 'W' ? '提供口：完成した皿を持って来よう' : c.t === 'X' ? 'ゴミ箱：いらない物を捨てる場所' : 'ここには何もない';
  if (c.t === 'W') return h.k !== 'plate' ? '提供口には皿にのせて出す' : '皿が空っぽ';
  if (c.t === 'X') return h.k === 'ext' ? '消火器は捨てられない' : '空っぽ';
  if ((c.t === 'S' || c.t === 'P') && !it) return c.t === 'S' ? 'コンロにはフライパンだけ置ける' : 'コンロにはなべだけ置ける';
  if (c.t === 'D' && !it) return 'お皿置き場には置けない';
  if (!it) return '';
  // 合わせられない理由
  const raw = h.st === 'raw' && CHOPPABLE.includes(h.k), tgt = it;
  if (tgt.k === 'plate' || h.k === 'plate') {
    const food = h.k === 'plate' ? tgt : h;
    if (food.k === 'meat' && food.st !== 'cooked') return '肉は切って、焼いてからのせる';
    if (food.st === 'raw' && CHOPPABLE.includes(food.k)) return '切ってからのせる';
    if (food.st === 'burnt' || (food.c && food.c.some(x => x.st === 'burnt'))) return '焦げた物はゴミ箱へ';
    if (food.k === 'pot') return 'なべはまだ煮えていない';
    if (food.k === 'pan') return 'フライパンの肉はまだ焼けていない';
    return 'これは一緒にのせられない';
  }
  if (tgt.k === 'pan') return raw ? '肉は切ってから入れる' : h.k === 'meat' ? 'フライパンはいっぱい' : 'フライパンには切った肉だけ';
  if (tgt.k === 'pot') return raw ? 'トマトは切ってから入れる' : h.k === 'tomato' ? 'なべはいっぱい' : 'なべには切ったトマトだけ';
  return 'もう物が置いてある';
}

/* ---------- 狙う台を選ぶ（その台でいま何かできるかを調べて、できる台を優先） ---------- */
export function aimTarget(world, who, ch, prev) {
  const h = world.held[who];
  return pickTarget(world, ch, prev, (x, y) => {
    const i = idx(world, x, y), c = world.cells[i]; if (!c || c.fire > 0) return h && h.k === 'ext' ? !!(c && c.fire > 0) : false;
    if (!h && c.t === 'C' && c.item && CHOPPABLE.includes(c.item.k) && c.item.st === 'raw') return true;
    const w2 = { ...world, cells: world.cells.slice(), held: world.held.map(clone), orders: world.orders.slice(), ev: [], floor: [], sold: (world.sold || []).slice() };
    w2.cells[i] = clone(c);
    const ok = grab(w2, who, ch.x, ch.y, ch.dx, ch.dy, { x, y });
    const e = ok && w2.ev[w2.ev.length - 1];
    return !!e && e.k !== 'wrong';
  });
}

/* ---------- 作業ボタン ---------- */
export function workInfo(world, who, ch) {
  const h = world.held[who];
  if (h && h.k === 'ext') return { ok: true, label: '消火' };
  if (THROWABLE(h)) return { ok: true, label: '投げる' };
  const f = facing(world, ch.x, ch.y, ch.dx, ch.dy, ch.t);
  const c = f && world.cells[idx(world, f.x, f.y)];
  if (c && c.t === 'C' && c.item && CHOPPABLE.includes(c.item.k) && c.item.st === 'raw') return h ? { ok: false, label: '切る', why: '手を空けてから切る' } : { ok: true, label: '切る' };
  return { ok: false, label: '切る' };
}

/* ---------- 歩いて行ける範囲（カウンター分断で使う） ---------- */
function reach(world, x0, y0) {
  const W = world.L.w, H = world.L.h, seen = new Uint8Array(W * H), q = [[Math.floor(x0), Math.floor(y0)]];
  if (isSolid(tileAt(world, q[0][0], q[0][1]))) return seen;
  seen[idx(world, q[0][0], q[0][1])] = 1;
  while (q.length) {
    const [x, y] = q.pop();
    for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + a, ny = y + b; if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = idx(world, nx, ny); if (seen[j] || isSolid(tileAt(world, nx, ny))) continue;
      seen[j] = 1; q.push([nx, ny]);
      // ワープの床はもう片方とつながっている
      const pt = tileAt(world, nx, ny), P = world.L.portal;
      if ((pt === 'a' || pt === 'b') && P && P.a && P.b) { const o = P[pt === 'a' ? 'b' : 'a'], ox = Math.floor(o.x), oy = Math.floor(o.y), k = idx(world, ox, oy); if (!seen[k]) { seen[k] = 1; q.push([ox, oy]); } }
    }
  }
  return seen;
}
const touches = (world, seen, x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const nx = x + a, ny = y + b; return nx >= 0 && ny >= 0 && nx < world.L.w && ny < world.L.h && seen[idx(world, nx, ny)]; });

/* ---------- 次にやること ---------- */
export function nextHint(world, who, ch) {
  if (world.phase !== 'play') return null;
  const h = world.held[who];
  const mine = reach(world, ch.x, ch.y);
  const can = p => touches(world, mine, p.x, p.y);
  const pick = list => list.filter(can);
  const H = (text, cells, needOther) => {
    const ok = pick(cells);
    if (ok.length || !cells.length) return { text, cells: ok };
    // 自分からは届かない：真ん中のカウンターに置いて渡す
    const share = cellsWhere(world, (c, i) => c.t !== 'x' && !c.item && !c.fire && can({ x: i % world.L.w, y: Math.floor(i / world.L.w) }) && reachOther(world, mine, i));
    return h ? { text: THROWABLE(h) ? '相手側で使う：カウンターに置くか、相手に投げて渡そう' : '相手側の台が必要：カウンターに置いて渡そう', cells: share } : { text: needOther || text, cells: [] };
  };
  const fires = cellsWhere(world, c => c.fire > 0);
  if (fires.length) {
    if (h && h.k === 'ext') return H('🔥に向かって「消火」を長押し', fires);
    if (!world.held.some(x => x && x.k === 'ext')) return H(h ? '火事！ 持ち物を置いて消火器を取ろう' : '火事！ 消火器を取ろう', cellsWhere(world, c => c.item && c.item.k === 'ext'));
  }
  const orders = world.orders;
  const plates = cellsWhere(world, c => c.item && c.item.k === 'plate');
  const plateStack = cellsWhere(world, c => c.t === 'D');
  const serveWin = cellsWhere(world, c => c.t === 'W');
  const boardsFree = cellsWhere(world, c => c.t === 'C' && !c.item && !c.fire);
  const matches = p => orders.some(o => { const need = RECIPES[o.r].need, have = p.c.map(ingKey); return need.length === have.length && need.every(n => have.includes(n)); });
  const ready = cellsWhere(world, c => c.item && ((c.item.k === 'pan' && c.item.c[0] && c.item.c[0].st === 'cooked') || (c.item.k === 'pot' && c.item.c[0] && isSoup(c.item.c[0].k))));

  if (h) {
    if (h.st === 'burnt' || (h.c && h.c.some(x => x.st === 'burnt'))) return H('焦げた物はゴミ箱へ', cellsWhere(world, c => c.t === 'X'));
    if (h.k === 'plate') {
      if (h.c.length && matches(h)) {
        const belts = cellsWhere(world, c => '><^v'.includes(c.t) && !c.item);
        return H(belts.length ? '完成！ 提供口へ出すか、ベルトにのせよう' : '完成！ 提供口へ出そう', serveWin.concat(belts.slice(0, 3)));
      }
      const need = neededFor(orders, h.c);
      if (need) {
        if (isSoup(need)) { const pot = ready.filter(r => r.c.item.k === 'pot' && r.c.item.c[0].k === need); return pot.length ? H('なべのスープを皿に盛ろう', pot) : H('スープを煮よう（皿は台に置いておく）', freeCounters(world)); }
        if (need === 'meat:cooked' || need === 'fish:cooked') { const pan = ready.filter(r => r.c.item.k === 'pan' && `${r.c.item.c[0].k}:cooked` === need); if (pan.length) return H(`焼けた${NAME[need.split(':')[0]]}を皿にのせよう`, pan); }
        const src = cellsWhere(world, c => c.item && c.item.k !== 'plate' && `${c.item.k}:${c.item.st}` === need);
        if (src.length) return H(`${NAME[need.split(':')[0]]}を皿にのせよう`, src);
        return H(`${label(need)}がまだ。皿を台に置いて用意しよう`, freeCounters(world));
      }
      return H('この皿は注文にない。ゴミ箱で空にしよう', cellsWhere(world, c => c.t === 'X'));
    }
    if (h.k === 'ext') return H('消火器は台に置いておこう', freeCounters(world));
    if (h.k === 'pan' || h.k === 'pot') {
      const done = h.c[0] && (h.c[0].st === 'cooked' || isSoup(h.c[0].k));
      if (done) return H('皿に盛ろう（台の皿に向かって置く）', plates);
      return H('コンロに戻そう', cellsWhere(world, c => c.t === (h.k === 'pan' ? 'S' : 'P') && !c.item));
    }
    if (h.st === 'raw' && CHOPPABLE.includes(h.k)) return H(`まな板に置いて、${NAME[h.k]}を切ろう`, boardsFree);
    if ((h.k === 'meat' || h.k === 'fish') && h.st === 'cut') return H('フライパンに入れて焼こう', cellsWhere(world, c => c.item && c.item.k === 'pan' && !c.item.c.length));
    const soupOf = { tomato: 'soup', mushroom: 'msoup' }[h.k];
    if (soupOf && h.st === 'cut' && orders.some(o => o.r === soupOf)) {
      const pots = cellsWhere(world, c => c.item && c.item.k === 'pot' && c.item.c.length < 3 && !(c.item.c[0] && (isSoup(c.item.c[0].k) || c.item.c[0].k !== h.k)));
      if (pots.length) return H(`なべに入れよう（あと${3 - pots[0].c.item.c.length}個で煮える）`, pots);
    }
    return H(`${NAME[h.k]}を皿にのせよう`, plates.length ? plates : plateStack);
  }
  // 手が空いている
  const chop = cellsWhere(world, c => c.t === 'C' && c.item && CHOPPABLE.includes(c.item.k) && c.item.st === 'raw');
  if (pick(chop).length) return H('まな板の前で「切る」を長押し', chop);
  const burning = cellsWhere(world, c => c.item && (c.item.k === 'pan' || c.item.k === 'pot') && c.item.b > 0.3 && c.item.c[0] && c.item.c[0].st !== 'burnt');
  if (burning.length) return H('焦げそう！ 皿を持って盛りに行こう', plateStack.length ? plateStack : plates);
  const done = plates.filter(p => p.c.item.c.length && matches(p.c.item));
  if (done.length) return H('完成した皿を提供口へ', done);
  const o = orders[0];
  if (!o) return null;
  for (const need of RECIPES[o.r].need) {
    const st = stage(world, need);
    if (st >= 2) continue;
    if (st === 1) continue;   // 用意している最中
    if (isSoup(need)) { const ing = SOUP_ING[need]; return H(`${NAME[ing]}を箱から取って、切ってなべへ`, cellsWhere(world, c => c.t === CRATE_OF[ing])); }
    const k = need.split(':')[0];
    return H(`${NAME[k]}を箱から取ろう`, cellsWhere(world, c => c.t === CRATE_OF[k]));
  }
  if (ready.length) return H('皿を取って、盛り付けよう', plateStack);
  return H('皿を取って、材料をのせよう', plateStack);
}
function reachOther(world, mine, i) {
  const x = i % world.L.w, y = Math.floor(i / world.L.w);
  return [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => { const nx = x + a, ny = y + b; if (nx < 0 || ny < 0 || nx >= world.L.w || ny >= world.L.h) return false; const t = tileAt(world, nx, ny); return !isSolid(t) && !mine[idx(world, nx, ny)]; });
}
const freeCounters = w => cellsWhere(w, c => c.t === '#' && !c.item && !c.fire).slice(0, 4);
const label = need => isSoup(need) ? NAME[need] : ({ 'lettuce:cut': '切ったレタス', 'tomato:cut': '切ったトマト', 'bun:raw': 'バンズ', 'meat:cooked': '焼いた肉', 'cheese:cut': '切ったチーズ', 'fish:cooked': '焼いた魚' })[need] || need;
function neededFor(orders, have) {
  const hk = have.map(ingKey);
  for (const o of orders) { const need = RECIPES[o.r].need; if (hk.every(k => need.includes(k))) { const miss = need.filter(n => !hk.includes(n)); if (miss.length) return miss[0]; } }
  return null;
}
// その材料が今どこまで進んでいるか（0 まだ／1 用意中／2 できた）
function stage(world, need) {
  const items = [];
  world.cells.forEach(c => { if (c && c.item) items.push(c.item); }); world.held.forEach(h => h && items.push(h));
  let s = 0;
  for (const it of items) {
    if (it.k === 'plate') continue;
    if (isSoup(need)) { const ing = SOUP_ING[need]; if (it.k === 'pot' && it.c.length) s = Math.max(s, it.c[0].k === need ? 2 : it.c[0].k === ing ? 1 : 0); if (it.k === ing && it.st !== 'burnt') s = Math.max(s, 1); continue; }
    const [k, st] = need.split(':');
    if (it.k === 'pan' && it.c[0] && it.c[0].k === k) { s = Math.max(s, it.c[0].st === 'cooked' ? 2 : it.c[0].st === 'cut' ? 1 : 0); continue; }
    if (it.k !== k) continue;
    if (it.st === st) s = 2; else if (it.st !== 'burnt') s = Math.max(s, 1);
  }
  return s;
}

/* ---------- 注文カードの工程（先頭の注文から順に、材料を割り当てる） ---------- */
export const STEPS = {
  salad: [{ k: 'lettuce:raw', need: 'lettuce:cut', how: '切る' }, { k: 'tomato:raw', need: 'tomato:cut', how: '切る' }],
  soup: [{ k: 'tomato:raw', need: 'soup', how: '×3 切→煮' }],
  msoup: [{ k: 'mushroom:raw', need: 'msoup', how: '×3 切→煮' }],
  cburger: [{ k: 'bun:raw', need: 'bun:raw', how: 'そのまま' }, { k: 'meat:raw', need: 'meat:cooked', how: '切→焼' }, { k: 'cheese:raw', need: 'cheese:cut', how: '切る' }],
  fish: [{ k: 'fish:raw', need: 'fish:cooked', how: '切→焼' }],
  burger: [{ k: 'bun:raw', need: 'bun:raw', how: 'そのまま' }, { k: 'meat:raw', need: 'meat:cooked', how: '切→焼' }, { k: 'lettuce:raw', need: 'lettuce:cut', how: '切る' }],
};
export function orderProgress(world) {
  // 使える材料の一覧（皿の上・フライパン・なべの中も）
  const pool = [];
  const add = (key, st) => pool.push({ key, st });
  const scan = it => {
    if (!it) return;
    if (it.k === 'plate') { it.c.forEach(x => add(ingKey(x), 3)); return; }
    if (it.k === 'pan') { if (it.c[0]) add(`${it.c[0].k}:cooked`, it.c[0].st === 'cooked' ? 2 : it.c[0].st === 'cut' ? 1 : 0); return; }
    if (it.k === 'pot') { if (it.c[0]) { const sk = isSoup(it.c[0].k) ? it.c[0].k : it.c[0].k === 'mushroom' ? 'msoup' : 'soup'; add(sk, isSoup(it.c[0].k) ? 2 : it.c[0].st === 'burnt' ? 0 : 1); } return; }
    if (!it.st || it.st === 'burnt') return;
    const map = { 'lettuce:raw': ['lettuce:cut', 1], 'lettuce:cut': ['lettuce:cut', 2], 'tomato:raw': ['tomato:cut', 1], 'tomato:cut': ['tomato:cut', 2], 'meat:raw': ['meat:cooked', 1], 'meat:cut': ['meat:cooked', 1], 'bun:raw': ['bun:raw', 2],
      'cheese:raw': ['cheese:cut', 1], 'cheese:cut': ['cheese:cut', 2], 'fish:raw': ['fish:cooked', 1], 'fish:cut': ['fish:cooked', 1] };
    const m = map[`${it.k}:${it.st}`]; if (m) add(m[0], m[1]);
    if (it.k === 'tomato') add('soup', 1);
    if (it.k === 'mushroom') add('msoup', 1);
  };
  world.cells.forEach(c => c && scan(c.item)); world.held.forEach(scan);
  return world.orders.map(o => STEPS[o.r].map(s => {
    let best = -1, bi = -1;
    pool.forEach((p, i) => { if (p.key === s.need && p.st > best) { best = p.st; bi = i; } });
    if (bi >= 0) pool.splice(bi, 1);
    return Math.max(0, best);
  }));
}
