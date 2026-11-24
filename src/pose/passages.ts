import type { PlayerNote } from '../score/types.ts';
import { createSpanMix, groupChords, joinSpans, spanMix } from './note-groups.ts';
import { smoothstep } from '../math.ts';

/** The values of the passages of a player (design 5.1, the beat layer). */
export const PASSAGE_MOTION = {
  /** A rest shorter than this keeps two notes in one passage. */
  joinSec: 0.3,
  /** The sway starts this long before the first note of a passage (design 5.3). */
  leadSec: 0.3,
  /** The sway ends in this time after the last note of a passage. */
  fadeSec: 1,
} as const;

/** The spans in which a player plays, with no long rest, sorted by start. */
export interface Passages {
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  /** The highest loudness of the notes of each passage (design 5.3). */
  readonly loudness: Float32Array;
  /** The values of the passages that {@link activityAt} mixes: {@link Passages.loudness}. */
  readonly levels: readonly Float32Array[];
}

/** The activity of a player at one time. */
export interface Activity {
  /** 1 while the player plays, from 0 to 1 at the start and at the end of a passage. */
  weight: number;
  /**
   * The loudness of the passages, from 0 to 1: where two passages meet, the loudness of each,
   * with its envelope as its weight.
   */
  loudness: number;
}

/**
 * Makes an activity with no passage.
 *
 * @returns The activity.
 */
export function createActivity(): Activity {
  return { weight: 0, loudness: 0 };
}

/**
 * Joins the notes of one player into passages.
 *
 * @param notes The notes of the player, sorted by start.
 * @param loudness The loudness of each note, in the order of `notes`.
 * @returns The passages.
 */
export function buildPassages(notes: readonly PlayerNote[], loudness: readonly number[]): Passages {
  const groups = groupChords(notes, loudness);
  const spans = joinSpans(groups, PASSAGE_MOTION.joinSec);
  const peak = (first: number, count: number): number =>
    Math.max(0, ...groups.slice(first, first + count).map((g) => g.loudness));
  const loud = Float32Array.from(spans, (s) => peak(s.first, s.count));
  return {
    starts: Float64Array.from(spans, (s) => s.start),
    ends: Float64Array.from(spans, (s) => s.end),
    loudness: loud,
    levels: [loud],
  };
}

/**
 * Gives the weight of a passage from its start on: 1 until its end, then a fall to 0.
 *
 * @param time The song time.
 * @param end The end of the passage.
 * @returns The weight, from 0 to 1.
 */
function passageFall(time: number, end: number): number {
  return time <= end ? 1 : smoothstep(1 - (time - end) / PASSAGE_MOTION.fadeSec);
}

/** The mix of the passages of the last call of {@link activityAt}. Each call writes it first. */
const mix = createSpanMix(1);

/**
 * Gives the activity of a player at a song time (design 5.1). Where a passage fades out and the
 * next one rises, the loudness mixes the two passages by their envelopes ({@link spanMix}), so
 * that the size of the sway has no jump.
 *
 * @param passages The passages of the player.
 * @param time The song time of the note layer.
 * @param out The activity to write. A new activity by default.
 * @returns `out`, with the weight and the loudness.
 */
export function activityAt(
  passages: Passages,
  time: number,
  out: Activity = createActivity(),
): Activity {
  spanMix(
    passages.starts,
    passages.ends,
    time,
    PASSAGE_MOTION.leadSec,
    passageFall,
    passages.levels,
    mix,
  );
  out.weight = mix.weight;
  out.loudness = mix.values[0] ?? 0;
  return out;
}
