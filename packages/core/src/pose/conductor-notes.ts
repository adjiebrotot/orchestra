import type { Beat, PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { rampOf } from './conductor-left.ts';
import { EXPRESSION_MOTION } from './conductor-expression.ts';
import type { ExpressionTrack } from './conductor-expression.ts';
import { COUNT_IN, inCountIn } from './count-in.ts';
import type { CountIn } from './count-in.ts';
import { gestureSize } from './loudness.ts';
import { clamp01, smoothstep } from '../math.ts';

/** A point in the beat plane of the conductor: to the right and up, in units of the pattern. */
export type PatternPoint = readonly [x: number, y: number];

/**
 * The point of each beat of a bar in each pattern of design 5.4, as the conductor sees it. Beat 1
 * comes down at (0, 0), inward is to the left, and outward is to the right.
 */
export const BEAT_PATTERNS = {
  1: [[0, 0]],
  2: [
    [0, 0],
    [0.35, 0.15],
  ],
  3: [
    [0, 0],
    [0.6, 0.1],
    [0.3, 0.3],
  ],
  4: [
    [0, 0],
    [-0.5, 0.1],
    [0.6, 0.1],
    [0.3, 0.3],
  ],
  6: [
    [0, 0],
    [-0.25, 0.05],
    [-0.5, 0.1],
    [0.45, 0.05],
    [0.7, 0.1],
    [0.3, 0.3],
  ],
  generic: [[0, 0]],
} as const satisfies Readonly<Record<Beat['pattern'], readonly PatternPoint[]>>;

/** The sizes and the times of the motion of the conductor (design 5.4). */
export const CONDUCTOR_MOTION = {
  /**
   * One unit of a pattern, in meters, at a gesture size of 1. A unit of 0.35 m gives a small
   * motion of the wrist.
   */
  scale: 0.5,
  /**
   * The height of the arc of the baton between two beats, in units of the pattern. The arc to a
   * downbeat is higher, so that each bar starts with a large gesture.
   */
  downbeatArc: 0.5,
  beatArc: 0.3,
  /**
   * In the ready gesture of a count-in, the baton waits this much higher than the last beat of the
   * first bar, in units of the pattern, and above beat 1 (design 5.4). With 0.4 units, the right
   * paw was 0.17 H higher than the left paw.
   */
  readyLift: 0.22,
  /**
   * The tip reaches the top of its rebound at this part of a legato stroke, and at `staccatoTop`
   * of a staccato stroke (`onStroke()`). Thus a staccato stroke rebounds fast, floats longer at
   * the top, and falls longer into the ictus.
   */
  legatoTop: 0.5,
  staccatoTop: 0.38,
  /**
   * The stop of the tip at the ictus of a staccato stroke, in seconds: the click of
   * `conductor-technique.md`, section 4. It is at most `maxClick` of the stroke.
   */
  clickSec: 0.04,
  maxClick: 0.12,
  /**
   * The width of the loop of a stroke with no move to the side, such as a beat in one, as a part
   * of the height of its rebound. The tip rebounds up and out, crosses the top inward, and falls
   * into the ictus: the circular beat of a beat in one (`conductor-technique.md`, section 7b). A
   * stroke that moves to the side by its rebound height or more has no loop.
   */
  loop: 0.4,
} as const;

/** The peak of `x^2 (1 - x)^4`, at x = 1/3, which {@link loopOf} divides by. */
const LOOP_PEAK = (1 / 9) * (16 / 81);

/**
 * The size of the beat by the tempo and by the density of the notes (design 5.4,
 * `conductor-technique.md`, section 1).
 */
const BATON_SIZE = {
  /** A conducted beat of this length or longer keeps its full size, in seconds. */
  slowBeatSec: 0.75,
  /**
   * A shorter beat keeps the square root of its part of `slowBeatSec`, and at least this part.
   * A beat of 0.43 s keeps 0.76.
   */
  minTempo: 0.6,
  /** A beat in one (pattern 1) keeps this part of its size. */
  oneBeat: 0.45,
  /**
   * The density of the notes is 0 at this rate of note starts in each second, and 1 at `denseTo`.
   */
  denseFrom: 3,
  denseTo: 10,
  /**
   * The rate of note starts at a beat counts this time before the beat and after it, in seconds.
   */
  denseSec: 1,
  /** Two note starts closer than this time count as one start, in seconds: a chord. */
  chordSec: 0.02,
  /** The gesture size grows by this part at the full density. */
  denseSize: 0.25,
} as const;

export interface BatonTrack {
  /** The times of the conducted beats, sorted. */
  readonly beats: Float64Array;
  /** In the beat plane, in meters: two numbers for each beat. */
  readonly points: Float64Array;
  /** In meters, before each beat. */
  readonly arcs: Float64Array;
  /** 0 is legato, and 1 is staccato, for the stroke from each beat to the next. */
  readonly snaps: Float32Array;
  /** From 0 to 1, for the stroke from each beat to the next. */
  readonly energies: Float32Array;
  /** The point before the first beat and after the last beat, in meters. */
  readonly rest: PatternPoint;
  /** The point in the ready gesture of a count-in, in meters. */
  readonly ready: PatternPoint;
}

/** Gives the highest loudness of the notes that sound in each beat, from 0 to 1 (design 5.4). */
function beatLoudness(
  beats: Float64Array,
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
): Float32Array {
  const out = new Float32Array(beats.length);
  for (const [i, note] of notes.entries()) {
    const value = loudness[i] ?? 0;
    for (let k = Math.max(0, lastAtOrBefore(beats, note.startSec)); k < beats.length; k++) {
      if ((beats[k] ?? Infinity) >= note.endSec) {
        break;
      }
      out[k] = Math.max(out[k] ?? 0, value);
    }
  }
  return out;
}

/**
 * Gives the density of the notes at each beat, from 0 to 1 (design 5.4). The starts of a chord
 * count as one start.
 */
function beatDensity(beats: Float64Array, notes: readonly PlayerNote[]): Float32Array {
  const s = BATON_SIZE;
  const starts: number[] = [];
  for (const note of notes) {
    const last = starts.at(-1);
    if (last === undefined || note.startSec - last >= s.chordSec) {
      starts.push(note.startSec);
    }
  }
  const sorted = Float64Array.from(starts);
  return Float32Array.from(beats, (time) => {
    const count =
      lastAtOrBefore(sorted, time + s.denseSec) - lastAtOrBefore(sorted, time - s.denseSec);
    return rampOf(count / (2 * s.denseSec), s.denseFrom, s.denseTo);
  });
}

/** Gives the tempo scale of beat `k`, from `BATON_SIZE.minTempo` to 1 (design 5.4). */
function tempoSize(beats: readonly Beat[], times: Float64Array, k: number): number {
  const s = BATON_SIZE;
  if (beats[k]?.pattern === 1) {
    return s.oneBeat;
  }
  const time = times[k] ?? 0;
  const beatSec = k > 0 ? time - (times[k - 1] ?? 0) : (times[k + 1] ?? time + 1) - time;
  return Math.min(1, Math.max(s.minTempo, Math.sqrt(beatSec / s.slowBeatSec)));
}

/** Calculates the baton data of a score (design 5.4). `expression` has the same beats. */
export function buildBatonTrack(
  beats: readonly Beat[],
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
  expression: ExpressionTrack,
): BatonTrack {
  const m = CONDUCTOR_MOTION;
  const e = EXPRESSION_MOTION;
  const times = Float64Array.from(beats, (b) => b.timeSec);
  const loud = beatLoudness(times, notes, loudness);
  const dense = beatDensity(times, notes);
  const sizes = Array.from(loud, (l, k) => {
    const dynamics =
      1 +
      e.loudSize * (expression.loud[k] ?? 0) -
      e.softSize * (expression.soft[k] ?? 0) +
      e.riseSize * (expression.rise[k] ?? 0) +
      BATON_SIZE.denseSize * (dense[k] ?? 0);
    return m.scale * gestureSize(l, 1) * dynamics * tempoSize(beats, times, k);
  });
  const points = new Float64Array(2 * beats.length);
  const arcs = new Float64Array(beats.length);
  for (const [k, beat] of beats.entries()) {
    const pattern: readonly PatternPoint[] = BEAT_PATTERNS[beat.pattern];
    const [x, y] = pattern[beat.indexInBar % pattern.length] ?? [0, 0];
    const size = sizes[k] ?? 0;
    points[2 * k] = x * size;
    points[2 * k + 1] =
      y * size + e.loudLift * (expression.loud[k] ?? 0) - e.softDrop * (expression.soft[k] ?? 0);
    arcs[k] = (beat.indexInBar === 0 ? m.downbeatArc : m.beatArc) * size;
  }
  const first = beats[0];
  const last: readonly PatternPoint[] = first ? BEAT_PATTERNS[first.pattern] : [[0, 0]];
  const [x, y] = last[(first?.beatsInBar ?? 1) - 1] ?? last.at(-1) ?? [0, 0];
  const size = sizes[0] ?? 0;
  return {
    beats: times,
    points,
    arcs,
    snaps: expression.snap,
    energies: Float32Array.from(expression.loud, (l, k) => Math.max(l, dense[k] ?? 0)),
    rest: [x * size, y * size],
    ready: [0, (y + m.readyLift) * size],
  };
}

/** The point of the tip of the baton in the beat plane at one time, in meters. */
export interface BatonState {
  x: number;
  y: number;
  /** From 0 at the ictus to 1 at the top of the rebound (design 5.4). */
  rise: number;
}

/**
 * Gives the regularized incomplete beta function `I_x(m, n)` for whole numbers `m` and `n` of at
 * least 1: a ramp from 0 to 1 whose speed is 0 at both ends for `m` and `n` of 2 or more, and
 * highest at `(m - 1) / (m + n - 2)`.
 */
function betaRamp(x: number, m: number, n: number): number {
  const t = clamp01(x);
  const total = m + n - 1;
  let sum = 0;
  let choose = 1;
  for (let j = 0; j <= total; j++) {
    if (j >= m) {
      sum += choose * t ** j * (1 - t) ** (total - j);
    }
    choose = (choose * (total - j)) / (j + 1);
  }
  return sum;
}

/**
 * Gives the part of the rebound of a stroke, from 0 to 1 (design 5.4). A staccato rebound has its
 * highest speed at a quarter of its time, as a bounce off the ictus.
 */
function reboundOf(x: number, sharp: number): number {
  return betaRamp(x, 2, 2) + (betaRamp(x, 2, 4) - betaRamp(x, 2, 2)) * sharp;
}

/**
 * Gives the part of the fall of a stroke, from 0 to 1 (design 5.4). A staccato fall has its
 * highest speed at 5/6 of its time, so that it stops more sharply.
 */
function fallOf(x: number, sharp: number): number {
  return betaRamp(x, 3, 2) + (betaRamp(x, 6, 2) - betaRamp(x, 3, 2)) * sharp;
}

/**
 * Gives the side move of the loop of a stroke, from 0 to 1 (design 5.4): 0 at both ends with a
 * speed of 0, and 1 at a third of the stroke.
 */
function loopOf(x: number): number {
  const t = clamp01(x);
  return (t * t * (1 - t) ** 4) / LOOP_PEAK;
}

/**
 * Writes the point of the baton on its stroke from `from` to `to` (design 5.4). Its speed is 0 at
 * each ictus and at the top, so the velocity has no step between two strokes. `progress`, `snap`,
 * and `energy` are from 0 to 1, and `arc` is the height of the rebound above the higher point.
 */
function onStroke(
  out: BatonState,
  from: PatternPoint,
  to: PatternPoint,
  arc: number,
  progress: number,
  strokeSec: number,
  snap = 0,
  energy = 0,
): void {
  const m = CONDUCTOR_MOTION;
  const u = clamp01(progress);
  const sharp = clamp01(snap + EXPRESSION_MOTION.loudEnergy * energy);
  const click = Math.min(m.maxClick, (snap * m.clickSec) / Math.max(strokeSec, 1e-6));
  const top = m.legatoTop + (m.staccatoTop - m.legatoTop) * sharp;
  const high = Math.max(from[1], to[1]) + arc;
  let rise = 0;
  let y = from[1];
  if (u >= top) {
    rise = 1 - fallOf((u - top) / (1 - top), sharp);
    y = to[1] + (high - to[1]) * rise;
  } else if (u > click) {
    rise = reboundOf((u - click) / (top - click), sharp);
    y = from[1] + (high - from[1]) * rise;
  }
  const after = (u - click) / (1 - click);
  const side = to[0] - from[0];
  const loop = arc > 0 ? m.loop * Math.max(0, arc - Math.abs(side)) : 0;
  out.x = from[0] + side * smoothstep(after) + loop * loopOf(after);
  out.y = y;
  out.rise = rise;
}

/**
 * Calculates the point of the tip of the baton at a song time (design 5.4). `ready` is the weight
 * of the ready gesture of the count-in, from 0 to 1.
 */
export function batonAt(track: BatonTrack, time: number, out: BatonState, ready = 0): void {
  const { beats, points, arcs, rest } = track;
  const k = lastAtOrBefore(beats, time);
  const first = beats[0];
  const second = beats[1];
  const lastBeat = beats[beats.length - 1];
  if (first === undefined || lastBeat === undefined) {
    out.x = rest[0];
    out.y = rest[1];
    out.rise = 0;
    return;
  }
  if (k < 0) {
    // The preparatory beat: the baton comes to the first beat in the time of the first beat.
    const length = second === undefined ? COUNT_IN.defaultBeatSec : second - first;
    const progress = Math.max(0, 1 - (first - time) / length);
    fromPoint[0] = rest[0] + (track.ready[0] - rest[0]) * ready;
    fromPoint[1] = rest[1] + (track.ready[1] - rest[1]) * ready;
    onStroke(out, fromPoint, pointOf(points, 0, toPoint), arcs[0] ?? 0, progress, length);
    return;
  }
  const start = beats[k] ?? first;
  const end = beats[k + 1];
  if (end === undefined) {
    // After the last beat, the baton goes back to the rest point in the time of the beat before.
    const length = k > 0 ? lastBeat - (beats[k - 1] ?? 0) : COUNT_IN.defaultBeatSec;
    const progress = Math.min(1, (time - start) / length);
    onStroke(out, pointOf(points, k, fromPoint), rest, arcs[k] ?? 0, progress, length);
    return;
  }
  const progress = (time - start) / (end - start);
  const snap = track.snaps[k] ?? 0;
  onStroke(
    out,
    pointOf(points, k, fromPoint),
    pointOf(points, k + 1, toPoint),
    arcs[k + 1] ?? 0,
    progress,
    end - start,
    snap,
    track.energies[k] ?? 0,
  );
}

const fromPoint: [x: number, y: number] = [0, 0];
const toPoint: [x: number, y: number] = [0, 0];

function pointOf(points: Float64Array, i: number, out: [x: number, y: number]): PatternPoint {
  out[0] = points[2 * i] ?? 0;
  out[1] = points[2 * i + 1] ?? 0;
  return out;
}

/**
 * Gives the lift of the tip of the baton in the preparatory beat of a count-in after a pause, in
 * meters, or 0 outside such a count-in (design 5.4).
 */
export function resumeLift(track: BatonTrack, count: CountIn, time: number): number {
  if (count.readySec > 0 || !inCountIn(count, time)) {
    return 0;
  }
  const k = lastAtOrBefore(track.beats, count.startSec);
  const arc = track.arcs[k + 1] ?? track.arcs[k] ?? 0;
  return arc * Math.sin(Math.PI * (1 - (count.startSec - time) / count.beatSec));
}
