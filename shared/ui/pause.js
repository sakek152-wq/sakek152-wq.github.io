/* 一時停止の画面（どのゲームでも同じ見た目）
   どちらかが押すと2人とも止まり、「つづける」か「やめる（ゲーム一覧へ）」を選べる */

export function createPause({ onPause, onResume, onQuit }) {
  const css = document.createElement('style');
  css.textContent = `.pzSheet{position:fixed;inset:0;z-index:2147482000;display:grid;place-items:center;padding:24px;background:#0b0a10d9;
      backdrop-filter:blur(5px);-webkit-backdrop-filter:blur(5px);font:16px/1.6 "M PLUS Rounded 1c",system-ui,sans-serif;color:#f4efe4}
    .pzSheet[hidden]{display:none}
    .pzSheet .c{width:min(320px,100%);display:grid;gap:12px;text-align:center;background:#1e1b28;border-radius:22px;padding:22px 18px;box-shadow:0 0 0 1px #2e2a3a,0 24px 60px #000b}
    .pzSheet h2{font:400 24px/1.2 "Dela Gothic One",system-ui,sans-serif;margin:0}
    .pzSheet p{margin:0;color:#a8a2b6;font-size:14px;min-height:1.4em}
    .pzSheet button{font:inherit;font-weight:800;border:0;cursor:pointer;border-radius:14px;min-height:50px;-webkit-tap-highlight-color:transparent}
    .pzSheet .go{font-size:17px;color:#16120c;background:linear-gradient(90deg,#ff6b3d,#ffb03d)}
    .pzSheet .q{background:#14121b;color:#f4efe4;box-shadow:0 0 0 1px #2e2a3a}
    .pzSheet .q.sure{background:#e5484d;color:#fff;box-shadow:none}
    .pzBtn{font:800 14px/1 "M PLUS Rounded 1c",system-ui,sans-serif;cursor:pointer;white-space:nowrap;-webkit-tap-highlight-color:transparent}
    .pzBtn[hidden]{display:none!important}`;
  document.head.appendChild(css);
  const sheet = document.createElement('div');
  sheet.className = 'pzSheet'; sheet.hidden = true;
  sheet.innerHTML = `<div class="c" role="dialog" aria-label="一時停止"><h2>一時停止</h2><p class="who"></p>
    <button type="button" class="go">つづける</button><button type="button" class="q">やめて、ゲーム一覧へ</button></div>`;
  document.body.appendChild(sheet);
  const q = sheet.querySelector('.q');
  let sure = false;
  sheet.querySelector('.go').onclick = () => onResume();
  q.onclick = () => {
    if (!sure) { sure = true; q.classList.add('sure'); q.textContent = '本当にやめる？（相手も一覧へ戻ります）'; return; }
    q.disabled = true; q.textContent = 'ゲーム一覧へ戻っています…'; onQuit();
  };

  // 一時停止ボタン（置き場所はゲームごとに決める）
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'pzBtn'; btn.setAttribute('aria-label', '一時停止');
  btn.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" style="vertical-align:-2px;margin-right:4px"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>一時停止';
  btn.icon = '<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" style="vertical-align:-2px;"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>';
  btn.onclick = () => onPause();

  return {
    btn,
    get open() { return !sheet.hidden; },
    show(who) {
      sure = false; q.disabled = false; q.classList.remove('sure'); q.textContent = 'やめて、ゲーム一覧へ';
      sheet.querySelector('.who').textContent = who ? `${who}が一時停止しました` : '';
      sheet.hidden = false;
    },
    hide() { sheet.hidden = true; },
    note(t) { sheet.querySelector('.who').textContent = t; },
  };
}
