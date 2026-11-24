import { MathUtils } from 'three';

import type { PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { PHRASE_GAP_SEC, groupChords, joinSpans, spanEnvelope } from './note-groups.ts';
import { smoothstep } from '../math.ts';
import { planSlide, windFingering } from './wind-fingering.ts';
import type { Brass, Woodwind } from './wind-fingering.ts';

/** The times of the note layer of the woodwinds and the brass, in seconds (design 5.3). */
export const WIND_MOTION = {
  /** The breath in takes this time, and it ends at the first note of the phrase. */
  inhaleSec: 0.4,
  /** The breath out lasts the phrase, but at least this time. */
  exhaleSec: 1,
  /**
   * A move of the fingers to a note takes this share of the time from the note before, from
   * {@link WIND_MOTION.moveMinSec} to {@link WIND_MOTION.moveMaxSec}, and arrives at the note
   * start. A flute key moves in about 10 ms, and a key spring returns in about 16 ms
   * (`docs/reference/wind-technique.md` 7.4). The paws curl as one block, so the app takes more
   * time: a move of 20 ms in a trill flapped the whole paw in one or two frames.
   */
  moveShare: 0.5,
  /** The shortest move of the fingers, in seconds: two frames at 60 frames each second. */
  moveMinSec: 0.03,
  /** The longest move of the fingers, in seconds. */
  moveMaxSec: 0.08,
  /**
   * A note with less than this time to the next note shows a smaller change of the close of the
   * fingers: the change from the local mean ({@link WIND_MOTION.meanSec}) shrinks in proportion
   * to the time, as the motion of a player gets smaller in fast notes.
   */
  fastGapSec: 0.12,
  /** The local mean of the close takes the notes within this time of a note, in seconds. */
  meanSec: 0.2,
  /**
   * The trombone slide takes this time to move to the next note, or the time from the note before
   * when that is shorter. A real slide moves about as fast from the first to the sixth position as
   * from the first to the second, and its peak speed grows with the distance
   * (`docs/reference/wind-technique.md` 1.5).
   */
  slideSec: 0.1,
  /**
   * The least time of a move of the slide for each 1.0 of its travel, up to
   * {@link WIND_MOTION.slideSec}. A long move in fast notes starts in an earlier note of the old
   * position, as the left hand of the strings does (`LEFT_HAND.shiftSecPerPlace` of
   * `pose/strokes.ts`). With only the time from the note before, the slide went from the first to
   * the seventh position in one note of 50 ms.
   */
  slideSecPerTravel: 0.2,
} as const;

/** The highest trombone position: the seventh. */
const LAST_POSITION = 7;

/**
 * Gives the distance of a slide position from the first position, as a part of the distance of
 * the seventh position (design 5.3). Each position lowers the pitch by one semitone, so the tube
 * of position n is 2^((n - 1) / 12) times the tube of the first position. The slide moves by half
 * of the added tube, so each step is longer than the step before, as on a real slide.
 *
 * @param position The position, from 1 to 7.
 * @returns The part, from 0 at the first position to 1 at the seventh position.
 */
function slideTravel(position: number): number {
  return (2 ** ((position - 1) / 12) - 1) / (2 ** ((LAST_POSITION - 1) / 12) - 1);
}

/** The note that a wind player shows from one time on: one note of a chord, or one note alone. */
interface WindNote {
  /** The note start, in song seconds. */
  readonly start: number;
  /** The end of the sound, in song seconds. */
  readonly end: number;
  readonly pitch: number;
}

/**
 * Gives the notes that a wind player shows (design 5.3). A wind instrument plays one note at a
 * time, but a seat at its cap can give one player two notes (3.8). The player shows the last
 * note that started. Of the notes that start within 50 ms of each other (a chord), it shows the
 * highest.
 *
 * @param notes The notes of the player, sorted by start.
 * @returns The shown notes, sorted by start.
 */
export function windNotes(notes: readonly PlayerNote[]): WindNote[] {
  return groupChords(notes).map((g) => ({ start: g.start, end: g.end, pitch: g.high }));
}

/** The note data of a wind player that the pose looks up at each frame. */
export interface WindTrack {
  /** The start of each shown note, sorted. */
  readonly starts: Float64Array;
  /** The close of the left and the right fingers for each note, from 0 to 1, or -1 to hold. */
  readonly fingersL: Float32Array;
  readonly fingersR: Float32Array;
  /** The part of the slide travel of each note: 0 at the first position, 1 at the seventh. */
  readonly slide: Float32Array;
  /**
   * The time of the move of the left and the right fingers to each note: a press or a release
   * ({@link WIND_MOTION}). It ends at the note start.
   */
  readonly moveL: Float32Array;
  readonly moveR: Float32Array;
  /** The start of the move of the slide to each note. The move ends at the note start. */
  readonly slideFrom: Float64Array;
  /** The index of the next note with another slide travel after each note, or the note count. */
  readonly slideNext: Uint32Array;
  /** The start and the end of each phrase. */
  readonly phraseStarts: Float64Array;
  readonly phraseEnds: Float64Array;
}

/**
 * Gives the time of the move of the fingers to each note (design 5.3): {@link
 * WIND_MOTION.moveShare} of the time from the note before, from {@link WIND_MOTION.moveMinSec} to
 * {@link WIND_MOTION.moveMaxSec}, and at most that time.
 *
 * @param starts The note starts.
 * @returns The move time of each note.
 */
function moveTimes(starts: Float64Array): Float32Array {
  const m = WIND_MOTION;
  return Float32Array.from(starts, (start, i) => {
    const gap = start - (starts[i - 1] ?? -Infinity);
    return Math.min(gap, MathUtils.clamp(m.moveShare * gap, m.moveMinSec, m.moveMaxSec));
  });
}

/**
 * Shrinks the change of the close of the fingers in fast notes (design 5.3): the close of a note
 * with less than {@link WIND_MOTION.fastGapSec} to the next note moves toward the mean close of
 * the notes within {@link WIND_MOTION.meanSec} of it, in proportion to the time. A trill or a fast
 * run thus moves the paw a little, and a long note keeps its full close. A hand that only holds
 * (-1) keeps its value and is not in the mean.
 *
 * @param closes The close of the hand for each note, from 0 to 1, or -1 to hold.
 * @param starts The note starts.
 * @returns The closes to show.
 */
function calmCloses(closes: Float32Array, starts: Float64Array): Float32Array {
  const m = WIND_MOTION;
  return Float32Array.from(closes, (close, i) => {
    const start = starts[i] ?? 0;
    const share = Math.min(1, ((starts[i + 1] ?? Infinity) - start) / m.fastGapSec);
    if (close < 0 || share >= 1) {
      return close;
    }
    let sum = 0;
    let count = 0;
    for (let j = lastAtOrBefore(starts, start - m.meanSec - 1e-9) + 1; j < closes.length; j++) {
      const at = starts[j] ?? 0;
      if (at > start + m.meanSec) {
        break;
      }
      const value = closes[j] ?? -1;
      if (value >= 0) {
        sum += value;
        count++;
      }
    }
    const mean = count > 0 ? sum / count : close;
    return mean + (close - mean) * share;
  });
}

/**
 * Gives the start of the move of the trombone slide to each note (design 5.3). A move takes
 * {@link WIND_MOTION.slideSec}, or the time from the note before when that is shorter, but at
 * least {@link WIND_MOTION.slideSecPerTravel} for each 1.0 of its travel. A long move in fast
 * notes thus starts in an earlier note of the old position, at the earliest at the first note of
 * that position.
 *
 * @param slide The slide travel of each note.
 * @param starts The note starts.
 * @returns The start of the move to each note.
 */
function slideMoves(slide: Float32Array, starts: Float64Array): Float64Array {
  const m = WIND_MOTION;
  const from = new Float64Array(starts.length);
  // The first note of the run of the current slide travel.
  let runStart = -Infinity;
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i] ?? 0;
    const before = slide[i - 1];
    const travel = before === undefined ? 0 : Math.abs((slide[i] ?? 0) - before);
    const least = Math.min(m.slideSec, m.slideSecPerTravel * travel);
    const time = Math.max(Math.min(m.slideSec, start - (starts[i - 1] ?? -Infinity)), least);
    from[i] = Math.max(start - time, runStart);
    if (travel > 0) {
      runStart = start;
    }
  }
  return from;
}

