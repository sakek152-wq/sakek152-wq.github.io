/* トップページ＝ふたりの部屋
   ・開くと、いつも同じ部屋（arcade/FUTA）に自動で入る。部屋づくり・合言葉・招待はなし
   ・ゲーム一覧は shared/games.js から作る（ゲームの入れ替えは games.js だけ）
   ・どちらかがゲームを選ぶと current = { game, code, t, by } が書かれ、もう1人の画面も自動でそのゲームへ移動する
     前からあるボードゲーム：選んだ人がゲームのページで部屋をつくり、その部屋コードを hub-bridge.js が current に書く
     新作：この部屋の通信路をそのまま使うので、ここで current を書いてから移動する */

import { connectFirebase } from '../shared/net/firebase.js';
import { makeRoomApi } from '../shared/net/room.js';
import { HOME_CODE as CODE, shown, byId } from '../shared/games.js';
import { ART } from '../shared/shelf-art.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const FRESH = 45e3, BEAT = 15e3, OLD_SEAT = 3 * 864e5, RECENT_PICK = 60 * 6e4;

let room = null, firstCurrent, leaving = false, state = 'conn';
let prevAt = null;   // 前に開いていたとき、どのゲームにいたか（アプリが落ちたときに続きへ戻るため）
const RESUME_MS = 6 * 36e5;
const quitAfter = (d, cur) => d.ctl && d.ctl.s === 'quit' && cur && d.ctl.t >= cur.t;
// 自分が途中で抜けた（落ちた）ゲーム：まだ終わっていなければ、その current を返す
function myResume() {
  const d = room && room.data || {}, cur = d.current;
  if (!prevAt || !cur || cur.game !== prevAt || !byId(cur.game)) return null;
  if (quitAfter(d, cur) || Date.now() - cur.t > RESUME_MS) return null;
  return cur;
}

function toast(t) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
}

/* ---------- ゲーム一覧 ---------- */
function tiles() {
  $('#grid').innerHTML = shown().map(g => `<button class="tile" type="button" data-id="${g.id}" style="--c:${g.color}">
      <div class="thumb">${ART[g.id] || `<div class="art plain" aria-hidden="true">${g.icon || '🎲'}</div>`}</div>
      <div class="tx"><b>${esc(g.title)}</b><span>${esc(g.blurb || '')}</span></div>
    </button>`).join('');
  $('#grid').querySelectorAll('.tile').forEach(b => b.onclick = () => pick(b.dataset.id));
  fit();
}
// 箱絵は 360×210 で描いてあるので、枠の大きさに合わせて縮める
function fit() { document.querySelectorAll('.thumb').forEach(t => t.style.setProperty('--s', t.clientWidth / 360)); }
new ResizeObserver(fit).observe(document.documentElement);

/* ---------- 相手のようす ---------- */
const fresh = s => s && Date.now() - (s.seen || 0) < FRESH;
function renderPal() {
  const el = $('#pal');
  const myName = ls.get('tdName') || '';
  $('#me').innerHTML = myName ? `${esc(myName)} <i>✎</i>` : '';
  $('#me').hidden = !myName;
  if (state === 'conn') { el.className = 'pal'; el.innerHTML = '<span>つないでいます…</span>'; return; }
  if (state === 'err') { el.className = 'pal bad'; el.innerHTML = '<span>オンラインにつながりませんでした</span><button type="button" id="retry">もう一度</button>'; $('#retry').onclick = start; return; }
  const o = room.other, d = room.data || {}, cur = d.current && byId(d.current.game) ? d.current : null;
  // 相手がいまゲーム中（at にゲームの id）：そのゲームへ合流できる
  const inGame = o && o.at && o.at !== 'home' && byId(o.at) && Date.now() - (o.seen || 0) < RECENT_PICK && !quitAfter(d, cur) ? byId(o.at) : null;
  const mine = myResume();
  if (mine) {
    const g = byId(mine.game);
    el.className = 'pal go'; el.innerHTML = `<span>「${esc(g.title)}」の途中です</span><div class="two"><button type="button" id="cont">つづける</button><button type="button" id="stop" class="sub">やめる</button></div>`;
    $('#cont').onclick = () => { prevAt = null; go(mine); };
    $('#stop').onclick = () => {
      prevAt = null;
      room.update({ ctl: { s: 'quit', by: room.uid, name: ls.get('tdName') || '', game: mine.game, t: Date.now() } }).catch(() => {});
      renderPal();
    };
  } else if (o && fresh(o) && (o.at === 'home' || !o.at)) {
    el.className = 'pal on'; el.innerHTML = `<span><b>${esc(o.name)}</b> がいます</span>`;
  } else if (inGame) {
    const c = cur && cur.game === inGame.id ? cur : null;
    el.className = 'pal go'; el.innerHTML = `<span><b>${esc(o.name)}</b> は「${esc(inGame.title)}」にいます</span>${c ? '<button type="button" id="follow">合流する</button>' : ''}`;
    if (c) $('#follow').onclick = () => go(c);
  } else if (o) {
    el.className = 'pal'; el.innerHTML = `<span><b>${esc(o.name)}</b> はまだいません</span>`;
  } else {
    el.className = 'pal'; el.innerHTML = '<span>相手はまだ来ていません</span><button type="button" id="share">URLを送る</button>';
    $('#share').onclick = share;
  }
}

