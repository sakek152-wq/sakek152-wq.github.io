/* ゲームセンター共通：WebRTC DataChannel による端末どうしの直接通信
   ・"fast"：順序なし・再送なし（UDPに近い）。操作・位置など、古くなったら意味のないデータ用
   ・"sure"：順序あり・再送あり。得点・開始・終了など、必ず届けたいイベント用
   ・接続情報（offer / answer）は room.signal（Firestore）経由で1回ずつ交換する（ICE候補はまとめて送る）
   ・0.5秒ごとに ping を打って、往復時間（rtt）と相手の時計とのずれ（offset）を測る
   ・通信が途切れたら自動で張り直す（offer 側が新しい epoch で接続し直す）

   const peer = createPeer({ role: 'offer'|'answer', signal: room.signal, getIceServers, onMessage, onState });
   peer.sendFast(obj) / peer.sendSure(obj) / peer.rtt / peer.toLocal(remoteTime) / peer.close()
   onState('connecting' | 'open' | 'stalled' | 'closed')
*/

const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];

export function createPeer({ role, signal, getIceServers, onMessage, onState, netSim = null }) {
  let pc = null, fast = null, sure = null, epoch = 0;
  let state = 'connecting', closed = false;
  let lastHeard = 0, stalledSince = 0, lastRestart = 0;
  const P = { rtt: 0, offset: 0, samples: 0, state: 'connecting', epoch: 0, relay: null };

  const setState = s => { if (state === s) return; state = s; P.state = s; onState && onState(s); };
  const now = () => performance.now();

  async function waitGathering(conn, ms = 2500) {
    if (conn.iceGatheringState === 'complete') return;
    await new Promise(res => {
      const t = setTimeout(res, ms);
      conn.addEventListener('icegatheringstatechange', () => { if (conn.iceGatheringState === 'complete') { clearTimeout(t); res(); } });
    });
  }

  function wireChannel(ch) {
    ch.onopen = () => checkOpen();
    ch.onclose = () => { if (!closed) setState('stalled'); };
    ch.onmessage = e => {
      lastHeard = now();
      let m; try { m = JSON.parse(e.data); } catch (_) { return; }
      const deliver = () => {
        if (m.k === 'ping') { rawSend(fast, { k: 'pong', t: m.t, rt: now() }); return; }
        if (m.k === 'pong') { measure(m); return; }
        onMessage && onMessage(m, ch.label);
      };
      // 試験用：受信側でも遅延・ジッタを再現
      if (netSim && netSim.delay) setTimeout(deliver, netSim.delay + Math.random() * (netSim.jitter || 0));
      else deliver();
    };
    if (ch.label === 'fast') fast = ch; else sure = ch;
  }

  function checkOpen() {
    if (fast && sure && fast.readyState === 'open' && sure.readyState === 'open') {
      lastHeard = now(); stalledSince = 0;
      setState('open');
      inspectRoute();
    }
  }

  async function inspectRoute() {
    // TURN 中継かどうか（表示・診断用）
    try {
      const st = await pc.getStats();
      st.forEach(r => {
        if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') {
          const lc = st.get(r.localCandidateId);
          P.relay = lc ? lc.candidateType === 'relay' : null;
        }
      });
    } catch (_) {}
  }

  function newPc(ice) {
    if (pc) { try { pc.close(); } catch (_) {} }
    fast = sure = null;
    pc = new RTCPeerConnection({ iceServers: ice });
    pc.onconnectionstatechange = () => {
      if (!pc) return;
      if (pc.connectionState === 'failed') setState('stalled');
    };
    return pc;
  }

  async function iceServers() {
    try { return (getIceServers && await getIceServers()) || STUN_ONLY; } catch (_) { return STUN_ONLY; }
  }

  /* offer 側：新しい epoch で接続を始める（初回・再接続とも） */
  async function startOffer() {
    if (closed) return;
    lastRestart = now();
    epoch = Date.now(); P.epoch = epoch;
    const my = epoch;
    const conn = newPc(await iceServers());
    if (my !== epoch) return;
    wireChannel(conn.createDataChannel('fast', { ordered: false, maxRetransmits: 0 }));
    wireChannel(conn.createDataChannel('sure', { ordered: true }));
    await conn.setLocalDescription(await conn.createOffer());
    await waitGathering(conn);
    if (my !== epoch || closed) return;
    await signal.send({ epoch: my, kind: 'offer', sdp: conn.localDescription.sdp });
  }

  /* 相手からの接続情報 */
  const unSig = signal.on(async v => {
    if (closed || !v || !v.sdp) return;
    try {
      if (role === 'answer' && v.kind === 'offer') {
        // 古い部屋の残骸（1分以上前の offer）は無視
        if (v.ts && Math.abs(Date.now() - v.ts) > 60000) return;
        if (v.epoch <= epoch) return;
        epoch = v.epoch; P.epoch = epoch;
        const my = epoch;
        setState('connecting');
        const conn = newPc(await iceServers());
        conn.ondatachannel = e => { wireChannel(e.channel); checkOpen(); };
        await conn.setRemoteDescription({ type: 'offer', sdp: v.sdp });
        await conn.setLocalDescription(await conn.createAnswer());
        await waitGathering(conn);
        if (my !== epoch || closed) return;
        await signal.send({ epoch: my, kind: 'answer', sdp: conn.localDescription.sdp });
      } else if (role === 'offer' && v.kind === 'answer') {
        if (v.epoch !== epoch || !pc || pc.signalingState !== 'have-local-offer') return;
        await pc.setRemoteDescription({ type: 'answer', sdp: v.sdp });
      }
    } catch (e) { /* 次の再接続で回復する */ }
  });

  function rawSend(ch, obj) {
    if (!ch || ch.readyState !== 'open') return false;
    try { ch.send(JSON.stringify(obj)); return true; } catch (_) { return false; }
  }
  function send(ch, obj, droppable) {
    if (netSim && droppable && netSim.loss && Math.random() < netSim.loss) return true;
    return rawSend(ch, obj);
  }

  function measure(m) {
    const t = now(), rtt = t - m.t;
    if (rtt < 0 || rtt > 5000) return;
    // 相手の時計 − 自分の時計（往復の真ん中で相手が時刻を刻んだとみなす）
    const off = m.rt - (m.t + rtt / 2);
    if (!P.samples) { P.rtt = rtt; P.offset = off; }
    else {
      P.rtt += (rtt - P.rtt) * 0.2;
      // 往復が速かったサンプルほど信頼できる
      if (rtt <= P.rtt * 1.2) P.offset += (off - P.offset) * 0.3;
    }
    P.samples++;
  }

  // 生存確認と自動再接続
  const timer = setInterval(() => {
    if (closed) return;
    if (state === 'open' || state === 'stalled') rawSend(fast, { k: 'ping', t: now() });
    const silent = now() - lastHeard;
    if (state === 'open' && silent > 1500) { setState('stalled'); stalledSince = now(); }
    if (state === 'stalled' && silent < 600 && fast && fast.readyState === 'open') { setState('open'); stalledSince = 0; }
    if (role === 'offer' && (state === 'stalled' || state === 'connecting')) {
      if (!stalledSince) stalledSince = now();
      if (now() - stalledSince > 4000 && now() - lastRestart > 6000) startOffer();
    }
  }, 250);

  if (role === 'offer') startOffer();

  Object.assign(P, {
    sendFast: obj => send(fast, obj, true),
    sendSure: obj => send(sure, obj, false),
    /* 相手の performance.now() の値を、自分の時計の値に直す */
    toLocal: t => t - P.offset,
    restart: () => { if (role === 'offer') startOffer(); },
    close() {
      closed = true; clearInterval(timer); unSig && unSig();
      try { pc && pc.close(); } catch (_) {}
      setState('closed');
    },
  });
  return P;
}
