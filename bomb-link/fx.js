/* BOMB LINK：音・振動・画面の演出（練習モードとオンラインで共通） */
const ls = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
             set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} } };

/* ---------- 音 ---------- */
export const sound = (() => {
  let ac = null, on = ls.get('blSound') !== 'off';
  const unlock = () => { if (!on) return; if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return; } } if (ac.state === 'suspended') ac.resume(); };
  const tone = (f, d, type = 'square', v = 0.08, w = 0, slide = 0) => {
    if (!on || !ac) return;
    const t = ac.currentTime + w, o = ac.createOscillator(), g = ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, f * slide), t + d);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + 0.02);
  };
  const noise = (d, v = 0.5) => {
    if (!on || !ac) return;
    const len = Math.floor(ac.sampleRate * d), buf = ac.createBuffer(1, len, ac.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
    const s = ac.createBufferSource(), g = ac.createGain(), f = ac.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 900; s.buffer = buf; g.gain.value = v;
    s.connect(f).connect(g).connect(ac.destination); s.start();
  };
  return {
    unlock, get on() { return on; },
    toggle() { on = !on; ls.set('blSound', on ? 'on' : 'off'); if (on) unlock(); return on; },
    tick(fast) { tone(fast ? 1500 : 1100, 0.035, 'square', 0.035); },
    ok() { tone(880, 0.07, 'triangle', 0.08); },
    solved() { [660, 880, 1320].forEach((f, i) => tone(f, 0.12, 'triangle', 0.1, i * 0.07)); },
    strike() { tone(160, 0.35, 'sawtooth', 0.14, 0, 0.5); },
    defused() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.2, 'triangle', 0.12, i * 0.09)); },
    boom() { noise(1.4, 0.9); tone(90, 0.9, 'sawtooth', 0.2, 0, 0.3); },
    beep(hi) { tone(hi ? 980 : 620, hi ? 0.25 : 0.1, 'square', 0.07); },
  };
})();
export const buzz = p => { try { navigator.vibrate && navigator.vibrate(p); } catch (e) {} };

/* ミスしたとき：画面を赤く光らせて揺らす */
export function strikeFx() {
  document.body.classList.remove('strike'); void document.body.offsetWidth; document.body.classList.add('strike');
  const b = document.querySelector('.bomb, .manual');
  if (b) { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); }
}
