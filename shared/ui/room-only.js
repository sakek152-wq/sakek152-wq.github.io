/* ゲームのページを直接開いたときの案内：「みんなの部屋から遊んでね」
   （ゲームは、みんなの部屋に入ってから選ぶ形に統一したため） */

export function showRoomOnly(title) {
  const oldInvite = /^#[A-Za-z]{4}$/.test(location.hash);
  const css = document.createElement('style');
  css.textContent = `.roomOnly{position:fixed;inset:0;z-index:2147483000;display:grid;place-items:center;padding:24px;
      background:radial-gradient(ellipse at 50% -10%,#2a2440,transparent 60%),#14121bf7;color:#f4efe4;font:16px/1.6 "M PLUS Rounded 1c",system-ui,sans-serif;text-align:center}
    .roomOnly .c{max-width:360px;display:grid;gap:14px}
    .roomOnly h1{font:400 26px/1.25 "Dela Gothic One",system-ui,sans-serif;margin:0}
    .roomOnly p{margin:0;color:#a8a2b6;font-size:14px}
    .roomOnly a{display:block;text-decoration:none;font-weight:800;font-size:17px;padding:15px 18px;border-radius:14px;background:linear-gradient(90deg,#ff6b3d,#ffb03d);color:#16120c}
    .roomOnly a.sub{background:none;color:#a8a2b6;font-size:14px;padding:6px}`;
  document.head.appendChild(css);
  const d = document.createElement('div');
  d.className = 'roomOnly';
  d.innerHTML = `<div class="c"><h1>${title}は<br>みんなの部屋で遊べます</h1>
    <p>${oldInvite ? 'この招待リンクは使えなくなりました。' : ''}部屋をつくって友だちを招待したら、部屋の中でゲームを選んでね。</p>
    <a href="/room/">みんなの部屋へ</a><a class="sub" href="/">← 保管庫のトップへ</a></div>`;
  document.body.appendChild(d);
}
