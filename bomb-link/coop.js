/* BOMB LINK：オンライン協力（みんなの部屋から2人で）
   ■ 決めごと：役割・次の爆弾・やり直しなどは「ホスト」が決める。ゲストのボタンは要望（req）としてホストに送る
   ■ 爆弾の中身：爆弾処理担当の端末の中だけ。分析担当に送るのは
       b  … モジュールの種類と並び・制限時間（中身・正解は送らない）
       t  … 残り時間・ミス数・解除済みのモジュール
       ev … 演出用（ミスした／解除した）
       end… 結果（このときだけ、再挑戦用にシードを送る）
   ■ 切断：タイマーを止めて待つ → つながったら3秒数えて再開
   ■ 再読み込み・アプリが落ちたとき：両端末とも、進行状況（co）と爆弾の記録（シード＋操作の記録）を localStorage に
     保存しておき（6時間）、続きから戻る
   ■ 一時停止：どちらかが押すと2人ともタイマーが止まる（ふたりの部屋の ctl で知らせ合う）。「やめる」で2人ともゲーム一覧へ */

import { generateBomb, signatures } from './engine/gen.js';
import { newState, apply, replay, score } from './engine/state.js';
import { newSeed } from './engine/rng.js';
import { MODULE_NAMES } from './engine/rules.js';
import { createBombView } from './ui-bomb.js';
import { MANUAL_TABS, manualHtml } from './manual.js';
import { sound, buzz, strikeFx } from './fx.js';
import { createPause } from '../shared/ui/pause.js';
import { sendCtl, watchCtl } from '../shared/hub-ctl.js';

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };
const SAVE_MS = 6 * 36e5;
const ss = {
  get(k) { try { const v = JSON.parse(localStorage.getItem(k) || 'null'); return v && Date.now() - (v.t || 0) < SAVE_MS ? v : null; } catch (e) { return null; } },
  set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, JSON.stringify({ ...v, t: Date.now() })); } catch (e) {} },
};
const fmt = s => { s = Math.max(0, Math.ceil(s)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function startCoop(session, { hub, backToRoom }) {
  const me = session.me, names = session.names;
  const KEY = 'bl:' + hub;
  const saved = ss.get(KEY) || {};

  /* 2人で共有する進行状況（ホストが正） */
  let co = saved.co || null;
  const freshCo = () => ({ bombRole: 0, level: 1, streak: 0, total: 0, phase: 'roles', round: 0, seed: null, result: null });

  // 爆弾処理担当の端末だけが持つもの
  let bomb = null, st = null, myRound = -1, remain = 0, running = false, paused = false, raf = 0, lastFrame = 0, lastSent = 0, lastSec = -1;
  const recent = [];
  // 分析担当の端末が持つもの（中身は持たない）
  let info = null, aRemain = 0, aAt = 0, aRunning = false, aStrikes = 0, aSolved = new Set(), aLastSec = -1;
  let mtab = 'start', partnerGone = false, recordedRound = -1, userPaused = false;

  const isBomb = () => co && co.bombRole === me;
  const save = () => ss.set(KEY, { co, bomb: bomb && isBomb() ? { round: myRound, seed: bomb.seed, level: bomb.level, log: st.log, remain } : null });
  const view = createBombView($('#bombView'), { onAction: act });

  /* ---------- 送受信 ---------- */
  const send = m => session.sendSure(m);
  session.onMessage(m => {
    switch (m.k) {
      case 'start': break;                                   // ロビーの合図（すでに始まっていれば何もしない）
      case 'hello': onHello(m); break;
      case 'co': adoptCo(m.co, m.force); break;
      case 'req': if (session.isHost) decide(m.a); break;
      case 'b': onBombInfo(m); break;
      case 't': onTick(m); break;
      case 'ev': onEv(m); break;
      case 'resume': if (!isBomb()) countdown(() => { aAt = performance.now(); aRunning = true; analystLoop(); }); break;
      case 'end': if (session.isHost) onEnd(m); break;
      case 'bye': partnerLeft(); break;
    }
  });
  session.onState(s => {
    if (partnerGone) return;
    if (s === 'stalled' || s === 'connecting') {
      pauseTimer();
      $('#netTitle').textContent = '通信が途切れています';
      $('#netText').textContent = 'タイマーを止めて、つなぎ直しています…';
      $('#netOv').hidden = false;
    } else if (s === 'open') {
      $('#netOv').hidden = true;
      if (session.isHost) send({ k: 'start' });              // 相手が再読み込みしていた場合の合図
      send({ k: 'hello', co });
      resumeIfPlaying();
    }
  });

  /* 最初のあいさつ：お互いの進行状況を出し合い、ホストの分にそろえる */
  function onHello(m) {
    if (session.isHost) {
      if (!co && m.co) co = m.co;
      if (!co) co = freshCo();
      send({ k: 'co', co, force: true });
      render();
    } else if (!m.co && co) send({ k: 'co', co });           // ホストが記録をなくしていたら、こちらの分を渡す
    resumeIfPlaying();
  }
  function adoptCo(c, force) {
    if (!session.isHost || !co || force) {
      const prevRound = co ? co.round : -1;
      co = c;
      if (session.isHost && !force) send({ k: 'co', co, force: true });
      save(); render(prevRound);
    }
  }

  /* ---------- ホストが決める ---------- */
  function decide(a) {
    if (!co) co = freshCo();
    const c = { ...co };
    if (a === 'swap') { if (c.phase !== 'roles') return; c.bombRole = 1 - c.bombRole; }
    if (a === 'random') { if (c.phase !== 'roles') return; c.bombRole = Math.random() < 0.5 ? 0 : 1; }
    if (a === 'go' || a === 'next' || a === 'swapnext' || a === 'retry' || a === 'restart' || a === 'swaprestart') {
      if (a === 'swapnext' || a === 'swaprestart') c.bombRole = 1 - c.bombRole;
      if (a === 'next' || a === 'swapnext') { c.level = c.level + 1; c.seed = null; }
      if (a === 'retry') { c.seed = c.result && c.result.seed; c.level = c.result ? c.result.level : c.level; c.streak = 0; c.total = 0; }
      if (a === 'restart' || a === 'swaprestart') { c.level = 1; c.streak = 0; c.total = 0; c.seed = null; }
      c.phase = 'play'; c.round = (c.round || 0) + 1; c.result = null;
    }
    co = c; save();
    send({ k: 'co', co, force: true });
    render();
  }
  const ask = a => session.isHost ? decide(a) : send({ k: 'req', a });

  /* ---------- 画面の切りかえ ---------- */
  function render() {
    if (!co || partnerGone) return;
    if (co.phase === 'roles') return showRoles();
    if (co.phase === 'play') {
      $('#roles').hidden = true; $('#result').hidden = true; $('#play').hidden = false;
      if (isBomb()) { if (myRound !== co.round) startBomb(); }
      else showAnalyst();
      return;
    }
    if (co.phase === 'result') return showResult();
  }

  function showRoles() {
    stopAll();
    $('#play').hidden = true; $('#result').hidden = true; $('#roles').hidden = false;
    const nm = i => esc(names[i] || (i === 0 ? 'ホスト' : 'ゲスト'));
    $('#whoBomb').textContent = ''; $('#whoManual').textContent = '';
    $('#whoBomb').innerHTML = nm(co.bombRole); $('#whoManual').innerHTML = nm(1 - co.bombRole);
    $('#whoBomb').classList.toggle('me', co.bombRole === me); $('#whoManual').classList.toggle('me', co.bombRole !== me);
    $('#rolesInfo').textContent = `サバイバル：爆弾 #${co.level} から。解除するたびに次の爆弾へ`;
    $('#rolesBtns').innerHTML = session.isHost
      ? `<button class="big" data-a="go" type="button">この役割でスタート</button>
         <button class="ghost" data-a="swap" type="button">役割を入れかえる</button>
         <button class="ghost" data-a="random" type="button">ランダムに決める</button>
         <button class="ghost" data-a="room" type="button">やめて、ゲーム一覧へ</button>`
      : `<p class="waiting">${nm(0)}が役割を決めて、スタートします</p>
         <button class="ghost" data-a="swap" type="button">役割の入れかえをお願いする</button>
         <button class="ghost" data-a="room" type="button">やめて、ゲーム一覧へ</button>`;
  }
  $('#rolesBtns').onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; sound.unlock(); b.dataset.a === 'room' ? leave() : ask(b.dataset.a); };

  /* ---------- 爆弾処理担当 ---------- */
  function startBomb() {
    stopAll();
    const s = saved.bomb && saved.bomb.round === co.round ? saved.bomb : null;   // 再読み込みからの復帰
    saved.bomb = null;
    bomb = generateBomb(s ? s.seed : (co.seed != null ? co.seed : newSeed()), s ? s.level : co.level, recent);
    recent.push(...signatures(bomb)); while (recent.length > 40) recent.shift();
    st = s ? replay(bomb, s.log) : newState(bomb);
    remain = s ? s.remain : bomb.time;
    myRound = co.round;
    $('#bombView').hidden = false; $('#manualView').hidden = true; $('#tabbar').hidden = true;
    view.mount(bomb, st); view.setTime(remain); hud();
    sendInfo(); sendTick();
    save();
    countdown(() => { running = true; paused = false; lastFrame = performance.now(); bombLoop(); });
  }
  function sendInfo() {
    if (!bomb) return;
    send({ k: 'b', round: myRound, level: bomb.level, time: bomb.time, max: bomb.maxStrikes, mods: bomb.modules.map(m => ({ id: m.id, type: m.type })) });
  }
  function sendTick() {
    if (!bomb) return;
    send({ k: 't', round: myRound, r: Math.round(remain * 10) / 10, s: st.strikes, solved: Object.keys(st.solved), run: running && !paused });
  }
  function bombLoop() {
    if (!running) return;
    const now = performance.now();
    if (!paused) remain -= (now - lastFrame) / 1000;
    lastFrame = now;
    view.setTime(remain); hud();
    const sec = Math.ceil(remain);
    if (!paused && sec !== lastSec) { lastSec = sec; if (sec > 0) sound.tick(sec <= 30); }
    if (now - lastSent > 500) { lastSent = now; sendTick(); save(); }
    if (remain <= 0) { st.over = 'exploded'; finishBomb(false, '時間切れ'); return; }
    raf = requestAnimationFrame(bombLoop);
  }
  function act(a) {
    if (!running || paused) return;
    const res = apply(bomb, st, a);
    if (res === 'ignored') return;
    if (res === 'ok') sound.ok();
    if (res === 'solved') { sound.solved(); buzz(20); send({ k: 'ev', e: 'solved' }); }
    if (res === 'strike' || res === 'exploded') { sound.strike(); buzz([80, 40, 80]); strikeFx(); send({ k: 'ev', e: 'strike' }); }
    view.update(st); hud(); sendTick(); save();
    if (res === 'defused') { send({ k: 'ev', e: 'solved' }); finishBomb(true); }
    if (res === 'exploded') finishBomb(false, 'ミスが3回');
  }
  function finishBomb(win, why) {
    running = false; cancelAnimationFrame(raf);
    const left = Math.max(0, remain);
    const r = {
      win, why: why || '', seed: bomb.seed, level: bomb.level, round: myRound,
      used: bomb.time - left, left, solved: Object.keys(st.solved).length, mods: bomb.modules.length,
      strikes: st.strikes, pts: score(bomb, st, left),
    };
    sendTick();
    const m = { k: 'end', r };
    if (session.isHost) onEnd(m); else send(m);
  }
  function pauseTimer() { if (running) paused = true; aRunning = false; }
  function resumeIfPlaying() {
    if (!co || co.phase !== 'play' || userPaused) return;
    if (isBomb() && bomb && running && paused) {
      sendInfo(); sendTick(); send({ k: 'resume' });
      countdown(() => { paused = false; lastFrame = performance.now(); sendTick(); });
    } else if (isBomb() && bomb && running) { sendInfo(); sendTick(); }
  }

  /* ---------- 分析担当 ---------- */
  function showAnalyst() {
    $('#bombView').hidden = true; $('#manualView').hidden = false; $('#tabbar').hidden = true;
    renderManual(); renderStatus(); hud();
  }
  function onBombInfo(m) {
    if (isBomb() || !co || co.phase !== 'play') return;
    const isNew = !info || info.round !== m.round;
    info = m;
    if (isNew) { aSolved = new Set(); aStrikes = 0; aRemain = m.time; mtab = 'start'; showAnalyst(); countdown(() => { aAt = performance.now(); aRunning = true; analystLoop(); }); }
    else showAnalyst();
  }
  function onTick(m) {
    if (isBomb() || !info || m.round !== info.round) return;
    aRemain = m.r; aAt = performance.now(); aStrikes = m.s; aSolved = new Set(m.solved);
    if (m.run && !aRunning && $('#count').hidden) { aRunning = true; analystLoop(); }
    if (!m.run) aRunning = false;
    renderStatus(); hud();
  }
  function onEv(m) {
    if (isBomb()) return;
    if (m.e === 'strike') { sound.strike(); buzz([80, 40, 80]); strikeFx(); }
    if (m.e === 'solved') { sound.solved(); buzz(20); }
  }
  function analystLoop() {
    if (!aRunning) return;
    hud();
    const sec = Math.ceil(analystRemain());
    if (sec !== aLastSec) { aLastSec = sec; if (sec > 0) sound.tick(sec <= 30); }
    requestAnimationFrame(analystLoop);
  }
  const analystRemain = () => aRunning ? aRemain - (performance.now() - aAt) / 1000 : aRemain;
  function renderStatus() {
    const el = $('#mStatus');
    if (!info) { el.hidden = true; return; }
    el.hidden = false;
    el.innerHTML = info.mods.map((m, i) => `<span class="${aSolved.has(m.id) ? 'done' : ''}"><i></i>${i + 1}. ${MODULE_NAMES[m.type]}</span>`).join('');
  }
  function renderManual() {
    $('#mTabs').innerHTML = MANUAL_TABS.map(t => `<button type="button" data-t="${t.id}" class="${t.id === mtab ? 'on' : ''}">${t.label}</button>`).join('');
    $('#mBody').innerHTML = manualHtml(mtab);
  }
  $('#mTabs').onclick = e => { const b = e.target.closest('[data-t]'); if (!b) return; mtab = b.dataset.t; renderManual(); };

  /* ---------- 共通の表示 ---------- */
  function hud() {
    if (!co) return;
    const role = isBomb() ? '💣 爆弾処理' : '📖 分析';
    $('#hudLevel').textContent = `爆弾 #${co.level}・${role}`;
    const r = isBomb() ? remain : analystRemain();
    $('#hudTime').textContent = fmt(r);
    $('#hudStrikes').textContent = '✕'.repeat(isBomb() ? (st ? st.strikes : 0) : aStrikes);
  }
  function countdown(done) {
    const el = $('#count'); let n = 3;
    el.hidden = false; el.textContent = n; sound.beep(false);
    clearInterval(countdown.t);
    countdown.t = setInterval(() => {
      n--;
      if (n > 0) { el.textContent = n; sound.beep(false); }
      else { clearInterval(countdown.t); el.hidden = true; sound.beep(true); done(); }
    }, 800);
  }
  function stopAll() {
    running = false; aRunning = false; cancelAnimationFrame(raf); clearInterval(countdown.t);
    $('#count').hidden = true;
  }

  /* ---------- 結果（ホストが記録して配る） ---------- */
  function onEnd(m) {
    const r = m.r;
    if (!co || co.phase !== 'play' || r.round !== co.round) return;
    const c = { ...co };
    c.streak = r.win ? c.streak + 1 : c.streak;
    c.total = c.total + r.pts;
    c.phase = 'result'; c.result = r;
    co = c; save();
    send({ k: 'co', co, force: true });
    render();
  }
  function showResult() {
    stopAll();
    const r = co.result; if (!r) return;
    if (isBomb()) { bomb = null; saved.bomb = null; }
    info = null;
    $('#roles').hidden = true;
    document.body.classList.toggle('boom', !r.win);
    if (recordedRound !== co.round) {
      recordedRound = co.round;
      if (r.win) { sound.defused(); buzz(40); } else { sound.boom(); buzz([200, 80, 300]); }
    }
    // 記録：自分のベストと、この2人のペアのベスト（どちらも各端末に保存）
    const pairKey = 'blPair:' + [names[0], names[1]].sort().join('&');
    const better = (b) => !b || co.streak > b.streak || (co.streak === b.streak && co.total > b.score);
    const myBest = JSON.parse(ls.get('blBest') || 'null'), pairBest = JSON.parse(ls.get(pairKey) || 'null');
    const newMine = co.streak > 0 && better(myBest), newPair = co.streak > 0 && better(pairBest);
    if (newMine) ls.set('blBest', JSON.stringify({ streak: co.streak, score: co.total, at: Date.now() }));
    if (newPair) ls.set(pairKey, JSON.stringify({ streak: co.streak, score: co.total, at: Date.now() }));
    const pb = newPair ? { streak: co.streak, score: co.total } : pairBest;

    $('#rTitle').textContent = r.win ? '解除成功' : 'BOOM!'; $('#rTitle').className = 'rtitle ' + (r.win ? 'win' : 'lose');
    const cell = (k, v) => `<div><dt>${k}</dt><dd>${v}</dd></div>`;
    $('#rStats').innerHTML = [
      cell(r.win ? 'かかった時間' : '失敗の理由', r.win ? fmt(r.used) : r.why),
      cell('残り時間', fmt(r.left)),
      cell('解除したモジュール', `${r.solved} / ${r.mods}`),
      cell('ミス', `${r.strikes}回`),
      cell('この爆弾の得点', r.pts),
      cell('連続解除', `${co.streak}個（合計 ${co.total}点）`),
    ].join('');
    $('#rBest').hidden = !(newMine || newPair);
    $('#rBest').textContent = newPair ? 'ペアの最高記録を更新！' : '自己ベスト更新！';
    const pairLine = pb ? `<p class="pair">${esc(names[0])}＆${esc(names[1])} のペア記録：${pb.streak}個 連続（${pb.score}点）</p>` : '';
    const host = session.isHost;
    const btn = (a, label, big) => `<button class="${big ? 'big' : 'ghost'}" data-a="${a}" type="button">${label}</button>`;
    $('#rBtns').innerHTML = pairLine + (r.win
      ? btn('next', `次の爆弾へ（爆弾 #${co.level + 1}）`, true) + btn('swapnext', '役割を交代して次へ') + btn('room', 'やめて、ゲーム一覧へ')
      : btn('retry', '同じ爆弾にもう一度', true) + btn('restart', '最初から（爆弾 #1）') + btn('swaprestart', '役割を交代して最初から') + btn('room', 'やめて、ゲーム一覧へ'))
      + (host ? '' : '<p class="pair">ボタンを押すと、ホストに伝わって始まります</p>');
    $('#result').hidden = false;
  }
  $('#rBtns').onclick = e => {
    const b = e.target.closest('[data-a]'); if (!b || !co || co.phase !== 'result') return;
    if (b.dataset.a === 'room') return leave();
    document.body.classList.remove('boom');
    ask(b.dataset.a);
  };

  /* ---------- 退出 ---------- */
  function partnerLeft() {
    partnerGone = true; stopAll(); pz.hide(); ss.set(KEY, null);
    $('#netTitle').textContent = `${names[1 - me] || '相手'}がやめました`;
    $('#netText').textContent = 'ゲーム一覧へ戻ります…';
    $('#netOv').hidden = false;
    setTimeout(() => { location.href = '/'; }, 1600);
  }
  function leave() { stopAll(); ss.set(KEY, null); backToRoom(); }
  $('#netQuit').onclick = leave;
  /* 一時停止：✕ のボタンを一時停止にする */
  const pz = createPause({
    onPause: () => { doPause(''); sendCtl('pause', 'bomb-link').catch(() => {}); },
    onResume: () => { doResume(); sendCtl('play', 'bomb-link').catch(() => {}); },
    onQuit: leave,
  });
  $('#quitBtn').innerHTML = pz.btn.icon; $('#quitBtn').setAttribute('aria-label', '一時停止');
  $('#quitBtn').onclick = () => pz.btn.click();
  function doPause(who) { userPaused = true; pauseTimer(); if (isBomb()) sendTick(); pz.show(who); }
  function doResume() { if (!userPaused) return; userPaused = false; pz.hide(); resumeIfPlaying(); }
  const t0 = Date.now();
  watchCtl((c, mine, d) => {
    if (c.s === 'quit' && c.t > t0) { if (!partnerGone) partnerLeft(); return; }
    if (c.game !== 'bomb-link' || (d.current && c.t < d.current.t)) return;
    if (c.s === 'pause' && !pz.open) doPause(mine ? '' : c.name || names[1 - me]);
    else if (c.s === 'play') doResume();
  });

  /* ---------- 開始 ---------- */
  if (session.isHost) { send({ k: 'start' }); if (!co) co = freshCo(); }
  send({ k: 'hello', co });
  render();

  return { get co() { return co; }, get bomb() { return bomb; }, get st() { return st; }, get info() { return info; }, get remain() { return isBomb() ? remain : analystRemain(); } };
}
