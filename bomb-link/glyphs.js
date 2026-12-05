/* BOMB LINK：記号（オリジナル。20種類）
   端末によって見え方が変わらないよう、文字ではなく図形（SVG）で描く。
   爆弾担当は形を言葉で説明し、分析担当はマニュアルの同じ図形から探す。 */

const G = [
  '<circle cx="50" cy="50" r="32"/><circle cx="50" cy="50" r="7" class="f"/>',                                   // 0 目玉
  '<path d="M50 14 L86 80 H14 Z"/><path d="M8 58 H92"/>',                                                             // 1 線の入った三角
  '<path d="M50 12 L88 50 L50 88 L12 50 Z"/><path d="M32 32 L68 68 M68 32 L32 68"/>',                                // 2 ひし形にバツ
  '<path d="M64 14 A36 36 0 1 0 64 86 A28 28 0 1 1 64 14 Z"/>',                                                      // 3 三日月
  '<circle cx="50" cy="24" r="9" class="f"/><circle cx="26" cy="70" r="9" class="f"/><circle cx="74" cy="70" r="9" class="f"/>', // 4 三つの点
  '<path d="M8 50 C 22 22, 36 22, 50 50 S 78 78, 92 50"/>',                                                         // 5 波
  '<path d="M50 50 m0 -6 a6 6 0 1 1 -6 6 a12 12 0 1 1 12 12 a20 20 0 1 1 -20 -20 a28 28 0 1 1 28 28"/>',           // 6 うずまき
  '<path d="M50 88 V16 M24 40 L50 14 L76 40 M28 88 H72"/>',                                                           // 7 台つきの上矢印
  '<path d="M20 14 H80 L20 86 H80 Z"/>',                                                                              // 8 砂時計
  '<path d="M8 50 Q50 10 92 50 Q50 90 8 50 Z"/><circle cx="50" cy="50" r="12"/>',                                   // 9 横長の目
  '<circle cx="30" cy="50" r="16"/><path d="M46 50 H90 M76 50 V66 M88 50 V62"/>',                                    // 10 かぎ
  '<path d="M50 10 L61 38 L91 38 L67 56 L76 86 L50 68 L24 86 L33 56 L9 38 L39 38 Z"/>',                              // 11 星
  '<path d="M58 8 L22 54 H48 L40 92 L78 42 H52 Z"/>',                                                                 // 12 いなずま
  '<path d="M50 90 V30 M22 14 V40 Q22 54 50 54 Q78 54 78 40 V14 M50 14 V30"/>',                                       // 13 三つまた
  '<path d="M14 46 L50 14 L86 46 V86 H14 Z"/><circle cx="50" cy="62" r="8" class="f"/>',                              // 14 点のある家
  '<circle cx="50" cy="50" r="36"/><circle cx="50" cy="50" r="20"/>',                                                 // 15 二重丸
  '<circle cx="50" cy="50" r="36"/><path d="M26 26 L74 74 M74 26 L26 74"/>',                                          // 16 丸にバツ
  '<path d="M30 10 V90 M70 10 V90 M30 30 H70 M30 50 H70 M30 70 H70"/>',                                                // 17 はしご
  '<path d="M50 10 L84 50 L50 90 L16 50 Z"/><path d="M16 50 H84"/>',                                                   // 18 線の入ったひし形
  '<path d="M20 70 A16 16 0 0 1 26 40 A22 22 0 0 1 68 32 A16 16 0 0 1 82 66 Z"/>',                                    // 19 雲
];

export function glyphSvg(i, size = 56) {
  return `<svg class="glyph" viewBox="0 0 100 100" width="${size}" height="${size}" aria-hidden="true">${G[i]}</svg>`;
}
export const GLYPH_TOTAL = G.length;
