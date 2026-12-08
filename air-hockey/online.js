/* エアホッケー：オンライン対戦の同期
   ■ パックの担当（owner）
     パックがある陣地の端末が、パックの物理演算の担当になる。担当の端末だけがゴールを判定する。
     ・担当がパックを相手陣へ打ち出したら（センターラインを越えたら）担当を相手に渡す
     ・担当でない側も手元でパックを予測して動かしており、自分のパドルで打った瞬間に担当を名乗り出る
       → 自分が打つ瞬間は常に遅延ゼロ
     ・担当の切り替えには番号（ep）を付ける。番号が大きい方が常に勝つ。番号の偶奇で担当者を表すので、
       同時に名乗り出ても両端末の結論は必ず一致する
   ■ 担当でない側のパック：担当から届く状態を「届くまでにかかった時間」ぶん先へ進めて、少しずつ寄せる
   ■ 相手のパドル：届いた位置を少し遅らせて補間（カクつかないように）
   ■ 得点・開始・一時停止・再接続：確実に届く "sure" チャネルで送る */

import { createState, applyGoal, advanceFree, H } from './sim.js';

const SEND_MS = 15;          // 位置を送る間隔（約60回/秒）
const SNAP_DIST = 140;       // これ以上ずれていたら、寄せずに一気に合わせる

