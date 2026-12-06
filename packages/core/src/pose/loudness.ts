import type { Score, SynthEvent } from '../score/types.ts';
import { clamp01 } from '../math.ts';

/** The controllers that set the loudness of a gesture (design 5.3). */
const VOLUME = 7;
const EXPRESSION = 11;
/** "Reset all controllers" sets the expression back to 127. The volume stays. */
const RESET_ALL = 121;

/** The values of a channel before its first control change, as in General MIDI. */
const DEFAULT_VOLUME = 100;
const DEFAULT_EXPRESSION = 127;

/** The changes of one controller on one synth channel, sorted by time. */
interface ControllerTrack {
  readonly times: number[];
  readonly values: number[];
}

function valueAt(track: ControllerTrack | undefined, time: number, fallback: number): number {
  if (!track) {
    return fallback;
  }
  let low = 0;
  let high = track.times.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((track.times[mid] ?? 0) <= time) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low === 0 ? fallback : (track.values[low - 1] ?? fallback);
}

function push(tracks: Map<number, ControllerTrack>, event: SynthEvent, value: number): void {
  let track = tracks.get(event.channel);
  if (!track) {
    track = { times: [], values: [] };
    tracks.set(event.channel, track);
  }
  track.times.push(event.timeSec);
  track.values.push(value);
}

/**
 * Calculates the loudness of one note, from 0 to 1: the velocity, multiplied by CC 7 (volume) and
 * CC 11 (expression), each as a part of 127 (design 5.3).
 */
export function loudnessOf(
  velocity: number,
  volume = DEFAULT_VOLUME,
  expression = DEFAULT_EXPRESSION,
): number {
  return (velocity / 127) * (volume / 127) * (expression / 127);
}

/**
 * Calculates the raw loudness of each entry of `score.notes`, from 0 to 1 (design 5.3). The
 * players take it stretched ({@link stretchLoudness}), and the conductor takes it raw.
 */
export function noteLoudness(score: Score): Float32Array {
  const volume = new Map<number, ControllerTrack>();
  const expression = new Map<number, ControllerTrack>();
  for (const event of score.synthEvents) {
    if (event.kind !== 0xb0) {
      continue;
    }
    if (event.data1 === VOLUME) {
      push(volume, event, event.data2);
    } else if (event.data1 === EXPRESSION) {
      push(expression, event, event.data2);
    } else if (event.data1 === RESET_ALL) {
      push(expression, event, DEFAULT_EXPRESSION);
    }
  }

  const out = new Float32Array(score.notes.length);
  for (const [i, note] of score.notes.entries()) {
    const channel = note.synthChannel;
    const cc7 = valueAt(volume.get(channel), note.startSec, DEFAULT_VOLUME);
    const cc11 = valueAt(expression.get(channel), note.startSec, DEFAULT_EXPRESSION);
    out[i] = loudnessOf(note.velocity, cc7, cc11);
  }
  return out;
}

/**
 * The range of the loudness of a score that the gestures of the players use (design 5.3). The
 * raw loudness of most files stays between about 0.2 and 0.7, so the size of a gesture changed by
 * less than the seeded amplitude of a player.
 */
const LOUDNESS_RANGE = {
  /** The share of the notes below the soft end of the range: the 5th percentile. */
  low: 0.05,
  /** The share of the notes below the loud end of the range: the 95th percentile. */
  high: 0.95,
  /**
   * A score whose range is smaller than this keeps the raw loudness, because its notes have
   * nearly one loudness, and a stretch would make each small difference a full change.
   */
  minSpread: 0.1,
} as const;

/**
 * Stretches the loudness of the notes of a score to the range of its own dynamics (design 5.3),
 * or returns `loudness` itself if the spread is below {@link LOUDNESS_RANGE.minSpread}.
 */
export function stretchLoudness(loudness: Float32Array): Float32Array {
  const r = LOUDNESS_RANGE;
  const sorted = loudness.toSorted();
  const at = (share: number): number => sorted[Math.floor((sorted.length - 1) * share)] ?? 0;
  const low = at(r.low);
  const spread = at(r.high) - low;
  if (spread < r.minSpread) {
    return loudness;
  }
  return loudness.map((l) => clamp01((l - low) / spread));
}

/**
 * Calculates the size of a gesture (design 5.1, 5.3). `loudness` is from 0 to 1 (the stretched
 * loudness of the score for a player), and `amplitude` is the seeded amplitude of the player.
 */
export function gestureSize(loudness: number, amplitude: number): number {
  return (0.6 + 0.6 * clamp01(loudness)) * amplitude;
}
