/* エアホッケー：画面の流れ（メニュー → カウントダウン → 試合 → 結果）と、入力・音・振動のつなぎ込み
   オンライン化のときは「プレイヤーごとの入力の出どころ（inputs）」と「パックの担当」を差し替える。
   物理（sim.js）と描画（render.js）はそのまま使い回す。 */

import { createLoop } from '../shared/game/loop.js';
import { createPointerInput } from '../shared/game/input.js';
import { createState, step, copyPositions, H } from './sim.js';
import { createRenderer, COLORS } from './render.js';

const $ = s => document.querySelector(s);
const field = $('#field'), canvas = $('#cv');
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

const R = createRenderer(canvas);
let state = createState();
const prev = copyPositions(state, {});
let mode = 'menu';            // menu | play | paused | over

/* ---------- 入力：画面のどこに指を置いたかで、どちらのプレイヤーの指かを決める ---------- */
const pads = createPointerInput(canvas, {
  toWorld: (x, y) => { const r = canvas.getBoundingClientRect(); return R.toWorld(x - r.left, y - r.top); },
  slotAt: w => (mode === 'play' ? (w.y >= H / 2 ? 0 : 1) : null),
  onDown: () => sound.unlock(),
});
// オンライン化のときは、相手側をネットワークからの入力に差し替える
const inputs = [() => pads.get(0), () => pads.get(1)];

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
    const ev = step(state, [inputs[0](), inputs[1]()], dt);
    for (const e of ev) handle(e);
    if (state.phase === 'count') {
      const n = Math.ceil(state.timer);
      if (n !== lastCount) { lastCount = n; sound.beep(false); }
    }
  },
  render(alpha, dt) { R.frame(state, prev, alpha, dt); },
});

function handle(e) {
  switch (e.type) {
    case 'hit':
      sound.hit(e.speed); buzz(e.speed > 900 ? 18 : 8);
      R.spark(e.x, e.y, COLORS[e.p], e.speed > 1200 ? 14 : 7, 200 + e.speed * 0.25);
      break;
    case 'wall': sound.wall(e.speed); if (e.speed > 700) R.spark(e.x, e.y, '#f4efe4', 5, 160); break;
    case 'start': sound.beep(true); break;
    case 'goal': sound.goal(); buzz([40, 40, 80]); R.goal(e.scorer); break;
    case 'over':
      sound.win(); buzz([60, 60, 120]);
      mode = 'over'; $('#pauseBtn').hidden = true; releaseWake();
      setTimeout(() => { if (mode === 'over') $('#overMenu').hidden = false; }, 700);
      break;
  }
}

/* ---------- 画面の流れ ---------- */
function newMatch() {
  state = createState({ server: Math.random() < 0.5 ? 0 : 1 });
  copyPositions(state, prev);
  pads.reset(); R.clearFx(); lastCount = 0;
}
function startMatch() {
  sound.unlock();
  newMatch();
  mode = 'play';
  $('#menu').hidden = true; $('#pauseMenu').hidden = true; $('#overMenu').hidden = true;
  $('#pauseBtn').hidden = false;
  loop.resume(); loop.start();
  requestWake();
}
function pause() {
  if (mode !== 'play') return;
  mode = 'paused'; loop.pause(); pads.reset();
  $('#pauseMenu').hidden = false; $('#pauseBtn').hidden = true;
  releaseWake();
}
function resume() {
  if (mode !== 'paused') return;
  mode = 'play'; $('#pauseMenu').hidden = true; $('#pauseBtn').hidden = false;
  // 試合中に戻るときは、もう一度カウントダウンしてから（いきなり動き出さない）
  if (state.phase === 'play') { state.phase = 'count'; state.timer = 3; lastCount = 0; }
  loop.resume(); requestWake();
}
function toMenu() {
  mode = 'menu'; loop.pause(); pads.reset(); releaseWake();
  $('#pauseMenu').hidden = true; $('#overMenu').hidden = true; $('#pauseBtn').hidden = true;
  $('#menu').hidden = false;
}

$('#startBtn').onclick = startMatch;
$('#againBtn').onclick = startMatch;
$('#restartBtn').onclick = startMatch;
$('#menuBtn').onclick = toMenu;
$('#quitBtn').onclick = toMenu;
$('#resumeBtn').onclick = resume;
$('#pauseBtn').onclick = pause;
const soundBtn = $('#soundBtn');
const showSound = () => { soundBtn.textContent = sound.on ? '🔊 サウンド ON' : '🔇 サウンド OFF'; soundBtn.setAttribute('aria-pressed', sound.on); };
soundBtn.onclick = () => { sound.toggle(); showSound(); };
showSound();

// アプリを裏に回したら自動で一時停止
document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });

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

// 動作確認用（ブラウザのコンソールから状態を見られる）
window.__airHockey = { get state() { return state; }, get mode() { return mode; }, view: R.view };
