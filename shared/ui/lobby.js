/* ゲームセンター共通：オンライン対戦のロビー画面
   部屋づくり → 招待リンク → 相手の参加 → WebRTC 接続 → ホストが開始、までを受け持つ。
   ゲーム側は onSession で「つながった相手との通信口（session）」を受け取り、あとはゲームの中身だけ書けばよい。

   const lobby = createLobby({ game: 'air-hockey', title: 'オンライン対戦', mount: document.body,
     onSession(session) { ... },   // ホストが開始したとき・ゲストが開始の知らせを受けたとき
     onBack() { ... } });
   lobby.show(code?)

   session = { me: 0|1, isHost, names: [host, guest], code, peer,
               sendFast(obj), sendSure(obj), onMessage(fn), onState(fn), leave() }
*/

import { connectFirebase } from '../net/firebase.js';
import { makeRoomApi, CODE_RE } from '../net/room.js';
import { createPeer } from '../net/peer.js';
import { makeIceServerGetter } from '../net/turn.js';
import { HUB_MAX } from '../games.js';

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const ERR = {
  none: 'その部屋コードは見つかりませんでした',
  other: 'その部屋は別のゲームの部屋です',
  full: 'その部屋はもう2人そろっています',
  old: 'その部屋は期限切れです。新しく部屋をつくってね',
  setup: 'オンライン機能が準備中です',
  net: 'オンラインに接続できませんでした。通信を確認してね',
  denied: '部屋をつくれませんでした（サーバーの設定待ち）',
};

