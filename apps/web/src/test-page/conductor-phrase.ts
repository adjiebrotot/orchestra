import type { PartNote, PhrasePart } from './phrases.ts';

/** In seconds, at 120 BPM. */
const BEAT = 0.5;

/** In seconds. */
const STACCATO = 0.15;

/**
 * The part of the step that a legato note sounds. A note that ends at the start of the next note
 * counts as a second voice, and the score rules then give the part a second player (design 3.8).
 */
const LEGATO = 0.95;

const VELOCITY = { p: 40, mf: 75, f: 108, accent: 127 } as const;

/** `start`, `step`, and `length` are in seconds. */
function line(
  start: number,
  step: number,
  keys: readonly number[],
  velocities: readonly [from: number, to: number],
  length = LEGATO * step,
): PartNote[] {
  const [from, to] = velocities;
  const last = Math.max(1, keys.length - 1);
  return keys.map((key, i) => ({
    start: start + i * step,
    length,
    key,
    velocity: Math.round(from + ((to - from) * i) / last),
  }));
}

function forteBars(keys: readonly number[]): PartNote[] {
  const [first, ...rest] = line(8, BEAT, keys, [VELOCITY.f, VELOCITY.f], STACCATO);
  return first ? [{ ...first, velocity: VELOCITY.accent }, ...rest] : [];
}

function partFrom(
  entry: number,
  keys: readonly [
    rise: readonly number[],
    forte: readonly number[],
    fall: readonly number[],
    last: number,
  ],
): PartNote[] {
  const [rise, forte, fall, last] = keys;
  return [
    ...line(4, BEAT, rise, [VELOCITY.p + 10, VELOCITY.f - 8]).filter((note) => note.start >= entry),
    ...forteBars(forte),
    ...line(12, BEAT, fall, [VELOCITY.mf + 10, VELOCITY.p + 5]),
    { start: 14, length: 2.5, key: last, velocity: VELOCITY.mf },
  ];
}

/**
 * Gives the test phrase of the conductor (design 5.4, 7.1): 8 bars of 4/4 at 120 BPM for six
 * sections. Six players make an orchestra with a conductor. A group of five or fewer has none
 * (design 4.2).
 */
export function conductorPhrase(): PhrasePart[] {
  const piano = [VELOCITY.p, VELOCITY.p] as const;
  return [
    {
      instrument: 'violin',
      notes: [
        ...line(0, 2 * BEAT, [76, 74, 72, 74], piano),
        ...partFrom(4, [
          [76, 77, 79, 81, 83, 84, 86],
          [88, 84, 79, 84, 86, 83, 79, 83],
          [84, 83, 81, 79],
          76,
        ]),
      ],
    },
    {
      instrument: 'viola',
      notes: partFrom(4, [
        [60, 62, 64, 65, 67, 69, 71],
        [72, 67, 64, 67, 71, 67, 62, 67],
        [69, 67, 65, 64],
        67,
      ]),
    },
    {
      instrument: 'cello',
      notes: [
        ...line(0, 4 * BEAT, [48, 43], piano),
        ...partFrom(4, [
          [48, 50, 52, 53, 55, 57, 59],
          [48, 55, 52, 55, 43, 50, 47, 50],
          [53, 55, 53, 55],
          48,
        ]),
      ],
    },
    {
      instrument: 'contrabass',
      notes: partFrom(6, [
        [36, 36, 40, 40, 43, 43, 47],
        [36, 36, 43, 43, 31, 31, 35, 35],
        [41, 43, 41, 43],
        36,
      ]),
    },
    {
      instrument: 'flute',
      notes: partFrom(4, [
        [79, 81, 83, 84, 86, 88, 89],
        [91, 88, 84, 88, 89, 86, 83, 86],
        [88, 86, 84, 83],
        84,
      ]),
    },
    {
      instrument: 'horn',
      notes: [
        ...forteBars([67, 67, 67, 67, 62, 62, 62, 62]),
        { start: 14, length: 2.5, key: 64, velocity: VELOCITY.mf },
      ],
    },
  ];
}
