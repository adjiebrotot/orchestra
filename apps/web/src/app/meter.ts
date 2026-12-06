import type { PlayerNote } from '@pawchestra/core/score/types.ts';

/** The number of bars of the level meter (design 2.8). */
export const METER_BARS = 9;

/** In frames per second of song time. */
const METER_RATE = 20;

const LOW_KEY = 28;

const BAR_KEYS = 8;

const SUSTAIN = 0.55;

/** In seconds. */
const DECAY_SEC = 0.6;

/** In seconds. */
const RELEASE_SEC = 0.3;

const LIMIT_GAIN = 1.6;

/** Share of a note level added to each bar beside its bar. */
const SPREAD = 0.4;

export interface MeterTrack {
  /** From 0 to 1, at `frame * METER_BARS + bar`. */
  readonly levels: Float32Array;
  readonly frames: number;
}

export function meterBar(pitch: number): number {
  return Math.min(METER_BARS - 1, Math.max(0, Math.floor((pitch - LOW_KEY) / BAR_KEYS)));
}

function noteLevel(note: PlayerNote, timeSec: number): number {
  if (timeSec < note.startSec) {
    return 0;
  }
  const peak = note.velocity / 127;
  const held = (t: number): number =>
    peak * (SUSTAIN + (1 - SUSTAIN) * Math.exp(-(t - note.startSec) / DECAY_SEC));
  if (timeSec <= note.endSec) {
    return held(timeSec);
  }
  return held(note.endSec) * Math.max(0, 1 - (timeSec - note.endSec) / RELEASE_SEC);
}

/**
 * Calculates the meter track of a score (design 2.8). Only the first player of each seat counts,
 * so that the section size does not change the meter.
 */
export function meterTrack(notes: readonly PlayerNote[], durationSec: number): MeterTrack {
  const frames = Math.ceil((durationSec + RELEASE_SEC) * METER_RATE) + 1;
  const levels = new Float32Array(frames * METER_BARS);
  for (const note of notes) {
    if (note.player !== 0) {
      continue;
    }
    const bar = meterBar(note.pitch);
    const first = Math.max(0, Math.ceil(note.startSec * METER_RATE));
    const last = Math.min(frames - 1, Math.floor((note.endSec + RELEASE_SEC) * METER_RATE));
    for (let frame = first; frame <= last; frame++) {
      const level = noteLevel(note, frame / METER_RATE);
      for (let near = Math.max(0, bar - 1); near <= Math.min(METER_BARS - 1, bar + 1); near++) {
        const i = frame * METER_BARS + near;
        levels[i] = (levels[i] ?? 0) + (near === bar ? level : level * SPREAD);
      }
    }
  }
  for (let i = 0; i < levels.length; i++) {
    levels[i] = 1 - Math.exp(-LIMIT_GAIN * (levels[i] ?? 0));
  }
  return { levels, frames };
}

export function meterLevels(track: MeterTrack, songSec: number, out: Float32Array): Float32Array {
  const position = songSec * METER_RATE;
  const frame = Math.floor(position);
  const share = position - frame;
  for (let bar = 0; bar < METER_BARS; bar++) {
    const level = (f: number): number =>
      f >= 0 && f < track.frames ? (track.levels[f * METER_BARS + bar] ?? 0) : 0;
    out[bar] = level(frame) * (1 - share) + level(frame + 1) * share;
  }
  return out;
}

/** In seconds. */
const GLOW_FADE_SEC = 0.3;

const GLOW_FLOOR = 0.5;

/** Sorted, disjoint spans of sound of each seat (design 2.8). */
export interface SeatSpans {
  /** Start, end, and level at `span * 3`, in seconds and from 0 to 1. */
  readonly spans: Float64Array;
  /** The spans of seat `i` are from `first[i]` to `first[i + 1] - 1`. */
  readonly first: Uint32Array;
}

/** `notes` must be sorted by `startSec` (design 2.8). */
export function seatSpans(notes: readonly PlayerNote[], seatCount: number): SeatSpans {
  const bySeat: number[][] = Array.from({ length: seatCount }, () => []);
  for (const note of notes) {
    const spans = bySeat[note.seatIndex];
    if (!spans) {
      continue;
    }
    const level = GLOW_FLOOR + ((1 - GLOW_FLOOR) * note.velocity) / 127;
    const last = spans.length - 3;
    if (last >= 0 && note.startSec <= (spans[last + 1] ?? 0)) {
      spans[last + 1] = Math.max(spans[last + 1] ?? 0, note.endSec);
      spans[last + 2] = Math.max(spans[last + 2] ?? 0, level);
    } else {
      spans.push(note.startSec, Math.max(note.startSec, note.endSec), level);
    }
  }

  const first = new Uint32Array(seatCount + 1);
  for (const [seat, spans] of bySeat.entries()) {
    first[seat + 1] = (first[seat] ?? 0) + spans.length / 3;
  }
  return { spans: Float64Array.from(bySeat.flat()), first };
}

/** Writes the ring level of each seat at `songSec` into `out` (design 2.8, 6.6). */
export function seatLevels(
  spans: SeatSpans,
  songSec: number,
  audible: readonly boolean[],
  out: Float32Array,
): Float32Array {
  const data = spans.spans;
  for (let seat = 0; seat < out.length; seat++) {
    const begin = spans.first[seat] ?? 0;
    const end = spans.first[seat + 1] ?? begin;
    let level = 0;
    if (audible[seat] !== false) {
      // The last span that starts at or before the song time.
      let low = begin;
      let high = end;
      while (low < high) {
        const mid = (low + high) >>> 1;
        if ((data[mid * 3] ?? 0) <= songSec) {
          low = mid + 1;
        } else {
          high = mid;
        }
      }
      // The spans are disjoint, so the spans before a span that has faded have also faded.
      for (let span = low - 1; span >= begin; span--) {
        const spanEnd = data[span * 3 + 1] ?? 0;
        if (spanEnd + GLOW_FADE_SEC <= songSec) {
          break;
        }
        const peak = data[span * 3 + 2] ?? 0;
        const fade = songSec <= spanEnd ? 1 : 1 - (songSec - spanEnd) / GLOW_FADE_SEC;
        level = Math.max(level, peak * fade);
      }
    }
    out[seat] = level;
  }
  return out;
}
