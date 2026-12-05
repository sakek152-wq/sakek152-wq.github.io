/* みんなの部屋：部屋をつくって、ゲームを選ぶ
   ・部屋は Firestore の arcade/{CODE}（game: 'hub'）。最大10人
   ・ホストがゲームを選ぶと current = { game, code, t } が書かれ、ほかの人の画面は自動でそのゲームへ移動する
     既存のボードゲーム：ホストがゲームのページで部屋をつくり、その部屋コードを hub-bridge.js が current に書く
     新作アクション：この部屋の通信路をそのまま使うので、ここで current を書いてから移動する */

import { connectFirebase } from '../shared/net/firebase.js';
import { makeRoomApi, CODE_RE } from '../shared/net/room.js';
import { GAMES, HUB_MAX, byId } from '../shared/games.js';

const $ = s => document.querySelector(s);
const view = $('#view');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const KEY = 'hubRoom';
const ERR = { none: 'その部屋コードは見つかりませんでした', other: 'それはゲームの部屋のコードです。そのゲームの画面から参加してね',
  full: 'この部屋はもう満員です', old: 'その部屋は期限切れです', net: 'オンラインに接続できませんでした。通信を確認してね' };

let api = null, room = null, msg = '', busy = false;
let firstCurrent = undefined;   // 部屋に入ったときにすでにあった current（これには自動で移動しない）

async function getApi() { if (!api) api = makeRoomApi(await connectFirebase()); return api; }

function toast(t) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = t; document.body.appendChild(d);
  setTimeout(() => d.remove(), 2600);
}

/* ---------- 部屋に入る前 ---------- */
function renderForm(code = '') {
  view.innerHTML = `<div class="panel">
    <label>ニックネーム<input id="nm" maxlength="10" autocomplete="nickname" value="${esc(ls.get('tdName') || '')}" placeholder="なまえ"></label>
    <button class="big" id="mk">部屋をつくる</button>
    <div class="or"><span>または</span></div>
    <div class="join"><input id="cd" maxlength="4" autocapitalize="characters" autocomplete="off" placeholder="部屋コード" value="${esc(code)}"><button class="ghost" id="jn">参加</button></div>
    <p class="err" role="status">${esc(msg)}</p>
  </div>`;
  $('#mk').onclick = () => act('create');
  $('#jn').onclick = () => act('join');
  $('#cd').oninput = e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z]/g, ''); };
}

async function act(kind) {
  if (busy) return;
  const name = ($('#nm').value || '').trim().slice(0, 10);
  const code = ($('#cd').value || '').toUpperCase();
  if (!name) { msg = 'ニックネームを入れてね'; renderForm(code); return; }
  if (kind === 'join' && !CODE_RE.test(code)) { msg = '4文字の部屋コードを入れてね'; renderForm(code); return; }
  ls.set('tdName', name);
  busy = true; msg = kind === 'create' ? '部屋をつくっています…' : '参加しています…'; renderForm(code);
  try {
    const a = await getApi();
    const r = kind === 'create' ? await a.create({ game: 'hub', name }) : await a.join({ code, game: 'hub', name, max: HUB_MAX });
    if (r.error) { msg = ERR[r.error] || ERR.none; renderForm(code); return; }
    msg = ''; enter(r.room);
  } catch (e) {
    msg = /permission/i.test(String(e && (e.code || e.message))) ? '部屋に入れませんでした' : ERR.net; renderForm(code);
  } finally { busy = false; }
}

/* ---------- 部屋の中 ---------- */
function enter(r) {
  room = r; firstCurrent = undefined;
  ls.set(KEY, JSON.stringify({ code: r.code, t: Date.now() }));
  if (location.hash.slice(1) !== r.code) history.replaceState(null, '', '#' + r.code);
  room.onSeats(render);
  room.onRoom(d => {
    if (!d) { gone(); return; }
    const cur = d.current || null;
    if (firstCurrent === undefined) firstCurrent = cur ? cur.t : null;
    else if (cur && cur.t !== firstCurrent && !room.isHost) { go(cur); return; }
    render();
  });
  render();
}

function gone() {
  ls.set(KEY, null); room = null;
  msg = 'ホストが部屋を閉じました'; history.replaceState(null, '', location.pathname); renderForm();
}

/* そのゲームへ移動する */
function urlFor(cur) {
  const g = byId(cur.game); if (!g) return null;
  return g.kind === 'arcade' ? `${g.path}?hub=${room.code}` : `${g.path}?hub=${room.code}#${cur.code}`;
}
function go(cur) {
  const u = urlFor(cur); if (!u) return;
  const g = byId(cur.game);
  view.innerHTML = `<div class="panel"><p style="margin:0;text-align:center">${esc(g.icon)} <b>${esc(g.title)}</b> へ移動しています…</p></div>`;
  location.href = u;
}

