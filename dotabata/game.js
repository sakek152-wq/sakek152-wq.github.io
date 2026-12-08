/* ドタバタ料理店：画面の流れ・通信・音
   ■ ホストの端末が「世界」（食材・注文・火事・時間）を動かし、相手に送る
   ■ コックの位置は各自の端末が動かす（自分のコックは遅れなく動く）。相手の分は届いた位置を少し遅らせて補間
   ■ ゲストの「つかむ／置く」は、押した瞬間の位置と向きをホストに送り、ホストが判定する
   ■ 入口：?hub=CODE（トップから2人で）／?solo（ひとりで練習）／そのほかは案内 */

import { createLoop } from '../shared/game/loop.js';
import { createLobby } from '../shared/ui/lobby.js';
import { createPause } from '../shared/ui/pause.js';
import { createWorld, step, grab, moveChef, facing, isSolid, tileAt, pack, unpack, remain, DUR } from './sim.js';
import { MAPS, RECIPES, mapById } from './maps.js';
import { createRenderer } from './render.js';
import { createControls } from './input.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
const Q = new URLSearchParams(location.search);
const HUB = (Q.get('hub') || '').toUpperCase();
const SOLO = Q.has('solo');

/* ---------- 音 ---------- */
const sound = (() => {
  let ac = null;
  const unlock = () => { if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } } if (ac.state === 'suspended') ac.resume(); };
  const tone = (f, d, type = 'square', v = 0.06, w = 0, slide = 0) => {
    if (!ac) return; const t = ac.currentTime + w, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d); o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  };
  return {
    unlock,
    take() { tone(520, 0.05, 'triangle', 0.05); }, put() { tone(360, 0.05, 'triangle', 0.05); },
    chop() { tone(900 + Math.random() * 200, 0.03, 'square', 0.03); },
    cut() { tone(1200, 0.06, 'triangle', 0.06); },
    serve() { [784, 988, 1319].forEach((f, i) => tone(f, 0.14, 'triangle', 0.09, i * 0.07)); },
    wrong() { tone(200, 0.25, 'sawtooth', 0.08, 0, 0.6); },
    done() { tone(1046, 0.12, 'sine', 0.07); },
    burnt() { tone(300, 0.2, 'square', 0.06); tone(300, 0.2, 'square', 0.06, 0.25); },
    fire() { for (let i = 0; i < 4; i++) tone(i % 2 ? 700 : 950, 0.18, 'square', 0.06, i * 0.2); },
    out() { tone(400, 0.25, 'sine', 0.05, 0, 0.4); },
    rush() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.12, 'square', 0.06, i * 0.06)); },
    move() { tone(160, 0.5, 'sawtooth', 0.06, 0, 1.6); },
    expire() { tone(330, 0.3, 'triangle', 0.07, 0, 0.5); },
    count(go) { tone(go ? 1046 : 660, go ? 0.4 : 0.12, 'square', 0.06); },
    over() { [784, 659, 523].forEach((f, i) => tone(f, 0.25, 'triangle', 0.08, i * 0.18)); },
  };
})();
const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

/* ---------- 状態 ---------- */
const canvas = $('#cv'), R = createRenderer(canvas);
let world = null, scr = 'menu', me = 0, isHost = true, session = null, names = ['あなた', ''];
let paused = false, netDown = false, partnerGone = false;
const mine = { x: 0, y: 0, vx: 0, vy: 0, dx: 0, dy: 1 };
const other = { x: -9, y: -9, dx: 0, dy: 1, work: false, buf: [], seen: 0 };
let lastEv = -1, lastGid = null, lastSeq = -1, grabN = 0;
const ctrl = createControls({ stickZone: $('#stick'), knob: $('#knob'), base: $('#base'), btnA: $('#btnA'), btnB: $('#btnB'), onGrab: () => { sound.unlock(); doGrab(); } });

// メニューの裏に出しておく、止まったキッチン
function idle() { world = createWorld('first', 1); world.phase = 'menu'; newGameLocal(); }
const hasGame = () => world && world.phase !== 'menu';
function newGameLocal() {   // 新しい回が始まった：自分のコックを最初の位置へ
  const s = world.L.spawn[me] || world.L.spawn[0];
  Object.assign(mine, { x: s.x, y: s.y, vx: 0, vy: 0, dx: 0, dy: 1 });
  lastEv = world.evn || 0; lastGid = world.gid; layout();
}

