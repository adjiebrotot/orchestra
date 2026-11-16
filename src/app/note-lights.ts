import { hashUnit } from '../pose/random.ts';
import type { PlayerNote, Seat, SectionId } from '../score/types.ts';

/**
 * The colors of the note lights (design 2.8): one for each family of the orchestra, in the order
 * of {@link SECTION_TONES}. The first four are the lane colors of the game (2.9). The keyboards and
 * the harp take `--text`, and the sounds with no animal take `--text-dim`.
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

/** The color of a note of a silent seat (design 6.6): the gray of a missed gem of the game. */
export const SILENT_COLOR = '#6d655c';

/**
 * The color of each section, as an index of {@link TONE_COLORS}: the strings, the woodwinds, the
 * brass, the percussion, the keyboards with the harp, the choir, and the sounds with no animal.
 */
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
 * The notes of a piece for the note lights (design 2.8), sorted by their start. Each seat has a
 * lane of its own in the roll, and the keys of the seat give the place of a note in the lane. All players of a
 * section play one note of the file, and the track holds that note one time. Thus the section size
 * does not change the lights.
 */
export interface NoteTrack {
  /** The number of notes. */
  readonly count: number;
  /** The start of each note, in song seconds, in order. */
  readonly starts: Float64Array;
  /** The key release of each note, in song seconds. */
  readonly ends: Float64Array;
  /** The latest key release of each note and of all notes before it, in song seconds. */
  readonly reach: Float64Array;
  /** The MIDI key of each note. */
  readonly pitches: Uint8Array;
  /** The velocity of each note, from 0 to 1. */
  readonly levels: Float32Array;
  /** The seat of each note. */
  readonly seats: Uint16Array;
  /** The color of each note, as an index of {@link TONE_COLORS}. */
  readonly tones: Uint8Array;
  /** The color of each seat, as an index of {@link TONE_COLORS}. */
  readonly seatTones: Uint8Array;
  /** The lowest key of each seat. A seat with no notes has the key 0. */
  readonly seatLows: Uint8Array;
  /** The highest key of each seat. A seat with no notes has the key 0. */
  readonly seatHighs: Uint8Array;
}

/**
 * Makes the note track of a score (design 2.8). The notes of the players of one seat with the
 * same key and the same start become one note.
 *
 * @param notes The notes of the score, `Score.notes`, sorted by `startSec`.
 * @param seats The seats of the score, `Score.seats`.
 * @returns The track.
 */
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

/**
 * Finds the first entry of a rising list that passes a limit, with a binary search.
 *
 * @param values The list, which never falls.
 * @param count The number of entries.
 * @param limit The limit.
 * @param inclusive True if an entry equal to the limit passes it.
 * @returns The index of the entry, or `count` if no entry passes the limit.
 */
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

/**
 * Finds the first note that can still sound at a time: each note before it ends before that time.
 *
 * @param track The track.
 * @param timeSec The time, in song seconds.
 * @returns The index of the note, or `track.count` for none.
 */
export function firstNoteAt(track: NoteTrack, timeSec: number): number {
  return firstPast(track.reach, track.count, timeSec, true);
}

/**
 * Finds the first note that starts after a time.
 *
 * @param track The track.
 * @param timeSec The time, in song seconds.
 * @returns The index of the note, or `track.count` for none.
 */
export function firstNoteAfter(track: NoteTrack, timeSec: number): number {
  return firstPast(track.starts, track.count, timeSec, false);
}

/** The place of the play line in the lanes, as a share of their width from the left. */
const HEAD_SHARE = 0.24;

/** The song time that the width of the lanes shows, in seconds, between the two speed limits. */
const ROLL_SEC = 9;

/** The lowest speed of the roll, in CSS pixels for each second of song time. */
const ROLL_SPEED_MIN = 70;

/** The highest speed of the roll, in CSS pixels for each second of song time. */
const ROLL_SPEED_MAX = 170;

/**
 * The left and the right end of a page of the roll with reduced motion, as shares of the width of
 * the lanes. The roll fades out outside them, so the play line stays clear of the fade.
 */
const PAGE_ENDS = [0.08, 0.84] as const;

/** The place of the song time in the roll (design 2.8). */
export interface RollView {
  /** The x of the play line, in CSS pixels. */
  readonly headX: number;
  /** The width of one second of song time, in CSS pixels. */
  readonly speed: number;
}

/**
 * Gives the place of the song time in the roll (design 2.8). The notes move to the left through a
 * play line that stays in its place. With reduced motion, the roll shows one page of notes that
 * stays in its place, the play line moves across it, and the next page replaces it.
 *
 * @param left The x of the left end of the lanes, after the names of the seats, in CSS pixels.
 * @param width The width of the roll with the names, in CSS pixels.
 * @param songSec The song time, in seconds.
 * @param still True with reduced motion.
 * @returns The play line and the speed. A time `t` is at `headX + (t - songSec) * speed`.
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

/** The life of a spark, in seconds of song time. */
export const SPARK_SEC = 0.8;

/** The angle of the fan of the sparks around the direction of the passed notes, in radians. */
const SPARK_FAN = 4.2;

/** The lowest start speed of a spark, in CSS pixels per second. */
const SPARK_SPEED_MIN = 50;

/** The range of the start speed of a spark above the lowest, in CSS pixels per second. */
const SPARK_SPEED_RANGE = 190;

/** The drag of a spark: the share of its speed that it loses in each second, as a rate. */
const SPARK_DRAG = 3.2;

/** The gravity of a spark, in CSS pixels per second squared. */
const SPARK_GRAVITY = 150;

/**
 * Gives the number of sparks at the start of a note (design 2.8).
 *
 * @param level The velocity of the note, from 0 to 1.
 * @returns The number of sparks.
 */
export function sparkCount(level: number): number {
  return 4 + Math.round(level * 6);
}

/**
 * Calculates one spark of a note at an age (design 2.8). The index of the note and of the spark
 * seed its path, and the song time alone gives its age. Thus the sparks follow a seek, a pause,
 * and the speed with no state.
 *
 * @param note The index of the note in the track.
 * @param spark The index of the spark of the note.
 * @param ageSec The song time since the start of the note, from 0 to {@link SPARK_SEC}.
 * @param out The result: the x and the y from the start point in CSS pixels, the opacity, and
 *   the radius in CSS pixels.
 * @returns `out`.
 */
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

/** The life of an ember, in seconds of song time. */
export const EMBER_SEC = 1.2;

/** The number of embers that a held note gives in each second. */
export const EMBER_RATE = 9;

/** The speed of an ember to the left, as a share of the speed of the roll. */
const EMBER_DRIFT = 0.8;

/** The speed at which an ember rises, in CSS pixels per second. */
const EMBER_RISE = 16;

/** The largest distance of the sway of an ember from its path, in CSS pixels. */
const EMBER_SWAY = 4;

/**
 * Calculates one ember of a held note (design 2.8). A held note gives {@link EMBER_RATE} embers
 * in each second at the play line. Each ember stays behind with the passed part of the note,
 * rises, and fades. The song time alone gives it, as it gives a spark ({@link sparkAt}).
 *
 * @param note The index of the note in the track.
 * @param ember The index of the ember of the note, from 0 at the start of the note.
 * @param startSec The start of the note, in song seconds.
 * @param endSec The key release of the note, in song seconds.
 * @param songSec The song time, in seconds.
 * @param speed The speed of the roll, in CSS pixels per second.
 * @param out The result: the x and the y from the play line in CSS pixels, the opacity, and the
 *   radius in CSS pixels.
 * @returns True if the ember shows at the song time.
 */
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
