/* ゲームセンター共通：固定ステップのゲームループ
   ・物理は決まった間隔（既定 240Hz）で計算する → 端末の性能や描画FPSで挙動が変わらない
   ・描画は requestAnimationFrame（通常 60FPS、高リフレッシュ端末ならそれ以上）
   ・render には「前の物理状態と今の物理状態の間の割合 alpha」を渡すので、補間して滑らかに描ける
   ・タブが裏に回るなどで時間が飛んだときは、一気に追いつこうとせず捨てる（スパイラル防止） */

export function createLoop({ step, render, hz = 240, maxFrame = 0.1 }) {
  const dt = 1 / hz;
  let acc = 0, last = 0, raf = 0, running = false, paused = false;

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    let elapsed = (now - last) / 1000;
    last = now;
    if (elapsed > maxFrame) elapsed = maxFrame;
    if (!paused) {
      acc += elapsed;
      let n = 0;
      while (acc >= dt && n < hz * maxFrame + 2) { step(dt); acc -= dt; n++; }
    }
    render(paused ? 1 : acc / dt, elapsed);
  }

  return {
    dt,
    start() {
      if (running) return;
      running = true; acc = 0; last = performance.now();
      raf = requestAnimationFrame(frame);
    },
    stop() { running = false; cancelAnimationFrame(raf); },
    pause() { paused = true; },
    resume() { if (paused) { paused = false; acc = 0; } },
    get paused() { return paused; },
    get running() { return running; },
  };
}
