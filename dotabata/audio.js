/* ドタバタ料理店：音（BGM・効果音）
   ・音源ファイルは使わず、Web Audio でその場で鳴らすオリジナル（ライセンスの心配なし・読み込みなし）
   ・BGM は小さな作曲データ（16分音符の並び）を、少し先まで予約しながら鳴らす
   ・スマホの制限：最初のタップで音を有効にする。画面を離れたら止め、戻ったら再開。ページを閉じたら解放
   ・音量は BGM と効果音を別々に。消音も */

let ac = null, master = null, bgmBus = null, seBus = null, noiseBuf = null;
let vol = { bgm: 0.6, se: 0.8, mute: false };
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);

function ensure() {
  if (ac) return true;
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return false;
  try { ac = new AC(); } catch (e) { return false; }
  // iPhone：消音スイッチがオンでもゲームの音を鳴らす（対応している iOS のみ）
  try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) {}
  master = ac.createGain(); master.connect(ac.destination);
  const comp = ac.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
  bgmBus = ac.createGain(); bgmBus.connect(comp);
  seBus = ac.createGain(); seBus.connect(comp);
  applyVol();
  const n = ac.sampleRate; noiseBuf = ac.createBuffer(1, n, n); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1;
  document.addEventListener('visibilitychange', () => { if (!ac) return; if (document.hidden) ac.suspend(); else if (unlocked) ac.resume(); });
  addEventListener('pagehide', () => { try { seq.stop(); ac.close(); } catch (e) {} ac = null; });
  return true;
}
let unlocked = false;
function applyVol() {
  if (!ac) return;
  const t = ac.currentTime;
  master.gain.setTargetAtTime(vol.mute ? 0 : 1, t, 0.03);
  bgmBus.gain.setTargetAtTime(vol.bgm * 0.55 * duckK, t, 0.08);
  seBus.gain.setTargetAtTime(vol.se, t, 0.03);
}
let duckK = 1;

/* ---------- 楽器 ---------- */
function env(g, t, a, peak, dec, sustain = 0.0001) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sustain), t + a + dec); }
function osc(type, f, t, dur, peak, dest, { a = 0.005, slide = 0, det = 0, lp = 0 } = {}) {
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.setValueAtTime(f, t); if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, f * slide), t + dur); if (det) o.detune.value = det;
  env(g, t, a, peak, dur);
  let out = g;
  if (lp) { const fl = ac.createBiquadFilter(); fl.type = 'lowpass'; fl.frequency.value = lp; g.connect(fl); out = fl; }
  o.connect(g); out.connect(dest); o.start(t); o.stop(t + a + dur + 0.05);
}
function noise(t, dur, peak, dest, type = 'bandpass', freq = 2000, q = 1, sweep = 0) {
  const s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  s.buffer = noiseBuf; f.type = type; f.frequency.setValueAtTime(freq, t); if (sweep) f.frequency.exponentialRampToValueAtTime(freq * sweep, t + dur); f.Q.value = q;
  env(g, t, 0.003, peak, dur); s.connect(f).connect(g).connect(dest); s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
}
const I = {
  marimba(t, m, v = 0.22) { const f = mtof(m); osc('sine', f, t, 0.42, v, bgmBus); osc('sine', f * 4, t, 0.07, v * 0.25, bgmBus); },
  bell(t, m, v = 0.16) { const f = mtof(m); osc('sine', f, t, 0.9, v, bgmBus); osc('triangle', f * 2.01, t, 0.35, v * 0.3, bgmBus); },
  lead(t, m, v = 0.07, dur = 0.18) { osc('square', mtof(m), t, dur, v, bgmBus, { lp: 2600, a: 0.008 }); },
  bass(t, m, v = 0.28, dur = 0.22) { osc('triangle', mtof(m), t, dur, v, bgmBus, { a: 0.004 }); osc('sine', mtof(m - 12), t, dur * 0.8, v * 0.5, bgmBus); },
  stab(t, ms, v = 0.05) { ms.forEach(m => osc('triangle', mtof(m), t, 0.12, v, bgmBus, { a: 0.004 })); },
  pad(t, ms, dur, v = 0.025) { ms.forEach((m, k) => { osc('sawtooth', mtof(m), t, dur, v, bgmBus, { a: 0.25, lp: 1200, det: k % 2 ? 7 : -7 }); }); },
  kick(t, v = 0.55) { osc('sine', 150, t, 0.16, v, bgmBus, { slide: 0.3, a: 0.002 }); },
  snare(t, v = 0.18) { noise(t, 0.12, v, bgmBus, 'bandpass', 1900, 0.8); osc('triangle', 190, t, 0.06, v * 0.5, bgmBus); },
  hat(t, v = 0.05) { noise(t, 0.035, v, bgmBus, 'highpass', 7500, 0.7); },
  shaker(t, v = 0.035) { noise(t, 0.06, v, bgmBus, 'highpass', 5200, 0.5); },
};

