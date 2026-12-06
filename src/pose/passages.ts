import type { PlayerNote } from '@pawchestra/core/score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { createSpanMix, groupChords, joinSpans, spanMix } from './note-groups.ts';
import { smoothstep } from '@pawchestra/core/math.ts';

/** The values of the passages of a player (design 5.1, the beat layer). */
export const PASSAGE_MOTION = {
  /** A rest shorter than this keeps two notes in one passage. */
  joinSec: 0.3,
  /** The sway starts this long before the first note of a passage (design 5.3). */
  leadSec: 0.3,
  /** The sway ends in this time after the last note of a passage. */
  fadeSec: 1,
  /**
   * The note rate of a player at a note counts the notes (chords) in a window of this length
   * around the note, in notes each second.
   */
  rateWindowSec: 2,
  /**
   * The note rates at which a player starts to be busy, and at which it is fully busy, in notes
   * each second. A busy player makes no idle look at the conductor (design 5.1).
   */
  busyRate: [3, 6],
} as const;

/**
 * The accent of a loud chord (design 5.1, 5.3): the trunk of a player leans a little into it, as a
 * real player puts the weight of the body into a loud attack. Only a real accent counts: a loud
 * chord that is clearly louder than the chords just before it, or a loud entry. Reason: with an
 * accent on each loud chord, a run of loud notes pumped the trunk and the head forward up to four
 * times each second.
 */
const ACCENT_MOTION = {
  /**
   * A chord with this loudness or less gives no accent, and the accent grows to its full size at
   * the loudness 1. The players take the loudness stretched to the score (`stretchLoudness()`),
   * so only the loud chords of each score give an accent.
   */
  soft: 0.5,
  /** The chords in this time before a chord are its context, in seconds. */
  contextSec: 1.5,
  /**
   * The rise of the loudness of a chord above the mean loudness of its context at which the accent
   * starts, and at which it has its full size. A chord with no chord in its context is an entry,
   * with a context of loudness 0.
   */
  rise: [0.05, 0.2],
  /** The least time from one accent to the next, in seconds. A closer accent does not count. */
  gapSec: 1.5,
  /** The smallest accent that counts. */
  least: 0.05,
  /** The accent is largest at this time after the chord start, in seconds. */
  peakSec: 0.2,
  /** The accent is 0 again at this time after the chord start, in seconds. */
  endSec: 0.9,
} as const;

/**
 * Gives the size of the accent of each chord of a player (`ACCENT_MOTION`): the loudness above
 * `soft`, times the rise of the loudness above the mean of the context, with at least `gapSec`
 * from one accent to the next.
 *
 * @param starts The start of each chord, sorted.
 * @param loudness The loudness of each chord.
 * @returns The size of the accent of each chord, from 0 to 1.
 */
function accentSizes(starts: Float64Array, loudness: readonly number[]): Float32Array {
  const { soft, contextSec, rise, gapSec, least } = ACCENT_MOTION;
  const [riseFrom, riseTo] = rise;
  const out = new Float32Array(starts.length);
  let first = 0;
  let sum = 0;
  let last = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i] ?? 0;
    while (first < i && (starts[first] ?? 0) < start - contextSec) {
      sum -= loudness[first] ?? 0;
      first++;
    }
    const level = loudness[i] ?? 0;
    const context = i > first ? sum / (i - first) : 0;
    const size =
      smoothstep((level - soft) / (1 - soft)) *
      smoothstep((level - context - riseFrom) / (riseTo - riseFrom));
    if (size >= least && start - last >= gapSec) {
      out[i] = size;
      last = start;
    }
    sum += level;
  }
  return out;
}

