import type { PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { smoothstep } from '../math.ts';

/**
 * A note that starts at most this long after the first note of a group joins the group, as a
 * chord joins in design 3.8. A bowed string bows the group as a double stop, and a wind player
 * shows its highest note (design 5.3).
 */
export const CHORD_SEC = 0.05;

/**
 * A rest of at least this length ends a phrase (design 5.3). The next bow stroke is a down-bow at
 * the frog, and a wind player breathes in before the next phrase.
 */
export const PHRASE_GAP_SEC = 0.5;

/** A span of song time, in seconds. */
interface Span {
  readonly start: number;
  readonly end: number;
}

/** The notes of one player that start within {@link CHORD_SEC} of the first of them. */
export interface NoteGroup extends Span {
  /** The start of the first note, in song seconds. */
  readonly start: number;
  /** The latest end of the notes of the group. */
  readonly end: number;
  /** The lowest and the highest pitch of the notes of the group. */
  readonly low: number;
  readonly high: number;
  /** The highest loudness of the notes of the group. */
  readonly loudness: number;
  /** The index of the first note of the group in the notes of the player. */
  readonly first: number;
  readonly count: number;
}

/**
 * Groups the notes of one player that start together (design 5.3, as a chord of 3.8). `notes` is
 * sorted by start, and `loudness` is in the same order.
 */
export function groupChords(
  notes: readonly PlayerNote[],
  loudness: readonly number[] = [],
): NoteGroup[] {
  const groups: NoteGroup[] = [];
  for (let i = 0; i < notes.length;) {
    const first = notes[i];
    if (!first) {
      break;
    }
    let end = first.endSec;
    let low = first.pitch;
    let high = first.pitch;
    let loud = loudness[i] ?? 0;
    let j = i + 1;
    for (; j < notes.length; j++) {
      const next = notes[j];
      if (!next || next.startSec - first.startSec > CHORD_SEC) {
        break;
      }
      end = Math.max(end, next.endSec);
      low = Math.min(low, next.pitch);
      high = Math.max(high, next.pitch);
      loud = Math.max(loud, loudness[j] ?? 0);
    }
    groups.push({ start: first.startSec, end, low, high, loudness: loud, first: i, count: j - i });
    i = j;
  }
  return groups;
}

interface JoinedSpan extends Span {
  /** The index of the first joined span in the input. */
  readonly first: number;
  readonly count: number;
}

/**
 * Joins sorted spans with rests shorter than `gapSec` (design 5.1, 5.3). A rest of at least
 * `gapSec` starts a new span.
 */
export function joinSpans(spans: readonly Span[], gapSec: number): JoinedSpan[] {
  const out: JoinedSpan[] = [];
  for (const [i, span] of spans.entries()) {
    const last = out.at(-1);
    if (last && span.start - last.end < gapSec) {
      out[out.length - 1] = { ...last, end: Math.max(last.end, span.end), count: last.count + 1 };
    } else {
      out.push({ start: span.start, end: span.end, first: i, count: 1 });
    }
  }
  return out;
}

/** The weight of a span, from 0 to 1, at a song time at or after `start`. */
type SpanFall = (time: number, end: number, start: number) => number;

interface SpanWeight {
  /** The index of the span, or -1 before the rise of the first span. */
  readonly index: number;
  /** The envelope, from 0 to 1. */
  readonly weight: number;
}

function envelopeOf(
  starts: Float64Array,
  ends: Float64Array,
  i: number,
  time: number,
  riseSec: number,
  fall: SpanFall,
): number {
  const start = starts[i];
  const end = ends[i];
  if (start === undefined || end === undefined) {
    return 0;
  }
  return time < start ? smoothstep((time - start + riseSec) / riseSec) : fall(time, end, start);
}

/**
 * Gives the envelope of sorted spans at a song time (design 5.1, 5.3). Each span rises in `riseSec`
 * before its start, then follows `fall`. The envelope is the larger of the current span and the
 * span before it, so a span that fades out gives way to the rise of the next span with no jump.
 */
export function spanEnvelope(
  starts: Float64Array,
  ends: Float64Array,
  time: number,
  riseSec: number,
  fall: SpanFall,
): SpanWeight {
  const i = lastAtOrBefore(starts, time + riseSec);
  const current = envelopeOf(starts, ends, i, time, riseSec, fall);
  const previous = envelopeOf(starts, ends, i - 1, time, riseSec, fall);
  return current >= previous ? { index: i, weight: current } : { index: i - 1, weight: previous };
}

interface SpanMix {
  /** The envelope, from 0 to 1: the largest envelope of the spans. */
  weight: number;
  /**
   * One mixed value for each list of values: the values of the spans with an envelope above 0,
   * each with its envelope as its weight, or 0 with no such span.
   */
  readonly values: Float64Array;
}

/** Makes a mix for {@link spanMix}, with one place for each of `count` lists of values. */
export function createSpanMix(count: number): SpanMix {
  return { weight: 0, values: new Float64Array(count) };
}

/**
 * Gives the envelope of sorted spans at a song time, as {@link spanEnvelope} does, and mixes the
 * values of the spans by their envelopes (design 5.1): `(w0 v0 + w1 v1) / (w0 + w1)`. Where a
 * span fades out and the next span rises, the value thus goes from the one to the other with no
 * jump. The spans must end in the order of their starts, and `fall` must not rise after the end
 * of a span, so that the search back stops at the first span with no envelope.
 */
export function spanMix(
  starts: Float64Array,
  ends: Float64Array,
  time: number,
  riseSec: number,
  fall: SpanFall,
  values: readonly ArrayLike<number>[],
  out: SpanMix,
): void {
  out.weight = 0;
  out.values.fill(0);
  let sum = 0;
  const last = lastAtOrBefore(starts, time + riseSec);
  for (let i = last; i >= 0; i--) {
    const w = envelopeOf(starts, ends, i, time, riseSec, fall);
    // The last span can be at the start of its rise. Each span before a span that has fallen to
    // 0 has fallen to 0 too.
    if (w <= 0 && i < last) {
      break;
    }
    out.weight = Math.max(out.weight, w);
    sum += w;
    for (let k = 0; k < values.length; k++) {
      out.values[k] = (out.values[k] ?? 0) + w * (values[k]?.[i] ?? 0);
    }
  }
  if (sum > 0) {
    for (let k = 0; k < out.values.length; k++) {
      out.values[k] = (out.values[k] ?? 0) / sum;
    }
  }
}
