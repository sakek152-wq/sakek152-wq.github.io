/* みんなの部屋 ⇄ 既存のボードゲームをつなぐ橋渡し
   既存ゲームの index.html に1行で読み込まれる。URL に ?hub=部屋コード が付いていないときは何もしない。
   付いているときだけ：
     ・ホスト（&make=1）：名前を入れて「部屋をつくる」を押し、できた部屋コードをみんなの部屋に知らせる
     ・ほかの人：招待されたゲームの部屋コード（#CODE）で「参加」を押す
     ・「みんなの部屋へ」ボタンを出す。ホストが次のゲームを選んだら知らせる
   既存ゲームの中身には触れず、画面のボタン（#nm #mk #cd #jn）を人の代わりに操作するだけ。
   URL に ?hub= が付いていない（直接開いた）ときは「みんなの部屋から遊んでね」の案内を出す。 */

import { byPath } from './games.js';

const q = new URLSearchParams(location.search);
const hub = (q.get('hub') || '').toUpperCase();
const game = byPath(location.pathname);

if (game && game.kind === 'classic') {
  if (/^[A-HJ-NP-Z]{4}$/.test(hub)) run();
  else import('./ui/room-only.js').then(m => m.showRoomOnly(game.title));   // 直接開いたとき：みんなの部屋へ案内
}

