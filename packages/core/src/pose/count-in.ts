import { lastAtOrBefore } from './blend.ts';
import { smoothstep } from '../math.ts';

/** The times of the count-in, in song seconds (design 5.2, 5.4). */
export const COUNT_IN = {
  /**
   * The ready pause before the preparatory beat of a play from the song start. The players lift
   * their instruments in it (design 5.2).
   */
  readySec: 1.2,
  readyRiseSec: 0.2,
  readyFallSec: 0.6,
  /** A quarter note at 120 BPM, the MIDI default (design 5.4). */
  defaultBeatSec: 0.5,
  /**
   * The longest preparatory beat. A conductor gives a slow beat in two, so the baton comes down
   * faster than the beat of the music. With the full beat of K. 315 (46 BPM, 1.3 s), the first
   * sound comes 3.1 s after the tap on a phone.
   */
  maxBeatSec: 0.9,
} as const;

/** The count-in of one play (design 5.2, 5.4). */
export interface CountIn {
  /** The song time of the first sound: 0, or the pause point. */
  readonly startSec: number;
  readonly readySec: number;
  readonly beatSec: number;
  /**
   * The song time at which the preparatory beat comes down: the start point, or from the song
   * start the last conducted beat at or before 0. A short pickup sounds after it (design 5.4).
   */
  readonly ictusSec: number;
  readonly lengthSec: number;
}

/** Gives the length of the conducted beat at `time`, in song seconds. `beats` is sorted. */
export function beatLengthAt(beats: Float64Array, time: number): number {
  const count = beats.length;
  if (count < 2) {
    return COUNT_IN.defaultBeatSec;
  }
  const k = Math.min(Math.max(lastAtOrBefore(beats, time), 0), count - 2);
  return (beats[k + 1] ?? 0) - (beats[k] ?? 0);
}

/**
 * Calculates the count-in of a play from `startSec` (design 5.2, 5.4). `beats` is sorted
 * (`PosePlan.beats`). A score with a short pickup has a conducted beat before 0 (`buildBeats()`),
 * so the preparatory beat comes down there and the count-in still ends at the first sound. A
 * caller in the frame path keeps `out` in a module scratch ({@link createCountIn}), so that a
 * frame makes no new object.
 */
export function countInAt(
  beats: Float64Array,
  startSec: number,
  out: WritableCountIn = createCountIn(),
): CountIn {
  const readySec = startSec <= 0 ? COUNT_IN.readySec : 0;
  const beatSec = Math.min(COUNT_IN.maxBeatSec, beatLengthAt(beats, startSec));
  const first = beats[0] ?? startSec;
  out.startSec = startSec;
  out.readySec = readySec;
  out.beatSec = beatSec;
  out.ictusSec = startSec <= 0 && first < startSec ? first : startSec;
  out.lengthSec = readySec + beatSec;
  return out;
}

type WritableCountIn = { -readonly [K in keyof CountIn]: CountIn[K] };

export function createCountIn(): WritableCountIn {
  return { startSec: 0, readySec: 0, beatSec: 0, ictusSec: 0, lengthSec: 0 };
}

/**
 * The count-in of a start point that a seek during play sets (`Transport.seekStart`, design 5.4,
 * 6.5). Its start point is before each song time, so no song time is in it.
 */
export const NO_COUNT_IN: CountIn = {
  startSec: Number.NEGATIVE_INFINITY,
  readySec: 0,
  beatSec: 0,
  ictusSec: Number.NEGATIVE_INFINITY,
  lengthSec: 0,
};

export function inCountIn(count: CountIn, time: number): boolean {
  return time < count.startSec && time >= count.startSec - count.lengthSec;
}

/**
 * Gives the song time that the note layers of the players read (design 5.2). In the count-in of a
 * play after a pause, the players hold their pose at the pause point, because the notes before it
 * do not sound again.
 */
export function noteLayerTime(count: CountIn, time: number): number {
  return count.readySec === 0 && inCountIn(count, time) ? count.startSec : time;
}

/** Gives the weight of the ready gesture of the conductor, from 0 to 1 (design 5.4). */
export function readyAt(count: CountIn, time: number): number {
  const c = COUNT_IN;
  if (count.readySec === 0) {
    return 0;
  }
  const from = count.startSec - count.lengthSec;
  if (time < from) {
    return 0;
  }
  if (time < count.startSec) {
    return smoothstep((time - from) / c.readyRiseSec);
  }
  return 1 - smoothstep((time - count.startSec) / c.readyFallSec);
}

/**
 * The count-in of a chamber group, which has no conductor (design 5.4). The leader breathes in on
 * the preparatory beat and nods on the downbeat, as the first violin of a string quartet or a
 * pianist does.
 */
export const LEADER_NOD = {
  /** The lean back of the upper body at the top of the breath. */
  breath: (4 * Math.PI) / 180,
  /** The lean forward of the upper body at the downbeat. */
  nod: (6 * Math.PI) / 180,
  /** The part of the preparatory beat in which the leader breathes in. */
  breathShare: 0.5,
  /** In song seconds. */
  settleSec: 0.4,
} as const;

/**
 * Gives the lean of the upper body of the leader of a chamber group in a count-in, in radians
 * (design 5.4): positive leans forward, negative leans back. The forward lean follows a quarter
 * cosine, so that the nod comes down with its full speed on the downbeat, as a conductor brings
 * the baton down.
 */
export function leaderNodAt(count: CountIn, time: number): number {
  const n = LEADER_NOD;
  const ictus = count.ictusSec;
  const from = ictus - count.beatSec;
  if (time < from || time >= ictus + n.settleSec) {
    return 0;
  }
  if (time >= ictus) {
    return n.nod * (1 - smoothstep((time - ictus) / n.settleSec));
  }
  const u = (time - from) / count.beatSec;
  if (u < n.breathShare) {
    return -n.breath * smoothstep(u / n.breathShare);
  }
  const v = (u - n.breathShare) / (1 - n.breathShare);
  return -n.breath + (n.breath + n.nod) * (1 - Math.cos((v * Math.PI) / 2));
}
