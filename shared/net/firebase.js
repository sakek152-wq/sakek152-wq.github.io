/* ゲームセンター共通：Firebase 接続（匿名ログイン＋Firestore）
   既存4作品の connect() と同じ考え方（同じSDK版・同じ設定ファイル）を、新作用のモジュールとして書き直したもの。
   既存作品のコードは変更していない。 */

const FB = 'https://www.gstatic.com/firebasejs/10.12.2/';
let cached = null;

function loadConfig() {
  if (window.FIREBASE_CONFIG) return Promise.resolve(window.FIREBASE_CONFIG);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = '/firebase-config.js';
    s.onload = () => res(window.FIREBASE_CONFIG);
    s.onerror = () => rej(new Error('config'));
    document.head.appendChild(s);
  });
}

/* { uid, fs, db, user } を返す。fs は Firestore の関数群、db はインスタンス */
export function connectFirebase({ timeoutMs = 15000 } = {}) {
  if (cached) return cached;
  cached = (async () => {
    const cfg = await loadConfig();
    if (!cfg || !cfg.apiKey) throw new Error('setup');
    const [A, Au, Fs] = await Promise.all([
      import(FB + 'firebase-app.js'), import(FB + 'firebase-auth.js'), import(FB + 'firebase-firestore.js'),
    ]);
    const app = A.getApps().length ? A.getApp() : A.initializeApp(cfg);
    const auth = Au.getAuth(app);
    const cred = await Promise.race([
      Au.signInAnonymously(auth),
      new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs)),
    ]);
    // 既存ゲームのページで先に Firebase が起動している場合は、それをそのまま使う（二重起動しない）
    let db;
    try { db = Fs.initializeFirestore(app, { ignoreUndefinedProperties: true }); }
    catch (e) { db = Fs.getFirestore(app); }
    return { uid: cred.user.uid, user: cred.user, fs: Fs, db };
  })();
  cached.catch(() => { cached = null; });
  return cached;
}
