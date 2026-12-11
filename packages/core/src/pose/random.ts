/** Mixes two integers into an unsigned 32-bit hash, with no state (design 5.1, 5.3). */
export function mixHash(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
}

/** Gives a seeded number in [0, 1) from two integers, with no state. */
export function hashUnit(a: number, b: number): number {
  return mixHash(a, b) / 4_294_967_296;
}

/** Gives a generator of numbers in [0, 1) from an integer `seed`. */
export function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

/**
 * Makes the seeded generator of one decision of the plan at `time`, in song seconds (design 5.6),
 * so its numbers do not depend on the other decisions. With one generator for the full plan, each
 * camera search took numbers from it, and a move of the players by 1 to 2 cm changed 30 of 31
 * shots of the Boulanger demo.
 */
export function decisionRandom(seed: number, time: number, name: string): () => number {
  let hash = mixHash(seed, Math.round(time * 1000));
  for (let i = 0; i < name.length; i++) {
    hash = mixHash(hash, name.charCodeAt(i));
  }
  return mulberry32(hash);
}
