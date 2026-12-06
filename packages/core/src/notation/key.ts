/** The Krumhansl and Kessler key profiles, from the tonic up. */
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];

const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

export const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

/** The pitch class of each natural note of {@link LETTERS}. */
export const NATURAL = [0, 2, 4, 5, 7, 9, 11] as const;

/** Indexes into {@link LETTERS} in sharp order. */
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];

/** `[letter, alter]` for each pitch class in C major and A minor. */
const C_SPELLING: readonly (readonly [number, number])[] = [
  [0, 0],
  [0, 1],
  [1, 0],
  [2, -1],
  [2, 0],
  [3, 0],
  [3, 1],
  [4, 0],
  [4, 1],
  [5, 0],
  [6, -1],
  [6, 0],
];

export interface KeyInfo {
  readonly name: string;
  /** The number of sharps, or minus the number of flats. */
  readonly fifths: number;
  /** The pitch class of the tonic. */
  readonly tonic: number;
  readonly minor: boolean;
}

/** Parses a `K:` key name such as `G`, `Bb`, or `F#m` (design 11.2). */
export function keyInfo(name: string): KeyInfo {
  const minor = name.endsWith('m');
  const root = minor ? name.slice(0, -1) : name;
  const letter = LETTERS.indexOf(root[0] === undefined ? 'C' : asLetter(root[0]));
  const alter = root[1] === '#' ? 1 : root[1] === 'b' ? -1 : 0;
  const tonic = ((NATURAL[letter] ?? 0) + alter + 12) % 12;
  // The fifths of the letter of the tonic in a major key, then the alteration and the mode.
  const letterFifths = [0, 2, 4, -1, 1, 3, 5][letter] ?? 0;
  return { name, fifths: letterFifths + alter * 7 - (minor ? 3 : 0), tonic, minor };
}

function asLetter(char: string): (typeof LETTERS)[number] {
  return LETTERS.find((letter) => letter === char) ?? 'C';
}

/**
 * Estimates one key from twelve pitch-class weights against the Krumhansl and Kessler profiles
 * (design 11.3).
 */
export function estimateKey(weights: readonly number[]): KeyInfo {
  let best = { score: Number.NEGATIVE_INFINITY, name: 'C' };
  for (let tonic = 0; tonic < 12; tonic++) {
    for (const minor of [false, true]) {
      const profile = minor ? MINOR_PROFILE : MAJOR_PROFILE;
      const rotated = weights.map((_, pc) => profile[(pc - tonic + 12) % 12] ?? 0);
      const score = correlation(weights, rotated);
      if (score > best.score) {
        best = { score, name: (minor ? MINOR_NAMES : MAJOR_NAMES)[tonic] ?? 'C' };
      }
    }
  }
  return keyInfo(best.name);
}

function correlation(a: readonly number[], b: readonly number[]): number {
  const meanA = a.reduce((sum, value) => sum + value, 0) / a.length;
  const meanB = b.reduce((sum, value) => sum + value, 0) / b.length;
  let product = 0;
  let squareA = 0;
  let squareB = 0;
  for (const [i, value] of a.entries()) {
    const da = value - meanA;
    const db = (b[i] ?? 0) - meanB;
    product += da * db;
    squareA += da * da;
    squareB += db * db;
  }
  return squareA > 0 && squareB > 0 ? product / Math.sqrt(squareA * squareB) : 0;
}

/** Returns the alteration (-1, 0, or 1) of each letter in {@link LETTERS}. */
export function signature(fifths: number): number[] {
  const alters = [0, 0, 0, 0, 0, 0, 0];
  const count = Math.min(7, Math.abs(fifths));
  for (let i = 0; i < count; i++) {
    const letter = fifths > 0 ? SHARP_ORDER[i] : SHARP_ORDER[6 - i];
    alters[letter ?? 0] = Math.sign(fifths);
  }
  return alters;
}

interface Spelling {
  /** The index into {@link LETTERS}. */
  readonly letter: number;
  /** -2 to 2 semitones. */
  readonly alter: number;
  /** 0 for the octave of middle C (`C` to `B` in ABC). */
  readonly octave: number;
}

/** Spells a MIDI key (0 to 127) in `key` (design 11.3). */
export function spellPitch(pitch: number, key: KeyInfo): Spelling {
  const pc = ((pitch % 12) + 12) % 12;
  const alters = signature(key.fifths);
  const [letter, alter] = spellClass(pc, key, alters);
  const natural = pitch - alter;
  const octave = Math.round((natural - (NATURAL[letter] ?? 0) - 60) / 12);
  return { letter, alter, octave };
}

function spellClass(
  pc: number,
  key: KeyInfo,
  alters: readonly number[],
): readonly [number, number] {
  const scaleClass = (letter: number): number =>
    ((NATURAL[letter] ?? 0) + (alters[letter] ?? 0) + 12) % 12;
  const inScale = LETTERS.findIndex((_, letter) => scaleClass(letter) === pc);
  if (inScale >= 0) {
    return [inScale, alters[inScale] ?? 0];
  }
  if (key.minor) {
    const tonicLetter = LETTERS.findIndex((_, letter) => scaleClass(letter) === key.tonic);
    // The raised seventh and sixth degrees of the harmonic and the melodic minor scales.
    for (const degree of [6, 5]) {
      const letter = (tonicLetter + degree) % 7;
      if ((scaleClass(letter) + 1) % 12 === pc) {
        return [letter, (alters[letter] ?? 0) + 1];
      }
    }
  }
  if (key.fifths === 0) {
    return C_SPELLING[pc] ?? [0, 0];
  }
  // A natural first, then the accidental in the direction of the key signature.
  const direction = Math.sign(key.fifths);
  let best: readonly [number, number] = [0, 0];
  let bestCost = Number.POSITIVE_INFINITY;
  for (const [letter, natural] of NATURAL.entries()) {
    const alter = ((pc - natural + 18) % 12) - 6;
    const cost = Math.abs(alter) * 2 + (alter !== 0 && Math.sign(alter) !== direction ? 1 : 0);
    if (Math.abs(alter) <= 1 && cost < bestCost) {
      bestCost = cost;
      best = [letter, alter];
    }
  }
  return best;
}

export function abcNoteName(spelling: Spelling): string {
  const letter = LETTERS[spelling.letter] ?? 'C';
  if (spelling.octave >= 1) {
    return `${letter.toLowerCase()}${"'".repeat(spelling.octave - 1)}`;
  }
  return `${letter}${','.repeat(-spelling.octave)}`;
}

/** `alter` is -2 to 2 semitones. */
export function abcAccidental(alter: number): string {
  return ['__', '_', '=', '^', '^^'][alter + 2] ?? '=';
}
