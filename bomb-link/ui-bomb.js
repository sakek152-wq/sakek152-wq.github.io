/* BOMB LINK：爆弾処理担当の画面
   爆弾本体（タイマー・ミス・シリアル・電池・ランプ）と、モジュールの一覧、選んだモジュールの拡大表示。
   マニュアルの内容はこの画面には出さない。操作は onAction({ m, k, v }) で外に渡すだけで、判定は state.js が行う。 */

import { COLOR_HEX, COLOR_NAME, MODULE_NAMES } from './engine/rules.js';
import { glyphSvg } from './glyphs.js';

const ICON = { wires: '〰', symbols: '✦', colors: '●' };

export function createBombView(root, { onAction }) {
  let bomb = null, st = null, focus = null, flashTimer = 0;

  function mount(b, s) {
    bomb = b; st = s;
    focus = bomb.modules[0].id;
    root.innerHTML = `
      <div class="bomb">
        <div class="case">
          <div class="clock"><span class="time" id="bTime">--:--</span><span class="strikes" id="bStrikes"></span></div>
          <div class="side">
            <div class="plate"><small>SERIAL</small><b>${bomb.serial}</b></div>
            <div class="bats" title="電池">${'<i class="bat"></i>'.repeat(bomb.batteries) || '<span class="none">電池なし</span>'}</div>
            <div class="lamp ${bomb.lamp ? 'on' : ''}"><i></i><small>LAMP</small></div>
          </div>
        </div>
        <div class="tray" id="bTray"></div>
        <div class="stage" id="bStage"></div>
      </div>`;
    root.querySelector('#bTray').onclick = e => {
      const t = e.target.closest('[data-mod]'); if (!t) return;
      focus = t.dataset.mod; render();
    };
    render();
  }

  function render() {
    if (!bomb) return;
    const strikes = root.querySelector('#bStrikes');
    strikes.innerHTML = Array.from({ length: bomb.maxStrikes - 1 }, (_, i) => `<i class="${i < st.strikes ? 'x' : ''}">✕</i>`).join('');
    root.querySelector('#bTray').innerHTML = bomb.modules.map((m, i) => `
      <button class="tile ${m.id === focus ? 'sel' : ''} ${st.solved[m.id] ? 'done' : ''}" data-mod="${m.id}" type="button" aria-label="${MODULE_NAMES[m.type]}">
        <span class="led"></span><b>${ICON[m.type]}</b><small>${i + 1}</small></button>`).join('');
    renderStage();
  }

  function renderStage() {
    clearInterval(flashTimer);
    const m = bomb.modules.find(x => x.id === focus);
    const stage = root.querySelector('#bStage');
    const done = !!st.solved[m.id];
    let body = '';
    if (m.type === 'wires') {
      body = `<div class="wires">${m.wires.map((c, i) => {
        const cut = st.cut[m.id].includes(i);
        return `<button class="wire ${cut ? 'cut' : ''}" data-i="${i}" type="button" ${done || cut ? 'disabled' : ''} aria-label="${i + 1}本目 ${COLOR_NAME[c]}">
          <span class="no">${i + 1}</span><span class="cable" style="--k:${COLOR_HEX[c]}"><em>${COLOR_NAME[c]}</em></span><span class="post"></span></button>`;
      }).join('')}</div>`;
    } else if (m.type === 'symbols') {
      // 正しく押した記号は光らせる（state.js の順番の先頭から prog 個）。正解の順番そのものは画面に出さない
      const lit = litSymbols(m);
      body = `<div class="syms">${m.glyphs.map((g, i) => `<button class="sym ${lit.has(i) ? 'lit' : ''}" data-i="${i}" type="button" ${done ? 'disabled' : ''}><span class="led"></span>${glyphSvg(g, 70)}</button>`).join('')}</div>`;
    } else {
      body = `<div class="cmod"><div class="flash" id="bFlash"></div>
        <div class="dots">${m.flash.map((_, i) => `<i class="${i < st.prog[m.id] ? 'on' : ''}"></i>`).join('')}</div>
        <div class="cbtns">${['red', 'blue', 'yellow', 'green'].map(c => `<button class="cbtn" data-c="${c}" style="--k:${COLOR_HEX[c]}" type="button" ${done ? 'disabled' : ''}><span>${COLOR_NAME[c]}</span></button>`).join('')}</div></div>`;
    }
    stage.innerHTML = `<div class="module ${done ? 'done' : ''}"><div class="mhead"><span class="led"></span><b>${MODULE_NAMES[m.type]}</b><small>モジュール ${bomb.modules.indexOf(m) + 1}</small></div>${body}${done ? '<div class="ok">解除済み</div>' : ''}</div>`;

    stage.querySelectorAll('.wire').forEach(b => b.onclick = () => onAction({ m: m.id, k: 'cut', v: +b.dataset.i }));
    stage.querySelectorAll('.sym').forEach(b => b.onclick = () => onAction({ m: m.id, k: 'sym', v: +b.dataset.i }));
    stage.querySelectorAll('.cbtn').forEach(b => b.onclick = () => { pulse(b); onAction({ m: m.id, k: 'col', v: b.dataset.c }); });
    if (m.type === 'colors' && !done) startFlash(m);
  }

  /* 光らせる記号：正しい順で押せた記号（state.js が記録したもの） */
  const litSymbols = m => new Set(st.pressed[m.id] || []);

  /* カラー：ランプが点滅をくり返す（1色0.55秒、間0.2秒、最後に1.4秒休み） */
  function startFlash(m) {
    const el = root.querySelector('#bFlash');
    const seq = [];
    m.flash.forEach(c => { seq.push([c, 550]); seq.push([null, 200]); });
    seq.push([null, 1200]);
    let i = 0;
    const step = () => {
      if (!el.isConnected) return;
      const [c, ms] = seq[i % seq.length]; i++;
      el.style.setProperty('--k', c ? COLOR_HEX[c] : 'transparent');
      el.classList.toggle('on', !!c);
      flashTimer = setTimeout(step, ms);
    };
    step();
  }
  function pulse(b) { b.classList.remove('hit'); void b.offsetWidth; b.classList.add('hit'); }

  return {
    mount,
    update(s) { st = s; render(); },
    setTime(sec) {
      const el = root.querySelector('#bTime'); if (!el) return;
      const s = Math.max(0, Math.ceil(sec));
      el.textContent = `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
      el.classList.toggle('low', s <= 30);
    },
    destroy() { clearTimeout(flashTimer); root.innerHTML = ''; bomb = null; },
  };
}
