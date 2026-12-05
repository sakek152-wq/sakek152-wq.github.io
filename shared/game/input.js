/* ゲームセンター共通：マルチタッチ入力
   ・Pointer Events で指（またはマウス・ペン）を何本でも同時に追跡する
   ・指を置いた場所で「どのプレイヤーの指か（slot）」を決め、離すまでその指はそのプレイヤーのもの
   ・座標は画面座標ではなく、ゲーム内の座標（world）に変換して渡す
   ・ブラウザのスクロール・ズーム・長押しメニューを止める

   使い方：
     const pads = createPointerInput(canvas, {
       toWorld: (clientX, clientY) => ({ x, y }),
       slotAt:  (world) => 0 | 1 | null,   // その場所に置いた指は誰のものか
     });
     pads.get(0) → { active, x, y, t }   t は最後に動いた時刻(ms)
*/

export function createPointerInput(el, { toWorld, slotAt, slots = 2, onDown }) {
  const state = Array.from({ length: slots }, () => ({ active: false, x: 0, y: 0, t: 0, id: null }));
  const owner = new Map(); // pointerId → slot

  function update(slot, e) {
    // 1フレームの間に複数回動いた分（coalesced）は、いちばん新しい位置だけ使えば十分
    const w = toWorld(e.clientX, e.clientY);
    const s = state[slot];
    s.x = w.x; s.y = w.y; s.t = e.timeStamp || performance.now();
  }

  function down(e) {
    e.preventDefault();
    const w = toWorld(e.clientX, e.clientY);
    const slot = slotAt(w);
    if (slot == null) return;
    // 同じプレイヤーの前の指が残っていたら（指の取りこぼしなど）、新しい指で上書きする
    const prev = state[slot].id;
    if (prev != null) owner.delete(prev);
    owner.set(e.pointerId, slot);
    state[slot].id = e.pointerId;
    state[slot].active = true;
    update(slot, e);
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
    onDown && onDown(slot, w);
  }
  function move(e) {
    const slot = owner.get(e.pointerId);
    if (slot == null) return;
    e.preventDefault();
    update(slot, e);
  }
  function up(e) {
    const slot = owner.get(e.pointerId);
    if (slot == null) return;
    owner.delete(e.pointerId);
    if (state[slot].id === e.pointerId) { state[slot].id = null; state[slot].active = false; }
  }

  el.style.touchAction = 'none';
  el.addEventListener('pointerdown', down, { passive: false });
  el.addEventListener('pointermove', move, { passive: false });
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
  // iOS Safari：ピンチ操作でズームさせない
  const stopGesture = e => e.preventDefault();
  document.addEventListener('gesturestart', stopGesture, { passive: false });

  return {
    get: slot => state[slot],
    reset() { owner.clear(); for (const s of state) { s.active = false; s.id = null; } },
    destroy() {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      el.removeEventListener('lostpointercapture', up);
      document.removeEventListener('gesturestart', stopGesture);
    },
  };
}
