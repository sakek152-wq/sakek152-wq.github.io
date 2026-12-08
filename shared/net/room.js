/* ゲームセンター共通：ルーム（部屋づくり・参加・席・WebRTC接続情報の受け渡し）
   Firestore の arcade/{CODE} 以下だけを使う。既存4作品のデータ（games・duet・ito・love など）には触れない。

     arcade/{CODE}                { game, host, phase, ts }
     arcade/{CODE}/seats/{uid}    { name, t }
     arcade/{CODE}/signal/{uid}   { epoch, kind, sdp, ts }   ← WebRTC の offer / answer

   どのゲームも同じ形で使えるように、返すオブジェクトは「Room インターフェース」にそろえる：
     room.code / room.uid / room.isHost / room.seats
     room.onSeats(cb) / room.onRoom(cb)
     room.signal.send(obj) / room.signal.on(cb)   … 相手からの接続情報を受け取る
     room.update(fields) / room.leave()
*/

const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';   // 既存作品と同じ、I と O を除いた24文字
export const CODE_RE = /^[A-HJ-NP-Z]{4}$/;
const DAY = 864e5;

export function makeRoomApi({ uid, fs, db }) {
  const roomRef = c => fs.doc(db, 'arcade', c);
  const seatRef = (c, u) => fs.doc(db, 'arcade', c, 'seats', u);
  const sigRef = (c, u) => fs.doc(db, 'arcade', c, 'signal', u);
  const seatsCol = c => fs.collection(db, 'arcade', c, 'seats');

  async function create({ game, name }) {
    let code = null, reused = false;
    for (let i = 0; i < 6 && !code; i++) {
      const c = Array.from({ length: 4 }, () => A[Math.floor(Math.random() * 24)]).join('');
      const d = await fs.getDoc(roomRef(c));
      if (!d.exists()) code = c;
      else if (Date.now() - (d.data().ts || 0) > DAY) { code = c; reused = true; }
    }
    if (!code) throw new Error('busy');
    await fs.setDoc(roomRef(code), { game, host: uid, phase: 'lobby', ts: Date.now() });
    if (reused) {
      // 放置されていた部屋を作り直したとき：前の参加者の席を片付ける（ホストは席を外せる）
      const old = await fs.getDocs(seatsCol(code));
      await Promise.allSettled(old.docs.filter(x => x.id !== uid).map(x => fs.deleteDoc(x.ref)));
    }
    await fs.setDoc(seatRef(code, uid), { name, t: Date.now() });
    return { room: await open(code, game) };
  }

  /* いつも同じ部屋（コード固定）に入る。部屋がなければ作り、長く使われていなければ作り直す。
     固定の部屋（fixed: true）では、席は残ったままでよい（相手は「最後に来た人」を選ぶ）。 */
  async function ensure({ code, game, name }) {
    const d = await fs.getDoc(roomRef(code));
    const r = d.exists() ? d.data() : null;
    if (!r || Date.now() - (r.ts || 0) > DAY) {
      // 2人が同時に作ろうとしたときは、あとの人の書き込みが断られるだけ（そのまま参加へ進む）
      await fs.setDoc(roomRef(code), { game, host: uid, phase: 'lobby', fixed: true, ts: Date.now() }).catch(() => {});
    } else if (r.game !== game) return { error: 'other' };
    const res = await join({ code, game, name, max: 999 });
    if (res.room) res.room.update({}).catch(() => {});   // 使っている印（ts）を新しくする
    return res;
  }

  /* 戻り値：{ room } か { error: 'none' | 'other' | 'full' | 'old' } */
  async function join({ code, game, name, max = 2 }) {
    code = String(code || '').toUpperCase();
    if (!CODE_RE.test(code)) return { error: 'none' };
    const d = await fs.getDoc(roomRef(code));
    if (!d.exists()) return { error: 'none' };
    const r = d.data();
    if (r.game !== game) return { error: 'other', game: r.game };
    if (Date.now() - (r.ts || 0) > DAY) return { error: 'old' };
    const seats = await fs.getDocs(seatsCol(code));
    const mine = seats.docs.some(s => s.id === uid);
    if (!mine && seats.size >= max) return { error: 'full' };
    const prev = mine ? seats.docs.find(s => s.id === uid).data() : null;
    // 居場所（at）は引き継ぐ（トップで「どのゲームにいるか」を見るため）
    await fs.setDoc(seatRef(code, uid), { name, t: prev ? prev.t : Date.now(), seen: Date.now(), ...(prev && prev.at ? { at: prev.at } : {}) });
    return { room: await open(code, game), prev };
  }

  async function open(code, game) {
    const first = await fs.getDoc(roomRef(code));
    const room = {
      code, uid, game,
      data: first.exists() ? first.data() : null,
      seats: [],
      other: null,
    };
    // ホスト：ふつうの部屋は作った人。固定の部屋は、いまいる2人のうち uid が小さいほう（2人とも同じ答えになる）
    Object.defineProperty(room, 'isHost', { enumerable: true, get() {
      if (room.data && room.data.fixed) return !room.other || uid < room.other.uid;
      return !!room.data && room.data.host === uid;
    } });
    const seatCbs = new Set(), roomCbs = new Set(), sigCbs = new Set();
    const unsubs = [];
    unsubs.push(fs.onSnapshot(seatsCol(code), q => {
      room.seats = q.docs.map(x => ({ uid: x.id, ...x.data() })).sort((a, b) => a.t - b.t);
      // 相手：自分以外で、いちばん最近いた人（使われなくなった古い席は選ばない）
      const o = room.seats.filter(s => s.uid !== uid).sort((a, b) => (b.seen || b.t || 0) - (a.seen || a.t || 0))[0];
      const changed = (o && o.uid) !== (room.other && room.other.uid);
      room.other = o || null;
      if (changed) watchSignal();
      seatCbs.forEach(cb => cb(room.seats));
    }, () => {}));
    unsubs.push(fs.onSnapshot(roomRef(code), d => {
      room.data = d.exists() ? d.data() : null;
      roomCbs.forEach(cb => cb(room.data));
    }, () => {}));

    let unSig = null, lastSig = '';
    function watchSignal() {
      if (unSig) { unSig(); unSig = null; }
      if (!room.other) return;
      unSig = fs.onSnapshot(sigRef(code, room.other.uid), d => {
        if (!d.exists()) return;
        const v = d.data(), k = v.epoch + ':' + v.kind;
        if (k === lastSig) return;
        lastSig = k;
        sigCbs.forEach(cb => cb(v));
      }, () => {});
    }

    room.onSeats = cb => { seatCbs.add(cb); cb(room.seats); return () => seatCbs.delete(cb); };
    room.onRoom = cb => { roomCbs.add(cb); if (room.data) cb(room.data); return () => roomCbs.delete(cb); };
    room.signal = {
      send: v => fs.setDoc(sigRef(code, uid), { ...v, ts: Date.now() }),
      on: cb => { sigCbs.add(cb); return () => sigCbs.delete(cb); },
    };
    room.touch = (seen = Date.now()) => fs.updateDoc(seatRef(code, uid), { seen, at: 'home' });
    room.mark = f => fs.updateDoc(seatRef(code, uid), f);
    room.rename = name => fs.updateDoc(seatRef(code, uid), { name, seen: Date.now() });
    room.dropSeat = u => fs.deleteDoc(seatRef(code, u));
    room.update = f => fs.updateDoc(roomRef(code), { ...f, ts: Date.now() });
    room.leave = async () => {
      unsubs.forEach(u => u()); if (unSig) unSig();
      await Promise.allSettled([fs.deleteDoc(sigRef(code, uid)), fs.deleteDoc(seatRef(code, uid))]);
      if (room.isHost && !(room.data && room.data.fixed)) await fs.deleteDoc(roomRef(code)).catch(() => {});
    };
    room.close = () => { unsubs.forEach(u => u()); if (unSig) unSig(); };
    return room;
  }

  return { create, join, ensure, uid };
}
