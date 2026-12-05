/* ゲームセンター共通：TURN（中継サーバー）の接続情報を取りに行く
   ・TURN の秘密キーはブラウザに置けないので、Cloudflare Worker が代わりに短時間有効な接続情報を発行する
   ・Worker の URL が未設定、または取得に失敗したら STUN だけで接続を試みる（同じWi-Fiなどはこれでつながる） */

// Cloudflare Worker を用意したら、ここに URL を入れる（秘密の値ではない）
export const TURN_ENDPOINT = '';

const STUN_ONLY = [{ urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.l.google.com:19302'] }];
let cache = null; // { servers, until }

export function makeIceServerGetter(getIdToken) {
  return async function getIceServers() {
    if (!TURN_ENDPOINT) return STUN_ONLY;
    if (cache && cache.until > Date.now()) return cache.servers;
    try {
      const token = getIdToken ? await getIdToken() : '';
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 5000);
      const res = await fetch(TURN_ENDPOINT, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, signal: ctl.signal });
      clearTimeout(t);
      if (!res.ok) throw new Error(res.status);
      const j = await res.json();
      const servers = j.iceServers;
      if (!Array.isArray(servers) || !servers.length) throw new Error('empty');
      cache = { servers, until: Date.now() + Math.max(60, (j.ttl || 3600) - 300) * 1000 };
      return servers;
    } catch (e) {
      return STUN_ONLY;
    }
  };
}