/**
 * Calculates the note data of a wind player (design 5.3): the fingering of each shown note from
 * the charts of `pose/wind-fingering.ts`, the trombone position with its alternates, and the
 * phrases for the breath.
 *
 * @param notes The notes of the player, sorted by start.
 * @param instrument The wind instrument.
 * @returns The note data.
 */
export function buildWindTrack(
  notes: readonly PlayerNote[],
  instrument: Woodwind | Brass,
): WindTrack {
  const shown = windNotes(notes);
  const positions = instrument === 'trombone' ? planSlide(shown) : null;
  const fingerings = shown.map((n, i) => windFingering(instrument, n.pitch, positions?.[i] ?? 0));
  const phrases = joinSpans(shown, PHRASE_GAP_SEC);
  const starts = Float64Array.from(shown, (n) => n.start);
  const moves = moveTimes(starts);
  const slide = Float32Array.from(fingerings, (f) =>
    f.position > 0 ? slideTravel(f.position) : 0,
  );
  const slideNext = new Uint32Array(slide.length);
  for (let i = slide.length - 1; i >= 0; i--) {
    slideNext[i] = slide[i + 1] !== slide[i] ? i + 1 : (slideNext[i + 1] ?? slide.length);
  }
  return {
    starts,
    fingersL: calmCloses(
      Float32Array.from(fingerings, (f) => f.left),
      starts,
    ),
    fingersR: calmCloses(
      Float32Array.from(fingerings, (f) => f.right),
      starts,
    ),
    slide,
    moveL: moves,
    moveR: moves,
    slideFrom: slideMoves(slide, starts),
    slideNext,
    phraseStarts: Float64Array.from(phrases, (p) => p.start),
    phraseEnds: Float64Array.from(phrases, (p) => p.end),
  };
}

