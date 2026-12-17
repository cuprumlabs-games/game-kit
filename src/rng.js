/**
 * Deterministic seeded PRNG (mulberry32) and helpers.
 * `mulberry32`, `shuffle`, and `pick` match Pourly/Wordrift/Pasjans.
 * `hashSeed` matches Pourly's FNV-1a (0x2c separator, multiply after each part).
 * `hashSeedXor` matches Wordrift's FNV-1a (xor 0x9e3779b9 after each part, no multiply).
 */

/** FNV-1a 32-bit hash of one or more string/number parts into an unsigned 32-bit seed (Pourly-compatible). */
export function hashSeed(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    h ^= 0x2c;
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * FNV-1a 32-bit hash with `h ^= 0x9e3779b9` after each part and no trailing multiply
 * (Wordrift-compatible; use this to keep existing Wordrift seeds unchanged).
 */
export function hashSeedXor(...parts) {
  let h = 0x811c9dc5;
  for (const p of parts) {
    const s = String(p);
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    h ^= 0x9e3779b9;
  }
  return h >>> 0;
}

/** Deterministic PRNG returning floats in [0, 1). */
export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle returning a new array without mutating the input. */
export function shuffle(arr, rnd = Math.random) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Picks a random element from arr using rnd (defaults to Math.random). */
export function pick(arr, rnd = Math.random) {
  if (!arr.length) return undefined;
  return arr[Math.floor(rnd() * arr.length)];
}