/* ---------- つかむ・置く ---------- */
function doGrab() {
  if (!world || scr !== 'play' || paused || netDown) return;
  if (isHost) grab(world, me, mine.x, mine.y, mine.dx, mine.dy);
  else session.sendSure({ k: 'g', x: mine.x, y: mine.y, dx: mine.dx, dy: mine.dy, n: ++grabN });
}

/* ---------- 毎ステップ（60Hz） ---------- */
let sendC = 0, sendW = 0, saveT = 0, chopT = 0;
const loop = createLoop({
  hz: 60,
  step(dt) {
    if (!world) return;
    const frozen = paused || netDown || scr !== 'play' || world.phase !== 'play';
    const remoteNow = remotePos();
    moveChef(world, mine, frozen ? { x: 0, y: 0 } : ctrl, dt, session && remoteNow.x > -5 ? remoteNow : null);
    if (isHost && !paused && !netDown && scr === 'play') {
      const chefs = [];
      chefs[me] = { x: mine.x, y: mine.y, dx: mine.dx, dy: mine.dy, work: ctrl.work };
      if (session) chefs[1 - me] = { x: other.x, y: other.y, dx: other.dx, dy: other.dy, work: other.work };
      step(world, dt, chefs);
      if (world.phase === 'over' && scr === 'play') toResult();
    }
    // 切っている音
    if (ctrl.work && scr === 'play' && !frozen && (chopT += dt) > 0.13) { chopT = 0; const f = facing(world, mine.x, mine.y, mine.dx, mine.dy); const c = f && world.cells[f.y * world.L.w + f.x]; if (c && c.t === 'C' && c.item && !world.held[me]) sound.chop(); }
    if (session) {
      if ((sendC += dt) >= 1 / 30) { sendC = 0; session.sendFast({ k: 'c', x: r2(mine.x), y: r2(mine.y), dx: r2(mine.dx), dy: r2(mine.dy), w: ctrl.work ? 1 : 0 }); }
      if (isHost && (sendW += dt) >= 1 / 15) { sendW = 0; sendWorld(false); }
    }
    if ((saveT += dt) > 1) { saveT = 0; save(); }
    effects();
  },
  render(alpha, el) { draw(); },
});
const r2 = v => Math.round(v * 100) / 100;

/* ---------- 描画 ---------- */
function remotePos() {
  // 届いた位置を約0.1秒遅らせて補間（なめらかに見せる）
  const b = other.buf, t = performance.now() - 100;
  if (!b.length) return other;
  let i = b.length - 1; while (i > 0 && b[i - 1].t > t) i--;
  const B = b[i], A = b[i - 1];
  if (A && A.t <= t && B.t >= t && B.t > A.t) { const k = (t - A.t) / (B.t - A.t); return { x: A.x + (B.x - A.x) * k, y: A.y + (B.y - A.y) * k, dx: B.dx, dy: B.dy, work: B.w }; }
  return { x: B.x, y: B.y, dx: B.dx, dy: B.dy, work: B.w };
}
function draw() {
  if (!world) return;
  const now = performance.now();
  const chefs = [];
  chefs[me] = { ...mine, held: world.held[me], name: names[me], work: ctrl.work };
  if (session && other.x > -5) { const p = remotePos(); chefs[1 - me] = { ...p, held: world.held[1 - me], name: names[1 - me] }; }
  const f = scr === 'play' ? facing(world, mine.x, mine.y, mine.dx, mine.dy) : null;
  R.draw(world, chefs, me, now, f);
  hud(now);
}
function layout() { if (!world) return; const st = $('#stage').getBoundingClientRect(); R.fit(world, st.width, st.height); }
addEventListener('resize', () => setTimeout(layout, 60));