/** The spans in which a player plays, with no long rest, sorted by start. */
export interface Passages {
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  /** The highest loudness of the notes of each passage (design 5.3). */
  readonly loudness: Float32Array;
  /** The values of the passages that {@link activityAt} mixes: {@link Passages.loudness}. */
  readonly levels: readonly Float32Array[];
  /** The start of each chord of the player, sorted. */
  readonly onsets: Float64Array;
  /** The note rate at each chord, in notes each second (`PASSAGE_MOTION.rateWindowSec`). */
  readonly rates: Float32Array;
  /** The size of the accent of each chord, from 0 to 1 (`ACCENT_MOTION`, {@link accentAt}). */
  readonly accents: Float32Array;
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
  /**
   * How busy the player is, from 0 to 1: the weight times a ramp of the note rate
   * (`PASSAGE_MOTION.busyRate`). The rate goes in a straight line from chord to chord, so the
   * value has no jump.
   */
  busy: number;
}

/**
 * Makes an activity with no passage.
 *
 * @returns The activity.
 */
export function createActivity(): Activity {
  return { weight: 0, loudness: 0, busy: 0 };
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
  const onsets = Float64Array.from(groups, (g) => g.start);
  const half = PASSAGE_MOTION.rateWindowSec / 2;
  const rates = Float32Array.from(onsets, (start) => {
    const from = lastAtOrBefore(onsets, start - half - 1e-9) + 1;
    const to = lastAtOrBefore(onsets, start + half);
    return (to - from + 1) / PASSAGE_MOTION.rateWindowSec;
  });
  const accents = accentSizes(
    onsets,
    groups.map((g) => g.loudness),
  );
  return {
    starts: Float64Array.from(spans, (s) => s.start),
    ends: Float64Array.from(spans, (s) => s.end),
    loudness: loud,
    levels: [loud],
    onsets,
    rates,
    accents,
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
 * Gives the note rate of a player at a song time: the rate of the chord at or before the time,
 * in a straight line to the rate of the next chord.
 *
 * @param passages The passages of the player.
 * @param time The song time of the note layer.
 * @returns The rate, in notes each second, or 0 with no notes.
 */
function rateAt(passages: Passages, time: number): number {
  const { onsets, rates } = passages;
  const i = lastAtOrBefore(onsets, time);
  const rate = rates[Math.max(0, i)] ?? 0;
  const start = onsets[i];
  const next = onsets[i + 1];
  if (start === undefined || next === undefined || next <= start) {
    return rate;
  }
  return rate + ((rates[i + 1] ?? rate) - rate) * ((time - start) / (next - start));
}

/**
 * Gives the activity of a player at a song time (design 5.1). Where a passage fades out and the
 * next one rises, the loudness mixes the two passages by their envelopes ({@link spanMix}), so
 * that the size of the sway has no jump.
 *
 * @param passages The passages of the player.
 * @param time The song time of the note layer.
 * @param out The activity to write. A new activity by default.
 * @returns `out`, with the weight, the loudness, and how busy the player is.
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
  const [slow, fast] = PASSAGE_MOTION.busyRate;
  out.busy = out.weight * smoothstep((rateAt(passages, time) - slow) / (fast - slow));
  return out;
}

/**
 * Gives the accent of the chords of a player at a song time (design 5.1, 5.3): for each chord, its
 * size times a curve that rises from 0 at the chord start to 1 at `ACCENT_MOTION.peakSec` and
 * falls back to 0 at `endSec`, and the largest of these values. The largest value has no jump.
 * Most chords have no accent ({@link accentSizes}).
 *
 * @param passages The passages of the player.
 * @param time The song time of the note layer.
 * @returns The accent, from 0 to 1.
 */
export function accentAt(passages: Passages, time: number): number {
  const { onsets, accents } = passages;
  const a = ACCENT_MOTION;
  let out = 0;
  for (let i = lastAtOrBefore(onsets, time); i >= 0; i--) {
    const dt = time - (onsets[i] ?? 0);
    if (dt >= a.endSec) {
      break;
    }
    const x = dt / a.peakSec;
    const curve = x * Math.exp(1 - x) * (1 - smoothstep(dt / a.endSec));
    out = Math.max(out, (accents[i] ?? 0) * curve);
  }
  return out;
}
