import type { InstrumentOf } from './family.ts';

export type Woodwind = InstrumentOf<'woodwind'>;

export type Brass = InstrumentOf<'brass'>;

/**
 * The fundamental of each brass tube, as a MIDI key: F1, B♭2, B♭1, and B♭0. The horn is the F
 * side of a double horn (`docs/reference/wind-technique.md` 2.2).
 */
const BRASS_FUNDAMENTALS = { horn: 29, trumpet: 46, trombone: 34, tuba: 22 } as const;

/**
 * In semitones above the fundamental. The list has no seventh partial (34 semitones). It is about
 * 31 cents flat, so players play its notes from the eighth partial
 * (`docs/reference/wind-technique.md` 1.2).
 */
const PARTIALS = [0, 12, 19, 24, 28, 31, 36, 38, 40, 42, 43, 45, 46, 48] as const;

/**
 * The partials of the F side of the horn, in semitones above its fundamental: the open notes up
 * to the written G4, where the player takes the B♭ side ({@link HORN_B_FLAT}).
 */
const HORN_PARTIALS = [0, 12, 19, 24, 28, 31] as const;

/** The lowest semitone below a partial that three valves or the slide reach: 1-2-3, position 7. */
const MAX_LOWER = 6;

const V1 = 1;
const V2 = 2;
const V3 = 4;
const V4 = 8;

/** The valves for each semitone below an open partial (`docs/reference/wind-technique.md` 7.3). */
const THREE_VALVES = [0, V2, V1, V1 | V2, V2 | V3, V1 | V3, V1 | V2 | V3] as const;

/**
 * The valves of the tuba for each semitone below B♭1 down to B0: valve 4 lowers a fourth, so it
 * takes 1-3 and 2-4 takes 1-2-3 (`docs/reference/wind-technique.md` 7.3).
 */
const TUBA_LOW_VALVES = [
  0,
  V2,
  V1,
  V1 | V2,
  V2 | V3,
  V4,
  V2 | V4,
  V1 | V4,
  V1 | V2 | V4,
  V2 | V3 | V4,
  V1 | V3 | V4,
  V1 | V2 | V3 | V4,
] as const;

/**
 * The highest key of the tuba below which valve 4 takes the place of 1-3 and 2-4 the place of
 * 1-2-3: B♭2. Lower, the valve combinations of three valves play flat.
 */
const TUBA_FOURTH_BELOW = 46;

/**
 * The semitones of the written pitch of the horn above its sound: a fifth
 * (`docs/reference/wind-technique.md` 2.2).
 */
const HORN_WRITTEN = 7;

/**
 * The highest written key of the F side of the double horn: G4
 * (`docs/reference/wind-technique.md` 7.3).
 */
const HORN_F_TOP = 67;

/**
 * The valves of the B♭ side of the double horn for the written G♯4 to C6, from the chart of
 * Weidner (`docs/reference/wind-technique.md` 7.3).
 */
const HORN_B_FLAT = [
  V2 | V3,
  V1 | V2,
  V1,
  V2,
  0,
  V2 | V3,
  V1 | V2,
  V1,
  V2,
  0,
  V2,
  0,
  V2,
  0,
  V1,
  V2,
  0,
] as const;

const HORN_B_FLAT_FIRST = 68;

/**
 * The basic fingering of each woodwind as the count of the main fingers (1 to 3) of each hand
 * that close a hole or a plate, a half hole as 0.5, from the charts of the Woodwind Fingering
 * Guide (`docs/reference/wind-technique.md` 7.2). Each chart starts at its first key and goes up
 * in semitones. The clarinet chart is in written pitch, a tone above the sound.
 */
const WOODWIND_CHARTS: Readonly<
  Record<Woodwind, { readonly first: number; readonly hands: string; readonly written: number }>