export function createLobby({ game, title = 'オンライン対戦', mount = document.body, onSession, onBack, testing = null }) {
  const el = document.createElement('section');
  el.className = 'lobby sheet'; el.hidden = true;
  mount.appendChild(el);

  let api = null, room = null, peer = null, session = null, busy = false, msg = '';
  let msgHandler = null, stateHandler = null, pendingStart = null;
  let hubCode = null;   // みんなの部屋から来たとき：その部屋をそのまま使う
  const roomKey = 'arcadeRoom:' + game;

  async function getApi() {
    if (api) return api;
    if (testing && testing.mock) { const m = await import('../net/mock-room.js'); api = m.makeMockRoomApi(); api.getIdToken = null; return api; }
    const be = await connectFirebase();
    api = makeRoomApi(be);
    api.getIdToken = () => be.user.getIdToken();
    return api;
  }

  /* ---------- 画面 ---------- */
  function renderForm(code = '') {
    const name = ls.get('tdName') || '';
    el.innerHTML = `<div class="card lb">
      <button class="back lbBack" type="button">← もどる</button>
      <h2>${esc(title)}</h2>
      <p class="lead">部屋をつくって、招待リンクを友だちに送ろう。</p>
      <label class="fld"><span>ニックネーム</span><input id="lbName" maxlength="10" autocomplete="nickname" value="${esc(name)}" placeholder="なまえ"></label>
      <button class="big" id="lbCreate" type="button">部屋をつくる</button>
      <div class="or"><span>または</span></div>
      <div class="join"><input id="lbCode" maxlength="4" inputmode="latin" autocapitalize="characters" autocomplete="off" placeholder="部屋コード" value="${esc(code)}"><button class="ghost" id="lbJoin" type="button">参加</button></div>
      <p class="err" role="status">${esc(msg)}</p>
    </div>`;
    el.querySelector('.lbBack').onclick = () => { hide(); onBack && onBack(); };
    el.querySelector('#lbCreate').onclick = () => act('create');
    el.querySelector('#lbJoin').onclick = () => act('join');
    const ci = el.querySelector('#lbCode');
    ci.oninput = () => { ci.value = ci.value.toUpperCase().replace(/[^A-Z]/g, ''); };
  }

  function renderRoom() {
    if (!room || el.hidden) return;
    const me = room.uid, seats = room.seats;
    const link = location.origin + location.pathname + '#' + room.code;
    const st = !room.other ? 'wait' : peer && peer.state === 'open' ? 'open' : 'conn';
    const ms = peer && peer.state === 'open' && peer.samples ? Math.round(peer.rtt) : null;
    if (hubCode) {
      // トップから来たとき：部屋コードや席の一覧は出さず、相手とつながるのを待つだけ
      const on = room.other && room.other.name;
      el.innerHTML = `<div class="card lb"><h2>${esc(title)}</h2>
        <p class="net ${st}">${st === 'wait' ? '相手を待っています…' : st === 'conn' ? `${esc(on || '相手')}とつないでいます…` : `${esc(on || '相手')}とつながりました。まもなく始まります`}</p>
        <button class="ghost" id="lbLeave" type="button">← ゲーム一覧へ</button>
        <p class="err" role="status">${esc(msg)}</p></div>`;
      el.querySelector('#lbLeave').onclick = () => leave(true);
      return;
    }
    el.innerHTML = `<div class="card lb">
      <h2>${esc(title)}</h2>
      <div class="code"><small>部屋コード</small><b>${esc(room.code)}</b></div>
      ${hubCode ? '' : '<button class="ghost" id="lbShare" type="button">招待リンクを送る</button>'}
      <ul class="seats">${[0, 1].map(i => {
        const s = seats[i];
        if (!s) return `<li class="empty"><i></i>相手を待っています…</li>`;
        return `<li class="p${i}"><i></i>${esc(s.name || 'だれか')}${s.uid === me ? '<em>あなた</em>' : ''}${i === 0 ? '<em>ホスト</em>' : ''}</li>`;
      }).join('')}</ul>
      <p class="net ${st}">${st === 'wait' ? 'リンクを開いた人が参加すると、自動でつながります'
        : st === 'conn' ? 'つないでいます…' : `つながりました${ms != null ? `（往復 ${ms}ms${peer.relay ? '・中継' : ''}）` : ''}`}</p>
      ${room.isHost
        ? (hubCode ? `<p class="tip">${st === 'open' ? 'まもなく始まります' : ''}</p>` : `<button class="big" id="lbStart" type="button" ${st === 'open' ? '' : 'disabled'}>対戦スタート</button>`)
        : `<p class="tip">${st === 'open' ? 'ホストが始めるのを待っています' : ''}</p>`}
      <button class="ghost" id="lbLeave" type="button">${hubCode ? '← ゲーム一覧へ' : '部屋を出る'}</button>
      <p class="err" role="status">${esc(msg)}</p>
    </div>`;
    if (el.querySelector('#lbShare')) el.querySelector('#lbShare').onclick = async () => {
      const text = `${title}で遊ぼう！ 部屋コード ${room.code}`;
      try { if (navigator.share) { await navigator.share({ title, text, url: link }); return; } } catch (e) { if (e && e.name === 'AbortError') return; }
      try { await navigator.clipboard.writeText(link); flash('リンクをコピーしました'); } catch (e) { flash(link); }
    };
    el.querySelector('#lbLeave').onclick = () => leave(true);
    const sb = el.querySelector('#lbStart');
    if (sb) sb.onclick = () => { if (peer && peer.state === 'open') begin(); };
  }

  function flash(t) { msg = t; if (room) renderRoom(); else renderForm(el.querySelector('#lbCode')?.value || ''); setTimeout(() => { if (msg === t) { msg = ''; } }, 3000); }

  /* ---------- 部屋づくり・参加 ---------- */
  async function act(kind) {
    if (busy) return;
    const name = (el.querySelector('#lbName').value || '').trim().slice(0, 10);
    if (!name) { flash('ニックネームを入れてね'); return; }
    ls.set('tdName', name);
    const code = (el.querySelector('#lbCode').value || '').toUpperCase();
    if (kind === 'join' && !CODE_RE.test(code)) { flash('4文字の部屋コードを入れてね'); return; }
    busy = true; msg = kind === 'create' ? '部屋をつくっています…' : '参加しています…'; renderForm(code);
    try {
      const a = await getApi();
      const r = kind === 'create' ? await a.create({ game, name }) : await a.join({ code, game, name });
      if (r.error) { msg = ERR[r.error] || ERR.none; renderForm(code); return; }
      msg = '';
      enterRoom(r.room);
    } catch (e) {
      const m = String(e && (e.code || e.message) || '');
      msg = /permission/i.test(m) ? ERR.denied : m === 'setup' ? ERR.setup : ERR.net;
      renderForm(code);
    } finally { busy = false; }
  }

  function enterRoom(r) {
    room = r;
    if (!hubCode) {
      ls.set(roomKey, JSON.stringify({ code: r.code, t: Date.now() }));
      if (location.hash.slice(1).toUpperCase() !== r.code) history.replaceState(null, '', '#' + r.code);
    }
    room.onSeats(() => { if (room !== r) return; syncPeer(); if (!session) renderRoom(); });
    syncPeer();
    renderRoom();
  }

  /* 相手がいれば WebRTC をつなぐ。ホストが offer、ゲストが answer */
  function syncPeer() {
    if (!room) return;
    if (!room.other) { if (peer) { peer.close(); peer = null; } return; }
    if (peer) return;
    peer = createPeer({
      role: room.isHost ? 'offer' : 'answer',
      signal: room.signal,
      getIceServers: makeIceServerGetter(api.getIdToken),
      netSim: testing && testing.netSim,
      onState: s => {
        // みんなの部屋から来たときは、つながったらホストが自動で始める
        // （相手がまだゲームを続けていれば、相手から 'hi' が届くので、そちらに合わせて続きから始める）
        if (hubCode && s === 'open' && !session && room && room.isHost) { setTimeout(() => { if (!session && peer && peer.state === 'open') begin(); }, 1200); }
        if (!session) renderRoom();
        stateHandler && stateHandler(s);
      },
      onMessage: (m, ch) => {
        if (!session && m.k === 'start') { pendingStart = m; begin(); return; }
        // アプリが落ちて戻ってきたとき：相手はまだ遊んでいる → 続きから
        if (!session && hubCode && m.k === 'hi') { pendingStart = m; begin(true); return; }
        msgHandler && msgHandler(m, ch);
      },
    });
    // 往復時間の表示を時々更新
    const tick = setInterval(() => { if (!peer || session) { clearInterval(tick); return; } if (peer.state === 'open') renderRoom(); }, 1500);
  }

  function begin(resumed) {
    if (session) return;
    const mine = (room.seats.find(s => s.uid === room.uid) || {}).name, theirs = room.other && room.other.name;
    const names = room.isHost ? [mine || 'ホスト', theirs || 'ゲスト'] : [theirs || 'ホスト', mine || 'ゲスト'];
    session = {
      me: room.isHost ? 0 : 1, isHost: room.isHost, names, code: room.code, peer, resumed: !!resumed,
      sendFast: o => peer && peer.sendFast(o),
      sendSure: o => peer && peer.sendSure(o),
      onMessage: fn => { msgHandler = fn; if (pendingStart) { const m = pendingStart; pendingStart = null; fn(m, 'sure'); } },
      onState: fn => { stateHandler = fn; },
      backToRoom: () => { session = null; msgHandler = null; stateHandler = null; show(); },
      leave: () => leave(false),
    };
    hide();
    onSession && onSession(session);
  }

  async function leave(toForm) {
    try { peer && peer.sendSure({ k: 'bye' }); } catch (e) {}
    if (hubCode) {
      // みんなの部屋の席は残したまま戻る
      // やめる：相手にも知らせて、2人ともゲーム一覧へ
      const p = peer; peer = null; session = null; room && room.close && room.close(); room = null;
      const told = import('../hub-ctl.js').then(m => m.sendCtl('quit', game)).catch(() => {});
      Promise.race([told, new Promise(r => setTimeout(r, 1500))]).then(() => { try { p && p.close(); } catch (e) {} location.href = '/'; });
      return;
    }
    const r = room; room = null; session = null; msgHandler = null; stateHandler = null;
    if (peer) { setTimeout((p => () => p.close())(peer), 200); peer = null; }
    ls.set(roomKey, null);
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
    if (r) { try { await r.leave(); } catch (e) {} }
    if (toForm) renderForm(); else hide();
  }

  function show(code) {
    el.hidden = false;
    if (room) renderRoom(); else renderForm(code || '');
  }
  function hide() { el.hidden = true; }

  /* 再読み込みしたとき：6時間以内に入っていた部屋へ自動で戻る */
  async function resume() {
    let saved = null; try { saved = JSON.parse(ls.get(roomKey) || 'null'); } catch (e) {}
    if (!saved || Date.now() - saved.t > 6 * 36e5) return false;
    try {
      const a = await getApi();
      const r = await a.join({ code: saved.code, game, name: ls.get('tdName') || 'だれか' });
      if (r.error) { ls.set(roomKey, null); return false; }
      el.hidden = false; enterRoom(r.room); return true;
    } catch (e) { return false; }
  }

  /* みんなの部屋（arcade/{CODE}, game: 'hub'）にそのまま入って、その2人でつなぐ */
  async function joinHub(code) {
    hubCode = code;
    el.hidden = false;
    el.innerHTML = '<div class="card lb"><h2>' + esc(title) + '</h2><p class="net conn">相手とつないでいます…</p></div>';
    try {
      const a = await getApi();
      const r = await a.join({ code, game: 'hub', name: ls.get('tdName') || 'ゲスト', max: HUB_MAX });
      if (r.error) { el.innerHTML = '<div class="card lb"><h2>' + esc(title) + '</h2><p class="err">相手とつなげませんでした</p><a class="ghost" style="display:grid;place-items:center;text-decoration:none" href="/">← ゲーム一覧へ</a></div>'; return; }
      enterRoom(r.room);
    } catch (e) {
      el.innerHTML = '<div class="card lb"><h2>' + esc(title) + '</h2><p class="err">' + ERR.net + '</p></div>';
    }
  }

  return { show, hide, resume, joinHub, get hub() { return hubCode; }, get peer() { return peer; }, leave: () => leave(false), get session() { return session; }, get room() { return room; } };
}