/* ---------- 上の表示：時間・提供数・注文 ---------- */
let hudKey = '';
function hud(now) {
  const rm = remain(world), sec = Math.ceil(rm);
  const tm = $('#time'); const tt = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  if (tm.textContent !== tt) tm.textContent = tt;
  tm.classList.toggle('low', world.phase === 'play' && rm <= 10);
  const sv = `🍽️ ${world.served}品`; if ($('#served').textContent !== sv) $('#served').textContent = sv;
  // 注文（カード）は中身が変わったときだけ作り直し、時間のバーは毎回
  const key = world.orders.map(o => o.id).join(',');
  const box = $('#orders');
  if (key !== hudKey) {
    hudKey = key;
    box.innerHTML = world.orders.map(o => { const r = RECIPES[o.r]; return `<div class="tk" data-id="${o.id}"><span class="ic">${r.icon}</span><span class="ing">${ingIcons(o.r)}</span><span class="tb"><i></i></span></div>`; }).join('');
  }
  world.orders.forEach(o => {
    const el = box.querySelector(`[data-id="${o.id}"]`); if (!el) return;
    const left = Math.max(0, 1 - (world.t - o.t0) / o.life);
    el.querySelector('i').style.width = (left * 100) + '%';
    el.classList.toggle('warn', left < 0.45); el.classList.toggle('late', left < 0.2);
  });
  // カウントダウン
  const cd = $('#count');
  if (world.phase === 'count' && scr === 'play') { const n = Math.ceil(-world.t); cd.hidden = false; cd.classList.remove('go'); if (cd.textContent !== String(n)) { cd.textContent = n; sound.count(false); } }
  else if (!cd.hidden && world.phase === 'play' && world.t < 0.8) { if (cd.textContent !== 'スタート！') { cd.textContent = 'スタート！'; cd.classList.add('go'); sound.count(true); } }
  else cd.hidden = true;
}
const ingIcons = r => ({ salad: '🥬🍅', soup: '🍅🍅🍅', burger: '🍞🥩🥬' })[r] || '';

/* ---------- できごと（音・浮かぶ文字・帯） ---------- */
function banner(text, cls = '', sub = '') {
  const b = $('#banner'); b.className = 'banner ' + cls; b.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : ''); b.hidden = false;
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(banner.t); banner.t = setTimeout(() => { b.hidden = true; }, 1900);
}
function effects() {
  if (!world || !world.ev) return;
  if (world.gid !== lastGid) newGameLocal();
  for (const e of world.ev) {
    if (e.id <= lastEv) continue; lastEv = e.id;
    const at = i => ({ x: (i % world.L.w) + 0.5, y: Math.floor(i / world.L.w) + 0.3 });
    switch (e.k) {
      case 'take': if (e.who === me) sound.take(); break;
      case 'put': case 'plate': case 'trash': if (e.who === me) sound.put(); break;
      case 'cut': sound.cut(); break;
      case 'serve': sound.serve(); buzz(30); R.float(e.x + 0.5, e.y + 0.3, `+1 ${RECIPES[e.r].icon}`, '#ffd34d'); $('#served').classList.remove('pop'); void $('#served').offsetWidth; $('#served').classList.add('pop'); break;
      case 'wrong': sound.wrong(); R.float(e.x + 0.5, e.y + 0.3, 'ちがう！', '#ff6262'); if (e.who === me) buzz([40, 40, 40]); break;
      case 'done': sound.done(); break;
      case 'burnt': sound.burnt(); R.float(at(e.i).x, at(e.i).y, '焦げた！', '#ff9b4a'); break;
      case 'fire': sound.fire(); buzz([80, 60, 80]); banner('🔥 火事だ！', '', '消火器（🧯）を持って作業ボタン'); break;
      case 'out': sound.out(); R.float(e.x + 0.5, e.y + 0.3, '消えた', '#bfe6f7'); break;
      case 'rush': sound.rush(); buzz([60, 40, 60]); banner('ラッシュ！', 'blue', '注文が一気に来た'); break;
      case 'move': sound.move(); banner('キッチンが動く！', 'green'); break;
      case 'expire': sound.expire(); R.float(world.L.w / 2, 0.8, `時間切れ ${RECIPES[e.r].icon}`, '#ff6262'); break;
      case 'hot': if (e.who === me) R.float(mine.x, mine.y - 0.6, 'あつい！', '#ff9b4a'); break;
    }
  }
}