> = {
  // C4 to C7.
  flute: {
    first: 60,
    written: 0,
    hands:
      '33 33 33 33 32 31 31 30 30 20 11 10 ' +
      '10 00 23 23 32 31 31 30 30 20 11 10 ' +
      '10 00 20 33 22 21 21 30 20 11 01 20 31',
  },
  // B♭3 to F6.
  oboe: {
    first: 58,
    written: 0,
    hands:
      '33 33 33 33 33 33 32 32 31 30 30 20 21 10 ' +
      '11 33 33 33 32 32 31 30 30 20 21 10 ' +
      '11 21 30 32 32 22',
  },
  // The written E3 to C6: the chalumeau, the throat, and the clarion a twelfth above.
  clarinet: {
    first: 52,
    written: 2,
    hands:
      '33 33 33 33 33 32 31 31 30 30 20 20 10 00 10 00 10 10 10 ' +
      '33 33 33 33 33 32 31 31 30 30 20 20 10 00',
  },
  // B♭1 to E5, with "h" for a half hole and "q" and "t" for a quarter and three quarters.
  bassoon: {
    first: 34,
    written: 0,
    hands:
      '33 33 33 33 33 33 33 33 33 33 33 32 32 31 30 30 20 20 10 00 ' +
      'q3 h3 t3 32 32 31 30 30 20 23 23 22 22 h1 t1 31 32 22 12 22 g1 11 h3',
  },
};

const COUNTS = new Map<string, number>([
  ['0', 0],
  ['1', 1],
  ['2', 2],
  ['3', 3],
  ['q', 2.25],
  ['h', 2.5],
  ['t', 2.75],
  ['g', 1.5],
]);

interface ValveCombination {
  /** The valves that go down, as bits: 1, 2, 4, and 8 for the valves 1 to 4. */
  readonly valves: number;
  /** True when the horn player holds the B♭ valve down with the thumb. */
  readonly thumb: boolean;
}

interface WindFingering {
  /** The share of the main fingers of the left paw that close, from 0 to 1, or -1 to only hold. */
  readonly left: number;
  /** The share of the main fingers of the right paw that close, from 0 to 1, or -1 to only hold. */
  readonly right: number;
  /** The valves that go down, as bits: 1, 2, 4, and 8 for the valves 1 to 4. */
  readonly valves: number;
  /** True when the horn player holds the B♭ valve down with the thumb. */
  readonly thumb: boolean;
  /** The trombone slide position, from 1 to 7, or 0 for an instrument with no slide. */
  readonly position: number;
}

/**
 * Gives the semitones below each partial at or above a MIDI key, from 0 to 6, the smallest first,
 * for sorted `partials` in semitones above `fundamental`.
 */
function lowerings(key: number, fundamental: number, partials: readonly number[]): number[] {
  const out = partials
    .map((partial) => fundamental + partial - key)
    .filter((lower) => lower >= 0 && lower <= MAX_LOWER);
  if (out.length === 0) {
    out.push(key > fundamental + (partials.at(-1) ?? 0) ? 0 : MAX_LOWER);
  }
  return out;
}

function semitonesBelow(key: number, fundamental: number, partials: readonly number[]): number {
  return lowerings(key, fundamental, partials)[0] ?? MAX_LOWER;
}

function valveCount(valves: number): number {
  let count = 0;
  for (let v = valves; v > 0; v >>= 1) {
    count += v & 1;
  }
  return count;
}

function inOctaves(at: number, length: number): number {
  let index = at;
  while (index < 0) {
    index += 12;
  }
  while (index >= length) {
    index -= 12;
  }
  return index;
}

/** `key` is the MIDI key of the sound (`docs/reference/wind-technique.md` 7.3). */
function valvesOf(instrument: Exclude<Brass, 'trombone'>, key: number): ValveCombination {
  switch (instrument) {
    case 'trumpet':
      return {
        valves: THREE_VALVES[semitonesBelow(key, BRASS_FUNDAMENTALS.trumpet, PARTIALS)] ?? 0,
        thumb: false,
      };
    case 'tuba': {
      const second = BRASS_FUNDAMENTALS.tuba + 12;
      if (key < second) {
        const lower = Math.min(second - key, TUBA_LOW_VALVES.length - 1);
        return { valves: TUBA_LOW_VALVES[lower] ?? 0, thumb: false };
      }
      const lower = semitonesBelow(key, BRASS_FUNDAMENTALS.tuba, PARTIALS);
      const valves = key < TUBA_FOURTH_BELOW ? TUBA_LOW_VALVES[lower] : THREE_VALVES[lower];
      return { valves: valves ?? 0, thumb: false };
    }
    case 'horn': {
      const written = key + HORN_WRITTEN;
      if (written <= HORN_F_TOP) {
        const lower = semitonesBelow(key, BRASS_FUNDAMENTALS.horn, HORN_PARTIALS);
        return { valves: THREE_VALVES[lower] ?? 0, thumb: false };
      }
      const at = inOctaves(written - HORN_B_FLAT_FIRST, HORN_B_FLAT.length);
      return { valves: HORN_B_FLAT[at] ?? 0, thumb: true };
    }
    default: {
      const unhandled: never = instrument;
      throw new Error(`The brass instrument "${String(unhandled)}" is not known.`);
    }
  }
}

