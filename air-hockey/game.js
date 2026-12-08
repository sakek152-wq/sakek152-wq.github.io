/* エアホッケー：画面の流れ（メニュー → カウントダウン → 試合 → 結果）と、入力・音・振動のつなぎ込み
   ・1台で対戦：2人の指を、画面のどちら側に置いたかで振り分ける
   ・オンライン対戦：自分の指は自分のパドル、相手のパドルとパックの担当は online.js が受け持つ
   物理（sim.js）と描画（render.js）は両方のモードで共通。 */

import { createLoop } from '../shared/game/loop.js';
import { createPointerInput } from '../shared/game/input.js';
import { createLobby } from '../shared/ui/lobby.js';
import { createState, step, copyPositions, H } from './sim.js';
import { createRenderer, COLORS } from './render.js';
import { createNet } from './online.js';

const $ = s => document.querySelector(s);
const field = $('#field'), canvas = $('#cv');
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

// 動作試験用：?mocknet を付けると Firebase の代わりに同じブラウザのタブ間でつなぐ（遅延・欠落も再現できる）
const Q = new URLSearchParams(location.search);
const TESTING = Q.has('mocknet') ? { mock: true, netSim: { delay: +Q.get('delay') || 0, jitter: +Q.get('jitter') || 0, loss: +Q.get('loss') || 0 } } : null;

const R = createRenderer(canvas);
let state = createState();
const prev = copyPositions(state, {});
let mode = 'menu';            // menu | play | paused | over | lobby
let net = null, session = null;

/* ---------- 入力 ---------- */
const pads = createPointerInput(canvas, {
  toWorld: (x, y) => { const r = canvas.getBoundingClientRect(); return R.toWorld(x - r.left, y - r.top); },
  slotAt: w => (mode !== 'play' ? null : net ? net.me : (w.y >= H / 2 ? 0 : 1)),
  onDown: () => sound.unlock(),
});

/* ---------- 音（Web Audio で合成。ファイル不要） ---------- */
const sound = (() => {
  let ac = null, on = ls.get('ahSound') !== 'off';
  const unlock = () => {
    if (!on) return;
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } }
    if (ac.state === 'suspended') ac.resume();
  };
  function tone(freq, dur, type = 'triangle', vol = 0.2, when = 0, slide = 0) {
    if (!on || !ac) return;
    const t = ac.currentTime + when, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  let lastHit = 0;
  return {
    unlock,
    get on() { return on; },
    toggle() { on = !on; ls.set('ahSound', on ? 'on' : 'off'); if (on) unlock(); return on; },
    hit(speed) {
      const now = performance.now(); if (now - lastHit < 30) return; lastHit = now;
      const k = Math.min(1, speed / 2000);
      tone(180 + k * 260, 0.07, 'square', 0.08 + k * 0.14, 0, 0.6);
      tone(900 + k * 700, 0.03, 'triangle', 0.05 + k * 0.08);
    },
    wall(speed) { tone(520 + Math.min(1, speed / 2000) * 300, 0.04, 'triangle', 0.05 + Math.min(1, speed / 2000) * 0.07); },
    beep(hi) { tone(hi ? 880 : 520, hi ? 0.25 : 0.12, 'square', 0.08); },
    goal() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.16, 'square', 0.09, i * 0.08)); },
    lose() { [392, 330, 262].forEach((f, i) => tone(f, 0.18, 'triangle', 0.08, i * 0.1)); },
    win() { [523, 659, 784, 1047, 784, 1047].forEach((f, i) => tone(f, 0.2, 'triangle', 0.12, i * 0.11)); },
  };
})();
const buzz = ms => { try { navigator.vibrate && navigator.vibrate(ms); } catch (e) {} };

/* ---------- 画面サイズ・向き ---------- */
function relayout() {
  const r = field.getBoundingClientRect();
  R.layout(Math.max(1, r.width), Math.max(1, r.height));
  document.body.classList.toggle('land', R.view.landscape);
  if (!loop.running || loop.paused) R.frame(state, prev, 1, 0);
}
addEventListener('resize', relayout);
addEventListener('orientationchange', () => setTimeout(relayout, 250));
if (window.visualViewport) visualViewport.addEventListener('resize', relayout);

/* ---------- ゲームループ ---------- */
let lastCount = 0;
const loop = createLoop({
  hz: 240,
  step(dt) {
    copyPositions(state, prev);
    const inp = net ? net.inputs(pads) : [pads.get(0), pads.get(1)];
    const ev = step(state, inp, dt, net ? net.opts() : undefined);
    if (net) net.after(ev);
    for (const e of ev) handle(e);
    if (state.phase === 'count') {
      const n = Math.ceil(state.timer);
      if (n !== lastCount) { lastCount = n; sound.beep(false); }
    }
  },
  render(alpha, dt) {
    R.frame(state, prev, alpha, dt, net ? net.visualOffset(dt) : null);
    if (net) net.frame();
  },
});

