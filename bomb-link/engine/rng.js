/* BOMB LINK：シード付き乱数（同じシードなら必ず同じ並び → 同じ爆弾を作り直せる） */

export function rng(seed) {
  let a = seed >>> 0;
  const next = () => {   // mulberry32
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const R = {
    next,
    int: (lo, hi) => lo + Math.floor(next() * (hi - lo + 1)),     // lo〜hi（両端含む）
    pick: arr => arr[Math.floor(next() * arr.length)],
    chance: p => next() < p,
    shuffle(arr) { const a2 = arr.slice(); for (let i = a2.length - 1; i > 0; i--) { const j = Math.floor(next() * (i + 1)); [a2[i], a2[j]] = [a2[j], a2[i]]; } return a2; },
    sample(arr, n) { return R.shuffle(arr).slice(0, n); },
    /* 子シード：モジュールごとに独立した乱数を作る */
    fork: () => Math.floor(next() * 4294967296) >>> 0,
  };
  return R;
}

export const newSeed = () => (Math.floor(Math.random() * 4294967296) >>> 0);