/**
 * Gives the closed share of the left and the right main fingers, from 0 to 1. `key` is the MIDI
 * key of the sound.
 */
function holesOf(instrument: Woodwind, key: number): readonly [left: number, right: number] {
  const chart = WOODWIND_CHARTS[instrument];
  const cells = chart.hands.split(' ');
  const cell = cells[inOctaves(key + chart.written - chart.first, cells.length)] ?? '00';
  return [(COUNTS.get(cell[0] ?? '0') ?? 0) / 3, (COUNTS.get(cell[1] ?? '0') ?? 0) / 3];
}

/**
 * Gives the trombone positions of a MIDI key, from 1 (closed) to 7, from the lowest position
 * (`docs/reference/wind-technique.md` 7.3, 1.3). A key below the reach of the slide gives the
 * seventh position alone.
 */
export function slidePositions(key: number): number[] {
  return lowerings(key, BRASS_FUNDAMENTALS.trombone, PARTIALS).map((lower) => lower + 1);
}

/**
 * Trombonists use alternate positions to move the slide less in fast passages
 * (`docs/reference/wind-technique.md` 1.3). `saving` is in slide positions.
 */
const SLIDE_ALTERNATE = { fastSec: 0.3, saving: 2 } as const;

/**
 * Gives the trombone position of each note, from 1 to 7, for `notes` sorted by start: the lowest
 * position, or an alternate of a fast note ({@link SLIDE_ALTERNATE}).
 */
export function planSlide(
  notes: readonly { readonly pitch: number; readonly start: number }[],
): number[] {
  const out: number[] = [];
  let previous: { readonly start: number; readonly position: number } | null = null;
  for (const note of notes) {
    const options = slidePositions(note.pitch);
    let position = options[0] ?? 1;
    if (previous && note.start - previous.start < SLIDE_ALTERNATE.fastSec) {
      const from = previous.position;
      const nearest = options.reduce((a, b) => (Math.abs(b - from) < Math.abs(a - from) ? b : a));
      if (Math.abs(position - from) - Math.abs(nearest - from) >= SLIDE_ALTERNATE.saving) {
        position = nearest;
      }
    }
    out.push(position);
    previous = { start: note.start, position };
  }
  return out;
}

/**
 * Gives the fingering of one note of a wind player (`docs/reference/wind-technique.md` 7). `key`
 * is the MIDI key of the sound, and `position` is the trombone position ({@link planSlide}). The
 * other instruments ignore it.
 */
export function windFingering(
  instrument: Woodwind | Brass,
  key: number,
  position = 0,
): WindFingering {
  switch (instrument) {
    case 'flute':
    case 'oboe':
    case 'clarinet':
    case 'bassoon': {
      const [left, right] = holesOf(instrument, key);
      return { left, right, valves: 0, thumb: false, position: 0 };
    }
    case 'trombone':
      return { left: -1, right: -1, valves: 0, thumb: false, position };
    case 'horn': {
      const { valves, thumb } = valvesOf(instrument, key);
      return { left: valveCount(valves) / 3, right: -1, valves, thumb, position: 0 };
    }
    case 'trumpet':
    case 'tuba': {
      const { valves, thumb } = valvesOf(instrument, key);
      const all = instrument === 'tuba' ? 4 : 3;
      return { left: -1, right: valveCount(valves) / all, valves, thumb, position: 0 };
    }
    default: {
      const unhandled: never = instrument;
      throw new Error(`The wind instrument "${String(unhandled)}" is not known.`);
    }
  }
}
