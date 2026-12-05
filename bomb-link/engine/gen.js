/* BOMB LINK：爆弾の生成
   generateBomb(seed, level) は、同じ引数なら必ず同じ爆弾を返す（問題ID ＝ 版-レベル-シード）。
   作るたびに rules.js のルールで実際に解いてみて、正解がちょうど1つに決まるものだけを採用する。
   ワイヤーは「どのルールで決まるか」をあらかじめ均等に選んでから、それに合う配線を作る（いつも同じルールにならないように）。 */

import { rng } from './rng.js';
import { RULES_VERSION, WIRE_COLORS, WIRE_RULES, GLYPH_COUNT, BUTTON_COLORS, SYMBOL_TABLE, facts, solve } from './rules.js';

const SERIAL_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ0123456789';

/* レベルごとの設定（サバイバルモード：進むほど難しく） */
export function levelConf(level) {
  const n = Math.max(1, level | 0);
  const modules = Math.min(6, 2 + Math.floor((n - 1) / 2));
  const perModule = Math.max(45, 90 - (n - 1) * 5);
  return {
    level: n,
    modules,
    time: modules * perModule,                       // 秒
    maxStrikes: 3,                                   // 3回目のミスで爆発
    wireRange: n <= 2 ? [3, 4] : n <= 4 ? [3, 5] : [3, 6],
    flashLen: Math.min(5, 3 + Math.floor((n - 1) / 3)),
  };
}

export const problemId = b => `v${b.version}-L${b.level}-${b.seed}`;

export function generateBomb(seed, level = 1, recent = []) {
  const R = rng(seed);
  const conf = levelConf(level);
  const bomb = {
    version: RULES_VERSION, seed: seed >>> 0, level: conf.level,
    time: conf.time, maxStrikes: conf.maxStrikes,
    serial: makeSerial(R), batteries: R.int(0, 4), lamp: R.chance(0.5),
    modules: [],
  };
  const f = facts(bomb);
  // モジュールの種類：同じ種類ばかりにならないように
  const kinds = [];
  const pool = R.shuffle(['wires', 'symbols', 'colors']);   // 2個のときも3種類のどれでも出るように
  for (let i = 0; i < conf.modules; i++) kinds.push(i < 3 ? pool[i] : R.pick(pool));
  const order = R.shuffle(kinds);
  const seen = new Set(recent);
  order.forEach((type, i) => {
    let mod = null;
    for (let tries = 0; tries < 50; tries++) {
      const r = rng(R.fork());
      const m = type === 'wires' ? genWires(r, f, conf) : type === 'symbols' ? genSymbols(r) : genColors(r, conf);
      m.id = 'm' + i; m.type = type;
      const sol = solve(m, bomb);
      if (!validate(m, sol)) continue;
      const sig = signature(m, sol);
      if (seen.has(sig) && tries < 49) continue;   // 直近と同じ問題は避ける
      seen.add(sig); mod = m; break;
    }
    bomb.modules.push(mod);
  });
  return bomb;
}

function makeSerial(R) {
  let s = '';
  for (let i = 0; i < 5; i++) s += R.pick(SERIAL_CHARS);
  return s + R.int(0, 9);   // 最後は必ず数字
}

/* ワイヤー：まず「どのルールで決まる問題にするか」を選び、それに合う配線が出るまで作り直す */
function genWires(R, f, conf) {
  const n = R.int(conf.wireRange[0], conf.wireRange[1]);
  const rules = WIRE_RULES[n];
  const target = R.int(0, rules.length - 1);
  for (let k = 0; k < 400; k++) {
    const w = Array.from({ length: n }, () => R.pick(WIRE_COLORS));
    const fired = rules.findIndex(r => r.when(w, f));
    if (fired === target) return { wires: w };
  }
  // 側面情報の都合でそのルールが起こりえないとき（例：奇数でない）は、何でもよい配線にする
  return { wires: Array.from({ length: n }, () => R.pick(WIRE_COLORS)) };
}

function genSymbols(R) {
  return { glyphs: R.sample([...Array(GLYPH_COUNT).keys()], 4) };
}

function genColors(R, conf) {
  return { flash: Array.from({ length: conf.flashLen }, () => R.pick(BUTTON_COLORS)) };
}

/* 正解がちょうど1つに決まり、実際に操作できるか */
export function validate(m, sol) {
  if (!sol) return false;
  if (m.type === 'wires') return Number.isInteger(sol.cut) && sol.cut >= 0 && sol.cut < m.wires.length;
  if (m.type === 'symbols') {
    if (new Set(m.glyphs).size !== 4) return false;
    for (const t of ['A', 'B']) if (new Set(m.glyphs.map(g => SYMBOL_TABLE[t][g])).size !== 4) return false;
    return sol.order.length === 4 && new Set(sol.order).size === 4;
  }
  if (m.type === 'colors') return sol.press.length === m.flash.length && sol.press.every(c => BUTTON_COLORS.includes(c));
  return false;
}

function signature(m, sol) {
  if (m.type === 'wires') return 'w:' + m.wires.join(',');
  if (m.type === 'symbols') return 's:' + m.glyphs.slice().sort((a, b) => a - b).join(',');
  return 'c:' + m.flash.join(',');
}
export const signatures = b => b.modules.map(m => signature(m, solve(m, b)));
