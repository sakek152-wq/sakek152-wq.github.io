/* BOMB LINK：操作の判定（画面・通信に依存しない）
   apply(bomb, st, action) は状態を1手進め、結果（'ok' | 'strike' | 'solved' | 'defused' | 'exploded' | 'ignored'）を返す。
   操作の記録（log）を最初から順に apply し直せば、まったく同じ状態に戻る（再読み込み・再接続のため）。 */

import { solve } from './rules.js';

export function newState(bomb) {
  const st = { strikes: 0, solved: {}, prog: {}, cut: {}, pressed: {}, log: [], over: null };
  for (const m of bomb.modules) { st.prog[m.id] = 0; st.cut[m.id] = []; st.pressed[m.id] = []; }
  return st;
}

/* action = { m: モジュールID, k: 'cut' | 'sym' | 'col', v: 値 } */
export function apply(bomb, st, action) {
  if (st.over) return 'ignored';
  const mod = bomb.modules.find(x => x.id === action.m);
  if (!mod || st.solved[mod.id]) return 'ignored';
  const sol = solve(mod, bomb);
  let res = 'ignored';

  if (mod.type === 'wires' && action.k === 'cut') {
    if (st.cut[mod.id].includes(action.v)) return 'ignored';
    st.cut[mod.id].push(action.v);
    res = action.v === sol.cut ? 'solved' : 'strike';
  } else if (mod.type === 'symbols' && action.k === 'sym') {
    const done = st.prog[mod.id];
    if (sol.order.slice(0, done).includes(action.v)) return 'ignored';   // もう押してある記号
    if (sol.order[done] === action.v) { st.prog[mod.id]++; st.pressed[mod.id].push(action.v); res = st.prog[mod.id] === 4 ? 'solved' : 'ok'; }
    else res = 'strike';                                                  // 押した記号はそのまま（やり直し不要）
  } else if (mod.type === 'colors' && action.k === 'col') {
    const done = st.prog[mod.id];
    if (sol.press[done] === action.v) { st.prog[mod.id]++; res = st.prog[mod.id] === sol.press.length ? 'solved' : 'ok'; }
    else { st.prog[mod.id] = 0; res = 'strike'; }                         // まちがえたら最初から
  } else return 'ignored';

  st.log.push(action);
  if (res === 'solved') {
    st.solved[mod.id] = true;
    if (bomb.modules.every(m => st.solved[m.id])) { st.over = 'defused'; return 'defused'; }
  }
  if (res === 'strike') {
    st.strikes++;
    if (st.strikes >= bomb.maxStrikes) { st.over = 'exploded'; return 'exploded'; }
  }
  return res;
}

export function replay(bomb, log) {
  const st = newState(bomb);
  for (const a of log) apply(bomb, st, a);
  return st;
}

/* 結果のスコア：解除したモジュール数・残り時間・ミスの少なさ */
export function score(bomb, st, secondsLeft) {
  const solved = Object.keys(st.solved).length;
  return solved * 100 + (st.over === 'defused' ? Math.max(0, Math.round(secondsLeft)) * 2 + (bomb.maxStrikes - 1 - st.strikes) * 50 + bomb.level * 50 : 0);
}
