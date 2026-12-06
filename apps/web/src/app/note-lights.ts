import { hashUnit } from '@pawchestra/core/pose/random.ts';
import type { PlayerNote, Seat, SectionId } from '@pawchestra/core/score/types.ts';

/**
 * One color for each family of the orchestra, in the order of {@link SECTION_TONES} (design 2.8).
 */
export const TONE_COLORS = [
  '#ffc861',
  '#62d6b4',
  '#ff8a73',
  '#93a9ff',
  '#efe8dc',
  '#f2a6c0',
  '#b5aa99',
] as const;

export const SILENT_COLOR = '#6d655c';

const SECTION_TONES = {
  violin: 0,
  viola: 0,
  cello: 0,
  contrabass: 0,
  flute: 1,
  oboe: 1,
  clarinet: 1,
  bassoon: 1,
  horn: 2,
  trumpet: 2,
  trombone: 2,
  tuba: 2,
  timpani: 3,
  percussion: 3,
  harp: 4,
  piano: 4,
  choir: 5,
  'sound-only': 6,
} as const satisfies Readonly<Record<SectionId, number>>;

/**
 * Deduplicated notes of a piece for the note lights, sorted by start (design 2.8). All players
 * of a section share one entry so the section size does not change the lights.
 */
export interface NoteTrack {
  readonly count: number;
  /** In song seconds. */
  readonly starts: Float64Array;
  /** In song seconds. */
  readonly ends: Float64Array;
  /** Prefix maximum of `ends`, in song seconds. */
  readonly reach: Float64Array;
  readonly pitches: Uint8Array;
  /** From 0 to 1. */
  readonly levels: Float32Array;
  readonly seats: Uint16Array;
  readonly tones: Uint8Array;
  readonly seatTones: Uint8Array;
  readonly seatLows: Uint8Array;
  readonly seatHighs: Uint8Array;
}

/** `notes` must be sorted by `startSec` (design 2.8). */
export function noteTrack(notes: readonly PlayerNote[], seats: readonly Seat[]): NoteTrack {
  const kept: PlayerNote[] = [];
  const seen = new Set<number>();
  let groupSec = Number.NaN;
  for (const note of notes) {
    if (note.startSec !== groupSec) {
      groupSec = note.startSec;
      seen.clear();
    }
    const key = note.seatIndex * 128 + note.pitch;
    if (!seen.has(key)) {
      seen.add(key);
      kept.push(note);
    }
  }

  const count = kept.length;
  const track = {
    count,
    starts: new Float64Array(count),
    ends: new Float64Array(count),
    reach: new Float64Array(count),
    pitches: new Uint8Array(count),
    levels: new Float32Array(count),
    seats: new Uint16Array(count),
    tones: new Uint8Array(count),
    seatTones: Uint8Array.from(seats, (seat) => SECTION_TONES[seat.section]),
    seatLows: new Uint8Array(seats.length).fill(127),
    seatHighs: new Uint8Array(seats.length),
  };
  let reach = 0;
  for (const [i, note] of kept.entries()) {
    reach = Math.max(reach, note.endSec);
    track.starts[i] = note.startSec;
    track.ends[i] = Math.max(note.startSec, note.endSec);
    track.reach[i] = reach;
    track.pitches[i] = note.pitch;
    track.levels[i] = note.velocity / 127;
    track.seats[i] = note.seatIndex;
    track.tones[i] = track.seatTones[note.seatIndex] ?? 0;
    const seat = note.seatIndex;
    track.seatLows[seat] = Math.min(track.seatLows[seat] ?? 0, note.pitch);
    track.seatHighs[seat] = Math.max(track.seatHighs[seat] ?? 0, note.pitch);
  }
  for (const [seat, high] of track.seatHighs.entries()) {
    track.seatLows[seat] = Math.min(track.seatLows[seat] ?? 0, high);
  }
  return track;
}

function firstPast(values: Float64Array, count: number, limit: number, inclusive: boolean): number {
  let low = 0;
  let high = count;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const value = values[mid] ?? 0;
    if (value > limit || (inclusive && value === limit)) {
      high = mid;
    } else {
      low = mid + 1;
    }
  }
  return low;
}

export function firstNoteAt(track: NoteTrack, timeSec: number): number {
  return firstPast(track.reach, track.count, timeSec, true);
}

export function firstNoteAfter(track: NoteTrack, timeSec: number): number {
  return firstPast(track.starts, track.count, timeSec, false);
}

