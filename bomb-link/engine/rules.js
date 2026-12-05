/* BOMB LINK：解除ルール（マニュアルの中身そのもの）
   ここが唯一の「正解の決め方」。爆弾の判定（state.js）とマニュアルの文章（manual.js）の両方がここを使うので、
   マニュアルと実際の正解が食い違うことはない。ルールを変えたら RULES_VERSION を上げる（同じシードでも別の問題になるため）。 */

export const RULES_VERSION = 1;

/* ---------- 色 ---------- */
export const WIRE_COLORS = ['red', 'blue', 'yellow', 'white', 'black', 'green'];
export const COLOR_NAME = { red: '赤', blue: '青', yellow: '黄', white: '白', black: '黒', green: '緑' };
export const COLOR_HEX = { red: '#e5484d', blue: '#3b82f6', yellow: '#f5c518', white: '#ecebe6', black: '#1d1d22', green: '#2fb36b' };

/* ---------- 爆弾の側面情報 ---------- */
const VOWELS = /[AEU]/;   // シリアルには I と O を使わない（1・0と見分けにくいため）
export function facts(bomb) {
  const last = +bomb.serial[bomb.serial.length - 1];
  return {
    serialOdd: last % 2 === 1,
    serialVowel: VOWELS.test(bomb.serial),
    batteries: bomb.batteries,
    lamp: bomb.lamp,
  };
}

/* ---------- モジュールA：ワイヤー ----------
   上から数えて何本目を切るか。本数ごとの表を上から順に見て、最初に当てはまった行に従う。 */
const has = (w, c) => w.includes(c);
const count = (w, c) => w.filter(x => x === c).length;
export const WIRE_RULES = {
  3: [
    { id: '3a', text: '緑のワイヤーがある → いちばん上の緑を切る', when: w => has(w, 'green'), cut: w => w.indexOf('green') },
    { id: '3b', text: 'シリアル番号の最後の数字が奇数 → 1本目を切る', when: (w, f) => f.serialOdd, cut: () => 0 },
    { id: '3c', text: '赤と青が両方ある → 3本目を切る', when: w => has(w, 'red') && has(w, 'blue'), cut: () => 2 },
    { id: '3d', text: 'どれにも当てはまらない → 2本目を切る', when: () => true, cut: () => 1 },
  ],
  4: [
    { id: '4a', text: '黒が2本以上ある → いちばん下の黒を切る', when: w => count(w, 'black') >= 2, cut: w => w.lastIndexOf('black') },
    { id: '4b', text: '電池が2個以上ある → 1本目を切る', when: (w, f) => f.batteries >= 2, cut: () => 0 },
    { id: '4c', text: '黄色がない → 4本目を切る', when: w => !has(w, 'yellow'), cut: () => 3 },
    { id: '4d', text: 'どれにも当てはまらない → いちばん上の黄色を切る', when: () => true, cut: w => w.indexOf('yellow') },
  ],
  5: [
    { id: '5a', text: '1本目と5本目が同じ色 → 3本目を切る', when: w => w[0] === w[4], cut: () => 2 },
    { id: '5b', text: '白がちょうど1本 → その白を切る', when: w => count(w, 'white') === 1, cut: w => w.indexOf('white') },
    { id: '5c', text: 'ランプが点灯していて、赤がある → いちばん上の赤を切る', when: (w, f) => f.lamp && has(w, 'red'), cut: w => w.indexOf('red') },
    { id: '5d', text: 'どれにも当てはまらない → 4本目を切る', when: () => true, cut: () => 3 },
  ],
  6: [
    { id: '6a', text: '6本とも色がちがう → 2本目を切る', when: w => new Set(w).size === 6, cut: () => 1 },
    { id: '6b', text: '青がない → 5本目を切る', when: w => !has(w, 'blue'), cut: () => 4 },
    { id: '6c', text: 'シリアル番号に A・E・U のどれかがある → いちばん下の青を切る', when: (w, f) => f.serialVowel, cut: w => w.lastIndexOf('blue') },
    { id: '6d', text: 'どれにも当てはまらない → 6本目を切る', when: () => true, cut: () => 5 },
  ],
};
export function solveWires(mod, f) {
  const rules = WIRE_RULES[mod.wires.length];
  for (const r of rules) if (r.when(mod.wires, f)) return { rule: r.id, cut: r.cut(mod.wires, f) };
  return null;
}

/* ---------- モジュールB：記号 ----------
   4つの記号を、マニュアルの「記号の数値表」の数の順に押す。
   シリアル番号の最後の数字が偶数なら表A、奇数なら表B。電池が2個以上なら大きい順、それ以外は小さい順。 */
export const GLYPH_COUNT = 20;
export const SYMBOL_TABLE = {
  A: [14, 3, 19, 8, 11, 1, 17, 6, 20, 9, 2, 15, 12, 5, 18, 7, 10, 16, 4, 13],
  B: [6, 17, 2, 13, 20, 9, 4, 15, 1, 11, 18, 7, 3, 16, 10, 19, 5, 12, 14, 8],
};
export function solveSymbols(mod, f) {
  const table = f.serialOdd ? 'B' : 'A';
  const desc = f.batteries >= 2;
  const vals = mod.glyphs.map(g => SYMBOL_TABLE[table][g]);
  const order = [0, 1, 2, 3].sort((a, b) => desc ? vals[b] - vals[a] : vals[a] - vals[b]);
  return { rule: table + (desc ? '↓' : '↑'), order };
}

/* ---------- モジュールC：カラーボタン ----------
   点滅した色を、対応表で別の色に置きかえて、同じ順に押す。
   電池の数で表を選び、ランプが点灯していたら1つ右の表を使う（いちばん右なら左端へ）。 */
export const BUTTON_COLORS = ['red', 'blue', 'yellow', 'green'];
export const COLOR_TABLES = [
  { label: '電池 0〜1個', map: { red: 'blue', blue: 'yellow', yellow: 'green', green: 'red' } },
  { label: '電池 2〜3個', map: { red: 'green', blue: 'red', yellow: 'blue', green: 'yellow' } },
  { label: '電池 4個以上', map: { red: 'yellow', blue: 'green', yellow: 'red', green: 'blue' } },
];
export function colorTableIndex(f) {
  const base = f.batteries <= 1 ? 0 : f.batteries <= 3 ? 1 : 2;
  return f.lamp ? (base + 1) % 3 : base;
}
export function solveColors(mod, f) {
  const t = colorTableIndex(f);
  return { rule: 'T' + t, press: mod.flash.map(c => COLOR_TABLES[t].map[c]) };
}

export const MODULE_NAMES = { wires: 'ワイヤー', symbols: '記号', colors: 'カラーボタン' };
export function solve(mod, bomb) {
  const f = facts(bomb);
  return mod.type === 'wires' ? solveWires(mod, f) : mod.type === 'symbols' ? solveSymbols(mod, f) : solveColors(mod, f);
}
