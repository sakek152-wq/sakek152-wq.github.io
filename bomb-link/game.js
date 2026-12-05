/* BOMB LINK：画面の流れ（フェーズ1：練習モード）
   ・1台で練習：爆弾とマニュアルを下のタブで切りかえる
   ・2台で練習：片方が爆弾、もう片方がマニュアル（マニュアルは爆弾の中身を知らないので、同期なしでも遊べる）
   ・サバイバル：解除するたびにレベルが上がり、次の爆弾へ。失敗で終了
   フェーズ2で「みんなの部屋」からのオンライン協力（タイマー・ミスの同期、役割交代）を足す。 */

import { generateBomb, problemId, signatures } from './engine/gen.js';
import { newState, apply, score } from './engine/state.js';
import { newSeed } from './engine/rng.js';
import { createBombView } from './ui-bomb.js';
import { MANUAL_TABS, manualHtml } from './manual.js';
import { sound, buzz, strikeFx } from './fx.js';
import { createLobby } from '../shared/ui/lobby.js';
import { startCoop } from './coop.js';

const $ = s => document.querySelector(s);
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

let mode = null;          // 'solo' | 'bomb' | 'manual'
let bomb = null, st = null, level = 1, streak = 0, total = 0;
let startAt = 0, running = false, raf = 0, lastSec = -1;
const recent = [];        // 直近の問題の特徴（同じ問題が続かないように）


/* ---------- 画面 ---------- */
const view = createBombView($('#bombView'), { onAction: act });
let mtab = 'start';
function renderManual() {
  $('#mTabs').innerHTML = MANUAL_TABS.map(t => `<button type="button" data-t="${t.id}" class="${t.id === mtab ? 'on' : ''}">${t.label}</button>`).join('');
  $('#mBody').innerHTML = manualHtml(mtab);
}
$('#mTabs').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; mtab = b.dataset.t; renderManual(); };
$('#tabbar').onclick = e => {
  const b = e.target.closest('[data-tab]'); if (!b) return;
  showTab(b.dataset.tab);
};
function showTab(t) {
  $('#bombView').hidden = t !== 'bomb'; $('#manualView').hidden = t !== 'manual';
  $('#tabbar').querySelectorAll('button').forEach(x => x.classList.toggle('on', x.dataset.tab === t));
  scrollTo(0, 0);
}

function showBest() {
  const b = JSON.parse(ls.get('blBest') || 'null');
  $('#best').textContent = b ? `自己ベスト：${b.streak}個 連続解除（${b.score}点）` : '';
}

/* ---------- 流れ ---------- */
function startMode(m) {
  sound.unlock();
  mode = m; level = 1; streak = 0; total = 0;
  $('#menu').hidden = true; $('#play').hidden = false; $('#result').hidden = true;
  $('#play').classList.toggle('solo', m === 'solo');
  $('#tabbar').hidden = m !== 'solo';
  if (m === 'manual') {
    $('#hudLevel').textContent = 'マニュアル担当'; $('#hudTime').textContent = ''; $('#hudStrikes').textContent = '';
    mtab = 'start'; renderManual(); showTab('manual');
    return;
  }
  mtab = 'start'; renderManual();
  newBomb(level);
}

function newBomb(lv, seed) {
  bomb = generateBomb(seed != null ? seed : newSeed(), lv, recent);
  recent.push(...signatures(bomb)); while (recent.length > 40) recent.shift();
  st = newState(bomb);
  $('#result').hidden = true; document.body.classList.remove('boom');
  view.mount(bomb, st);
  showTab('bomb');
  hud();
  view.setTime(bomb.time);
  countdown(() => { startAt = performance.now(); running = true; lastSec = -1; loop(); });
}

function countdown(done) {
  const el = $('#count'); let n = 3;
  el.hidden = false; el.textContent = n; sound.beep(false);
  const t = setInterval(() => {
    n--;
    if (n > 0) { el.textContent = n; sound.beep(false); }
    else { clearInterval(t); el.hidden = true; sound.beep(true); done(); }
  }, 800);
}

function remaining() { return bomb.time - (performance.now() - startAt) / 1000; }
function loop() {
  if (!running) return;
  const r = remaining();
  view.setTime(r); hud(r);
  const s = Math.ceil(r);
  if (s !== lastSec) { lastSec = s; if (s > 0) sound.tick(s <= 30); }
  if (r <= 0) { st.over = 'exploded'; finish(false, '時間切れ'); return; }
  raf = requestAnimationFrame(loop);
}
function hud(r) {
  $('#hudLevel').textContent = `爆弾 #${level}`;
  const s = Math.max(0, Math.ceil(r == null ? bomb.time : r));
  $('#hudTime').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('#hudStrikes').textContent = '✕'.repeat(st.strikes);
}

function act(a) {
  if (!running) return;
  const res = apply(bomb, st, a);
  if (res === 'ignored') return;
  if (res === 'ok') sound.ok();
  if (res === 'solved') { sound.solved(); buzz(20); }
  if (res === 'strike' || res === 'exploded') {
    sound.strike(); buzz([80, 40, 80]); strikeFx();
  }
  view.update(st); hud(remaining());
  if (res === 'defused') finish(true);
  if (res === 'exploded') finish(false, 'ミスが3回');
}

