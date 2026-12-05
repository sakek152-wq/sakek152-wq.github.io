/* ゲームセンター：ゲーム一覧の登録簿
   新しいゲームを追加するときは、ここに1行足すだけで「部屋からゲームを選ぶ」画面に並ぶ。
   kind: 'classic' … 既存のボードゲーム（各ゲームが自分の部屋の仕組みを持つ。hub-bridge.js が自動で部屋を作る・入る）
         'arcade'  … 新作アクションゲーム（ゲームセンターの部屋の通信路をそのまま使う）
   room: classic のゲームが localStorage に保存している「最後に入った部屋」のキー */

export const GAMES = [
  { id: 'tsuribashi-doubt', title: 'つり橋ダウト', path: '/tsuribashi-doubt/', min: 2, max: 4, kind: 'classic', genre: 'ボードゲーム', color: '#ff6b3d', icon: '🌉', blurb: 'ウソで進んで、ウソを見破る', room: 'tdRoom' },
  { id: 'futari-spy', title: 'ふたりスパイ', path: '/futari-spy/', min: 2, max: 2, kind: 'classic', genre: 'ボードゲーム', color: '#34b37a', icon: '🕵️', blurb: 'ひと言ヒントで協力', room: 'fsRoom' },
  { id: 'kokoro-monosashi', title: 'こころものさし', path: '/kokoro-monosashi/', min: 2, max: 10, kind: 'classic', genre: 'ボードゲーム', color: '#d9453b', icon: '📏', blurb: '数字をたとえで伝え合う', room: 'kmRoom' },
  { id: 'todoke-koibumi', title: 'とどけ恋文', path: '/todoke-koibumi/', min: 2, max: 6, kind: 'classic', genre: 'ボードゲーム', color: '#ff5d8f', icon: '💌', blurb: '推理と駆け引きのカード戦', room: 'llRoom' },
  { id: 'air-hockey', title: 'エアホッケー', path: '/air-hockey/', min: 2, max: 2, kind: 'arcade', genre: 'アクション', color: '#38c7ff', icon: '🏒', blurb: 'パドルではじいてゴール' },
];

export const HUB_MAX = 10;
export const byId = id => GAMES.find(g => g.id === id);
export const byPath = p => GAMES.find(g => g.path === p || g.path === p + '/');