/* ---------- 画面：メニュー・結果 ---------- */
const bestKey = id => 'dtBest:' + id;
function showMenu() {
  scr = 'menu'; $('#result').hidden = true; $('#menu').hidden = false;
  $('#maps').innerHTML = MAPS.map(m => {
    const b = +ls.get(bestKey(m.id)) || 0;
    return `<button class="mp${isHost ? '' : ' wait'}" type="button" data-map="${m.id}"><span class="ic">${m.recipes.map(r => RECIPES[r].icon).join('')}</span><b>${esc(m.name)}</b><span>${esc(m.blurb)}</span><em>${b ? `ベスト<br>${b}品` : ''}</em></button>`;
  }).join('');
  $('#menuNote').textContent = session ? (isHost ? 'マップを選ぶと、2人とも始まります' : `マップを選ぶと${names[1 - me] || '相手'}に伝わって始まります`) : 'ひとりで練習（コックは1人）';
}
$('#maps').onclick = e => {
  const b = e.target.closest('[data-map]'); if (!b) return; sound.unlock();
  if (isHost) startMap(b.dataset.map); else session.sendSure({ k: 'req', a: 'map', map: b.dataset.map });
};
function startMap(id) {
  world = createWorld(id, (Date.now() & 0x7fffffff) || 1);
  scr = 'play'; $('#menu').hidden = true; $('#result').hidden = true;
  newGameLocal(); sendWorld(true);
}
let resultShown = -1;
function toResult() {
  scr = 'result';
  if (isHost) sendWorld(true);
  showResult();
}
function showResult() {
  if (!world || resultShown === world.gid) return; resultShown = world.gid;
  sound.over();
  const m = mapById(world.map), prev = +ls.get(bestKey(m.id)) || 0, nb = world.served > prev;
  if (nb) ls.set(bestKey(m.id), world.served);
  $('#rMap').textContent = `${m.name}・90秒`;
  $('#rServed').textContent = world.served;
  $('#rBest').textContent = nb ? (prev ? `ベスト更新！（前は${prev}品）` : 'はじめての記録！') : `ベスト ${prev}品`;
  $('#rStats').innerHTML = `<div><b>${world.served}</b>提供</div><div><b>${world.failed}</b>時間切れ</div><div><b>${world.wrong}</b>ちがう料理</div>`;
  $('#rBtns').innerHTML = `<button class="go" data-a="again" type="button">同じマップでもう一度</button><button class="ghost" data-a="menu" type="button">マップを選ぶ</button><button class="ghost" data-a="quit" type="button">やめて、ゲーム一覧へ</button>`
    + (session && !isHost ? `<p class="note">ボタンを押すと${esc(names[1 - me] || '相手')}に伝わります</p>` : '');
  $('#result').hidden = false;
}
$('#rBtns').onclick = e => {
  const b = e.target.closest('[data-a]'); if (!b) return; sound.unlock();
  const a = b.dataset.a;
  if (a === 'quit') return quit();
  if (!isHost) { session.sendSure({ k: 'req', a }); b.textContent = '伝えました…'; return; }
  if (a === 'again') startMap(world.map); else { idle(); showMenu(); sendWorld(true); }
};
$('#menuQuit').onclick = () => quit();
function quit() {
  if (session) { lobby && lobby.leave(); return; }
  location.href = SOLO ? '/' : '/';
}

/* ---------- 通信 ---------- */
let lastSentSeq = -1, lastSureAt = 0;
function sendWorld(sure) {
  if (!session || !isHost) return;
  const msg = { k: 'w', scr, w: world ? pack(world) : null };
  const now = performance.now();
  if (sure || (world && world.seq !== lastSentSeq && now - lastSureAt > 60) || now - lastSureAt > 1000) { session.sendSure(msg); lastSureAt = now; lastSentSeq = world ? world.seq : -1; }
  else session.sendFast(msg);
}
function applyWorld(m) {
  if (m.w) {
    // 古い（順番が入れかわった）ものは使わない
    if (world && m.w.gid === world.gid && m.w.t < world.t - 0.001 && m.w.seq <= world.seq) return;
    const nw = unpack(m.w);
    const fresh = !world || nw.gid !== world.gid;
    world = nw;
    if (fresh) newGameLocal();
  } else idle();
  if (m.scr === 'menu' && scr !== 'menu') showMenu();
  if (m.scr === 'play' && scr !== 'play') { scr = 'play'; $('#menu').hidden = true; $('#result').hidden = true; layout(); }
  if (m.scr === 'result' && scr !== 'result') { scr = 'result'; showResult(); }
}
function onMsg(m) {
  switch (m.k) {
    case 'start': break;
    case 'c': other.x = m.x; other.y = m.y; other.dx = m.dx; other.dy = m.dy; other.work = !!m.w; other.buf.push({ t: performance.now(), ...m }); if (other.buf.length > 30) other.buf.shift(); break;
    case 'w': if (!isHost) applyWorld(m); break;
    case 'g': if (isHost && world && scr === 'play' && !paused) grab(world, 1 - me, m.x, m.y, m.dx, m.dy); break;
    case 'req':
      if (!isHost) break;
      if (m.a === 'map' && scr === 'menu') startMap(m.map);
      else if (m.a === 'again' && scr === 'result') startMap(world.map);
      else if (m.a === 'menu' && scr === 'result') { idle(); showMenu(); sendWorld(true); }
      break;
    case 'hello':
      // 再読み込み・アプリが落ちた：ホストが世界をなくしていたら、相手の分を引き継ぐ
      if (isHost && !hasGame() && m.w && m.scr !== 'menu') { world = unpack(m.w); scr = m.scr; if (scr === 'play') { $('#menu').hidden = true; newGameLocal(); } else if (scr === 'result') showResult(); }
      if (isHost) sendWorld(true);
      break;
    case 'bye': partnerLeft(); break;
  }
}
function partnerLeft() {
  if (partnerGone) return; partnerGone = true;
  $('#netTitle').textContent = `${names[1 - me] || '相手'}がやめました`; $('#netText').textContent = 'ゲーム一覧へ戻ります…'; $('#netOv').hidden = false;
  setTimeout(() => { location.href = '/'; }, 1600);
}

