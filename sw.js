/* ボードゲーム保管庫：アプリ用の裏方
   ・開くたびに、まずネットから最新版を取りに行く（更新がすぐ反映される）
   ・電波がないときだけ、前に保存した画面を出す
   ・Firebase など外部への通信には手を出さない */
const CACHE = 'hokanko-v1';

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k !== CACHE) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const r = e.request;
  if (r.method !== 'GET') return;
  const u = new URL(r.url);
  if (u.origin !== location.origin) return;
  e.respondWith((async () => {
    const fresh = r.mode === 'navigate'
      ? new Request(r.url, { cache: 'no-store', credentials: 'same-origin' })
      : new Request(r, { cache: 'no-store' });
    try {
      const res = await fetch(fresh);
      if (res.ok && res.type === 'basic') {
        const c = await caches.open(CACHE);
        c.put(u.origin + u.pathname, res.clone());
      }
      return res;
    } catch (err) {
      const hit = await caches.match(u.origin + u.pathname);
      if (hit) return hit;
      if (r.mode === 'navigate') {
        const home = await caches.match(u.origin + '/');
        if (home) return home;
      }
      throw err;
    }
  })());
});