export function createNet(session, { getState, setState, onEvent, onStatus }) {
  const me = session.me, other = 1 - me, peer = session.peer;
  let owner = 0, ep = 0;
  let lastSend = 0;
  const padBuf = [];            // 相手のパドル { t(自分の時計), x, y }
  const remoteInput = { active: true, direct: true, x: 300, y: other === 0 ? 900 : 100 };
  let inMatch = false, reconnecting = false;
  const stats = { s: 0, q: 0, applied: 0, staleEp: 0, notOther: 0, lastAge: 0 };   // 診断用

  const now = () => performance.now();
  const nextEp = who => ((ep >> 1) + 1) * 2 + who;
  const puckArr = pk => [round(pk.x), round(pk.y), round(pk.vx), round(pk.vy)];
  const round = v => Math.round(v * 10) / 10;

  function takeOwnership(newEp, who) { ep = newEp; owner = who; }

  /* パックの位置を直すとき：物理は正しい位置へすぐ合わせ、見た目だけ約0.1秒かけて滑らせる */
  const vis = { x: 0, y: 0 };
  function moveTo(pk, est) {
    const dx = pk.x - est.x, dy = pk.y - est.y;
    if (Math.hypot(dx, dy) < SNAP_DIST * 1.5) { vis.x += dx; vis.y += dy; }
    else { vis.x = 0; vis.y = 0; }
    pk.x = est.x; pk.y = est.y; pk.vx = est.vx; pk.vy = est.vy;
  }

  /* ---------- 受信 ---------- */
  session.onMessage(m => {
    const s = getState();
    switch (m.k) {
      case 's': {
        // 相手のパドル
        padBuf.push({ t: peer.toLocal(m.t), x: m.p[0], y: m.p[1] });
        if (padBuf.length > 40) padBuf.splice(0, padBuf.length - 40);
        stats.s++;
        if (!m.q || !inMatch) break;
        stats.q++;
        if (m.e > ep && (m.e & 1) === other) takeOwnership(m.e, other);   // 切り替えの知らせを取りこぼしていた
        if (m.e !== ep) { stats.staleEp++; break; }
        if (owner !== other) { stats.notOther++; break; }
        stats.applied++;
        // 担当から届いたパックを「今」まで進めて、手元の予測を寄せる
        const age = Math.min(0.3, Math.max(0, (now() - peer.toLocal(m.t)) / 1000));
        stats.lastAge = age;
        const est = advanceFree({ x: m.q[0], y: m.q[1], vx: m.q[2], vy: m.q[3] }, age);
        moveTo(s.puck, est);
        break;
      }
      case 'own': {
        if (!inMatch || m.e <= ep) break;
        takeOwnership(m.e, m.e & 1);
        if (m.q) {
          // 担当を受け取った／相手が打った：送られた時点の状態を「今」まで進めて反映
          const age = Math.min(0.3, Math.max(0, (now() - peer.toLocal(m.t)) / 1000));
          moveTo(s.puck, advanceFree({ x: m.q[0], y: m.q[1], vx: m.q[2], vy: m.q[3] }, age));
        }
        break;
      }
      case 'goal': {
        if (!inMatch) break;
        if (s.phase === 'play' || s.phase === 'count') {
          applyGoal(s, m.scorer, m.score);
          onEvent({ type: 'goal', scorer: m.scorer, score: m.score.slice(), remote: true });
        } else s.score = m.score.slice();
        if (m.e >= ep) takeOwnership(m.e, m.e & 1);
        break;
      }
      case 'start': startLocal(m.server, m.e || 0); break;
      case 'again': if (session.isHost) hostStart(); else onStatus('again-req'); break;
      case 'pause': onStatus('remote-pause'); break;
      case 'resume': onStatus('remote-resume'); break;
      case 'hi': handleHi(m); break;
      case 'sync': applySync(m); break;
      case 'bye': onStatus('left'); break;
    }
  });

  /* ---------- 試合の開始 ---------- */
  function startLocal(server, e) {
    setState(createState({ server }));
    owner = server; ep = e || 0; inMatch = true; padBuf.length = 0;
    onStatus('started');
  }
  function hostStart() {
    const server = Math.random() < 0.5 ? 0 : 1;
    const e = server;   // 偶奇＝担当者
    session.sendSure({ k: 'start', server, e });
    startLocal(server, e);
  }

  /* ---------- 再接続したとき：試合の状態を合わせる ---------- */
  function sendHi() { session.sendSure({ k: 'hi', inMatch, score: inMatch ? getState().score : null }); }
  function handleHi(m) {
    // ホストが試合を持っていればホストの状態に、ホストが再読み込みで失っていればゲストの状態にそろえる
    if (session.isHost ? inMatch : (inMatch && !m.inMatch)) sendSync();
  }
  function sendSync() {
    const s = getState();
    session.sendSure({ k: 'sync', st: { score: s.score, phase: s.phase, timer: s.timer, server: s.server, winner: s.winner, lastScorer: s.lastScorer },
      q: puckArr(s.puck), owner, e: ep, t: now() });
    resumeCount();
  }
  function applySync(m) {
    if (!inMatch) { setState(createState({ server: m.st.server })); inMatch = true; onStatus('started'); }
    const s = getState();
    Object.assign(s, { score: m.st.score.slice(), phase: m.st.phase, timer: m.st.timer, server: m.st.server, winner: m.st.winner, lastScorer: m.st.lastScorer });
    Object.assign(s.puck, { x: m.q[0], y: m.q[1], vx: m.q[2], vy: m.q[3] });
    ep = m.e; owner = m.owner;
    resumeCount();
  }
  /* 中断から戻るときは3秒数えてから（パックはその場で止めておく） */
  function resumeCount() {
    const s = getState();
    if (s.phase === 'play') { s.phase = 'count'; s.timer = 3; s.puck.vx = 0; s.puck.vy = 0; }
    reconnecting = false;
    onStatus('resynced');
  }

  // アプリが落ちて戻ってきた側：相手に「試合を持っていない」と知らせて、相手の状態を送ってもらう
  if (session.resumed) setTimeout(sendHi, 0);

  peer && session.onState(st => {
    if (st === 'stalled' || st === 'connecting') { if (!reconnecting) { reconnecting = true; onStatus('stalled'); } }
    if (st === 'open' && reconnecting) sendHi();
  });

  /* ---------- 毎ステップ ---------- */
  function remotePad(t) {
    // 相手の「今」より少し前（片道の遅れ＋ゆとり）の位置を補間して表示する
    const delay = Math.min(200, Math.max(30, peer.rtt / 2 + 32));
    const target = t - delay;
    const n = padBuf.length;
    if (!n) return remoteInput;
    let i = n - 1;
    while (i > 0 && padBuf[i - 1].t > target) i--;
    const b = padBuf[i], a = padBuf[i - 1];
    if (a && a.t <= target && b.t >= target && b.t > a.t) {
      const k = (target - a.t) / (b.t - a.t);
      remoteInput.x = a.x + (b.x - a.x) * k; remoteInput.y = a.y + (b.y - a.y) * k;
    } else if (b.t < target && a) {
      // 新しいデータが遅れている：最大50msだけ先読み
      const k = Math.min(50, target - b.t) / Math.max(1, b.t - a.t);
      remoteInput.x = b.x + (b.x - a.x) * k; remoteInput.y = b.y + (b.y - a.y) * k;
    } else { remoteInput.x = b.x; remoteInput.y = b.y; }
    const lo = other === 0 ? H / 2 : 0, hi = other === 0 ? H : H / 2;
    remoteInput.y = Math.min(hi, Math.max(lo, remoteInput.y));
    return remoteInput;
  }

  return {
    me, stats,
    get owner() { return owner; },
    get ep() { return ep; },
    get inMatch() { return inMatch; },
    get rtt() { return peer.rtt; },
    get relay() { return peer.relay; },
    hostStart,
    requestAgain() { if (session.isHost) hostStart(); else session.sendSure({ k: 'again' }); },
    sendPause() { session.sendSure({ k: 'pause' }); },
    sendResume() { session.sendSure({ k: 'resume' }); },
    resumeCount,
    end() { inMatch = false; },

    inputs(localPads) {
      const arr = [null, null];
      arr[me] = localPads.get(me);
      arr[other] = remotePad(now());
      return arr;
    },
    opts() { return owner === me ? { goals: true } : { goals: false, ghost: other }; },

    /* ステップ後：打った・手放した・ゴールした、を相手に知らせる */
    after(events) {
      if (!inMatch) return;
      const s = getState();
      for (const e of events) {
        if (e.type === 'hit' && e.p === me && owner !== me) {
          takeOwnership(nextEp(me), me);
          session.sendSure({ k: 'own', e: ep, q: puckArr(s.puck), t: now() });
        }
        if (e.type === 'goal') {
          takeOwnership(nextEp(s.server), s.server);
          session.sendSure({ k: 'goal', scorer: e.scorer, score: e.score, e: ep });
        }
      }
      if (s.phase === 'play' && owner === me) {
        const pk = s.puck;
        const crossed = me === 0 ? (pk.y < H / 2 - 2 && pk.vy < 0) : (pk.y > H / 2 + 2 && pk.vy > 0);
        if (crossed) {
          takeOwnership(nextEp(other), other);
          session.sendSure({ k: 'own', e: ep, q: puckArr(pk), t: now() });
        }
      }
    },

    /* 描画のたびに：自分のパドル（と担当ならパック）を送る */
    /* 描画用の見た目のずれ（だんだん0に戻す） */
    visualOffset(dt) {
      const k = Math.exp(-dt / 0.09);
      vis.x *= k; vis.y *= k;
      if (Math.abs(vis.x) + Math.abs(vis.y) < 0.3) { vis.x = 0; vis.y = 0; }
      return vis;
    },
    frame() {
      const t = now();
      if (t - lastSend < SEND_MS) return;
      lastSend = t;
      const s = getState(), pad = s.pads[me];
      const m = { k: 's', t, p: [round(pad.x), round(pad.y)] };
      if (inMatch && owner === me && (s.phase === 'play' || s.phase === 'count')) { m.q = puckArr(s.puck); m.e = ep; }
      session.sendFast(m);
    },
  };
}