function handle(e) {
  const meSide = net ? net.me : null;
  switch (e.type) {
    case 'hit':
      sound.hit(e.speed); if (meSide == null || e.p === meSide) buzz(e.speed > 900 ? 18 : 8);
      R.spark(e.x, e.y, COLORS[e.p], e.speed > 1200 ? 14 : 7, 200 + e.speed * 0.25);
      break;
    case 'wall': sound.wall(e.speed); if (e.speed > 700) R.spark(e.x, e.y, '#f4efe4', 5, 160); break;
    case 'start': sound.beep(true); break;
    case 'goal':
      if (meSide != null && e.scorer !== meSide) sound.lose(); else sound.goal();
      buzz([40, 40, 80]); R.goal(e.scorer);
      break;
    case 'over':
      if (meSide != null && e.winner !== meSide) sound.lose(); else sound.win();
      buzz([60, 60, 120]);
      mode = 'over'; $('#pauseBtn').hidden = true; releaseWake();
      setTimeout(() => { if (mode === 'over') $('#overMenu').hidden = false; }, 700);
      break;
  }
}

/* ---------- 画面の流れ（共通） ---------- */
function hideSheets() { for (const id of ['#menu', '#pauseMenu', '#overMenu', '#netOverlay']) $(id).hidden = true; }
function enterPlay() {
  copyPositions(state, prev);
  pads.reset(); R.clearFx(); lastCount = 0;
  mode = 'play'; hideSheets();
  $('#pauseBtn').hidden = false;
  loop.resume(); loop.start();
  requestWake();
}
function startLocal() {
  sound.unlock();
  leaveOnline();
  state = createState({ server: Math.random() < 0.5 ? 0 : 1 });
  enterPlay();
}
function pause(fromRemote) {
  if (mode !== 'play') return;
  mode = 'paused'; loop.pause(); pads.reset();
  if (net && !fromRemote) net.sendPause();
  $('#restartBtn').hidden = !!net;
  $('#pauseNote').hidden = !fromRemote; $('#pauseNote').textContent = `${(session && session.names[1 - session.me]) || '相手'}が一時停止しました`;
  $('#quitBtn').textContent = net ? (lobby.hub ? 'やめて、ゲーム一覧へ' : '対戦をやめる') : 'メニューへ';
  $('#pauseMenu').hidden = false; $('#pauseBtn').hidden = true;
  releaseWake();
}
function resume(fromRemote) {
  if (mode !== 'paused') return;
  if (net && !fromRemote) net.sendResume();
  mode = 'play'; $('#pauseMenu').hidden = true; $('#pauseBtn').hidden = false;
  // 試合中に戻るときは、もう一度カウントダウンしてから（いきなり動き出さない）
  if (net) net.resumeCount();
  else if (state.phase === 'play') { state.phase = 'count'; state.timer = 3; }
  lastCount = 0;
  loop.resume(); requestWake();
}
function toMenu() {
  // トップから来たとき：やめると相手にも知らせて、2人ともゲーム一覧へ
  if (lobby.hub) { if (session) leaveOnline(); else import('../shared/hub-ctl.js').then(m => m.quitAll('air-hockey')); return; }   // みんなの部屋から来たときは部屋へ戻る
  leaveOnline();
  mode = 'menu'; loop.pause(); pads.reset(); releaseWake();
  hideSheets(); $('#pauseBtn').hidden = true;
  $('#menu').hidden = false;
}

/* ---------- オンライン対戦 ---------- */
const lobby = createLobby({
  game: 'air-hockey', title: 'オンライン対戦', mount: document.body, testing: TESTING,
  onBack: () => { mode = 'menu'; $('#menu').hidden = false; },
  onSession(s) {
    session = s; opponentLeft = false;
    R.setFlip(s.me === 1); R.setLabels({ only: s.me });
    net = createNet(s, {
      getState: () => state,
      setState: v => { state = v; copyPositions(state, prev); },
      onEvent: handle,
      onStatus: onNetStatus,
    });
    showBadge();
    if (s.isHost && !s.resumed) net.hostStart();   // 落ちて戻ってきたとき（resumed）は、相手の試合の続きから
  },
});