function finish(win, why) {
  running = false; cancelAnimationFrame(raf);
  const left = Math.max(0, remaining());
  const pts = score(bomb, st, left);
  total += pts;
  if (win) { streak++; sound.defused(); buzz(40); }
  else { sound.boom(); buzz([200, 80, 300]); document.body.classList.add('boom'); }
  const prevBest = JSON.parse(ls.get('blBest') || 'null');
  const isBest = streak > 0 && (!prevBest || streak > prevBest.streak || (streak === prevBest.streak && total > prevBest.score));
  if (isBest) ls.set('blBest', JSON.stringify({ streak, score: total, at: Date.now() }));
  const used = bomb.time - left;
  $('#rTitle').textContent = win ? '解除成功' : 'BOOM!'; $('#rTitle').className = 'rtitle ' + (win ? 'win' : 'lose');
  const solved = Object.keys(st.solved).length;
  const cell = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
  $('#rStats').innerHTML = [
    cell(win ? 'かかった時間' : '失敗の理由', win ? fmt(used) : why),
    cell('残り時間', fmt(left)),
    cell('解除したモジュール', `${solved} / ${bomb.modules.length}`),
    cell('ミス', `${st.strikes}回`),
    cell('この爆弾の得点', pts),
    cell('連続解除', `${streak}個（合計 ${total}点）`),
  ].join('');
  $('#rBest').hidden = !isBest; $('#rBest').textContent = '自己ベスト更新！';
  $('#rBtns').innerHTML = win
    ? `<button class="big" id="rNext" type="button">次の爆弾へ（爆弾 #${level + 1}）</button><button class="ghost" id="rMenu" type="button">ここでやめる</button>`
    : `<button class="big" id="rRetry" type="button">同じ爆弾にもう一度</button><button class="ghost" id="rRestart" type="button">最初から（爆弾 #1）</button><button class="ghost" id="rMenu" type="button">メニューへ</button>`;
  $('#rBtns').dataset.pid = problemId(bomb);
  setTimeout(() => { $('#result').hidden = false; }, win ? 500 : 900);
  const seed = bomb.seed, lv = bomb.level;
  $('#rBtns').onclick = e => {
    const id = e.target.id;
    if (id === 'rNext') { level++; newBomb(level); }
    if (id === 'rRetry') { streak = Math.max(0, streak); newBomb(lv, seed); }
    if (id === 'rRestart') { level = 1; streak = 0; total = 0; newBomb(1); }
    if (id === 'rMenu') toMenu();
  };
}
const fmt = s => { s = Math.max(0, Math.round(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

function toMenu() {
  running = false; cancelAnimationFrame(raf);
  view.destroy(); bomb = null;
  $('#play').hidden = true; $('#result').hidden = true; $('#count').hidden = true; $('#menu').hidden = false;
  document.body.classList.remove('boom');
  showBest();
}

$('#soloBtn').onclick = () => startMode('solo');
$('#bombBtn').onclick = () => startMode('bomb');
$('#manualBtn').onclick = () => startMode('manual');
$('#quitBtn').onclick = () => { if (!running || confirmQuit()) toMenu(); };
const confirmQuit = () => true;   // 練習なのですぐ戻る（オンラインでは確認を出す）
const showSound = () => { $('#soundBtn').textContent = sound.on ? '🔊' : '🔇'; };
$('#soundBtn').onclick = () => { sound.toggle(); showSound(); };
showSound(); showBest();

/* ---------- 入口 ----------
   ・みんなの部屋から（?hub=CODE）：その部屋の相手とつないで、オンライン協力
   ・直接開いたとき：みんなの部屋への案内（マニュアルだけは読める）
   ・?practice：練習モード（動作確認用。案内からはリンクしていない）
   ・?read：マニュアルを読むだけ */
const Q = new URLSearchParams(location.search);
const HUB = (Q.get('hub') || '').toUpperCase();
let coop = null;
if (/^[A-HJ-NP-Z]{4}$/.test(HUB)) {
  $('#menu').hidden = true;
  const lobby = createLobby({
    game: 'bomb-link', title: 'BOMB LINK', mount: document.body,
    onSession(s) { sound.unlock(); coop = startCoop(s, { hub: HUB, backToRoom: () => lobby.leave() }); },
  });
  lobby.joinHub(HUB);
  window.__lobby = lobby;
} else if (Q.has('read')) {
  startMode('manual');
  $('#quitBtn').onclick = () => { location.href = '/room/'; };
} else if (!Q.has('practice')) {
  $('#menu').hidden = true;
  import('../shared/ui/room-only.js').then(m => {
    m.showRoomOnly('BOMB LINK');
    const c = document.querySelector('.roomOnly .c');
    if (c) c.insertAdjacentHTML('beforeend', '<a class="sub" href="?read">マニュアルを先に読んでおく</a>');
  });
}

// 動作確認用
window.__bomb = { get coop() { return coop; }, get bomb() { return bomb; }, get st() { return st; }, get running() { return running; }, get level() { return level; } };
