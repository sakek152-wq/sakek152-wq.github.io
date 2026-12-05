/* ゲームセンター：TURN（中継サーバー）の接続情報を発行する Cloudflare Worker
   ・ブラウザに秘密の TURN キーを渡さないための「代理発行係」
   ・保管庫のサイトから、Firebase に匿名ログインしている人にだけ発行する
   ・発行する接続情報は4時間で失効する

   Cloudflare の Worker に、このファイルの中身を貼り付けて使う。
   シークレット（Settings → Variables and Secrets）に次の2つを登録する（コードには書かない）：
     TURN_KEY_ID         … Realtime → TURN で作ったキーの ID
     TURN_KEY_API_TOKEN  … 同じ画面で表示される API トークン
*/

const ALLOWED_ORIGIN = 'https://sakek152-wq.github.io';
const FIREBASE_PROJECT = 'tsuribashi-doubt';
const TTL = 4 * 60 * 60;   // 秒
const JWKS_URL = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';

let jwksCache = { keys: null, until: 0 };

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Content-Type',
      'Access-Control-Max-Age': '86400',
      'Vary': 'Origin',
    };
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return reply(405, { error: 'method' });
    if (origin !== ALLOWED_ORIGIN) return reply(403, { error: 'origin' });

    // Firebase の匿名ログインを確認
    const auth = request.headers.get('Authorization') || '';
    const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
    let uid;
    try { uid = await verifyFirebaseToken(token); } catch (e) { return reply(401, { error: 'auth' }); }

    if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return reply(500, { error: 'setup' });
    const res = await fetch(`https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    });
    if (!res.ok) return reply(502, { error: 'turn', status: res.status });
    const data = await res.json();
    // ポート53はブラウザによってはつながるまで時間がかかるので外す
    const iceServers = (data.iceServers || []).map(s => {
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter(u => !/:53(\?|$)/.test(u));
      return { ...s, urls };
    }).filter(s => s.urls.length);
    return reply(200, { iceServers, ttl: TTL, uid });
  },
};

/* Firebase の ID トークン（JWT, RS256）を検証して uid を返す */
async function verifyFirebaseToken(token) {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('format');
  const dec = s => JSON.parse(new TextDecoder().decode(b64url(s)));
  const header = dec(parts[0]), payload = dec(parts[1]);
  if (header.alg !== 'RS256' || !header.kid) throw new Error('alg');
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== FIREBASE_PROJECT) throw new Error('aud');
  if (payload.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT}`) throw new Error('iss');
  if (!(payload.exp > now) || !(payload.iat <= now + 300)) throw new Error('time');
  if (!payload.sub || typeof payload.sub !== 'string') throw new Error('sub');

  const jwk = (await getJwks()).find(k => k.kid === header.kid);
  if (!jwk) throw new Error('kid');
  const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
  const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, b64url(parts[2]), new TextEncoder().encode(parts[0] + '.' + parts[1]));
  if (!ok) throw new Error('sig');
  return payload.sub;
}

async function getJwks() {
  if (jwksCache.keys && jwksCache.until > Date.now()) return jwksCache.keys;
  const res = await fetch(JWKS_URL);
  if (!res.ok) throw new Error('jwks');
  const j = await res.json();
  const m = /max-age=(\d+)/.exec(res.headers.get('Cache-Control') || '');
  jwksCache = { keys: j.keys || [], until: Date.now() + (m ? +m[1] : 3600) * 1000 };
  return jwksCache.keys;
}

function b64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  const bin = atob(s), out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