/* ---------- 作曲データ ----------
   1小節＝16ステップ。mel/bass は MIDI 番号（0＝休み）。chords は小節ごとの和音 */
const C = { C: [60, 64, 67], Am: [57, 60, 64], F: [53, 57, 60], G: [55, 59, 62], Dm: [50, 53, 57], Em: [52, 55, 59] };
const ROOT = { C: 48, Am: 45, F: 41, G: 43, Dm: 38, Em: 40 };
const GAME_MEL = [
  [76, 0, 79, 0, 84, 0, 79, 0, 81, 0, 79, 0, 76, 0, 0, 0], [72, 0, 76, 0, 81, 0, 76, 0, 79, 0, 76, 0, 72, 0, 0, 0],
  [77, 0, 81, 0, 84, 0, 81, 0, 79, 0, 77, 0, 76, 0, 77, 0], [79, 0, 0, 0, 74, 0, 77, 0, 79, 0, 0, 0, 83, 0, 0, 0],
  [84, 0, 83, 0, 84, 0, 79, 0, 76, 0, 79, 0, 84, 0, 0, 0], [81, 0, 79, 0, 76, 0, 72, 0, 76, 0, 79, 0, 81, 0, 0, 0],
  [77, 0, 76, 0, 74, 0, 77, 0, 81, 0, 79, 0, 77, 0, 74, 0], [79, 0, 81, 0, 83, 0, 86, 0, 0, 0, 83, 0, 79, 0, 0, 0],
];
const SONGS = {
  title: {
    bpm: 108, chords: ['C', 'G', 'Am', 'F', 'C', 'G', 'F', 'C'],
    mel: [[72, 0, 0, 76, 0, 0, 79, 0, 81, 0, 79, 0, 76, 0, 0, 0], [74, 0, 0, 79, 0, 0, 83, 0, 81, 0, 79, 0, 74, 0, 0, 0], [72, 0, 0, 76, 0, 0, 81, 0, 84, 0, 83, 0, 81, 0, 0, 0], [77, 0, 76, 0, 74, 0, 72, 0, 74, 0, 0, 0, 0, 0, 0, 0],
      [72, 0, 0, 76, 0, 0, 79, 0, 84, 0, 83, 0, 79, 0, 0, 0], [74, 0, 0, 79, 0, 0, 83, 0, 86, 0, 84, 0, 83, 0, 0, 0], [81, 0, 79, 0, 77, 0, 76, 0, 77, 0, 79, 0, 81, 0, 0, 0], [76, 0, 74, 0, 72, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    play(t, bar, s, ch, mel) {
      if (mel) I.marimba(t, mel, 0.2);
      if (s === 0) I.pad(t, C[ch].map(m => m + 12), 16 * this.dt * 0.95);
      if (s % 4 === 0) I.bass(t, ROOT[ch] + (s === 8 ? 7 : 0), 0.22, 0.3);
      if (s === 0 || s === 8) I.kick(t, 0.35); if (s === 4 || s === 12) I.hat(t, 0.05); if (s % 2) I.shaker(t, 0.018);
    },
  },
  game: {
    bpm: 140, chords: ['C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G'], mel: GAME_MEL,
    play(t, bar, s, ch, mel) {
      if (mel) I.lead(t, mel, 0.06, this.dt * 1.6), I.marimba(t, mel, 0.1);
      const r = ROOT[ch], bl = { 0: r, 3: r, 6: r + 7, 8: r + 12, 11: r, 14: r + 7 }[s]; if (bl) I.bass(t, bl, 0.26, this.dt * 1.5);
      if (s % 4 === 2) I.stab(t, C[ch].map(m => m + 12), 0.045);
      if (s === 0 || s === 8 || (s === 10 && bar % 2)) I.kick(t); if (s === 4 || s === 12) I.snare(t); if (s % 2 === 0) I.hat(t, 0.05); else I.hat(t, 0.02);
    },
  },
  hurry: {   // 残り30秒：テンポを上げて、半音2つ上げる
    bpm: 168, chords: ['C', 'Am', 'F', 'G', 'C', 'Am', 'Dm', 'G'], mel: GAME_MEL, tr: 2,
    play(t, bar, s, ch, mel) {
      const tr = 2;
      if (mel) I.lead(t, mel + tr, 0.065, this.dt * 1.4), I.marimba(t, mel + tr + 12, 0.07);
      const r = ROOT[ch] + tr, bl = { 0: r, 2: r + 12, 4: r, 6: r + 7, 8: r, 10: r + 12, 12: r, 14: r + 7 }[s]; if (bl) I.bass(t, bl, 0.26, this.dt * 1.2);
      if (s % 4 === 2) I.stab(t, C[ch].map(m => m + 12 + tr), 0.05);
      if (s % 4 === 0) I.kick(t); if (s === 4 || s === 12) I.snare(t, 0.2); if (s === 15 && bar % 2) I.snare(t, 0.12); I.hat(t, s % 2 ? 0.03 : 0.055);
    },
  },
  result: {
    bpm: 92, chords: ['C', 'F', 'G', 'C', 'Am', 'F', 'G', 'C'],
    mel: [[0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0], [81, 0, 0, 0, 79, 0, 0, 0, 77, 0, 76, 0, 77, 0, 0, 0], [79, 0, 0, 0, 0, 0, 74, 0, 77, 0, 0, 0, 76, 0, 0, 0], [72, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      [76, 0, 0, 0, 72, 0, 0, 0, 76, 0, 79, 0, 81, 0, 0, 0], [77, 0, 0, 0, 76, 0, 0, 0, 74, 0, 72, 0, 74, 0, 0, 0], [79, 0, 0, 0, 0, 0, 83, 0, 86, 0, 0, 0, 83, 0, 0, 0], [84, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]],
    play(t, bar, s, ch, mel) {
      if (mel) I.bell(t, mel, 0.13);
      const arp = C[ch].concat(C[ch][0] + 12); if (s % 2 === 0) I.marimba(t, arp[(s / 2) % 4] + 12, 0.09);
      if (s === 0) { I.bass(t, ROOT[ch], 0.2, this.dt * 8); I.pad(t, C[ch].map(m => m + 12), 16 * this.dt * 0.95, 0.02); }
      if (s === 0) I.kick(t, 0.25);
    },
  },
};

/* ---------- BGM の再生（少し先まで予約） ---------- */
const seq = {
  song: null, name: '', step: 0, next: 0, timer: 0,
  start(name) {
    if (!ac || this.name === name) return;
    const fadeOld = this.name !== '';
    this.stop(fadeOld);
    const s = SONGS[name]; if (!s) return;
    this.name = name; this.song = s; s.dt = 60 / s.bpm / 4; this.step = 0; this.next = ac.currentTime + (fadeOld ? 0.35 : 0.06);
    if (fadeOld) { bgmBus.gain.cancelScheduledValues(ac.currentTime); bgmBus.gain.setValueAtTime(0.0001, ac.currentTime + 0.3); bgmBus.gain.setTargetAtTime(vol.bgm * 0.55 * duckK, ac.currentTime + 0.32, 0.15); }
    this.timer = setInterval(() => this.pump(), 25); this.pump();
  },
  pump() {
    const s = this.song; if (!s || !ac) return;
    while (this.next < ac.currentTime + 0.12) {
      const bar = Math.floor(this.step / 16) % s.chords.length, st = this.step % 16;
      try { s.play(this.next, bar, st, s.chords[bar], (s.mel[bar] || [])[st] || 0); } catch (e) {}
      this.next += s.dt; this.step++;
    }
  },
  stop(fade) {
    clearInterval(this.timer); this.timer = 0;
    if (fade && ac && this.name) { bgmBus.gain.cancelScheduledValues(ac.currentTime); bgmBus.gain.setTargetAtTime(0.0001, ac.currentTime, 0.08); }
    this.name = ''; this.song = null;
  },
};

/* ---------- 焼く音（ジュー）：鳴り続ける音の大きさを変える ---------- */
let sizz = null;
function sizzle(level) {
  if (!ac) return;
  if (!sizz) {
    const s = ac.createBufferSource(), f = ac.createBiquadFilter(), f2 = ac.createBiquadFilter(), g = ac.createGain(), lfo = ac.createOscillator(), lg = ac.createGain();
    s.buffer = noiseBuf; s.loop = true; f.type = 'bandpass'; f.frequency.value = 3800; f.Q.value = 0.7; f2.type = 'highpass'; f2.frequency.value = 1800;
    g.gain.value = 0; lfo.frequency.value = 13; lg.gain.value = 0.012; lfo.connect(lg).connect(g.gain);
    s.connect(f).connect(f2).connect(g).connect(seBus); s.start(); lfo.start();
    sizz = { g };
  }
  sizz.g.gain.setTargetAtTime(Math.min(1, level) * 0.05, ac.currentTime, 0.15);
}

/* ---------- 効果音 ---------- */
const se = (fn) => (...a) => { if (!ac || !unlocked) return; const t = ac.currentTime + 0.005; try { fn(t, ...a); } catch (e) {} };
export const audio = {
  unlock() {
    if (!ensure()) return;
    if (ac.state === 'suspended') ac.resume();
    if (!unlocked) { unlocked = true; const b = ac.createBuffer(1, 1, 22050), s = ac.createBufferSource(); s.buffer = b; s.connect(ac.destination); s.start(0); if (pendingBgm) { const n = pendingBgm; pendingBgm = ''; seq.start(n); } }
  },
  setVolume({ bgm, se: sv, mute }) { vol = { bgm: (bgm ?? 60) / 100, se: (sv ?? 80) / 100, mute: !!mute }; applyVol(); },
  bgm(name) { if (!ac || !unlocked) { pendingBgm = name; return; } if (!name) seq.stop(true); else seq.start(name); },
  duck(on) { duckK = on ? 0.35 : 1; applyVol(); },
  sizzle,
  get bgmName() { return seq.name; },

  ui: se(t => { osc('sine', 880, t, 0.05, 0.12, seBus); }),
  throw: se(t => { noise(t, 0.22, 0.2, seBus, 'bandpass', 900, 1.2, 3.5); osc('sine', 500, t, 0.18, 0.08, seBus, { slide: 1.8 }); }),
  take: se(t => { osc('sine', 620, t, 0.06, 0.22, seBus, { slide: 1.5 }); osc('triangle', 1240, t + 0.03, 0.05, 0.08, seBus); }),
  put: se(t => { osc('sine', 260, t, 0.08, 0.3, seBus, { slide: 0.7 }); noise(t, 0.03, 0.08, seBus, 'lowpass', 900); }),
  chop: se(t => { noise(t, 0.035, 0.22, seBus, 'bandpass', 3200, 2); osc('sine', 1500 + Math.random() * 300, t, 0.025, 0.12, seBus); }),
  cut: se(t => { osc('sine', 1320, t, 0.25, 0.18, seBus); osc('sine', 1980, t + 0.05, 0.2, 0.1, seBus); }),
  done: se(t => { [88, 92, 95].forEach((m, k) => osc('sine', mtof(m), t + k * 0.06, 0.45, 0.16, seBus)); }),
  serve: se(t => { osc('triangle', mtof(96), t, 0.5, 0.2, seBus); osc('triangle', mtof(96), t + 0.12, 0.6, 0.2, seBus); [84, 88, 91, 96].forEach((m, k) => osc('square', mtof(m), t + 0.2 + k * 0.055, 0.12, 0.05, seBus, { lp: 3000 })); }),
  wrong: se(t => { osc('square', 150, t, 0.32, 0.12, seBus, { lp: 900 }); osc('square', 142, t + 0.02, 0.32, 0.1, seBus, { lp: 900 }); }),
  burnt: se(t => { osc('square', 440, t, 0.12, 0.08, seBus, { lp: 1500 }); osc('square', 440, t + 0.18, 0.12, 0.08, seBus, { lp: 1500 }); }),
  fire: se(t => { for (let k = 0; k < 6; k++) osc('square', k % 2 ? 700 : 940, t + k * 0.16, 0.14, 0.06, seBus, { lp: 2500 }); }),
  out: se(t => { noise(t, 0.5, 0.25, seBus, 'lowpass', 3000, 0.5, 0.15); }),
  rush: se(t => { [[60, 64, 67], [62, 66, 69], [64, 68, 71]].forEach((ch, k) => ch.forEach(m => osc('sawtooth', mtof(m), t + k * 0.14, 0.18, 0.04, seBus, { lp: 2200 }))); }),
  move: se(t => { noise(t, 0.8, 0.3, seBus, 'lowpass', 160, 1); osc('sine', 60, t, 0.7, 0.25, seBus, { slide: 0.8 }); }),
  expire: se(t => { osc('triangle', mtof(72), t, 0.2, 0.15, seBus); osc('triangle', mtof(67), t + 0.18, 0.35, 0.15, seBus); }),
  count: se((t, go) => { osc('square', go ? 1046 : 660, t, go ? 0.45 : 0.12, 0.09, seBus, { lp: 3000 }); }),
  tick: se((t, hi) => { osc('sine', hi ? 1600 : 1200, t, 0.05, 0.2, seBus); noise(t, 0.02, 0.05, seBus, 'bandpass', 2500, 3); }),
  combo: se((t, n) => { const b = 72 + Math.min(12, n * 2); [0, 4, 7, 12].forEach((d, k) => osc('square', mtof(b + d), t + k * 0.05, 0.1, 0.06, seBus, { lp: 3500 })); }),
  over: se(t => { osc('sine', 2100, t, 0.35, 0.18, seBus, { slide: 1.02 }); osc('sine', 2100, t + 0.45, 0.6, 0.18, seBus, { slide: 0.98 }); }),
  fanfare: se(t => { [[72, 0], [76, 0.12], [79, 0.24], [84, 0.36], [79, 0.52], [84, 0.64]].forEach(([m, w]) => { osc('square', mtof(m), t + w, 0.22, 0.07, seBus, { lp: 3000 }); osc('triangle', mtof(m - 12), t + w, 0.22, 0.1, seBus); }); }),
};
let pendingBgm = '';

/* 動作確認用：BGM を音声データに書き出す（ゲームでは使わない） */
export async function renderSong(name, seconds = 12, sr = 32000) {
  const keep = { ac, bgmBus, seBus, master, noiseBuf };
  const off = new OfflineAudioContext(1, sr * seconds, sr);
  ac = off; master = off.createGain(); master.connect(off.destination);
  const comp = off.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.connect(master);
  bgmBus = off.createGain(); bgmBus.gain.value = 0.6 * 0.55; bgmBus.connect(comp); seBus = off.createGain(); seBus.connect(comp);
  noiseBuf = off.createBuffer(1, sr, sr); const d = noiseBuf.getChannelData(0); for (let i = 0; i < sr; i++) d[i] = Math.random() * 2 - 1;
  const s = SONGS[name]; s.dt = 60 / s.bpm / 4;
  for (let st = 0, t = 0.05; t < seconds - 0.5; st++, t += s.dt) { const bar = Math.floor(st / 16) % s.chords.length; s.play(t, bar, st % 16, s.chords[bar], (s.mel[bar] || [])[st % 16] || 0); }
  const buf = await off.startRendering();
  ({ ac, bgmBus, seBus, master, noiseBuf } = keep);
  return buf.getChannelData(0);
}
