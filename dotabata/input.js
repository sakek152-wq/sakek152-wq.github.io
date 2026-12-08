/* ドタバタ料理店：操作（左手スティック、右手ボタン2つ。パソコンではキーボードでも）
   stick: 指を置いた場所が中心になる「どこでもスティック」
   A（つかむ・置く）：押した瞬間に1回
   B（作業）：押している間ずっと（切る・消火） */

export function createControls({ stickZone, knob, base, btnA, btnB, onGrab, onB }) {
  const st = { x: 0, y: 0, work: false };
  let sid = null, c0 = null;
  const R = 52;

  stickZone.addEventListener('pointerdown', e => {
    if (sid != null) return;
    e.preventDefault(); sid = e.pointerId; try { stickZone.setPointerCapture(sid); } catch (_) {}
    const r = stickZone.getBoundingClientRect();
    c0 = { x: e.clientX, y: e.clientY };
    base.style.left = (e.clientX - r.left) + 'px'; base.style.top = (e.clientY - r.top) + 'px'; base.classList.add('on');
    move(e);
  });
  const move = e => {
    if (e.pointerId !== sid) return;
    let dx = e.clientX - c0.x, dy = e.clientY - c0.y; const d = Math.hypot(dx, dy);
    if (d > R) { dx = dx / d * R; dy = dy / d * R; }
    knob.style.transform = `translate(${dx}px,${dy}px)`;
    const m = Math.min(1, d / R), dead = 0.18;
    if (m < dead) { st.x = st.y = 0; return; }
    const f = Math.min(1, (m - dead) / (0.7 - dead)) / m;   // 遊びの分を引き、7割倒せば全速
    st.x = dx / R * f; st.y = dy / R * f;
  };
  const up = e => { if (e.pointerId !== sid) return; sid = null; st.x = st.y = 0; knob.style.transform = ''; base.classList.remove('on'); };
  stickZone.addEventListener('pointermove', move);
  stickZone.addEventListener('pointerup', up);
  stickZone.addEventListener('pointercancel', up);

  const press = (el, down, upf) => {
    el.addEventListener('pointerdown', e => { e.preventDefault(); el.classList.add('on'); try { el.setPointerCapture(e.pointerId); } catch (_) {} down(); });
    const u = () => { el.classList.remove('on'); upf && upf(); };
    el.addEventListener('pointerup', u); el.addEventListener('pointercancel', u); el.addEventListener('lostpointercapture', u);
    el.addEventListener('contextmenu', e => e.preventDefault());
  };
  press(btnA, () => onGrab());
  // 青ボタン：持っている食材は「投げる」（押した瞬間に1回）。それ以外は押している間「切る・消火」
  press(btnB, () => { if (onB && onB()) return; st.work = true; }, () => { st.work = false; });

  // キーボード（矢印・WASD で移動、Space/J でつかむ、Shift/K で作業）
  const keys = new Set();
  const kv = () => {
    const x = (keys.has('ArrowRight') || keys.has('d') ? 1 : 0) - (keys.has('ArrowLeft') || keys.has('a') ? 1 : 0);
    const y = (keys.has('ArrowDown') || keys.has('s') ? 1 : 0) - (keys.has('ArrowUp') || keys.has('w') ? 1 : 0);
    const m = Math.hypot(x, y) || 1; st.x = x / m; st.y = y / m;
  };
  addEventListener('keydown', e => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'w', 'a', 's', 'd'].includes(k)) { keys.add(k); kv(); e.preventDefault(); }
    if ((k === ' ' || k === 'j') && !e.repeat) { onGrab(); e.preventDefault(); }
    if ((k === 'Shift' || k === 'k') && !e.repeat) { if (!(onB && onB())) st.work = true; }
  });
  addEventListener('keyup', e => {
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (keys.delete(k)) kv();
    if (k === 'Shift' || k === 'k') st.work = false;
  });
  addEventListener('blur', () => { keys.clear(); st.x = st.y = 0; st.work = false; });

  return st;
}