function run() {
  const $ = s => document.querySelector(s);
  const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } } };
  const make = q.get('make') === '1';
  const target = location.hash.slice(1).toUpperCase();
  const pageT = Date.now();

  /* 「みんなの部屋へ」ボタン */
  const css = document.createElement('style');
  css.textContent = `.hubBack{position:fixed;z-index:9999;left:max(10px,env(safe-area-inset-left));bottom:max(10px,env(safe-area-inset-bottom));
    font:800 13px/1 "M PLUS Rounded 1c",system-ui,sans-serif;color:#f4efe4;background:#14121be6;border:0;border-radius:999px;padding:10px 14px;
    box-shadow:0 0 0 1px #2e2a3a,0 8px 20px #0009;cursor:pointer;-webkit-tap-highlight-color:transparent}
    .hubNext{position:fixed;z-index:9999;left:50%;top:calc(env(safe-area-inset-top) + 62px);translate:-50% 0;display:flex;gap:10px;align-items:center;
    font:800 14px/1.3 "M PLUS Rounded 1c",system-ui,sans-serif;color:#14121b;background:#f4efe4;border-radius:16px;padding:10px 12px 10px 16px;box-shadow:0 10px 30px #000a;max-width:92vw}
    .hubNext button{font:inherit;border:0;border-radius:10px;padding:8px 12px;background:#ff6b3d;color:#16120c;cursor:pointer}
    .hubNext .x{background:none;color:#14121b;padding:8px 6px}
    .hubBack[hidden]{display:none}
    #inv,#roomPill,#exitBtn,#lobbyCard .bigcode{display:none!important}
    .hubCover{position:fixed;inset:0;z-index:9998;display:grid;place-items:center;background:#14121bf2;color:#f4efe4;font:800 16px/1.6 "M PLUS Rounded 1c",system-ui,sans-serif;text-align:center;padding:24px}
    .hubCover[hidden]{display:none}
    .hubCover a{display:inline-block;margin-top:12px;color:#14121b;background:#f4efe4;border-radius:12px;padding:10px 16px;text-decoration:none}`;
  document.head.appendChild(css);
  const back = document.createElement('button');
  back.className = 'hubBack'; back.type = 'button'; back.textContent = '← ゲーム一覧へ';
  back.onclick = () => quit();
  back.hidden = true;
  document.body.appendChild(back);
  // ボタンはゲームの「最初の画面」と「部屋の待ち画面」だけに出す（遊んでいる最中は操作の邪魔になるので出さない。
  // 遊んでいる最中は、ゲームの「退出」で最初の画面に戻ると出てくる）
  // ヘッダーの「←」（保管庫のトップへ戻る）は、みんなの部屋へ戻るようにする
  // 部屋づくり・参加が終わるまでは「準備中」で覆う（CPU戦などの最初の画面は見せない）
  const cover = document.createElement('div');
  cover.className = 'hubCover';
  cover.innerHTML = `<div>${game.title}の部屋に入っています…</div>`;
  document.body.appendChild(cover);
  let entered = false;

  /* 一時停止：どちらかが押すと2人とも止まる（ふたりの部屋の ctl で知らせ合う） */
  let pz = null, ctl = null;
  const quit = () => import('./hub-ctl.js').then(m => m.quitAll(game.id)).catch(() => { location.href = '/'; });
  import('./ui/pause.js').then(m => {
    pz = m.createPause({
      onPause: () => { pz.show(''); ctl && ctl.sendCtl('pause', game.id).catch(() => {}); },
      onResume: () => { pz.hide(); ctl && ctl.sendCtl('play', game.id).catch(() => {}); },
      onQuit: quit,
    });
    pz.btn.classList.add('pill'); pz.btn.hidden = true;
    tick();
  });
  import('./hub-ctl.js').then(m => {
    ctl = m;
    m.watchCtl((c, mine, d) => {
      if (c.s === 'quit' && c.t > pageT) { location.href = '/'; return; }
      // このゲームの合図で、いまのゲームが始まったあとのものだけ（前に遊んだときの一時停止は無視）
      if (c.game !== game.id || !pz || (d.current && c.t < d.current.t)) return;
      if (c.s === 'pause') { if (!pz.open) pz.show(mine ? '' : c.name || '相手'); }
      else if (c.s === 'play') pz.hide();
    });
  });
  const shown = el => !!(el && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden');
  const tick = () => {
    const inRoom = shown($('#lv')) || shown($('#st')) || shown($('#exitBtn'));
    if (inRoom && !entered) { entered = true; cover.hidden = true; }
    // ゲームの「退出」で最初の画面に戻ったら、そのままみんなの部屋へ
    if (entered && shown($('#mk')) && !inRoom) { location.href = '/'; return; }
    const hide = !shown($('#lv'));
    if (back.hidden !== hide) back.hidden = hide;
    // 一時停止ボタン：ゲームが始まっている間だけ、ヘッダー（退出ボタンの場所）に出す
    if (pz) {
      const eb = $('#exitBtn');
      if (eb && pz.btn.parentNode !== eb.parentNode) eb.after(pz.btn);
      const playing = !!($('#roomPill') && !$('#roomPill').hidden && !shown($('#lobby')));
      if (pz.btn.hidden === playing) pz.btn.hidden = !playing;
    }
    // 待ち画面：合言葉や招待の説明は出さない
    const lc = $('#lobbyCard');
    if (lc && lc.querySelector('.bigcode')) {
      const h = lc.querySelector('h2'), p = lc.querySelector('h2 + p');
      if (h && h.textContent !== 'はじめる準備') h.textContent = 'はじめる準備';
      if (p && p.textContent !== '2人そろったら開始できます') p.textContent = '2人そろったら開始できます';
    }   // 変わったときだけ書く（監視が自分の変更に反応して止まらなくなるのを防ぐ）
    // ヘッダーの「←」：ゲーム中は一時停止の画面を出す（やめるかどうかはそこで選ぶ）。待ち画面では2人ともゲーム一覧へ
    document.querySelectorAll('a[href="../"], a[href="/"]').forEach(a => {
      if (a.dataset.hub) return;
      a.dataset.hub = '1'; a.title = 'ゲーム一覧へ'; a.setAttribute('aria-label', 'ゲーム一覧へ');
      a.addEventListener('click', e => { e.preventDefault(); if (pz && !pz.btn.hidden) pz.btn.click(); else quit(); }, true);
    });
  };
  new MutationObserver(tick).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'style', 'class'] });
  setInterval(tick, 800);
  tick();

  const until = (fn, ms = 20000) => new Promise((res, rej) => {
    const t0 = Date.now();
    (function poll() { let v; try { v = fn(); } catch (e) {} if (v) return res(v); if (Date.now() - t0 > ms) return rej(new Error('timeout')); setTimeout(poll, 120); })();
  });
  const press = el => { el.click(); };

  (async () => {
    // ゲームがオンラインにつながり、最初の画面（名前・部屋をつくる）が出るまで待つ
    let home;
    try { home = await until(() => $('#mk') && !$('#mk').disabled && $('#nm') ? true : null); }
    catch (e) { return; }   // すでに部屋の中にいる（再読み込みなど）ときは何もしない
    const nm = $('#nm');
    if (!nm.value) nm.value = ls.get('tdName') || 'ゲスト';

    if (make) {
      press($('#mk'));
      let code;
      try { code = await until(() => { const c = ls.get(game.room); return c && /^[A-Z]{4}$/.test(c) ? c : null; }, 15000); }
      catch (e) { return; }
      // ゲームの部屋コードを、みんなの部屋に知らせる → ほかの人の画面が自動でここへ来る
      try {
        const { connectFirebase } = await import('./net/firebase.js');
        const { uid, fs, db } = await connectFirebase();
        await fs.updateDoc(fs.doc(db, 'arcade', hub), { current: { game: game.id, code, t: Date.now(), by: uid }, ts: Date.now() });
      } catch (e) { /* 知らせられなくても、招待リンクで入れる */ }
      watchNext(code);
    } else if (/^[A-Z]{4}$/.test(target)) {
      const cd = $('#cd'); if (cd) cd.value = target;
      press($('#jn'));
      watchNext(target);
    }
    // しばらくしても部屋に入れなければ、理由を見せて部屋へ戻れるようにする
    setTimeout(() => {
      if (entered) return;
      const why = ($('.err') && $('.err').textContent.trim()) || 'ゲームの部屋に入れませんでした';
      cover.innerHTML = `<div>${why}<br><a href="/">← ゲーム一覧へ</a></div>`;
    }, 12000);
  })();

  /* ホストが次のゲームを選んだら知らせる */
  async function watchNext(myCode) {
    try {
      const { connectFirebase } = await import('./net/firebase.js');
      const { fs, db } = await connectFirebase();
      const { byId } = await import('./games.js');
      fs.onSnapshot(fs.doc(db, 'arcade', hub), d => {
        const cur = d.exists() ? d.data().current : null;
        if (!cur || cur.code === myCode || cur.t < pageT) return;
        const g = byId(cur.game); if (!g || $('.hubNext')) return;
        const url = g.kind === 'arcade' ? `${g.path}?hub=${hub}` : `${g.path}?hub=${hub}#${cur.code}`;
        const bar = document.createElement('div'); bar.className = 'hubNext';
        bar.innerHTML = `<span>次のゲーム：${g.icon} ${g.title}</span><button type="button" class="go">移動する</button><button type="button" class="x" aria-label="閉じる">✕</button>`;
        bar.querySelector('.go').onclick = () => { location.href = url; };
        bar.querySelector('.x').onclick = () => bar.remove();
        document.body.appendChild(bar);
      }, () => {});
    } catch (e) {}
  }
}
