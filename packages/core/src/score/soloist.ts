import type { PlayerNote, Seat, SectionId } from './types.ts';

/** Design 3.8. */
export interface SoloSeat extends Seat {
  /** Simultaneous voices needed, or 1 for a single-player seat. */
  readonly voices: number;
  /** True when the size rule gives one player for each simultaneous note. */
  readonly perVoice: boolean;
}

export type SoloNote = Pick<PlayerNote, 'seatIndex' | 'pitch' | 'velocity' | 'startSec' | 'endSec'>;

/** Thresholds of the soloist rule (design 3.8). */
const SOLOIST_RULE = {
  /** In seconds. */
  stepSec: 0.1,
  /** Minimum share of the piece from its first note to its end. */
  coverage: 0.5,
  /** Minimum share of sounding time above the orchestra in pitch or loudness. */
  above: 0.78,
  /** Velocity factor over the loudest other seat. */
  louder: 1.2,
  /** Minimum share of sounding time with at least two other seats sounding. */
  accompanied: 0.6,
  /** Minimum share of sounding time exposed when sharing a section. */
  exposed: 0.75,
  /** Fewest other seats with players. */
  orchestra: 3,
  /**
   * Maximum share of sounding time with simultaneous notes (the K. 191 bassoon has 9 double notes,
   * 0.03).
   */
  chords: 0.05,
  /**
   * Minimum share of sounding time with all other winds silent (K. 191 bassoon 0.86, K. 417 horn
   * 0.96; other demo wind seats are at most 0.27).
   */
  windsRest: 0.6,
  /**
   * Minimum note count relative to the busiest other seat (K. 191 0.84, K. 417 0.81; rejects a
   * horn holding long notes under the strings).
   */
  busy: 0.5,
} as const;

const SOLO_SECTIONS: ReadonlySet<SectionId> = new Set<SectionId>([
  'violin',
  'viola',
  'cello',
  'contrabass',
  'harp',
  'piano',
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
]);

const WIND_SECTIONS: ReadonlySet<SectionId> = new Set<SectionId>([
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
]);

/** GM programs 0 to 5 are pianos; 6 to 8 and 16 to 23 are harpsichord, celesta, and organs (design 3.5). */
const LAST_PIANO_PROGRAM = 5;

function isPianoSeat(seat: Seat): boolean {
  return seat.section === 'piano' && seat.programs.some((p) => p <= LAST_PIANO_PROGRAM);
}

interface SeatGrid {
  /** Highest sounding pitch at each step, or -1. */
  readonly top: Int8Array;
  readonly velocity: Uint8Array;
  readonly count: Uint8Array;
  notes: number;
}

function gridOf(
  seats: readonly Seat[],
  notes: readonly SoloNote[],
  steps: number,
): readonly SeatGrid[] {
  const grids = seats.map((): SeatGrid => ({
    top: new Int8Array(steps).fill(-1),
    velocity: new Uint8Array(steps),
    count: new Uint8Array(steps),
    notes: 0,
  }));
  const step = SOLOIST_RULE.stepSec;
  for (const note of notes) {
    const grid = grids[note.seatIndex];
    if (!grid) {
      continue;
    }
    grid.notes += 1;
    const from = Math.max(0, Math.round(note.startSec / step));
    const to = Math.min(steps, Math.round(note.endSec / step));
    for (let i = from; i < to; i++) {
      grid.top[i] = Math.max(grid.top[i] ?? -1, note.pitch);
      grid.velocity[i] = Math.max(grid.velocity[i] ?? 0, note.velocity);
      grid.count[i] = Math.min(255, (grid.count[i] ?? 0) + 1);
    }
  }
  return grids;
}

/** Design 3.8. */
interface SoloMeasures {
  readonly coverage: number;
  readonly above: number;
  readonly accompanied: number;
  /** `null` when this is the only seat of its section. */
  readonly exposed: number | null;
  /** `null` outside the winds or when no other wind seat exists. */
  readonly windsRest: number | null;
  readonly busy: number;
}

/** A pitch-divided ensemble feeds several seats from one channel, so none is a solo line. */
function sharesChannel(index: number, seats: readonly Seat[]): boolean {
  const own = seats[index]?.sources ?? [];
  return seats.some(
    (seat, i) =>
      i !== index &&
      seat.sources.some((a) => own.some((b) => a.port === b.port && a.channel === b.channel)),
  );
}

function isLine(seat: SoloSeat, grid: SeatGrid): boolean {
  if (seat.voices === 1) {
    return true;
  }
  let sounding = 0;
  let chords = 0;
  for (const count of grid.count) {
    sounding += count > 0 ? 1 : 0;
    chords += count > 1 ? 1 : 0;
  }
  return sounding > 0 && chords < SOLOIST_RULE.chords * sounding;
}