/** The fingers, the slide, and the breath of a wind player at one time. The pose reads it. */
export interface WindState {
  /** The close of the left and the right fingers, from 0 to 1, or -1 to hold. */
  fingersL: number;
  fingersR: number;
  /** The part of the slide travel: 0 at the first position, 1 at the seventh. */
  slide: number;
  /** The breath: 1 at the start of a phrase, after the breath in. */
  breath: number;
}

/**
 * Makes a wind state with no motion.
 *
 * @returns The state.
 */
export function createWindState(): WindState {
  return { fingersL: 0, fingersR: 0, slide: 0, breath: 0 };
}

/**
 * Gives the breath of a phrase from its start on: it falls over the phrase, in at least 1 s.
 *
 * @param time The song time.
 * @param end The end of the phrase.
 * @param start The start of the phrase.
 * @returns The breath, from 0 to 1.
 */
function exhale(time: number, end: number, start: number): number {
  return 1 - smoothstep((time - start) / Math.max(WIND_MOTION.exhaleSec, end - start));
}

/**
 * Moves from the value of the note before to the value of a note, in the move time before the
 * note start.
 *
 * @param values The value of each note.
 * @param moves The move time of each note.
 * @param starts The note starts.
 * @param i The index of the last note at or before the time.
 * @param time The song time.
 * @param first The value before the first note.
 * @returns The value at the time.
 */
function moveTo(
  values: Float32Array,
  moves: Float32Array,
  starts: Float64Array,
  i: number,
  time: number,
  first: number,
): number {
  const current = i < 0 ? first : (values[i] ?? first);
  const next = values[i + 1];
  const start = starts[i + 1];
  const move = moves[i + 1];
  if (next === undefined || start === undefined || move === undefined || time < start - move) {
    return current;
  }
  return current + (next - current) * smoothstep((time - start + move) / move);
}

/**
 * Gives the slide travel at a song time: the travel of the last note, or the move to the next
 * note with another travel, which can start in an earlier note ({@link slideMoves}).
 *
 * @param track The note data.
 * @param i The index of the last note at or before the time.
 * @param time The song time.
 * @returns The slide travel, from 0 to 1.
 */
function slideAt(track: WindTrack, i: number, time: number): number {
  const current = track.slide[Math.max(i, 0)] ?? 0;
  const j = i < 0 ? 0 : (track.slideNext[i] ?? 0);
  const next = track.slide[j];
  const from = track.slideFrom[j];
  const start = track.starts[j];
  if (i < 0 || next === undefined || from === undefined || start === undefined || time < from) {
    return current;
  }
  return current + (next - current) * smoothstep((time - from) / (start - from));
}

/**
 * Calculates the fingers, the slide, and the breath of a wind player at a song time (design
 * 5.3). The fingers and the slide arrive at the note start. Before the first note, the fingers
 * and the slide keep the values of the first note.
 *
 * @param track The note data.
 * @param time The song time of the note layer.
 * @param out The state to write.
 */
export function windStateAt(track: WindTrack, time: number, out: WindState): void {
  const i = lastAtOrBefore(track.starts, time);
  const firstL = track.fingersL[0] ?? 0;
  const firstR = track.fingersR[0] ?? 0;
  out.fingersL = moveTo(track.fingersL, track.moveL, track.starts, i, time, firstL);
  out.fingersR = moveTo(track.fingersR, track.moveR, track.starts, i, time, firstR);
  out.slide = slideAt(track, i, time);
  // The breath in rises in the `inhaleSec` before a phrase.
  out.breath = spanEnvelope(
    track.phraseStarts,
    track.phraseEnds,
    time,
    WIND_MOTION.inhaleSec,
    exhale,
  ).weight;
}
