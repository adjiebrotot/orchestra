import type { PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { smoothstep } from '../math.ts';

/** The rules of the left hand of the conductor between its cues (design 5.4). */
export const LEFT_HAND_RULES = {
  /**
   * The level of a beat is a part of this percentile of the levels of the song, so that each song
   * has its own loud passages.
   */
  topPercentile: 0.95,
  /** The level at a beat is the mean of the beats within this time before and after it. */
  levelSec: 1,
  /** The trend at a beat compares the mean level of this time after it with this time before it. */
  trendSec: 2,
  /** The left hand starts to mirror the beat at this level, and mirrors it fully at `mirrorTo`. */
  mirrorFrom: 0.7,
  mirrorTo: 0.9,
  /** A mirror of the beat lasts at most this time, in seconds, also when the passage stays loud. */
  mirrorMaxSec: 4,
  /** A new mirror starts at least this time after the end of the last mirror, in seconds. */
  mirrorRestSec: 6,
  /** A beat with a mirror weight above this value is a beat of a mirror. */
  mirrorOn: 0.05,
  /** A crescendo or a diminuendo starts to show at this trend, and shows fully at `trendTo`. */
  trendFrom: 0.06,
  trendTo: 0.2,
  /** A held chord: no note starts in at least this time, and the chord sounds this long. */
  holdGapSec: 1.2,
  /** A weight of the mirror, the swell, or the fade changes by at most this much in 1 s. */
  maxRate: 1.5,
  /** The palm of a held chord rises in this time after the start of the chord. */
  holdRiseSec: 0.4,
  /** At a cut-off, the hand closes in this time before the sound ends. */
  closeSec: 0.25,
  /** After the cut-off, or when the next notes start, the hand goes back in this time. */
  holdFallSec: 0.5,
} as const;

/** A held chord: a time with sound and with no new note, for the held palm (design 5.4). */
interface Hold {
  /** In song seconds. */
  readonly startSec: number;
  /** The end of the sound, or the start of the next notes. */
  readonly endSec: number;
  /** Whether the sound stops at `endSec` before the next notes, so that the hand cuts it off. */
  readonly cutOff: boolean;
}

/**
 * The data of the left hand (design 5.4). Weights are from 0 to 1, and the time arrays are
 * sorted.
 */
export interface LeftHandTrack {
  readonly beats: Float64Array;
  readonly mirror: Float32Array;
  readonly swell: Float32Array;
  readonly fade: Float32Array;
  readonly holds: readonly Hold[];
  readonly holdStarts: Float64Array;
}

/** The weights of the left hand at one time, each from 0 to 1 (design 5.4). */
export interface LeftHandState {
  mirror: number;
  swell: number;
  fade: number;
  hold: number;
  close: number;
}

export function createLeftHandState(): LeftHandState {
  return { mirror: 0, swell: 0, fade: 0, hold: 0, close: 0 };
}

/**
 * Gives the level of each beat, from 0 to 1: the root of the sum of the squares of the loudness of
 * the notes that sound in it, as a part of the loud beats of the song.
 */
export function beatLevels(
  beats: Float64Array,
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
): Float32Array {
  const energy = new Float64Array(beats.length);
  for (const [i, note] of notes.entries()) {
    const square = (loudness[i] ?? 0) ** 2;
    for (let k = Math.max(0, lastAtOrBefore(beats, note.startSec)); k < beats.length; k++) {
      if ((beats[k] ?? Infinity) >= note.endSec) {
        break;
      }
      energy[k] = (energy[k] ?? 0) + square;
    }
  }
  const levels = Array.from(energy, Math.sqrt);
  const sounding = levels.filter((l) => l > 0).toSorted((a, b) => a - b);
  const top =
    sounding[Math.floor((sounding.length - 1) * LEFT_HAND_RULES.topPercentile)] ?? Infinity;
  return Float32Array.from(levels, (l) => Math.min(1, l / top));
}

/** Gives the mean of `values` for the beats in `[from, to]`, or `null` if no beat is in it. */
export function meanIn(
  beats: Float64Array,
  values: Float32Array,
  from: number,
  to: number,
): number | null {
  let sum = 0;
  let count = 0;
  for (let k = Math.max(0, lastAtOrBefore(beats, from - 1e-9) + 1); k < beats.length; k++) {
    if ((beats[k] ?? Infinity) > to) {
      break;
    }
    sum += values[k] ?? 0;
    count++;
  }
  return count > 0 ? sum / count : null;
}

/**
 * Finds the held chords of a score, sorted by start (design 5.4): a gap of at least `holdGapSec`
 * with no new note while earlier notes still sound. A hold that starts at the end of the last
 * hold, with no cut-off between them, makes the last hold longer.
 */
export function findHolds(notes: readonly PlayerNote[]): Hold[] {
  const gap = LEFT_HAND_RULES.holdGapSec;
  const holds: Hold[] = [];
  let soundEnd = -Infinity;
  let i = 0;
  while (i < notes.length) {
    const start = notes[i]?.startSec ?? 0;
    while (i < notes.length && (notes[i]?.startSec ?? 0) === start) {
      soundEnd = Math.max(soundEnd, notes[i]?.endSec ?? 0);
      i++;
    }
    const next = notes[i]?.startSec ?? Infinity;
    const end = Math.min(soundEnd, next);
    if (next - start < gap || end - start < gap) {
      continue;
    }
    const last = holds.at(-1);
    const from = last && !last.cutOff && last.endSec === start ? last.startSec : start;
    if (from !== start) {
      holds.pop();
    }
    holds.push({ startSec: from, endSec: end, cutOff: soundEnd < next });
  }
  return holds;
}

/**
 * Limits the change of `weights` in place to at most `rate` in 1 s (`LEFT_HAND_RULES.maxRate` by
 * default). A forward pass limits each rise and a backward pass limits each fall, only lowering
 * weights so a short peak gives a smaller gesture.
 */
export function limitRate(
  beats: Float64Array,
  weights: Float32Array,
  rate: number = LEFT_HAND_RULES.maxRate,
): Float32Array {
  for (let k = 1; k < weights.length; k++) {
    const step = rate * ((beats[k] ?? 0) - (beats[k - 1] ?? 0));
    weights[k] = Math.min(weights[k] ?? 0, (weights[k - 1] ?? 0) + step);
  }
  for (let k = weights.length - 2; k >= 0; k--) {
    const step = rate * ((beats[k + 1] ?? 0) - (beats[k] ?? 0));
    weights[k] = Math.min(weights[k] ?? 0, (weights[k + 1] ?? 0) + step);
  }
  return weights;
}

/**
 * Keeps the mirror of the beat to short bursts in place (design 5.4, `conductor-technique.md`,
 * section 2). Run {@link limitRate} after it, so that each burst rises and falls over time.
 */
export function mirrorBursts(beats: Float64Array, weights: Float32Array): Float32Array {
  const r = LEFT_HAND_RULES;
  let start: number | null = null;
  let restUntil = -Infinity;
  for (const [k, time] of beats.entries()) {
    const on = (weights[k] ?? 0) > r.mirrorOn;
    if (start !== null && (!on || time - start >= r.mirrorMaxSec)) {
      start = null;
      restUntil = time + r.mirrorRestSec;
    }
    if (start === null && on && time >= restUntil) {
      start = time;
    }
    if (start === null) {
      weights[k] = 0;
    }
  }
  return weights;
}

/**
 * Gives the weight of a place that two gestures ask for, from 0 to 1 (design 5.4): smooth, so the
 * place changes its speed with no step when one weight takes over from the other. With the larger
 * of the two weights, the speed of the left wrist stepped by 0.14 m/s in one frame at 165.4 s of
 * Vivaldi "Summer" III.
 */
export function eitherWeight(a: number, b: number): number {
  return a + b - a * b;
}

export function rampOf(value: number, from: number, to: number): number {
  return smoothstep((value - from) / (to - from));
}

/** Calculates the data of the left hand of a score (design 5.4). */
export function buildLeftHandTrack(
  beats: Float64Array,
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
): LeftHandTrack {
  const r = LEFT_HAND_RULES;
  const levels = beatLevels(beats, notes, loudness);
  const mirror = new Float32Array(beats.length);
  const swell = new Float32Array(beats.length);
  const fade = new Float32Array(beats.length);
  for (const [k, time] of beats.entries()) {
    const level = meanIn(beats, levels, time - r.levelSec, time + r.levelSec) ?? 0;
    const before = meanIn(beats, levels, time - r.trendSec, time);
    const after = meanIn(beats, levels, time + 1e-9, time + r.trendSec);
    const trend = before === null || after === null ? 0 : after - before;
    mirror[k] = rampOf(level, r.mirrorFrom, r.mirrorTo);
    swell[k] = rampOf(trend, r.trendFrom, r.trendTo);
    fade[k] = rampOf(-trend, r.trendFrom, r.trendTo);
  }
  const holds = findHolds(notes);
  return {
    beats,
    mirror: limitRate(beats, mirrorBursts(beats, mirror)),
    swell: limitRate(beats, swell),
    fade: limitRate(beats, fade),
    holds,
    holdStarts: Float64Array.from(holds, (h) => h.startSec),
  };
}

/**
 * Mixes the values of the two beats around `time` with a smoothstep, or returns the first or last
 * beat value outside the beats.
 */
export function valueAt(beats: Float64Array, values: Float32Array, time: number): number {
  const k = lastAtOrBefore(beats, time);
  if (k < 0) {
    return values[0] ?? 0;
  }
  const start = beats[k] ?? 0;
  const end = beats[k + 1];
  if (end === undefined) {
    return values[k] ?? 0;
  }
  const a = values[k] ?? 0;
  const b = values[k + 1] ?? 0;
  return a + (b - a) * smoothstep((time - start) / (end - start));
}

/** Writes the weights of the left hand at a song time (design 5.4). */
export function leftHandAt(track: LeftHandTrack, time: number, out: LeftHandState): void {
  out.mirror = valueAt(track.beats, track.mirror, time);
  out.swell = valueAt(track.beats, track.swell, time);
  out.fade = valueAt(track.beats, track.fade, time);
  out.hold = 0;
  out.close = 0;
  // A hold can start while the hold before it still goes back, so both count.
  const k = lastAtOrBefore(track.holdStarts, time);
  addHold(track.holds[k - 1], time, out);
  addHold(track.holds[k], time, out);
}

function addHold(hold: Hold | undefined, time: number, out: LeftHandState): void {
  if (!hold) {
    return;
  }
  const r = LEFT_HAND_RULES;
  const rise = smoothstep((time - hold.startSec) / r.holdRiseSec);
  const fall = 1 - smoothstep((time - hold.endSec) / r.holdFallSec);
  out.hold = Math.max(out.hold, Math.min(rise, fall));
  if (hold.cutOff) {
    out.close = Math.max(out.close, smoothstep(1 - (hold.endSec - time) / r.closeSec) * fall);
  }
}
