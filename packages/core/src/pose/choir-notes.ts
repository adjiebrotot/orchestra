import { MathUtils } from 'three';
import type { PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { gestureSize } from './loudness.ts';
import {
  PHRASE_GAP_SEC,
  createSpanMix,
  groupChords,
  joinSpans,
  spanEnvelope,
  spanMix,
} from './note-groups.ts';
import { smoothstep } from '../math.ts';

/** The motion of a singer (design 5.3). */
export const CHOIR_MOTION = {
  /**
   * The jaw or the lower beak opens this far for a note, at a gesture size of 1. The lower beak
   * of the Tripo penguin turns at the back of the mouth slit, so a small angle opens a long gape,
   * as a singing bird does. At 50°, the long lower beak hung down as a wide hinge.
   */
  jaw: 20 * MathUtils.DEG2RAD,
  /**
   * The neck and the head lift this far in a phrase, as a real choir singer lifts the head a
   * little to sing and keeps it still on each note. The lift rises in {@link liftRiseSec} before
   * the phrase and falls in {@link liftFadeSec} after it. A lift of 15° that followed the jaw
   * turned the head 17° in 0.09 s at each note.
   */
  headLift: 4 * MathUtils.DEG2RAD,
  liftRiseSec: 0.8,
  liftFadeSec: 1.5,
  /**
   * The spine leans back by this angle at the top of the breath in before a phrase, at an
   * amplitude of 1, and the chest rises with it. The breath in takes 0.4 s and ends at the first
   * note. The breath out lasts the phrase, but at least 1 s.
   */
  breath: 4 * MathUtils.DEG2RAD,
  inhaleSec: 0.4,
  exhaleSec: 1,
  /**
   * The fastest turn of the jaw as it opens, in radians each second: 5.3° in a frame of 1/30 s.
   * A jaw that opened in 0.1 s moved up to 15° in one frame.
   */
  openRate: 160 * MathUtils.DEG2RAD,
  /**
   * The fastest turn of the jaw as it closes, in radians each second: 9° in a frame of 1/30 s. The
   * jaw closes faster than it opens, so that it closes in a short rest.
   */
  closeRate: 270 * MathUtils.DEG2RAD,
  /**
   * The part of the opening that is done at the note start. The opening goes on after the start,
   * so that the jaw opens just before the voice, as a real singer opens the mouth for the vowel.
   * When the jaw opened fully before the start at the open rate, the beak was 15° open 0.4 s
   * before the sound.
   */
  openShare: 0.65,
  /** After a short rest, the jaw starts to open at least this time before the note. */
  leadMinSec: 0.04,
  /** A rest shorter than this is legato: the jaw closes only to {@link dip} and opens again. */
  legatoSec: 0.1,
  /** In a legato, the jaw starts to close at most this time before the next note. */
  dipSec: 0.2,
  /** In a legato, an open jaw closes to this part of its opening and opens again. */
  dip: 0.5,
  /**
   * On a held note, the jaw closes by this part of its opening, eased over the hold, as a singer
   * relaxes the jaw a little on a sustained vowel. No source gives the part.
   */
  settle: 0.12,
  /** A hold of at least this time closes the jaw by the full {@link settle}, in seconds. */
  settleSec: 1,
  /**
   * The chest turns this far to each side in a phrase, at a gesture size of 1. Neighbor voices
   * (seats) turn to opposite sides. With 3°, the singers move very little in 6 s.
   */
  sway: 6 * MathUtils.DEG2RAD,
  /** The chest turns to one side in this number of pulses of the felt pulse (design 5.1). */
  swayPulses: 2,
  /** The sway rises in this time before a phrase, and fades in this time after it. */
  swayRiseSec: 0.4,
  swayFadeSec: 1,
} as const;

/**
 * The note data of a singer. Times are in seconds, openings are in radians, and `openStarts` is
 * sorted.
 */
export interface ChoirTrack {
  readonly openStarts: Float64Array;
  /** It can be after the note start. */
  readonly openEnds: Float64Array;
  /** The opening when the jaw starts to open for each note, from the note before. */
  readonly bases: Float64Array;
  readonly opens: Float64Array;
  /** The opening at the end of the hold of each note ({@link CHOIR_MOTION.settle}). */
  readonly helds: Float64Array;
  readonly closeStarts: Float64Array;
  readonly closeEnds: Float64Array;
  /** The opening at the end of the close after each note: 0 when it fully closes. */
  readonly lows: Float64Array;
  readonly starts: Float64Array;
  readonly ends: Float64Array;
  readonly phraseStarts: Float64Array;
  readonly phraseEnds: Float64Array;
  readonly phraseGestures: Float64Array;
  /** The values of the phrases that {@link choirStateAt} mixes: the gesture sizes. */
  readonly phraseValues: readonly Float64Array[];
}

/**
 * Gives the time of a smoothstep over `angle` (in radians) at `rate` (in radians each second).
 * A smoothstep turns 1.5 times faster than its mean speed at its middle.
 */
function stepTime(angle: number, rate: number): number {
  return (1.5 * Math.abs(angle)) / rate;
}

function easeOver(from: number, to: number, start: number, end: number, time: number): number {
  return end > start ? from + (to - from) * smoothstep((time - start) / (end - start)) : to;
}

/**
 * Calculates the note data of a singer (design 5.3). Notes that start within 50 ms of each other
 * count as one note, and rests of at least 0.5 s end a phrase.
 */
export function buildChoirTrack(
  notes: readonly PlayerNote[],
  loudness: readonly number[],
  amplitude: number,
): ChoirTrack {
  const m = CHOIR_MOTION;
  const sung = groupChords(notes, loudness);
  const notesSung = sung.length;
  const opens = Float64Array.from(sung, (g) => m.jaw * gestureSize(g.loudness, amplitude));
  const openStarts = new Float64Array(notesSung);
  const openEnds = new Float64Array(notesSung);
  const bases = new Float64Array(notesSung);
  const closeStarts = new Float64Array(notesSung);
  const closeEnds = new Float64Array(notesSung);
  const lows = new Float64Array(notesSung);
  const helds = new Float64Array(notesSung);
  for (const [i, g] of sung.entries()) {
    const open = opens[i] ?? 0;
    const base = lows[i - 1] ?? 0;
    const opening = stepTime(open - base, m.openRate);
    const openStart = Math.max(closeEnds[i - 1] ?? -Infinity, g.start - m.openShare * opening);
    const openEnd = openStart + opening;
    const next = sung[i + 1];
    const legato = next !== undefined && next.start - g.end < m.legatoSec;
    const closeStart = Math.max(openEnd, legato ? Math.min(g.end, next.start - m.dipSec) : g.end);
    // A legato dip closes at the open rate, so that its turn from the close to the opening is
    // not sudden.
    const rate = legato ? m.openRate : m.closeRate;
    const held = open * (1 - m.settle * Math.min(1, (closeStart - openEnd) / m.settleSec));
    const room = next ? next.start - m.leadMinSec - closeStart : Infinity;
    const floor = legato ? m.dip * Math.min(open, opens[i + 1] ?? 0) : 0;
    const low = room > 0 ? Math.min(held, Math.max(floor, held - room * (rate / 1.5))) : held;
    openStarts[i] = openStart;
    openEnds[i] = openEnd;
    bases[i] = base;
    helds[i] = held;
    closeStarts[i] = closeStart;
    closeEnds[i] = closeStart + stepTime(held - low, rate);
    lows[i] = low;
  }
  const phrases = joinSpans(sung, PHRASE_GAP_SEC);
  const gestureOf = (first: number, count: number): number => {
    const loudest = Math.max(...sung.slice(first, first + count).map((g) => g.loudness));
    return gestureSize(loudest, amplitude);
  };
  const phraseGestures = Float64Array.from(phrases, (p) => gestureOf(p.first, p.count));
  return {
    openStarts,
    openEnds,
    bases,
    opens,
    helds,
    closeStarts,
    closeEnds,
    lows,
    starts: Float64Array.from(sung, (g) => g.start),
    ends: Float64Array.from(sung, (g) => g.end),
    phraseStarts: Float64Array.from(phrases, (p) => p.start),
    phraseEnds: Float64Array.from(phrases, (p) => p.end),
    phraseGestures,
    phraseValues: [phraseGestures],
  };
}

export interface ChoirState {
  /** In radians. */
  jaw: number;
  /** The gesture size times the envelope of the phrase. */
  sway: number;
  /** From 0 to 1: 1 at the start of a phrase, after the breath in. */
  breath: number;
  /** From 0 to 1 (`CHOIR_MOTION.headLift`). */
  lift: number;
}

export function createChoirState(): ChoirState {
  return { jaw: 0, sway: 0, breath: 0, lift: 0 };
}

function swayFade(time: number, end: number): number {
  return 1 - smoothstep((time - end) / CHOIR_MOTION.swayFadeSec);
}

function liftFade(time: number, end: number): number {
  return 1 - smoothstep((time - end) / CHOIR_MOTION.liftFadeSec);
}

function exhale(time: number, end: number, start: number): number {
  return 1 - smoothstep((time - start) / Math.max(CHOIR_MOTION.exhaleSec, end - start));
}

const swayMix = createSpanMix(1);

/**
 * Calculates the jaw, the sway, the breath, and the head lift of a singer at a song time (design
 * 5.3).
 */
export function choirStateAt(track: ChoirTrack, time: number, out: ChoirState): void {
  const i = lastAtOrBefore(track.openStarts, time);
  const openStart = track.openStarts[i];
  const open = track.opens[i] ?? 0;
  const closeStart = track.closeStarts[i] ?? 0;
  if (openStart === undefined) {
    out.jaw = 0;
  } else if (time < closeStart) {
    const openEnd = track.openEnds[i] ?? 0;
    out.jaw =
      time < openEnd
        ? easeOver(track.bases[i] ?? 0, open, openStart, openEnd, time)
        : easeOver(open, track.helds[i] ?? open, openEnd, closeStart, time);
  } else {
    const held = track.helds[i] ?? open;
    out.jaw = easeOver(held, track.lows[i] ?? 0, closeStart, track.closeEnds[i] ?? 0, time);
  }
  // Where one phrase fades out and the next one rises, the size of each phrase counts with its
  // envelope as its weight, so that the size of the sway has no step.
  spanMix(
    track.phraseStarts,
    track.phraseEnds,
    time,
    CHOIR_MOTION.swayRiseSec,
    swayFade,
    track.phraseValues,
    swayMix,
  );
  out.sway = swayMix.weight * (swayMix.values[0] ?? 0);
  out.lift = spanEnvelope(
    track.phraseStarts,
    track.phraseEnds,
    time,
    CHOIR_MOTION.liftRiseSec,
    liftFade,
  ).weight;
  out.breath = spanEnvelope(
    track.phraseStarts,
    track.phraseEnds,
    time,
    CHOIR_MOTION.inhaleSec,
    exhale,
  ).weight;
}
