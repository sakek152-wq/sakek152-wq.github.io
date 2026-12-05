/* 試験専用：Firebase を使わずに、同じブラウザの2つのタブ間で room.js と同じ動きをさせる
   URL に ?mocknet を付けたときだけ読み込まれる。本番の対戦では使われない。 */

export function makeMockRoomApi() {
  const uid = 'mock-' + Math.random().toString(36).slice(2, 10);
  const bc = new BroadcastChannel('arcade-mock');
  const rooms = new Map(); // 自分が host の部屋：code → { game, seats }
  const listeners = new Set();
  bc.onmessage = e => listeners.forEach(f => f(e.data));
  const post = m => { bc.postMessage(m); };

  function open(code, game, isHost) {
    const room = { code, uid, game, isHost, seats: [], other: null, data: { game } };
    const seatCbs = new Set(), sigCbs = new Set();
    const setSeats = seats => {
      room.seats = seats; room.other = seats.find(s => s.uid !== uid) || null;
      seatCbs.forEach(cb => cb(seats));
    };
    listeners.add(m => {
      if (m.code !== code) return;
      if (m.type === 'seats') setSeats(m.seats);
      if (m.type === 'sig' && m.from !== uid) sigCbs.forEach(cb => cb(m.v));
      if (m.type === 'join' && isHost) {
        const r = rooms.get(code);
        if (r.seats.length >= 2 && !r.seats.some(s => s.uid === m.uid)) { post({ type: 'joinres', code, to: m.uid, error: 'full' }); return; }
        if (!r.seats.some(s => s.uid === m.uid)) r.seats.push({ uid: m.uid, name: m.name, t: Date.now() });
        post({ type: 'joinres', code, to: m.uid, ok: true });
        post({ type: 'seats', code, seats: r.seats });
        setSeats(r.seats);
      }
    });
    room.onSeats = cb => { seatCbs.add(cb); cb(room.seats); return () => seatCbs.delete(cb); };
    room.onRoom = cb => { cb(room.data); return () => {}; };
    room.signal = { send: v => post({ type: 'sig', code, from: uid, v: { ...v, ts: Date.now() } }), on: cb => { sigCbs.add(cb); return () => sigCbs.delete(cb); } };
    room.update = () => Promise.resolve();
    room.leave = async () => {};
    room.close = () => {};
    return room;
  }

  return {
    uid,
    async create({ game, name }) {
      const code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[Math.floor(Math.random() * 24)]).join('');
      rooms.set(code, { game, seats: [{ uid, name, t: Date.now() }] });
      const room = open(code, game, true);
      room.seats = rooms.get(code).seats;
      return { room };
    },
    async join({ code, game, name }) {
      const room = open(code, game, false);
      const res = await new Promise(resolve => {
        const f = m => { if (m.type === 'joinres' && m.code === code && m.to === uid) { listeners.delete(f); resolve(m); } };
        listeners.add(f);
        post({ type: 'join', code, uid, name });
        setTimeout(() => resolve({ error: 'none' }), 1500);
      });
      if (res.error) return { error: res.error };
      return { room };
    },
  };
}
