/* ドタバタ料理店：画面の流れ・通信・音
   ■ ホストの端末が「世界」（食材・注文・火事・時間）を動かし、相手に送る
   ■ コックの位置は各自の端末が動かす（自分のコックは遅れなく動く）。相手の分は届いた位置を少し遅らせて補間
   ■ ゲストの「つかむ／置く」は、押した瞬間の位置と向きをホストに送り、ホストが判定する
   ■ 入口：?hub=CODE（トップから2人で）／?solo（ひとりで練習）／そのほかは案内 */

import { createLoop } from '../shared/game/loop.js';
import { createLobby } from '../shared/ui/lobby.js';
import { createPause } from '../shared/ui/pause.js';
import { createWorld, step, grab, throwItem, predictThrow, THROWABLE, moveChef, facing, isSolid, tileAt, pack, unpack, remain, DUR, DURS, DIFF } from './sim.js';
import { MAPS, RECIPES, mapById } from './maps.js';
import { createRenderer } from './render.js';
import { createControls } from './input.js';
import { tryGrab, aimTarget, workInfo, nextHint, orderProgress, STEPS } from './guide.js';
import { spriteURL } from './sprites.js';
import { audio } from './audio.js';

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} } };
// このゲームのバージョン（更新のたびに上げる。version.json と同じにする）
const BUILD = '20261210-1';
const Q = new URLSearchParams(location.search);
const HUB = (Q.get('hub') || '').toUpperCase();
const SOLO = Q.has('solo');

/* ---------- 設定 ---------- */
const SET = Object.assign({ bgm: 60, se: 80, mute: false, guide: true, vib: true, openAll: false }, (() => { try { return JSON.parse(ls.get('dtSet') || '{}'); } catch (e) { return {}; } })());
const saveSet = () => ls.set('dtSet', JSON.stringify(SET));

/* ---------- 音（audio.js：オリジナルの BGM と効果音） ---------- */
const sound = audio;
sound.setVolume(SET);
// スマホは「最初のタップ」まで音を出せない：どこかに触れたら有効にする
['pointerdown', 'touchend', 'keydown'].forEach(ev => addEventListener(ev, () => sound.unlock(), { capture: true, passive: true }));
const buzz = p => { if (!SET.vib) return; try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

/* ---------- 状態 ---------- */
const canvas = $('#cv'), R = createRenderer(canvas);
let world = null, scr = 'menu', me = 0, isHost = true, session = null, names = ['あなた', ''];
let paused = false, netDown = false, partnerGone = false;
const mine = { x: 0, y: 0, vx: 0, vy: 0, dx: 0, dy: 1, t: null };
const other = { x: -9, y: -9, dx: 0, dy: 1, t: null, work: false, buf: [], seen: 0 };
let lastEv = -1, lastGid = null, lastSeq = -1, grabN = 0;
// ひとりモード：2人目のコック（交代ボタンで操作するコックを入れかえる）
const alt = { x: -9, y: -9, vx: 0, vy: 0, dx: 0, dy: 1, t: null };
const posOf = who => who === me ? mine : session ? remotePos() : alt;
const ctrl = createControls({ stickZone: $('#stick'), knob: $('#knob'), base: $('#base'), btnA: $('#btnA'), btnB: $('#btnB'), onGrab: () => { sound.unlock(); doGrab(); }, onB: () => { sound.unlock(); return doThrow(); } });
function swapChef() {
  if (!SOLO || !world || scr !== 'play' || paused) return;
  const a = { ...mine }; Object.assign(mine, alt); Object.assign(alt, a);
  me = 1 - me; ctrl.work = false; sound.take(); buzz(15);
  R.float(mine.x, mine.y - 0.6, names[me], '#7dffb0'); ui.at = 0;
}
{ const b = $('#btnSw'); if (b) b.addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); sound.unlock(); swapChef(); }); }
addEventListener('keydown', e => { if ((e.key === 'l' || e.key === 'L' || e.key === 'Tab') && !e.repeat) { if (e.key === 'Tab') e.preventDefault(); swapChef(); } });

// メニューの裏に出しておく、止まったキッチン
function idle() { world = createWorld('first', 1); world.phase = 'menu'; newGameLocal(); }
const hasGame = () => world && world.phase !== 'menu';
function newGameLocal() {   // 新しい回が始まった：自分のコックを最初の位置へ
  if (SOLO) { me = 0; const s1 = world.L.spawn[1] || world.L.spawn[0]; Object.assign(alt, { x: s1.x, y: s1.y, vx: 0, vy: 0, dx: 0, dy: 1, t: null }); }
  pend = null;
  const s = world.L.spawn[me] || world.L.spawn[0];
  Object.assign(mine, { x: s.x, y: s.y, vx: 0, vy: 0, dx: 0, dy: 1, t: null });
  lastEv = world.evn || 0; lastGid = world.gid; layout();
}

/* ---------- 投げる（青ボタン：食材を持っているとき） ---------- */
function doThrow() {
  if (!world || scr !== 'play' || paused || netDown || world.phase !== 'play' || !THROWABLE(world.held[me])) return false;
  if (isHost) throwItem(world, me, mine.x, mine.y, mine.dx, mine.dy);
  else session.sendSure({ k: 'th', x: mine.x, y: mine.y, dx: mine.dx, dy: mine.dy });
  return true;
}

/* ---------- つかむ・置く ---------- */
function doGrab() {
  if (!world || scr !== 'play' || paused || netDown) return;
  const tr = tryGrab(world, me, mine);
  if (!tr.ok) { showWhy(tr.why); if (isHost) return; }
  const t = tr.f || mine.t;
  if (isHost) { grab(world, me, mine.x, mine.y, mine.dx, mine.dy, t); return; }
  const n = ++grabN, args = [mine.x, mine.y, mine.dx, mine.dy, t];
  session.sendSure({ k: 'g', x: mine.x, y: mine.y, dx: mine.dx, dy: mine.dy, tx: t ? t.x : -1, ty: t ? t.y : -1, n });
  // ゲスト：ホストの返事を待たずに、手元の画面で先に結果を出す（届いた世界で答え合わせ）
  if (tr.ok && QUICK.includes(tr.kind)) { const e = quietGrab(world, args); if (e) { pend = { n, at: performance.now(), args }; quickSnd = { k: e.k, at: performance.now() }; (e.k === 'take' ? sound.take : sound.put)(); } }
}
/* ゲストの先出し：取る・置く・のせる・捨てる だけ（売上が動く「出す」はホストの判定を待つ） */
const QUICK = ['take', 'put', 'plate', 'trash'];
let pend = null, quickSnd = null;
function quietGrab(w, args) {   // 世界のできごと番号を進めずに grab する（ホストの本物のできごとと重ならないように）
  const n0 = w.evn, l0 = w.ev.length;
  const ok = grab(w, me, ...args);
  const add = w.ev.splice(l0); w.evn = n0;
  return ok ? add[add.length - 1] || { k: 'put' } : null;
}

