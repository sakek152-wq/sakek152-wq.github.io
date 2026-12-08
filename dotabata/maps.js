/* ドタバタ料理店：マップと料理
   マップの記号
     .  床            ~  すべる床（氷）        1 2  コックの最初の位置（床）
     #  カウンター（物を1つ置ける）           x  壁（何も置けない）
     L  レタスの箱   T  トマトの箱   M  肉の箱   B  バンズの箱
     C  まな板（作業で切る）
     S  コンロ＋フライパン   P  コンロ＋なべ
     D  お皿（何枚でも取れる）   W  提供口   X  ゴミ箱   E  消火器を置いたカウンター
     m  動くカウンター（moves の2か所を行ったり来たり）
     > < ^ v  ベルトコンベア（矢印の向きに、のせた物が運ばれる。提供口へ流すと自動で提供）
     a b  ワープの床（a に乗ると b へ、b に乗ると a へ。投げた物もワープする）
   マップの dark … 停電（first 秒から every 秒ごとに len 秒、明かりが消える） */

export const RECIPES = {
  salad:  { name: 'サラダ',     icon: '🥗', need: ['lettuce:cut', 'tomato:cut'], life: 50, price: 400 },
  soup:   { name: 'トマトスープ', icon: '🍲', need: ['soup'], life: 55, price: 600 },
  burger: { name: 'ハンバーガー', icon: '🍔', need: ['bun:raw', 'meat:cooked', 'lettuce:cut'], life: 60, price: 800 },
};

export const MAPS = [
  {
    id: 'first', name: 'はじめての厨房', blurb: '2人とも自由に動ける。まずはここから',
    recipes: ['salad', 'soup'], every: 13,
    grid: [
      'x#LT#WW#P#x',
      '#.........#',
      '#.1.....2.#',
      'C...#.#...#',
      'C...#.#...P',
      '#.........#',
      'xX#D#E#D##x',
    ],
  },
  {
    id: 'split', name: 'カウンター分断', blurb: '左は切る係、右は焼いて出す係。受け渡しはカウンター越し',
    recipes: ['salad', 'burger'], every: 13,
    grid: [
      'xLMB#x#SS#WWx',
      '#....#.....#x',
      'C..1.#..2..Dx',
      'C....#.....Dx',
      '#....#.....#x',
      'T....#.....Xx',
      'x#E#x#x#E###x',
    ],
  },
  {
    id: 'moving', name: '動くキッチン', blurb: '真ん中の壁が動き、床もすべる。ハプニングだらけ',
    recipes: ['salad', 'soup', 'burger'], every: 12,
    grid: [
      'xLTMB#WW#SPx',
      '#....m.....#',
      'C.1..m..2..D',
      'C~~~~.~~~~.D',
      '#~~~~m~~~~.#',
      '#....m.....X',
      'x#E##x##E#Px',
    ],
    // 動くカウンター：12秒ごとに、5列目 ⇄ 6列目（間の通り道が入れかわる）
    moves: { every: 12, a: [[5, 1], [5, 2], [5, 4], [5, 5]], b: [[6, 1], [6, 2], [6, 3], [6, 4]] },
  },
  {
    id: 'belt', name: 'ベルトコンベア食堂', blurb: 'ベルトにのせた物は流れていく。完成した皿は提供口まで運ばれる',
    recipes: ['salad', 'burger'], every: 12,
    grid: [
      'xLTMB#SS#Dxx',
      '#..........#',
      'C.1.....2..D',
      'C..........#',
      '#.>>>>>>>>>W',
      '#..........X',
      'x#E#x##x#E#x',
    ],
  },
  {
    id: 'dark', name: '停電キッチン', blurb: 'ときどき明かりが消える。見えるのはコックのまわりだけ',
    recipes: ['salad', 'soup', 'burger'], every: 12,
    dark: { first: 18, every: 24, len: 8 },
    grid: [
      'xLTMB#WW#SPx',
      '#..........#',
      'C.1..##..2.D',
      'C..........D',
      '#...##.....#',
      '#..........X',
      'x#E##P##E#Sx',
    ],
  },
  {
    id: 'warp', name: 'ワープ厨房', blurb: '2つの部屋はワープの床でつながっている。投げた物もワープ',
    recipes: ['salad', 'burger'], every: 13,
    grid: [
      'xLTM#xx#SSWx',
      '#....#x#...W',
      'C.1.a#x#b.2#',
      'C....#x#...D',
      '#....#x#...D',
      'B....#x#...X',
      'x#E##xx##E#x',
    ],
  },
];

export const mapById = id => MAPS.find(m => m.id === id) || MAPS[0];