let stallTimer = 0, opponentLeft = false;
function onNetStatus(st) {
  if (opponentLeft) return;   // 退出の知らせのあとに来る「通信断」は無視
  switch (st) {
    case 'started': sound.unlock(); enterPlay(); break;
    case 'remote-pause': pause(true); break;
    case 'remote-resume': resume(true); break;
    case 'again-req': $('#againBtn').textContent = 'もう一度（相手が待っています）'; break;
    case 'stalled':
      if (mode === 'play') { loop.pause(); }
      $('#netTitle').textContent = '通信が途切れています';
      $('#netText').textContent = 'つなぎ直しています…';
      $('#netOverlay').hidden = false;
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        $('#netTitle').textContent = '相手とつながりません';
        $('#netText').textContent = '相手の通信が切れたようです。もう少し待つか、対戦をやめてください。';
      }, 30000);
      break;
    case 'resynced':
      clearTimeout(stallTimer);
      $('#netOverlay').hidden = true;
      if (mode === 'play') { lastCount = 0; loop.resume(); }
      break;
    case 'left':
      opponentLeft = true;
      clearTimeout(stallTimer);
      $('#pauseMenu').hidden = true; $('#overMenu').hidden = true; $('#pauseBtn').hidden = true;
      loop.pause();
      $('#netTitle').textContent = lobby.hub ? `${(session && session.names[1 - session.me]) || '相手'}がやめました` : '相手が退出しました';
      $('#netText').textContent = lobby.hub ? 'ゲーム一覧へ戻ります…' : '対戦を終了します。';
      if (lobby.hub) setTimeout(() => { location.href = '/'; }, 1600);
      $('#netQuit').textContent = lobby.hub ? 'ゲーム一覧へ' : 'メニューへ';
      $('#netOverlay').hidden = false;
      break;
  }
}
function showBadge() {
  const b = $('#netBadge');
  b.hidden = !net;
  if (!net) return;
  const ms = Math.round(net.rtt || 0);
  b.textContent = `${ms}ms${net.relay ? '・中継' : ''}`;
  b.classList.toggle('bad', ms > 150);
}
setInterval(showBadge, 1000);

function leaveOnline() {
  if (!session) return;
  const s = session; session = null;
  if (net) net.end(); net = null;
  R.setFlip(false); R.setLabels({ only: null });
  $('#netBadge').hidden = true; $('#netQuit').textContent = lobby.hub ? 'ゲーム一覧へ' : '対戦をやめる';
  $('#againBtn').textContent = 'もう一度';
  s.leave();
}
function openOnline(code) {
  mode = 'lobby'; hideSheets(); loop.pause();
  lobby.show(code);
}

/* ---------- ボタン ---------- */
$('#startBtn').onclick = startLocal;
$('#onlineBtn').onclick = () => { sound.unlock(); openOnline(); };
$('#againBtn').onclick = () => {
  if (net) { $('#overMenu').hidden = true; net.requestAgain(); if (!session.isHost) { $('#againBtn').textContent = 'もう一度'; } }
  else startLocal();
};
$('#restartBtn').onclick = startLocal;
$('#menuBtn').onclick = toMenu;
$('#quitBtn').onclick = toMenu;
$('#netQuit').onclick = toMenu;
$('#resumeBtn').onclick = () => resume(false);
$('#pauseBtn').onclick = () => pause(false);
const soundBtn = $('#soundBtn');
const showSound = () => { soundBtn.textContent = sound.on ? '🔊 サウンド ON' : '🔇 サウンド OFF'; soundBtn.setAttribute('aria-pressed', sound.on); };
soundBtn.onclick = () => { sound.toggle(); showSound(); };
showSound();

// アプリを裏に回したら自動で一時停止（オンラインでは通信の途切れとして扱われる）
document.addEventListener('visibilitychange', () => { if (document.hidden && !net) pause(false); });

/* ---------- 画面の自動消灯を止める（対応ブラウザのみ） ---------- */
let wake = null;
async function requestWake() {
  try { if ('wakeLock' in navigator && !wake) { wake = await navigator.wakeLock.request('screen'); wake.addEventListener('release', () => { wake = null; }); } } catch (e) {}
}
function releaseWake() { try { wake && wake.release(); } catch (e) {} wake = null; }

/* ---------- 起動 ---------- */
relayout();
(document.fonts ? document.fonts.ready : Promise.resolve()).then(relayout);
loop.start(); loop.pause();   // メニューの裏で盤面を表示しておく

// 招待リンク（#ABCD）で開いたとき、または対戦中に再読み込みしたとき
{
  const hc = location.hash.slice(1).toUpperCase();
  const hub = (Q.get('hub') || '').toUpperCase();
  if (/^[A-HJ-NP-Z]{4}$/.test(hub)) {
    // みんなの部屋から来た：その部屋の相手と自動でつないで始める
    mode = 'lobby'; hideSheets(); loop.pause();
    $('#menuBtn').textContent = 'ゲーム一覧へ'; $('#quitBtn').textContent = 'ゲーム一覧へ';
    lobby.joinHub(hub);
    // 相手が「やめる」を選んだら、こちらもゲーム一覧へ
    const t0 = Date.now();
    import('../shared/hub-ctl.js').then(m => m.watchCtl(c => { if (c.s === 'quit' && c.t > t0) location.href = '/'; }));
  } else if (TESTING) {
    // 動作試験用（?mocknet）だけは、ここから直接対戦できる
    if (/^[A-HJ-NP-Z]{4}$/.test(hc)) openOnline(hc);
  } else {
    // ゲームは「みんなの部屋」から選ぶ形に統一：直接開いたときは部屋へ案内する
    import('../shared/ui/room-only.js').then(m => m.showRoomOnly('エアホッケー'));
  }
}

// 動作確認用（ブラウザのコンソールから状態を見られる）
window.__airHockey = { get state() { return state; }, get mode() { return mode; }, get net() { return net; }, view: R.view, lobby };