/* ---------- 毎ステップ（60Hz） ---------- */
let sendC = 0, sendW = 0, saveT = 0, chopT = 0, warpSeen = 0;
const loop = createLoop({
  hz: 60,
  step(dt) {
    if (!world) return;
    const frozen = paused || netDown || scr !== 'play' || world.phase !== 'play';
    const remoteNow = remotePos();
    moveChef(world, mine, frozen ? { x: 0, y: 0 } : R.stickToWorld(ctrl.x, ctrl.y), dt, session && remoteNow.x > -5 ? remoteNow : SOLO && alt.x > -5 ? alt : null);
    if (SOLO && alt.x > -5) { moveChef(world, alt, { x: 0, y: 0 }, dt, mine); alt.t = world.phase === 'play' ? aimTarget(world, 1 - me, alt, alt.t) : null; }
    mine.t = world.phase === 'play' ? aimTarget(world, me, mine, mine.t) : null;   // 狙う台（少しずれても狙いを保つ）
    if (isHost && !paused && !netDown && scr === 'play') {
      const chefs = [];
      chefs[me] = { x: mine.x, y: mine.y, dx: mine.dx, dy: mine.dy, t: mine.t, work: ctrl.work };
      if (session) chefs[1 - me] = { x: other.x, y: other.y, dx: other.dx, dy: other.dy, t: other.t, work: other.work };
      else if (SOLO) chefs[1 - me] = { x: alt.x, y: alt.y, dx: alt.dx, dy: alt.dy, t: alt.t, work: false };
      step(world, dt, chefs);
      if (world.phase === 'over' && scr === 'play') toResult();
    }
    // 切っている音
    if (ctrl.work && scr === 'play' && !frozen && (chopT += dt) > 0.13) { chopT = 0; const f = facing(world, mine.x, mine.y, mine.dx, mine.dy, mine.t); const c = f && world.cells[f.y * world.L.w + f.x]; if (c && c.t === 'C' && c.item && !world.held[me]) sound.chop(); }
    if (session) {
      if ((sendC += dt) >= 1 / 30) { sendC = 0; session.sendFast({ k: 'c', x: r2(mine.x), y: r2(mine.y), dx: r2(mine.dx), dy: r2(mine.dy), tx: mine.t ? mine.t.x : -1, ty: mine.t ? mine.t.y : -1, w: ctrl.work ? 1 : 0 }); }
      if (isHost && (sendW += dt) >= 1 / 15) { sendW = 0; sendWorld(false); }
    }
    if ((saveT += dt) > 1) { saveT = 0; save(); }
    tutCheck();
    if (mine.warped !== warpSeen) { warpSeen = mine.warped; if (warpSeen) { sound.throw(); R.burst(mine.x, mine.y); buzz(20); } }
    music(dt);
    timeFx();
    effects();
  },
  render(alpha, el) { draw(); },
});
const r2 = v => Math.round(v * 100) / 100;

/* ---------- 演出（表示と音だけ。ルールは変えない） ---------- */
// 提供した皿が、提供口から上の「品数」へ飛んでいく
function flyDish(r, wx, wy) {
  const cv = canvas.getBoundingClientRect(), p = R.toScreen(wx, wy), to = $('#scoreBox').getBoundingClientRect();
  const im = document.createElement('img'); im.className = 'flydish'; im.src = spriteURL('dish:' + r); document.body.appendChild(im);
  const x0 = cv.left + p.x - 28, y0 = cv.top + p.y - 28, x1 = to.left + 8, y1 = to.top - 6;
  const a = im.animate([{ transform: `translate(${x0}px,${y0}px) scale(.6)` }, { transform: `translate(${(x0 + x1) / 2}px,${Math.min(y0, y1) - 60}px) scale(1.3)`, offset: 0.45 }, { transform: `translate(${x1}px,${y1}px) scale(.7)` }], { duration: 650, easing: 'cubic-bezier(.3,.6,.4,1)' });
  a.onfinish = () => { im.remove(); const sb = $('#scoreBox'); sb.classList.remove('pop'); void sb.offsetWidth; sb.classList.add('pop'); };
}
// コンボ：15秒以内に続けて出すと増える（表示と音だけ）
const COMBO_GAP = 15;
let combo = 0, maxCombo = 0, lastServeT = -99, comboGid = null;
function comboHit() {
  if (comboGid !== world.gid) { comboGid = world.gid; combo = 0; maxCombo = 0; lastServeT = -99; }
  combo = world.t - lastServeT <= COMBO_GAP ? combo + 1 : 1; lastServeT = world.t; maxCombo = Math.max(maxCombo, combo);
  const el = $('#combo');
  if (combo >= 2) {
    el.hidden = false; el.textContent = `${combo}コンボ！`; el.classList.remove('pop', 'fade'); void el.offsetWidth; el.classList.add('pop');
    setTimeout(() => sound.combo(combo), 220);
    R.float(world.L.w / 2, world.L.h / 2, `${combo}コンボ！`, '#ff8a45');
  }
}
function comboTick() {
  const el = $('#combo'); if (el.hidden || !world) return;
  const left = COMBO_GAP - (world.t - lastServeT);
  if (left < 4) el.classList.add('fade');
  if (left <= 0 || world.phase !== 'play') { el.hidden = true; combo = 0; }
}
// 残り30秒：ふちが赤く光る「ラストスパート」／残り10秒：大きな秒読み
let lastSec = -1, spurtGid = null;
function timeFx() {
  if (!world || scr !== 'play' || world.tut || world.phase !== 'play') { $('#edge').className = 'edge'; $('#bigcount').hidden = true; return; }
  const rm = remain(world);
  $('#edge').className = 'edge' + (rm <= 30 ? ' on' : '') + (rm <= 10 ? ' fast' : '');
  if (rm <= 30 && spurtGid !== world.gid) { spurtGid = world.gid; banner('ラストスパート！', '', 'のこり30秒'); sound.rush(); }
  const sec = Math.ceil(rm), bc = $('#bigcount');
  if (rm <= 10 && rm > 0) {
    if (sec !== lastSec) { lastSec = sec; bc.hidden = false; bc.textContent = sec; bc.classList.remove('tick'); void bc.offsetWidth; bc.classList.add('tick'); sound.tick(sec <= 3); if (sec <= 3) buzz(25); }
  } else { bc.hidden = true; lastSec = -1; }
  comboTick();
}
// 終わり：「そこまで！」
function overStamp() { const st = $('#stamp'); st.hidden = false; $('#bigcount').hidden = true; $('#edge').className = 'edge'; buzz([60, 40, 120]); setTimeout(() => { st.hidden = true; }, 1700); }
// ハイスコア：紙吹雪
function confetti() {
  const cv = $('#confetti'), g = cv.getContext('2d'), d = Math.min(2, devicePixelRatio || 1);
  cv.width = innerWidth * d; cv.height = innerHeight * d; g.scale(d, d);
  const cols = ['#ff4d6d', '#ffd34d', '#2fbf6b', '#2f9bff', '#ff8a45', '#9b6bff'];
  const ps = Array.from({ length: 140 }, () => ({ x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5, vx: (Math.random() - 0.5) * 120, vy: 120 + Math.random() * 200, r: Math.random() * 6, vr: (Math.random() - 0.5) * 10, w: 6 + Math.random() * 6, h: 10 + Math.random() * 8, c: cols[Math.floor(Math.random() * cols.length)] }));
  let t0 = performance.now(), last = t0;
  (function f(t) {
    const dt = Math.min(0.05, (t - last) / 1000); last = t;
    g.clearRect(0, 0, innerWidth, innerHeight);
    ps.forEach(p => { p.vy += 120 * dt; p.x += (p.vx + Math.sin(t / 300 + p.r) * 40) * dt; p.y += p.vy * dt; p.r += p.vr * dt; g.save(); g.translate(p.x, p.y); g.rotate(p.r); g.fillStyle = p.c; g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(t / 200 + p.r))); g.restore(); });
    if (t - t0 < 4200 && !$('#result').hidden) requestAnimationFrame(f); else g.clearRect(0, 0, innerWidth, innerHeight);
  })(t0);
}

