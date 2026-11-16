/** The key profile of Krumhansl and Kessler for a major key, from the tonic up. */
const MAJOR_PROFILE = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88];

/** The key profile of Krumhansl and Kessler for a minor key, from the tonic up. */
const MINOR_PROFILE = [6.33, 2.68, 3.52, 5.38, 2.6, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17];

/** The name of the major key of each tonic pitch class, with the fewest accidentals. */
const MAJOR_NAMES = ['C', 'Db', 'D', 'Eb', 'E', 'F', 'F#', 'G', 'Ab', 'A', 'Bb', 'B'];

/** The name of the minor key of each tonic pitch class, with the fewest accidentals. */
const MINOR_NAMES = ['Cm', 'C#m', 'Dm', 'Ebm', 'Em', 'Fm', 'F#m', 'Gm', 'G#m', 'Am', 'Bbm', 'Bm'];

/** The letters of the note names, from C. */
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

/** The pitch class of each natural note of {@link LETTERS}. */
const NATURAL = [0, 2, 4, 5, 7, 9, 11] as const;

/** The letters of the sharps of a key signature, in their order, as indexes of {@link LETTERS}. */
const SHARP_ORDER = [3, 0, 4, 1, 5, 2, 6];

/** The spelling of each pitch class in C major and A minor, as a letter and an alteration. */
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

/** A key of a score text: its name, and its key signature. */
export interface KeyInfo {
  /** The name of `K:`, such as `G` or `F#m`. */
  readonly name: string;
  /** The number of sharps, or minus the number of flats. */
  readonly fifths: number;
  /** The pitch class of the tonic. */
  readonly tonic: number;
  readonly minor: boolean;
}

/**
 * Gives a key from its name (design 11.2).
 *
 * @param name The name of `K:`, such as `G`, `Bb`, or `F#m`.
 * @returns The key, with the signature of the name.
 */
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

/** Narrows a character to a letter of a note name, or C. */
function asLetter(char: string): (typeof LETTERS)[number] {
  return LETTERS.find((letter) => letter === char) ?? 'C';
}

/**
 * Estimates one key of a piece from its pitch classes (design 11.3). The weights of the twelve
 * pitch classes go against the major and the minor key profiles of Krumhansl and Kessler in each
 * transposition, and the highest correlation wins.
 *
 * @param weights The weight of each pitch class, such as the summed lengths of its notes.
 * @returns The key.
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

/** Gives the Pearson correlation of two lists of the same length, or 0 for a flat list. */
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

/**
 * Gives the alteration of each letter in a key signature.
 *
 * @param fifths The number of sharps, or minus the number of flats.
 * @returns The alteration of each letter of {@link LETTERS}: 1, 0, or -1.
 */
export function signature(fifths: number): number[] {
  const alters = [0, 0, 0, 0, 0, 0, 0];
  const count = Math.min(7, Math.abs(fifths));
  for (let i = 0; i < count; i++) {
    const letter = fifths > 0 ? SHARP_ORDER[i] : SHARP_ORDER[6 - i];
    alters[letter ?? 0] = Math.sign(fifths);
  }
  return alters;
}

/** A spelled pitch: a letter of {@link LETTERS}, an alteration, and the octave of ABC. */
export interface Spelling {
  /** The index of the letter in C, D, E, F, G, A, B. */
  readonly letter: number;
  /** -2 to 2 semitones. */
  readonly alter: number;
  /** 0 for the octave of middle C (`C` to `B` in ABC). */
  readonly octave: number;
}

/**
 * Spells a MIDI key in a key (design 11.3). A note of the scale takes the letter of the key
 * signature. A minor key raises its sixth and seventh degree. Each other note is a natural when it
 * can be, else a sharp in a sharp key and a flat in a flat key. C major uses C♯, E♭, F♯, G♯, and
 * B♭.
 *
 * @param pitch The MIDI key, 0 to 127.
 * @param key The key.
 * @returns The spelling.
 */
export function spellPitch(pitch: number, key: KeyInfo): Spelling {
  const pc = ((pitch % 12) + 12) % 12;
  const alters = signature(key.fifths);
  const [letter, alter] = spellClass(pc, key, alters);
  const natural = pitch - alter;
  const octave = Math.round((natural - (NATURAL[letter] ?? 0) - 60) / 12);
  return { letter, alter, octave };
}

/** Gives the letter and the alteration of a pitch class in a key. */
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

/**
 * Writes the note name of a spelling in ABC, with no accidental: `C` is middle C, `c` the octave
 * above, `c'` the next, and `C,` the octave below.
 *
 * @param spelling The spelling.
 * @returns The note name, such as `c'` or `B,,`.
 */
export function abcNoteName(spelling: Spelling): string {
  const letter = LETTERS[spelling.letter] ?? 'C';
  if (spelling.octave >= 1) {
    return `${letter.toLowerCase()}${"'".repeat(spelling.octave - 1)}`;
  }
  return `${letter}${','.repeat(-spelling.octave)}`;
}

/**
 * Writes the accidental of an alteration in ABC.
 *
 * @param alter -2 to 2 semitones.
 * @returns `__`, `_`, `=`, `^`, or `^^`.
 */
export function abcAccidental(alter: number): string {
  return ['__', '_', '=', '^', '^^'][alter + 2] ?? '=';
}