async function pick(id) {
  const g = byId(id); if (!g || !room || !room.isHost) return;
  if (g.kind === 'arcade') {
    await room.update({ current: { game: g.id, code: room.code, t: Date.now() } }).catch(() => {});
    location.href = `${g.path}?hub=${room.code}`;
  } else {
    // ゲームのページで部屋をつくり、その部屋コードを hub-bridge.js がここへ知らせる
    location.href = `${g.path}?hub=${room.code}&make=1`;
  }
}

function render() {
  if (!room) return;
  const n = room.seats.length, me = room.uid, d = room.data || {};
  const cur = d.current && byId(d.current.game) ? d.current : null;
  const hostName = (room.seats.find(s => s.uid === d.host) || {}).name || 'ホスト';
  const genres = [...new Set(GAMES.map(g => g.genre))];
  view.innerHTML = `
    <div class="panel">
      <div class="code"><div><small>部屋コード</small><b>${esc(room.code)}</b></div><button class="ghost" id="inv">招待リンクを送る</button></div>
      <ul class="members">${room.seats.map(s => `<li class="${s.uid === me ? 'me' : ''}">${esc(s.name || 'だれか')}${s.uid === d.host ? '<em>ホスト</em>' : ''}</li>`).join('')}</ul>
      <p class="mute" style="margin:0;font-size:13px">${n}人がいます（最大${HUB_MAX}人）</p>
    </div>
    ${cur ? `<div class="now" style="margin-top:12px"><span>いま遊んでいるゲーム：<b>${esc(byId(cur.game).title)}</b></span><button class="ghost" id="rejoin">参加する</button></div>` : ''}
    <h2>ゲームを選ぶ</h2>
    ${room.isHost ? '' : `<p class="hint" style="margin:-4px 0 6px">${esc(hostName)}さん（ホスト）が選ぶと、自動で移動します</p>`}
    ${genres.map(gn => `<p class="genre">${esc(gn)}</p><div class="games">${GAMES.filter(g => g.genre === gn).map(g => {
      const ok = n >= g.min && n <= g.max;
      const range = g.min === g.max ? `${g.min}人` : `${g.min}〜${g.max}人`;
      return `<button class="game" data-id="${g.id}" style="--c:${g.color}" ${room.isHost && ok ? '' : 'disabled'}>
        <i>${g.icon}</i><b>${esc(g.title)}</b><span>${esc(g.blurb)}</span><small>${range}${ok ? '' : '（人数が合いません）'}</small></button>`;
    }).join('')}</div>`).join('')}
    <button class="ghost leave" id="lv">部屋を出る</button>`;
  $('#inv').onclick = share;
  $('#lv').onclick = leave;
  if ($('#rejoin')) $('#rejoin').onclick = () => go(cur);
  view.querySelectorAll('.game').forEach(b => b.onclick = () => pick(b.dataset.id));
}

async function share() {
  const url = location.origin + '/room/#' + room.code;
  const text = `ボードゲーム保管庫で遊ぼう！ 部屋コード ${room.code}`;
  try { if (navigator.share) { await navigator.share({ title: 'みんなの部屋', text, url }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); toast('リンクをコピーしました'); } catch (e) { toast(url); }
}

async function leave() {
  const r = room; room = null; ls.set(KEY, null);
  history.replaceState(null, '', location.pathname);
  msg = ''; renderForm();
  try { await r.leave(); } catch (e) {}
}

/* ---------- 起動：招待リンク（#CODE）か、前にいた部屋へ ---------- */
(async () => {
  const hc = location.hash.slice(1).toUpperCase();
  let saved = null; try { saved = JSON.parse(ls.get(KEY) || 'null'); } catch (e) {}
  const name = ls.get('tdName');
  const code = CODE_RE.test(hc) ? hc : (saved && Date.now() - saved.t < 6 * 36e5 ? saved.code : '');
  if (code && name) {
    view.innerHTML = '<p class="mute">部屋に入っています…</p>';
    try {
      const a = await getApi();
      const r = await a.join({ code, game: 'hub', name, max: HUB_MAX });
      if (!r.error) { enter(r.room); return; }
      msg = ERR[r.error] || ERR.none;
    } catch (e) { msg = ERR.net; }
    ls.set(KEY, null);
  }
  renderForm(CODE_RE.test(hc) ? hc : '');
})();