/* ---------- BGM・焼く音 ---------- */
let musT = 0;
function music(dt) {
  if ((musT += dt) < 0.2) return; musT = 0;
  const pl = scr === 'play' && world && world.phase !== 'menu';
  const name = !pl ? (scr === 'result' ? 'result' : 'title') : world.tut ? 'title' : world.phase === 'over' ? 'result' : remain(world) <= 30 && world.phase === 'play' ? 'hurry' : 'game';
  if (sound.bgmName !== name) sound.bgm(name);
  sound.duck(paused || netDown);
  // コンロで焼いている・煮ているものの数で「ジュー」の大きさを変える
  let n = 0;
  if (pl && !paused && !netDown && world.phase === 'play') world.cells.forEach(c => { if (!c || !c.item || (c.t !== 'S' && c.t !== 'P')) return; const it = c.item; if (it.c && it.c.length && (it.k === 'pan' || it.c.length >= 3)) n++; });
  sound.sizzle(n ? 0.5 + n * 0.25 : 0);
}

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
  chefs[me] = { ...mine, held: world.held[me], name: names[me], work: ctrl.work, chopping: ctrl.work && ui.work && ui.work.ok && ui.work.label === '切る' };
  if (session && other.x > -5) {
    const p = remotePos(), ow = workInfo(world, 1 - me, p);
    chefs[1 - me] = { ...p, held: world.held[1 - me], name: names[1 - me], work: p.work, chopping: p.work && ow.ok && ow.label === '切る' };
  } else if (SOLO && alt.x > -5) chefs[1 - me] = { ...alt, held: world.held[1 - me], name: names[1 - me], work: false, chopping: false };
  // 投げたら落ちる場所
  let tAim = null;
  if (scr === 'play' && world.phase === 'play' && !paused && THROWABLE(world.held[me])) {
    const pc = []; if (chefs[1 - me]) pc[1 - me] = chefs[1 - me];
    tAim = predictThrow(world, me, mine.x, mine.y, mine.dx, mine.dy, pc);
  }
  const aim = scr === 'play' && world.phase === 'play' && ui.grab && ui.grab.f ? { ...ui.grab.f, ok: ui.grab.ok } : null;
  R.draw(world, chefs, me, now, aim, scr === 'play' && guideOnF() ? ui.hintCells : null, tAim);
  const sw = $('#btnSw'); if (sw) { const on = SOLO && scr === 'play'; if (sw.hidden === on) sw.hidden = !on; }
  hud(now);
}
function layout() { if (!world) return; const st = $('#stage').getBoundingClientRect(); R.fit(world, st.width, st.height, innerHeight >= innerWidth); }
addEventListener('resize', () => setTimeout(layout, 60));
// 注文カードの出入りなどで、キッチンの枠の大きさが変わったら描き直す（横画面で下が切れないように）
try { let rt = 0; new ResizeObserver(() => { cancelAnimationFrame(rt); rt = requestAnimationFrame(layout); }).observe($('#stage')); } catch (e) {}