/* ---------- 保存（アプリが落ちても続きから） ---------- */
const SAVE_KEY = 'dt:' + (HUB || 'solo');
function save() {
  if (!session) return;
  if (!hasGame() || scr === 'menu') { ls.set(SAVE_KEY, null); return; }
  ls.set(SAVE_KEY, JSON.stringify({ t: Date.now(), scr, w: pack(world), pos: { x: mine.x, y: mine.y } }));
}
function loadSaved() {
  try { const s = JSON.parse(ls.get(SAVE_KEY) || 'null'); if (s && Date.now() - s.t < 30 * 60e3) return s; } catch (e) {}
  return null;
}

/* ---------- 一時停止 ---------- */
let ctl = null;
const pz = createPause({
  onPause: () => { setPaused(true, ''); ctl && ctl.sendCtl('pause', 'dotabata').catch(() => {}); },
  onResume: () => { setPaused(false); ctl && ctl.sendCtl('play', 'dotabata').catch(() => {}); },
  onQuit: () => quit(),
});
$('#pzSlot').appendChild(pz.btn);
function setPaused(on, who) { paused = on; if (on) pz.show(who); else pz.hide(); }
addEventListener('visibilitychange', () => { if (document.hidden && !session && scr === 'play') setPaused(true, ''); });

/* ---------- 入口 ---------- */
let lobby = null;
loop.start();
if (/^[A-HJ-NP-Z]{4}$/.test(HUB)) {
  lobby = createLobby({
    game: 'dotabata', title: 'ドタバタ料理店', mount: document.body,
    onSession(s) {
      session = s; me = s.me; isHost = s.isHost; names = s.names.slice();
      sound.unlock();
      s.onMessage(onMsg);
      s.onState(st => {
        if (partnerGone) return;
        if (st === 'stalled' || st === 'connecting') { netDown = true; $('#netTitle').textContent = '通信が途切れています'; $('#netText').textContent = '時間を止めて、つなぎ直しています…'; $('#netOv').hidden = false; }
        else if (st === 'open') { netDown = false; $('#netOv').hidden = true; if (isHost) session.sendSure({ k: 'start' }); session.sendSure({ k: 'hello', scr, w: world ? pack(world) : null }); }
      });
      // 落ちる前の続きがあれば
      const sv = loadSaved();
      if (sv && sv.w && isHost) { world = unpack(sv.w); scr = sv.scr; newGameLocal(); if (sv.pos) { mine.x = sv.pos.x; mine.y = sv.pos.y; } if (scr === 'result') showResult(); else $('#menu').hidden = true; }
      else showMenu();
      if (isHost) session.sendSure({ k: 'start' });
      session.sendSure({ k: 'hello', scr, w: world ? pack(world) : null });
      if (isHost) sendWorld(true);
      import('../shared/hub-ctl.js').then(m => {
        ctl = m; const t0 = Date.now();
        m.watchCtl((c, mineC, d) => {
          if (c.s === 'quit' && c.t > t0) { partnerLeft(); return; }
          if (c.game !== 'dotabata' || (d.current && c.t < d.current.t)) return;
          if (c.s === 'pause' && !pz.open) setPaused(true, mineC ? '' : c.name || names[1 - me]);
          else if (c.s === 'play') setPaused(false);
        });
      });
    },
  });
  lobby.joinHub(HUB);
  window.__lobby = lobby;
} else if (SOLO) {
  isHost = true; showMenu();
} else {
  import('../shared/ui/room-only.js').then(m => {
    m.showRoomOnly('ドタバタ料理店');
    const c = document.querySelector('.roomOnly .c');
    if (c) c.insertAdjacentHTML('beforeend', '<a class="sub" href="?solo">ひとりで練習してみる</a>');
  });
}
// 始まる前でもキッチンが見えるように（メニューの裏）
if (!world) idle();
layout();

// 動作確認用
window.__dt = { get world() { return world; }, get scr() { return scr; }, get me() { return me; }, mine, ctrl, other, get paused() { return paused; } };