const HEAD_SHARE = 0.24;

/** In song seconds. */
const ROLL_SEC = 9;

/** In CSS pixels per song second. */
const ROLL_SPEED_MIN = 70;

/** In CSS pixels per song second. */
const ROLL_SPEED_MAX = 170;

/** Left and right shares of a reduced-motion page, inside the edge fades. */
const PAGE_ENDS = [0.08, 0.84] as const;

export interface RollView {
  /** In CSS pixels. */
  readonly headX: number;
  /** In CSS pixels per song second. */
  readonly speed: number;
}

/**
 * Gives the play line and speed in CSS pixels (design 2.8). Time `t` is at
 * `headX + (t - songSec) * speed`.
 */
export function rollView(left: number, width: number, songSec: number, still: boolean): RollView {
  const lanes = width - left;
  const speed = Math.min(ROLL_SPEED_MAX, Math.max(ROLL_SPEED_MIN, lanes / ROLL_SEC));
  if (!still) {
    return { headX: left + lanes * HEAD_SHARE, speed };
  }
  const [pageLeft, pageRight] = PAGE_ENDS;
  const pageSec = ((pageRight - pageLeft) * lanes) / speed;
  const inPageSec = songSec - Math.floor(songSec / pageSec) * pageSec;
  return { headX: left + pageLeft * lanes + inPageSec * speed, speed };
}

/** In song seconds. */
export const SPARK_SEC = 0.8;

/** In radians. */
const SPARK_FAN = 4.2;

/** In CSS pixels per second. */
const SPARK_SPEED_MIN = 50;

/** In CSS pixels per second. */
const SPARK_SPEED_RANGE = 190;

const SPARK_DRAG = 3.2;

/** In CSS pixels per second squared. */
const SPARK_GRAVITY = 150;

export function sparkCount(level: number): number {
  return 4 + Math.round(level * 6);
}

/** Writes `[dxPx, dyPx, opacity, radiusPx]` into `out` (design 2.8). */
export function sparkAt(
  note: number,
  spark: number,
  ageSec: number,
  out: Float32Array,
): Float32Array {
  const seed = note * 16 + spark;
  const angle = Math.PI + (hashUnit(seed, 1) - 0.5) * SPARK_FAN;
  const speed = SPARK_SPEED_MIN + hashUnit(seed, 2) * SPARK_SPEED_RANGE;
  const travel = ((1 - Math.exp(-SPARK_DRAG * ageSec)) / SPARK_DRAG) * speed;
  const life = ageSec / SPARK_SEC;
  const twinkle = 0.7 + 0.3 * Math.sin(ageSec * 38 + hashUnit(seed, 3) * 2 * Math.PI);
  out[0] = Math.cos(angle) * travel;
  out[1] = Math.sin(angle) * travel + 0.5 * SPARK_GRAVITY * ageSec * ageSec;
  out[2] = (1 - life) ** 1.5 * twinkle;
  out[3] = (1.2 + 1.8 * hashUnit(seed, 4)) * (1 - 0.5 * life);
  return out;
}

/** In song seconds. */
export const EMBER_SEC = 1.2;

/** In embers per second. */
export const EMBER_RATE = 9;

const EMBER_DRIFT = 0.8;

/** In CSS pixels per second. */
const EMBER_RISE = 16;

/** In CSS pixels. */
const EMBER_SWAY = 4;

/** Writes `[dxPx, dyPx, opacity, radiusPx]` into `out` when the ember shows (design 2.8). */
export function emberAt(
  note: number,
  ember: number,
  startSec: number,
  endSec: number,
  songSec: number,
  speed: number,
  out: Float32Array,
): boolean {
  const seed = note * 64 + ember;
  const birthSec = startSec + (ember + hashUnit(seed, 5)) / EMBER_RATE;
  const ageSec = songSec - birthSec;
  if (birthSec > endSec || ageSec < 0 || ageSec >= EMBER_SEC) {
    return false;
  }

  const life = ageSec / EMBER_SEC;
  const phase = hashUnit(seed, 6) * 2 * Math.PI;
  out[0] = -ageSec * speed * EMBER_DRIFT;
  out[1] = -EMBER_RISE * ageSec + Math.sin(ageSec * 4 + phase) * EMBER_SWAY * life;
  out[2] = (1 - life) * (0.65 + 0.35 * Math.sin(ageSec * 30 + phase));
  out[3] = 0.8 + hashUnit(seed, 7);
  return true;
}