/* ---------- 上の表示：時間・提供数・注文・案内・ボタン ---------- */
let hudKey = '';
const guideOnF = () => SET.guide || (world && world.tut);
const ui = { grab: null, work: null, hint: null, hintCells: [], at: 0 };
$('#scoreIc').src = spriteURL('dish:burger');
const STEP_ING = k => spriteURL(k);
function hud(now) {
  const rm = remain(world), sec = Math.ceil(rm);
  const tt = world.tut ? '練習' : `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  if ($('#time').textContent !== tt) $('#time').textContent = tt;
  const tm = $('#timer'); tm.style.setProperty('--p', world.tut ? 1 : (rm / (world.dur || DUR)).toFixed(3));
  tm.style.setProperty('--tc', rm <= 10 ? 'var(--bad)' : rm <= 30 ? 'var(--warn)' : 'var(--ok)');
  tm.classList.toggle('low', !world.tut && world.phase === 'play' && rm <= 10);
  const sv = yen(world.money || 0); if ($('#served').textContent !== sv) $('#served').textContent = sv;
  const sc = `${world.served}品`; if ($('#servedN').textContent !== sc) $('#servedN').textContent = sc;
  // 注文カード（中身が変わったときだけ作り直す）
  const key = world.orders.map(o => o.id).join(',');
  const box = $('#orders');
  if (key !== hudKey) {
    hudKey = key;
    box.innerHTML = world.orders.slice(0, 4).map((o, k) => { const r = RECIPES[o.r];
      return `<div class="oc${k ? '' : ' first'}" data-id="${o.id}"><div class="top"><img src="${spriteURL('dish:' + o.r)}" alt="">${esc(r.name)}</div>
        <div class="steps">${STEPS[o.r].map(st => `<div class="st"><img src="${STEP_ING(st.k)}" alt=""><small>${esc(st.how)}</small></div>`).join('')}</div>
        <div class="bar"><i></i></div></div>`; }).join('');
  }
  world.orders.slice(0, 4).forEach(o => {
    const el = box.querySelector(`[data-id="${o.id}"]`); if (!el) return;
    const left = Math.max(0, 1 - (world.t - o.t0) / o.life);
    el.querySelector('.bar i').style.width = (left * 100).toFixed(1) + '%';
    el.classList.toggle('warn', left < 0.45 && left >= 0.2); el.classList.toggle('late', left < 0.2);
  });
  // 案内とボタン（0.1秒ごと）
  if (now - ui.at > 100) {
    ui.at = now;
    const live = scr === 'play' && world.phase === 'play';
    ui.grab = live ? tryGrab(world, me, mine) : null;
    ui.work = live ? workInfo(world, me, mine) : null;
    ui.hint = live ? nextHint(world, me, mine) : null;
    ui.hintCells = ui.hint ? ui.hint.cells : [];
    const A = $('#btnA'), B = $('#btnB');
    const la = ui.grab ? ui.grab.label : 'つかむ', lb = ui.work ? ui.work.label : '切る';
    if ($('#lbA').textContent !== la) $('#lbA').textContent = la;
    if ($('#lbB').textContent !== lb) $('#lbB').textContent = lb;
    A.classList.toggle('off', !live || !ui.grab.ok); A.classList.toggle('warn', !!(ui.grab && ui.grab.warn));
    B.classList.toggle('off', !live || !ui.work.ok);
    const gt = live && world.tut ? tutText() : !live ? (world.phase === 'count' ? 'まもなくスタート！ 注文カードを見ておこう' : '') : ui.grab && ui.grab.warn ? `⚠ ${ui.grab.warn}` : ui.hint ? ui.hint.text : '注文カードを見て、材料を取りに行こう';
    if ($('#guideTx').textContent !== gt) $('#guideTx').textContent = gt;
    $('#guide').classList.toggle('off', !guideOnF() || !gt);
    // 注文の工程の進み
    const pg = orderProgress(world);
    world.orders.slice(0, 4).forEach((o, k) => { const el = box.querySelector(`[data-id="${o.id}"]`); if (!el) return; el.querySelectorAll('.st').forEach((c, j) => { const v = pg[k][j]; c.className = 'st s' + v; }); });
  }
  // カウントダウン
  const cd = $('#count');
  if (world.phase === 'count' && scr === 'play') { const n = Math.ceil(-world.t); cd.hidden = false; cd.classList.remove('cgo'); if (cd.textContent !== String(n)) { cd.textContent = n; sound.count(false); } }
  else if (!cd.hidden && world.phase === 'play' && world.t < 0.8) { if (cd.textContent !== 'スタート！') { cd.textContent = 'スタート！'; cd.classList.add('cgo'); sound.count(true); } }
  else cd.hidden = true;
}
/* 押しても何も起きなかったときの理由 */
function showWhy(t) {
  if (!t) return;
  const w = $('#why'); w.textContent = t; w.hidden = false; w.style.animation = 'none'; void w.offsetWidth; w.style.animation = '';
  clearTimeout(showWhy.t); showWhy.t = setTimeout(() => { w.hidden = true; }, 1800);
  buzz(20);
}
const ingIcons = r => ({ salad: '🥬🍅', soup: '🍅🍅🍅', burger: '🍞🥩🥬' })[r] || '';

/* ---------- できごと（音・浮かぶ文字・帯） ---------- */
function banner(text, cls = '', sub = '') {
  const b = $('#banner'); b.className = 'banner ' + cls; b.innerHTML = esc(text) + (sub ? `<small>${esc(sub)}</small>` : ''); b.hidden = false;
  b.style.animation = 'none'; void b.offsetWidth; b.style.animation = '';
  clearTimeout(banner.t); banner.t = setTimeout(() => { b.hidden = true; }, 1900);
}
const quickDone = e => { if (!quickSnd || performance.now() - quickSnd.at > 900) return false; quickSnd = null; return true; };
function effects() {
  if (!world || !world.ev) return;
  if (world.gid !== lastGid) newGameLocal();
  for (const e of world.ev) {
    if (e.id <= lastEv) continue; lastEv = e.id;
    const at = i => ({ x: (i % world.L.w) + 0.5, y: Math.floor(i / world.L.w) + 0.3 });
    switch (e.k) {
      case 'take': if (e.who === me && !quickDone(e)) sound.take(); break;
      case 'put': case 'plate': if (e.who === me && !quickDone(e)) sound.put(); break;
      case 'trash': if (e.who === me) { if (!quickDone(e)) sound.put(); } else if (e.who === -1 && e.x != null) { sound.put(); R.float(e.x + 0.5, e.y + 0.3, 'すてた', '#d8c8b8'); } break;
      case 'cut': sound.cut(); R.burst(e.x + 0.5, e.y + 0.4); break;
      case 'serve': sound.serve(); buzz(30); R.float(e.x + 0.5, e.y + 0.3, `+${yen(e.price || 0)}`, '#ffd34d'); R.burst(e.x + 0.5, e.y + 0.4); flyDish(e.r, e.x + 0.5, e.y + 0.5); comboHit(); break;
      case 'wrong': sound.wrong(); R.float(e.x + 0.5, e.y + 0.3, 'ちがう！', '#ff6262'); if (e.who === me) buzz([40, 40, 40]); break;
      case 'done': sound.done(); R.burst(at(e.i).x, at(e.i).y + 0.1, true); R.float(at(e.i).x, at(e.i).y, 'できた！', '#7dffb0'); break;
      case 'over': if (!world.tut) overStamp(); break;
      case 'burnt': sound.burnt(); R.float(at(e.i).x, at(e.i).y, '焦げた！', '#ff9b4a'); break;
      case 'fire': sound.fire(); buzz([80, 60, 80]); banner('火事だ！', '', '消火器を持って「消火」を長押し'); break;
      case 'out': sound.out(); R.float(e.x + 0.5, e.y + 0.3, '消えた', '#bfe6f7'); break;
      case 'rush': sound.rush(); buzz([60, 40, 60]); banner('ラッシュ！', 'blue', '注文が一気に来た'); break;
      case 'move': sound.move(); banner('キッチンが動く！', 'green'); break;
      case 'dark': sound.move(); banner('停電！', '', 'コックのまわりしか見えない'); buzz([30, 30, 30]); break;
      case 'light': sound.done(); break;
      case 'warp': sound.throw(); R.burst(e.x + 0.5, e.y + 0.5); break;
      case 'expire': sound.expire(); showWhy(`${RECIPES[e.r].name}の注文が時間切れ…`); break;
      case 'hot': break;
      case 'throw': sound.throw(); break;
      case 'land': sound.put(); R.burst(e.x + 0.5, e.y + 0.4); break;
      case 'catch': { sound.take(); const p = posOf(e.who); R.float(p.x, p.y - 0.5, 'キャッチ！', '#7dffb0'); break; }
      case 'drop': sound.put(); break;
    }
  }
}

/* ---------- 画面 ----------
   タイトル（自分だけ）→ マップと難しさ（scr 'menu'）→ ゲーム（'play'）→ 結果（'result'）
   2人のときは、ホストの scr に合わせて画面が切りかわる。ゲストのボタンはホストへの「お願い」になる */
// ベスト記録：マップ × 難しさ × 時間（90秒は前と同じ保存名）
// ベスト記録：売上（円）。マップ × 難しさ × 時間ごと
const yen = n => '¥' + Number(n).toLocaleString('ja-JP');
const bestKey = (id, d, du = 90) => `dtBestY:${id}:${d}:${du}`;
const getBest = (id, d, du = 90) => +ls.get(bestKey(id, d, du)) || 0;
const DUR_NAME = { 90: '90秒', 120: '2分', 180: '3分' };
let durSel = DURS.includes(+ls.get('dtDur')) ? +ls.get('dtDur') : 90;
// 星の基準（90秒での品数 × ¥500 を売上の目安に）
const STARS = { first: [3, 6, 9], split: [3, 5, 8], moving: [2, 5, 7], belt: [3, 6, 9], dark: [2, 5, 7], warp: [2, 5, 8] };
const starLine = (id, du = 90) => (STARS[id] || [3, 6, 9]).map(v => Math.round(v * du / 90) * 500);
const starsOf = (id, n, du = 90) => starLine(id, du).filter(v => n >= v).length;
let diffSel = DIFF[ls.get('dtDiff')] ? ls.get('dtDiff') : 'normal';
/* ステージ制：前のマップで★を1つ取ると、次のマップが開く（どの難しさ・時間でもよい）。
   2人のときは、どちらかが開けていれば遊べる。設定で「全部開く」にもできる */
function myOpen() {
  if (SET.openAll) return MAPS.length;
  let n = 1;
  while (n < MAPS.length && Object.keys(DIFF).some(d => DURS.some(du => starsOf(MAPS[n - 1].id, getBest(MAPS[n - 1].id, d, du), du) >= 1))) n++;
  return n;
}
let peerOpen = 0;
const openN = () => Math.max(myOpen(), peerOpen);
const isOpen = id => MAPS.findIndex(m => m.id === id) < openN();
const sendOpen = () => { if (session) session.sendSure({ k: 'un', n: myOpen() }); };
const hideAll = () => ['#title', '#menu', '#result', '#howto', '#settings', '#bestSheet'].forEach(q => { $(q).hidden = true; });

function showTitle() {
  hideAll(); $('#title').hidden = false;
  $('#tSub').textContent = session ? `${names[me]} と ${names[1 - me] || '相手'} で、90秒で何品出せるか！` : 'ひとりで2人分：「交代」ボタンでコックを入れかえる';
  if (!$('#tDish').children.length) $('#tDish').innerHTML = [['burger', 5, 9, 0], ['soup', 72, 6, 0.4], ['salad', 6, 56, 0.8], ['burger', 74, 54, 1.2]].map(([d, x, y, dl]) => `<img src="${spriteURL('dish:' + d)}" alt="" style="left:${x}%;top:${y}%;animation-delay:${dl}s">`).join('');
}
function showMenu() {
  scr = 'menu'; hideAll(); $('#menu').hidden = false;
  $('#durSeg').innerHTML = DURS.map(d => `<button type="button" role="radio" data-du="${d}" aria-checked="${d === durSel}">${DUR_NAME[d]}</button>`).join('');
  $('#diffSeg').innerHTML = Object.entries(DIFF).map(([k, d]) => `<button type="button" role="radio" data-d="${k}" aria-checked="${k === diffSel}">${d.name}<small>${{ easy: '期限ながめ・焦げにくい', normal: 'いつもの', hard: '注文が早い・焦げやすい' }[k]}</small></button>`).join('');
  $('#tutCard').classList.toggle('done', !!ls.get('dtTutDone'));
  const on = openN();
  $('#maps').innerHTML = MAPS.map((m, i) => {
    const b = getBest(m.id, diffSel, durSel), st = starsOf(m.id, b, durSel);
    if (i >= on) return `<button class="mp lock" type="button" data-lock="${m.id}"><span class="ic"><span class="lk">🔒</span></span><b>${esc(m.name)}</b><span>${i === on ? `「${esc(MAPS[i - 1].name)}」で★1つ取ると開く` : 'まだ先のマップ'}</span></button>`;
    return `<button class="mp${isHost ? '' : ' wait'}" type="button" data-map="${m.id}"><span class="ic">${m.recipes.map(r => `<img src="${spriteURL('dish:' + r)}" alt="">`).join('')}</span><b>${esc(m.name)}</b><span>${esc(m.blurb)}</span><span class="mb">${b ? `<em>ベスト ${yen(b)}</em><span class="stars-s">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span>` : ''}</span></button>`;
  }).join('');
  $('#menuNote').textContent = session ? (isHost ? 'マップを選ぶと、2人とも始まります' : `選ぶと${names[1 - me] || '相手'}に伝わって始まります`) : '';
}
$('#durSeg').onclick = e => { const b = e.target.closest('[data-du]'); if (!b) return; durSel = +b.dataset.du; ls.set('dtDur', durSel); sound.unlock(); sound.take(); showMenu(); };
$('#diffSeg').onclick = e => { const b = e.target.closest('[data-d]'); if (!b) return; diffSel = b.dataset.d; ls.set('dtDiff', diffSel); sound.unlock(); sound.take(); showMenu(); };
$('#maps').onclick = e => {
  const lk = e.target.closest('[data-lock]');
  if (lk) { sound.unlock(); sound.wrong(); const i = MAPS.findIndex(m => m.id === lk.dataset.lock); $('#menuNote').textContent = i === openN() ? `「${MAPS[i - 1].name}」で★を1つ取ると開きます` : 'ひとつ前のマップから順に開いていきます'; return; }
  const b = e.target.closest('[data-map]'); if (!b) return; sound.unlock();
  if (isHost) startMap(b.dataset.map, diffSel, false, durSel); else { session.sendSure({ k: 'req', a: 'map', map: b.dataset.map, diff: diffSel, dur: durSel }); $('#menuNote').textContent = '伝えました…'; }
};
$('#tutCard').onclick = () => { sound.unlock(); if (isHost) startMap('first', 'normal', true); else { session.sendSure({ k: 'req', a: 'tut' }); $('#menuNote').textContent = '伝えました…'; } };
$('#mBack').onclick = () => showTitle();
$('#tStart').onclick = () => { sound.unlock(); sound.ui(); showMenu(); };
$('#tQuit').onclick = () => quit();
function startMap(id, diff = 'normal', tut = false, dur = 90) {
  world = createWorld(id, (Date.now() & 0x7fffffff) || 1, diff, tut, dur);
  scr = 'play'; hideAll(); tutDoneAt = 0;
  newGameLocal(); sendWorld(true);
}
let resultShown = -1;
function toResult() {
  scr = 'result';
  if (isHost) sendWorld(true);
  showResult();
}
function showResult(now) {
  if (!world || resultShown === world.gid) return;
  if (!now && world.phase === 'over' && !world.tut) { const g = world.gid; resultShown = g; setTimeout(() => { if (world && world.gid === g) { resultShown = -1; showResult(true); } }, 1700); sound.over(); return; }
  resultShown = world.gid;
  const du = world.dur || 90, m = mapById(world.map), d = world.diff || 'normal', prev = getBest(m.id, d, du), money = world.money || 0, nb = money > prev;
  const open0 = myOpen();
  if (nb) ls.set(bestKey(m.id, d, du), money);
  if (nb && money > 0) setTimeout(() => { confetti(); sound.fanfare(); buzz([40, 30, 40, 30, 120]); }, 950);
  const st = starsOf(m.id, money, du);
  const open1 = myOpen(), opened = open1 > open0 ? MAPS[open1 - 1] : null;
  sendOpen();
  hideAll(); $('#result').hidden = false;
  $('#rMap').textContent = `${m.name}・${DIFF[d].name}・${DUR_NAME[du] || du + '秒'}`;
  $('#rStars').querySelectorAll('i').forEach((el, k) => { el.className = ''; if (k < st) setTimeout(() => { el.className = 'on'; sound.tick(true); }, 300 + k * 260); });
  // 数字のカウントアップ
  // 合計金額のカウントアップ（チャリン音つき）
  const el = $('#rServed'), n = money, t0 = performance.now(); let lastK = -1;
  (function up(t) { const a = Math.min(1, (t - t0) / 1200), v = Math.round(n * (1 - Math.pow(1 - a, 3)) / 10) * 10; el.textContent = yen(a >= 1 ? n : v); const k = Math.floor(a * 8); if (k !== lastK && a < 1 && n) { lastK = k; sound.tick(false); } if (a < 1) requestAnimationFrame(up); })(t0);
  const rb = $('#rBest'); rb.className = 'best' + (nb ? ' new' : '');
  rb.textContent = nb ? (prev ? `ハイスコア更新！（前は${yen(prev)}）` : 'はじめての記録！') : `ベスト ${yen(prev)}`;
  const next = starLine(m.id, du).find(v => v > money);
  const mc = comboGid === world.gid ? maxCombo : 0;
  // 料理ごとの内訳
  const byR = {}; (world.sold || []).forEach(r => { byR[r] = (byR[r] || 0) + 1; });
  $('#rBreak').innerHTML = Object.keys(byR).length ? Object.entries(byR).map(([r, c]) => `<div><img src="${spriteURL('dish:' + r)}" alt=""><span>${esc(RECIPES[r].name)}</span><span>${yen(RECIPES[r].price)} × ${c}</span><b>${yen(RECIPES[r].price * c)}</b></div>`).join('') : '';
  $('#rMvp').innerHTML = mvpHtml();
  $('#rOpen').hidden = !opened; if (opened) { $('#rOpen').textContent = `🔓 新しいマップ「${opened.name}」が開いた！`; setTimeout(() => sound.combo(3), 1600); }
  $('#rStats').innerHTML = `<div><b>${world.served}</b>提供した品数</div><div><b>${mc >= 2 ? mc : '—'}</b>最大コンボ</div><div><b>${world.failed}</b>時間切れ</div>`
    + (next ? `<p class="note" style="grid-column:1/4">あと${yen(next - money)}で ★${starLine(m.id, du).indexOf(next) + 1}</p>` : '');
  $('#rBtns').innerHTML = `<button class="go" data-a="again" type="button">もう一度</button><div class="two"><button class="ghost" data-a="menu" type="button">マップを選ぶ</button><button class="ghost" data-a="quit" type="button">やめる</button></div>`
    + (session && !isHost ? `<p class="note">ボタンを押すと${esc(names[1 - me] || '相手')}に伝わります</p>` : '');
}
$('#rBtns').onclick = e => {
  const b = e.target.closest('[data-a]'); if (!b) return; sound.unlock();
  const a = b.dataset.a;
  if (a === 'quit') return quit();
  if (!isHost) { session.sendSure({ k: 'req', a }); b.textContent = '伝えました…'; return; }
  if (a === 'again') startMap(world.map, world.diff, false, world.dur || 90); else { idle(); showMenu(); sendWorld(true); }
};
/* 2人それぞれの活躍と MVP */
function mvpHtml() {
  const S = world.st; if (!S || !(session || SOLO)) return '';
  const pts = s => s.money / 100 + s.cut * 2 + s.pass * 3 + s.fire * 5;
  const p = [pts(S[0]), pts(S[1])], mv = p[0] === p[1] ? -1 : p[0] > p[1] ? 0 : 1;
  const row = (lab, f) => `<tr><th>${lab}</th>${[0, 1].map(k => `<td>${f(S[k])}</td>`).join('')}</tr>`;
  const nm = k => esc(names[k] || (k ? '相手' : 'あなた'));
  return `<table class="mvp"><tr><th></th>${[0, 1].map(k => `<td class="${mv === k || mv < 0 ? 'top' : ''}">${mv === k ? '<span class="crown">👑 MVP</span>' : mv < 0 && p[0] > 0 ? '<span class="crown">👑 2人ともMVP</span>' : ''}<b>${nm(k)}</b></td>`).join('')}</tr>`
    + row('出した', s => `${s.n}品<small>${yen(s.money)}</small>`) + row('切った', s => `${s.cut}回`) + row('投げて渡した', s => `${s.pass}回`) + row('消火', s => `${s.fire}回`) + '</table>';
}
function quit() {
  if (session) { lobby && lobby.leave(); return; }
  location.href = '/';
}

/* ---------- チュートリアル（2人でもひとりでも。時間制限なし・サラダ1品） ---------- */
let tutDoneAt = 0;
const TUT = [
  ['スティックで動いて、レタスの箱の前で「取る」', w => has(w, it => it.k === 'lettuce') || onPlate(w, 'lettuce')],
  ['まな板に置いて、「切る」を長押し', w => has(w, it => it.k === 'lettuce' && it.st === 'cut') || onPlate(w, 'lettuce')],
  ['トマトも同じように、取って切ろう', w => has(w, it => it.k === 'tomato' && it.st === 'cut') || onPlate(w, 'tomato')],
  ['お皿を取って、切った野菜を2つのせよう', w => has(w, it => it.k === 'plate' && it.c.length >= 2)],
  ['提供口（緑の台）で「出す」！', w => w.served >= 1],
];
function allItems(w) { const r = []; w.cells.forEach(c => c && c.item && r.push(c.item)); w.held.forEach(h => h && r.push(h)); return r; }
const has = (w, f) => allItems(w).some(f);
const onPlate = (w, k) => allItems(w).some(it => it.k === 'plate' && it.c.some(x => x.k === k));
let tutMax = 0, tutGid = null;
function tutText() {
  if (tutGid !== world.gid) { tutGid = world.gid; tutMax = 0; }
  let i = 0; while (i < TUT.length && TUT[i][1](world)) i++;
  i = tutMax = Math.max(tutMax, i);   // 一度進んだステップには戻らない
  return i >= TUT.length ? 'できた！ チュートリアル完了' : `ステップ ${i + 1}/${TUT.length}：${TUT[i][0]}`;
}
function tutCheck() {
  if (!world || !world.tut || scr !== 'play' || world.served < 1 || tutDoneAt) return;
  tutDoneAt = performance.now(); ls.set('dtTutDone', '1');
  banner('チュートリアル完了！', 'green', 'これで遊べる。マップを選ぼう');
  if (isHost) setTimeout(() => { if (world && world.tut) { idle(); showMenu(); sendWorld(true); } }, 2600);
}

/* ---------- あそびかた ---------- */
const HOW = [
  ['注文どおりに作って出す', '上の注文カードを見て、材料を用意。皿にのせて、緑の提供口で「出す」。料理ごとに値段がある（サラダ¥400〜チーズバーガー¥1000）。時間内の売上を競おう！', `<img src="${spriteURL('dish:salad')}"><span class="ar">＝</span><img src="${spriteURL('lettuce:cut')}"><img src="${spriteURL('tomato:cut')}"><span class="ar">＋</span><img src="${spriteURL('plate')}">`],
  ['動かし方', '左のスティックで歩く。右の大きいボタンで、取る・置く・のせる・出す。青いボタンを押しっぱなしで切る。食材を持っているときの青いボタンは「投げる」。', `<span class="bt b">切る</span><span class="bt">取る</span>`],
  ['切る・焼く・煮る', '箱から取った食材は、まな板で切る。肉はフライパンで焼く。トマトは3つなべに入れて煮る。', `<img src="${spriteURL('meat:raw')}"><span class="ar">→</span><img src="${spriteURL('meat:cut')}"><span class="ar">→</span><img src="${spriteURL('meat:cooked')}">`],
  ['焦げると火事！', '焼けたら早めに皿へ。放っておくと焦げて火が出て、燃え広がる。消火器を持って「消火」を長押し。', `<img src="${spriteURL('burnt')}"><span class="ar">→</span><img src="${spriteURL('ext')}">`],
];
let howI = 0;
function showHow(i = 0) {
  howI = i; $('#howto').hidden = false;
  $('#howPages').innerHTML = HOW.map(([h, p, art], k) => `<div class="pg" ${k === i ? '' : 'hidden'}><div class="art">${art}</div><h3>${h}</h3><p>${p}</p></div>`).join('');
  $('#howDots').innerHTML = HOW.map((_, k) => `<i class="${k === i ? 'on' : ''}"></i>`).join('');
  $('#howPrev').textContent = i ? 'もどる' : 'とじる';
  $('#howNext').textContent = i < HOW.length - 1 ? '次へ' : 'チュートリアルへ';
}
$('#tHow').onclick = () => showHow(0);
$('#howPrev').onclick = () => howI ? showHow(howI - 1) : ($('#howto').hidden = true);
$('#howNext').onclick = () => { if (howI < HOW.length - 1) showHow(howI + 1); else { $('#howto').hidden = true; showMenu(); } };

/* ---------- 設定 ---------- */
function showSettings() {
  $('#settings').hidden = false;
  const rng = (id, o, v) => { $(id).value = v; $(id).style.setProperty('--v', v + '%'); $(o).textContent = v; };
  rng('#sBgm', '#oBgm', SET.bgm); rng('#sSe', '#oSe', SET.se);
  $('#sMute').checked = SET.mute; $('#sGuide').checked = SET.guide; $('#sVib').checked = SET.vib; $('#sOpen').checked = SET.openAll;
}
$('#tSet').onclick = showSettings;
$('#sBgm').oninput = e => { SET.bgm = +e.target.value; e.target.style.setProperty('--v', SET.bgm + '%'); $('#oBgm').textContent = SET.bgm; saveSet(); sound.setVolume(SET); };
$('#sSe').oninput = e => { SET.se = +e.target.value; e.target.style.setProperty('--v', SET.se + '%'); $('#oSe').textContent = SET.se; saveSet(); sound.setVolume(SET); };
$('#sSe').onchange = () => { sound.unlock(); sound.take(); };
$('#sMute').onchange = e => { SET.mute = e.target.checked; saveSet(); sound.setVolume(SET); };
$('#sGuide').onchange = e => { SET.guide = e.target.checked; saveSet(); };
$('#sOpen').onchange = e => { SET.openAll = e.target.checked; saveSet(); sendOpen(); };
$('#sVib').onchange = e => { SET.vib = e.target.checked; saveSet(); if (SET.vib) buzz(30); };
$('#sClose').onclick = () => { $('#settings').hidden = true; };

/* ---------- ベスト記録 ---------- */
$('#tBest').onclick = () => {
  $('#bestTable').innerHTML = `<p class="note">時間：${DUR_NAME[durSel]}（マップ選びの画面で変えられる）</p><table class="bt3"><tr><th></th>${Object.values(DIFF).map(d => `<th>${d.name}</th>`).join('')}</tr>${MAPS.map(m => `<tr><td>${esc(m.name)}</td>${Object.keys(DIFF).map(d => { const b = getBest(m.id, d, durSel); return `<td>${b ? `${yen(b)}<br><span style="color:#e0a400">${'★'.repeat(starsOf(m.id, b, durSel))}</span>` : '—'}</td>`; }).join('')}</tr>`).join('')}</table>`;
  $('#bestSheet').hidden = false;
};
$('#bClose').onclick = () => { $('#bestSheet').hidden = true; };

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
    if (pend) {   // 先出しした「つかむ」をホストがまだ受け取っていなければ、届いた世界にも重ねる
      if (fresh || (nw.gack || 0) >= pend.n || performance.now() - pend.at > 800) pend = null;
      else quietGrab(nw, pend.args);
    }
    world = nw;
    if (fresh) newGameLocal();
  } else idle();
  if (m.scr === 'menu' && scr !== 'menu') { if (scr === 'play' || scr === 'result') showMenu(); else scr = 'menu'; }
  if (m.scr === 'play' && scr !== 'play') { scr = 'play'; hideAll(); layout(); }
  if (m.scr === 'result' && scr !== 'result') { scr = 'result'; showResult(); }
}
function onMsg(m) {
  switch (m.k) {
    case 'start': break;
    case 'c': other.x = m.x; other.y = m.y; other.dx = m.dx; other.dy = m.dy; other.t = m.tx >= 0 ? { x: m.tx, y: m.ty } : null; other.work = !!m.w; other.buf.push({ t: performance.now(), ...m }); if (other.buf.length > 30) other.buf.shift(); break;
    case 'w': if (!isHost) applyWorld(m); break;
    case 'g': if (isHost && world && m.n) world.gack = Math.max(world.gack || 0, m.n);
      if (isHost && world && scr === 'play' && !paused) grab(world, 1 - me, m.x, m.y, m.dx, m.dy, m.tx >= 0 ? { x: m.tx, y: m.ty } : null); break;
    case 'th': if (isHost && world && scr === 'play' && !paused) throwItem(world, 1 - me, m.x, m.y, m.dx, m.dy); break;
    case 'req':
      if (!isHost) break;
      if (m.a === 'map' && scr === 'menu' && isOpen(m.map)) startMap(m.map, DIFF[m.diff] ? m.diff : 'normal', false, DURS.includes(m.dur) ? m.dur : 90);
      else if (m.a === 'tut' && scr === 'menu') startMap('first', 'normal', true);
      else if (m.a === 'again' && scr === 'result') startMap(world.map, world.diff, false, world.dur || 90);
      else if (m.a === 'menu' && (scr === 'result' || scr === 'play')) { idle(); showMenu(); sendWorld(true); ctl && ctl.sendCtl('play', 'dotabata').catch(() => {}); setPaused(false); }
      break;
    case 'un': peerOpen = m.n | 0; if (scr === 'menu' && !$('#menu').hidden) showMenu(); break;
    case 'hello':
      checkVersion(m.v);
      if (m.un) { peerOpen = m.un | 0; if (scr === 'menu' && !$('#menu').hidden) showMenu(); }
      // 再読み込み・アプリが落ちた：ホストが世界をなくしていたら、相手の分を引き継ぐ
      if (isHost && !hasGame() && m.w && m.scr !== 'menu') { world = unpack(m.w); scr = m.scr; if (scr === 'play') { hideAll(); newGameLocal(); } else if (scr === 'result') showResult(true); }
      if (isHost) sendWorld(true);
      break;
    case 'bye': partnerLeft(); break;
  }
}
/* ---------- 2台のバージョン合わせ ----------
   片方が古いまま（前に開いたページを使い続けている等）だと、ホストの古いルールで動いてしまう。
   自分のほうが古ければ自動で開き直す。相手が古ければ、相手に開き直してもらうよう知らせる */
let verWarned = false;
function checkVersion(v) {
  if (v === BUILD) return;
  if (v && v > BUILD) {
    $('#netTitle').textContent = '新しいバージョンがあります'; $('#netText').textContent = '最新にして開き直します…'; $('#netOv').hidden = false;
    save(); setTimeout(() => location.reload(), 1500); return;
  }
  if (verWarned) return; verWarned = true;
  const nm = names[1 - me] || '相手';
  $('#netTitle').textContent = `${nm}のアプリが古いままです`;
  $('#netText').innerHTML = `${esc(nm)}の画面で、このページを一度閉じて開き直してもらってください。<br>（古いままだと、新しいマップや売上が正しく動きません）<br><button class="ghost" id="verOk" type="button" style="margin-top:10px;width:100%">わかった</button>`;
  $('#netOv').hidden = false; $('#verOk').onclick = () => { $('#netOv').hidden = true; };
}
// メニューにいる間は、ときどき新しいバージョンが出ていないか確かめる（ゲーム中は確かめない）
setInterval(async () => {
  if (scr === 'play' || document.hidden) return;
  try { const r = await fetch('version.json?' + Date.now(), { cache: 'no-store' }); const j = await r.json(); if (j.v && j.v > BUILD) { save(); location.reload(); } } catch (e) {}
}, 45000);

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
// 一時停止の画面に「ゲームのメニューへ」を足す（共通の部品はそのまま、このゲームの中だけで足す）
{
  const sheet = document.querySelector('.pzSheet .c'), q = sheet && sheet.querySelector('.q');
  if (sheet && q) {
    const b = document.createElement('button'); b.type = 'button'; b.className = 'q'; b.textContent = 'このゲームのメニューへ';
    b.onclick = () => toGameMenu();
    sheet.insertBefore(b, q);
  }
}
// ゲーム中にゲームのメニュー（マップ選び）へ戻る。2人なら相手もメニューへ
function toGameMenu() {
  if (session && !isHost) { session.sendSure({ k: 'req', a: 'menu' }); ctl && ctl.sendCtl('play', 'dotabata').catch(() => {}); setPaused(false); return; }
  if (ctl) ctl.sendCtl('play', 'dotabata').catch(() => {});
  setPaused(false); idle(); showMenu(); sendWorld(true);
}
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
        else if (st === 'open') { netDown = false; $('#netOv').hidden = true; if (isHost) session.sendSure({ k: 'start' }); session.sendSure({ k: 'hello', v: BUILD, un: myOpen(), scr, w: world ? pack(world) : null }); }
      });
      // 落ちる前の続きがあれば
      const sv = loadSaved();
      if (sv && sv.w && isHost) { world = unpack(sv.w); scr = sv.scr; newGameLocal(); if (sv.pos) { mine.x = sv.pos.x; mine.y = sv.pos.y; } if (scr === 'result') showResult(true); else hideAll(); }
      else { scr = 'menu'; showTitle(); }
      if (isHost) session.sendSure({ k: 'start' });
      session.sendSure({ k: 'hello', v: BUILD, un: myOpen(), scr, w: world ? pack(world) : null });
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
  isHost = true; scr = 'menu'; names = ['コック1', 'コック2']; showTitle();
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
