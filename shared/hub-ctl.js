/* ふたりの部屋（arcade/FUTA）を通した「一時停止・再開・やめる」の合図
   どのゲームからでも同じ形で使う：
     ctl = { s: 'pause' | 'play' | 'quit', by: uid, name, game: ゲームの id, t }
   ・pause … 2人とも一時停止
   ・play  … 2人とも再開
   ・quit  … 2人ともゲーム一覧（トップ）へ。トップの「途中のゲームにもどる」も出なくなる */

import { connectFirebase } from './net/firebase.js';
import { HOME_CODE } from './games.js';

let conn = null;
const get = () => conn || (conn = connectFirebase().then(c => ({ ...c, ref: c.fs.doc(c.db, 'arcade', HOME_CODE) })));
const myName = () => { try { return localStorage.getItem('tdName') || ''; } catch (e) { return ''; } };

export async function sendCtl(s, game) {
  const { fs, ref, uid } = await get();
  await fs.updateDoc(ref, { ctl: { s, by: uid, name: myName(), game, t: Date.now() }, ts: Date.now() });
}

/* cb(ctl, mine, data) … 届いた合図。mine=自分が出した合図か。data=部屋の中身（current など） */
export async function watchCtl(cb) {
  const { fs, ref, uid } = await get();
  let last = null;
  return fs.onSnapshot(ref, d => {
    const c = d.exists() ? d.data().ctl : null;
    if (!c || (last && last.t === c.t && last.s === c.s)) return;
    last = c;
    cb(c, c.by === uid, d.data());
  }, () => {});
}

/* やめる：相手にも知らせてから、トップへ */
export async function quitAll(game) {
  await Promise.race([sendCtl('quit', game).catch(() => {}), new Promise(r => setTimeout(r, 1500))]);
  location.href = '/';
}
