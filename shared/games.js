/* ゲームセンター：ゲーム一覧の登録簿
   新しいゲームを追加するときは、ここに1つ足し、shared/shelf-art.js と shared/shelf.css に箱絵を足す。
   kind: 'classic' … 既存のボードゲーム（各ゲームが自分の部屋の仕組みを持つ。hub-bridge.js が自動で部屋を作る・入る）
         'arcade'  … 新作アクションゲーム（みんなの部屋の通信路をそのまま使う）
   room: classic のゲームが localStorage に保存している「最後に入った部屋」のキー */

export const GAMES = [
  { id: 'tsuribashi-doubt', title: 'つり橋ダウト', path: '/tsuribashi-doubt/', min: 2, max: 4, kind: 'classic', genre: 'ボードゲーム', color: '#ff6b3d', icon: '🌉', room: 'tdRoom',
    blurb: 'ウソで進んで、ウソを見破る', desc: 'サイコロの目は自分にしか見えない。ウソで進んで、ウソを見破る。ばれたら駒は谷底へ。', tags: ['ハッタリ'] },
  { id: 'futari-spy', title: 'ふたりスパイ', path: '/futari-spy/', min: 2, max: 2, kind: 'classic', genre: 'ボードゲーム', color: '#34b37a', icon: '🕵️', room: 'fsRoom',
    blurb: 'ひと言ヒントで協力', desc: 'ふたりで協力する言葉あてゲーム。ひと言のヒントで、相手に15枚の正解を見つけてもらおう。', tags: ['協力', '言葉あて'] },
  { id: 'kokoro-monosashi', title: 'こころものさし', path: '/kokoro-monosashi/', min: 2, max: 10, kind: 'classic', genre: 'ボードゲーム', color: '#d9453b', icon: '📏', room: 'kmRoom',
    blurb: '数字をたとえで伝え合う', desc: '1〜100の秘密の数字を、お題に沿ったたとえで伝え合って、みんなで小さい順に並べる協力ゲーム。', tags: ['協力', '価値観'] },
  { id: 'todoke-koibumi', title: 'とどけ恋文', path: '/todoke-koibumi/', min: 2, max: 6, kind: 'classic', genre: 'ボードゲーム', color: '#ff5d8f', icon: '💌', room: 'llRoom',
    blurb: '推理と駆け引きのカード戦', desc: '手札は1枚、引いて1枚出すだけ。推理と駆け引きで相手を脱落させ、最後まで恋文を守りぬこう。', tags: ['推理'] },
  { id: 'air-hockey', title: 'エアホッケー', path: '/air-hockey/', min: 2, max: 2, kind: 'arcade', genre: 'アクション', color: '#38c7ff', icon: '🏒',
    blurb: 'パドルではじいてゴール', desc: 'パドルをはじいて、相手のゴールへパックを打ちこもう。先に5点で勝ち。', tags: ['アクション', 'リアルタイム'] },
  { id: 'bomb-link', title: 'BOMB LINK', path: '/bomb-link/', min: 2, max: 2, kind: 'arcade', genre: '協力', color: '#ff4d3d', icon: '💣',
    blurb: '話しながら爆弾を解除', desc: '爆弾は片方の画面に、解除マニュアルはもう片方に。通話で話しながら、2人で爆弾を解除する協力ゲーム。', tags: ['協力', '通話しながら'] },
];

export const HUB_MAX = 10;
export const byId = id => GAMES.find(g => g.id === id);
export const byPath = p => GAMES.find(g => g.path === p || g.path === p + '/');
export const players = g => g.min === g.max ? `${g.min}人` : `${g.min}〜${g.max}人`;
