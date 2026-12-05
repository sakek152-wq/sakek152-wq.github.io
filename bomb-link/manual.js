/* BOMB LINK：解除マニュアル（分析担当の画面）
   文章と表は engine/rules.js のルールから組み立てる。爆弾の中身（配線・記号・点滅・正解）は一切受け取らない。 */

import { WIRE_RULES, SYMBOL_TABLE, COLOR_TABLES, BUTTON_COLORS, COLOR_NAME, COLOR_HEX, MODULE_NAMES, GLYPH_COUNT } from './engine/rules.js';
import { glyphSvg } from './glyphs.js';

const chip = c => `<span class="chip" style="--k:${COLOR_HEX[c]}">${COLOR_NAME[c]}</span>`;

export const MANUAL_TABS = [
  { id: 'start', label: 'はじめに' },
  { id: 'wires', label: 'ワイヤー' },
  { id: 'symbols', label: '記号' },
  { id: 'colors', label: 'カラー' },
];

export function manualHtml(tab) {
  if (tab === 'start') return `
    <h3>分析担当のあなたへ</h3>
    <p>爆弾は相手の画面にしかありません。あなたはこのマニュアルだけを見て、相手に「どれを切るか・押すか」を伝えます。</p>
    <h4>まず相手に聞くこと</h4>
    <ol class="ask">
      <li><b>シリアル番号</b>：最後の数字が奇数か偶数か。A・E・U があるか</li>
      <li><b>電池の数</b>：0〜4個</li>
      <li><b>ランプ</b>：点灯しているか、消えているか</li>
    </ol>
    <p class="note">3回まちがえると爆発します。時間切れでも爆発します。</p>`;

  if (tab === 'wires') return `
    <h3>${MODULE_NAMES.wires}</h3>
    <p>ワイヤーは<b>上から</b>1本目、2本目…と数えます。本数の表を上から順に見て、<b>最初に当てはまった行</b>に従って1本だけ切ります。</p>
    ${Object.entries(WIRE_RULES).map(([n, rules]) => `
      <div class="rtable"><div class="rhead">${n}本のとき</div>
        ${rules.map((r, i) => `<div class="rrow"><i>${i + 1}</i><span>${r.text}</span></div>`).join('')}
      </div>`).join('')}`;

  if (tab === 'symbols') {
    const ids = [...Array(GLYPH_COUNT).keys()];
    return `
    <h3>${MODULE_NAMES.symbols}</h3>
    <p>記号が4つあります。下の表で、記号ごとの<b>数</b>を見つけます。</p>
    <ul class="rules">
      <li>シリアル番号の最後の数字が<b>偶数なら表A</b>、<b>奇数なら表B</b>を使う</li>
      <li>電池が<b>2個以上なら大きい順</b>、<b>1個以下なら小さい順</b>に4つを押す</li>
      <li>まちがえて押しても、それまでに正しく押した分はそのまま残る</li>
    </ul>
    <div class="glyphs">${ids.map(g => `<div class="gcell">${glyphSvg(g, 44)}<span><em>A</em>${SYMBOL_TABLE.A[g]}</span><span><em>B</em>${SYMBOL_TABLE.B[g]}</span></div>`).join('')}</div>`;
  }

  if (tab === 'colors') return `
    <h3>${MODULE_NAMES.colors}</h3>
    <p>ランプが何色かの順で点滅をくり返します。点滅した色を下の表で<b>別の色に置きかえて</b>、同じ順に押します。</p>
    <ul class="rules">
      <li><b>電池の数</b>で表を選ぶ</li>
      <li><b>ランプが点灯していたら、1つ右の表</b>を使う（いちばん右の表なら、いちばん左へ）</li>
      <li>まちがえたら、最初から押し直し</li>
    </ul>
    <div class="ctables">${COLOR_TABLES.map(t => `
      <div class="ctable"><div class="rhead">${t.label}</div>
        <div class="cgrid"><small>点滅</small><small>押す</small>
        ${BUTTON_COLORS.map(c => `${chip(c)}${chip(t.map[c])}`).join('')}</div>
      </div>`).join('')}</div>`;
  return '';
}