/* ---------- 名前（最初の1回だけ） ---------- */
function askName(again) {
  return new Promise(res => {
    const d = document.createElement('div'); d.className = 'sheet';
    d.innerHTML = `<form class="card"><b>${again ? 'なまえを変える' : 'なまえを入れてね'}</b>
      <input id="nmIn" maxlength="10" autocomplete="nickname" placeholder="なまえ" value="${esc(ls.get('tdName') || '')}">
      <button class="big" type="submit">${again ? '変える' : 'はじめる'}</button>
      ${again ? '<button class="txt" type="button" id="nmX">やめる</button>' : ''}</form>`;
    document.body.appendChild(d);
    const inp = d.querySelector('input'); setTimeout(() => inp.focus(), 50);
    d.querySelector('form').onsubmit = e => {
      e.preventDefault();
      const v = inp.value.trim().slice(0, 10); if (!v) { inp.focus(); return; }
      ls.set('tdName', v); d.remove(); res(v);
    };
    if (again) d.querySelector('#nmX').onclick = () => { d.remove(); res(null); };
  });
}

/* ---------- 部屋に入る ---------- */
async function start() {
  state = 'conn'; renderPal();
  let name = ls.get('tdName');
  if (!name) name = await askName(false);
  try {
    const api = makeRoomApi(await connectFirebase());
    const r = await api.ensure({ code: CODE, game: 'hub', name });
    if (r.error) throw new Error(r.error);
    prevAt = r.prev && r.prev.at && r.prev.at !== 'home' ? r.prev.at : null;
    enter(r.room);
  } catch (e) { state = 'err'; renderPal(); }
}

function enter(r) {
  room = r; firstCurrent = undefined; state = 'in';
  room.onSeats(() => { renderPal(); tidy(); });
  room.onRoom(d => {
    if (!d) return;
    const cur = d.current || null;
    if (firstCurrent === undefined) firstCurrent = cur ? cur.t : null;
    else if (cur && cur.t !== firstCurrent && cur.by !== room.uid && byId(cur.game)) { go(cur); return; }
    renderPal();
  });
  renderPal();
  here();
  setInterval(() => { if (document.visibilityState === 'visible' && !leaving) here(); }, BEAT);
  setInterval(renderPal, 10e3);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && room && !leaving) here(); });
}

// 自分の居場所：トップにいる（at: 'home'）／ゲームへ移動した（at: ゲームの id）
const here = () => room && room.touch().catch(() => {});
function away(id) {
  if (!room) return Promise.resolve();
  return Promise.race([room.mark({ at: id, seen: Date.now() }).catch(() => {}), new Promise(r => setTimeout(r, 600))]);
}

// 部屋を作った人だけ：長く使われていない古い席（別の端末・ブラウザの分）を片付ける
let tidied = false;
function tidy() {
  if (tidied || !room || !room.data || room.data.host !== room.uid) return;
  tidied = true;
  room.seats.filter(s => s.uid !== room.uid && Date.now() - (s.seen || s.t || 0) > OLD_SEAT).forEach(s => room.dropSeat(s.uid).catch(() => {}));
}

/* ---------- ゲームへ ---------- */
function urlFor(cur) {
  const g = byId(cur.game); if (!g) return null;
  return g.kind === 'arcade' ? `${g.path}?hub=${CODE}` : `${g.path}?hub=${CODE}#${cur.code}`;
}
function moving(g) {
  leaving = true;
  const d = document.createElement('div'); d.className = 'sheet';
  d.innerHTML = `<div class="card"><b>${esc(g.icon || '')} ${esc(g.title)}</b><span class="mute">へ移動しています…</span></div>`;
  document.body.appendChild(d);
}
async function go(cur) {
  const u = urlFor(cur); if (!u) return;
  moving(byId(cur.game)); await away(cur.game); location.href = u;
}
async function pick(id) {
  const g = byId(id); if (!g) return;
  if (!room) { toast('つないでいます…少し待ってね'); return; }
  moving(g);
  await away(g.id);
  if (g.kind === 'arcade') {
    await room.update({ current: { game: g.id, code: CODE, t: Date.now(), by: room.uid } }).catch(() => {});
    location.href = `${g.path}?hub=${CODE}`;
  } else {
    // ゲームのページで部屋をつくり、その部屋コードを hub-bridge.js がここへ知らせる
    location.href = `${g.path}?hub=${CODE}&make=1`;
  }
}

async function share() {
  const url = location.origin + '/';
  try { if (navigator.share) { await navigator.share({ title: 'ボードゲーム保管庫', text: 'いっしょに遊ぼう！', url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('URLをコピーしました'); } catch (e) { toast(url); }
}

$('#me').onclick = async () => {
  const v = await askName(true);
  if (v && room) room.rename(v).catch(() => {});
  renderPal();
};

// 戻る・切り替えで、このページがキャッシュから表示されたとき（移動中の表示を消す）
addEventListener('pageshow', e => { if (e.persisted) { leaving = false; document.querySelectorAll('.sheet').forEach(x => x.remove()); here(); } });

tiles();
start();