function measure(
  index: number,
  seats: readonly SoloSeat[],
  grids: readonly SeatGrid[],
  span: readonly [number, number],
): SoloMeasures | null {
  const seat = seats[index];
  const own = grids[index];
  if (!seat || !own || seat.playerCount === 0 || !SOLO_SECTIONS.has(seat.section)) {
    return null;
  }
  const rule = SOLOIST_RULE;
  const others = seats.flatMap((s, i) => (i !== index && s.playerCount > 0 ? [i] : []));
  const mates = others.filter((i) => seats[i]?.section === seat.section);
  if (others.length < rule.orchestra) {
    return null;
  }
  const line = isLine(seat, own);
  const alone = seat.playerCount === 1 || (seat.perVoice && line);
  if (mates.length === 0 ? !alone : !line || sharesChannel(index, seats)) {
    return null;
  }
  const winds = others.filter((i) => WIND_SECTIONS.has(seats[i]?.section ?? 'percussion'));
  const busiest = Math.max(
    1,
    ...others.map((i) =>
      SOLO_SECTIONS.has(seats[i]?.section ?? 'percussion') ? (grids[i]?.notes ?? 0) : 0,
    ),
  );
  let sounding = 0;
  let above = 0;
  let accompanied = 0;
  let exposed = 0;
  let windsRest = 0;
  for (let t = span[0]; t < span[1]; t++) {
    const key = own.top[t] ?? -1;
    if (key < 0) {
      continue;
    }
    sounding++;
    const velocity = own.velocity[t] ?? 0;
    let otherKey = -1;
    let otherVelocity = 0;
    let mateVelocity = 0;
    let along = 0;
    for (const i of others) {
      const grid = grids[i];
      const top = grid?.top[t] ?? -1;
      if (top < 0) {
        continue;
      }
      along++;
      otherVelocity = Math.max(otherVelocity, grid?.velocity[t] ?? 0);
      if (SOLO_SECTIONS.has(seats[i]?.section ?? 'percussion')) {
        otherKey = Math.max(otherKey, top);
      }
      if (seats[i]?.section === seat.section) {
        mateVelocity = Math.max(mateVelocity, grid?.velocity[t] ?? 0);
      }
    }
    if (key > otherKey || velocity >= rule.louder * otherVelocity) {
      above++;
    }
    if (along >= 2) {
      accompanied++;
    }
    if (velocity >= rule.louder * mateVelocity) {
      exposed++;
    }
    if (winds.every((i) => (grids[i]?.top[t] ?? -1) < 0)) {
      windsRest++;
    }
  }
  const heard = Math.max(1, sounding);
  return {
    coverage: sounding / Math.max(1, span[1] - span[0]),
    above: above / heard,
    accompanied: accompanied / heard,
    exposed: mates.length === 0 ? null : exposed / heard,
    windsRest: WIND_SECTIONS.has(seat.section) && winds.length > 0 ? windsRest / heard : null,
    busy: own.notes / busiest,
  };
}

function leadsTheWinds(m: SoloMeasures): boolean {
  return (
    m.windsRest !== null && m.windsRest >= SOLOIST_RULE.windsRest && m.busy >= SOLOIST_RULE.busy
  );
}

/**
 * Design 3.8. A wind seat also leads via {@link leadsTheWinds}, because a file with uniform
 * velocity gives a low soloist (bassoon or horn) no loudness lead.
 */
export function passesSoloistRule(m: SoloMeasures): boolean {
  const rule = SOLOIST_RULE;
  return (
    m.coverage >= rule.coverage &&
    (m.above >= rule.above || leadsTheWinds(m)) &&
    m.accompanied >= rule.accompanied &&
    (m.exposed === null || m.exposed >= rule.exposed)
  );
}

/** Design 3.8. */
export function measureSoloists(
  seats: readonly SoloSeat[],
  notes: readonly SoloNote[],
  durationSec: number,
): (SoloMeasures | null)[] {
  const first = notes[0];
  if (!first) {
    return seats.map(() => null);
  }
  const steps = Math.ceil(durationSec / SOLOIST_RULE.stepSec) + 1;
  const grids = gridOf(seats, notes, steps);
  const span = [Math.round(first.startSec / SOLOIST_RULE.stepSec), steps] as const;
  return seats.map((_, i) => measure(i, seats, grids, span));
}

/**
 * Finds the soloist seat at the front left of the conductor, or `null` (design 3.8, 4.2). A
 * piano seat with players wins directly; otherwise exactly one seat must pass
 * {@link passesSoloistRule}.
 */
export function findSoloist(
  seats: readonly SoloSeat[],
  notes: readonly SoloNote[],
  durationSec: number,
): number | null {
  const piano = seats.findIndex((seat) => isPianoSeat(seat) && seat.playerCount > 0);
  if (piano >= 0) {
    return piano;
  }
  const soloists = measureSoloists(seats, notes, durationSec).flatMap((m, i) =>
    m && passesSoloistRule(m) ? [i] : [],
  );
  return soloists.length === 1 ? (soloists[0] ?? null) : null;
}
