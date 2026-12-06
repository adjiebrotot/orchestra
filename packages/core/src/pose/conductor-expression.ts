import { MathUtils } from 'three';

import type { Beat, PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import type { BatonState } from './conductor-notes.ts';
import { beatLevels, limitRate, meanIn, rampOf, valueAt } from './conductor-left.ts';
import { smoothstep } from '../math.ts';

/**
 * The rules that read the expression of the conductor from the score (design 5.4,
 * `docs/reference/conductor-technique.md`).
 */
const EXPRESSION_RULES = {
  /** The level at a beat is the mean of the beat levels within this time before and after it. */
  levelSec: 1,
  /** The soft weight is 0 at this level and 1 at `softTo`. */
  softFrom: 0.45,
  softTo: 0.15,
  /** The loud weight is 0 at this level and 1 at `loudTo`. */
  loudFrom: 0.6,
  loudTo: 0.9,
  /**
   * The trend at a beat compares the mean level of this time after it with this time before it.
   * A crescendo starts to show at the trend `riseFrom`, and shows fully at `riseTo`.
   */
  trendSec: 2,
  riseFrom: 0.06,
  riseTo: 0.2,
  /** The soft, the loud, and the crescendo weights change by at most this much in 1 s. */
  maxRate: 1,
  /**
   * The legato index of a beat is the mean length of the notes that start in it, as a part of the
   * beat, with the square of the loudness as the weight. The stroke is legato above `legatoFrom`
   * and staccato below `staccatoTo`.
   */
  legatoFrom: 0.7,
  staccatoTo: 0.35,
  /**
   * The stroke of a beat is the mean of the beats within one beat, and at least this time, of it.
   */
  snapSec: 0.5,
  /** A note is on a beat when it starts this long before the beat or `onBeatAfterSec` after it. */
  onBeatBeforeSec: 0.03,
  onBeatAfterSec: 0.06,
  /** The onsets of a beat compare with the mean onsets of the beats in this time before it. */
  accentWindowSec: 2,
  /**
   * An accent starts to show at this ratio to the onsets before it, and shows fully at `accentTo`.
   */
  accentFrom: 1.3,
  accentTo: 2.2,
  /**
   * An accent also needs strong onsets: this part of the 95th percentile of the onsets of the song
   * starts to show it, and `accentTopTo` shows it fully.
   */
  accentTopFrom: 0.3,
  accentTopTo: 0.6,
  /** Two accents are at least this far apart. The larger stays. */
  accentGapSec: 0.75,
  /**
   * A phrase starts after a time with no note start of at least this part of a beat, and of at
   * least `phraseGapMinSec`.
   */
  phraseGapBeats: 0.9,
  phraseGapMinSec: 0.6,
  /** The breath of a phrase start that is not an accent. */
  phraseBreath: 0.6,
  minBreath: 0.15,
  /** Two breaths are at least this far apart. The larger breath stays. */
  breathGapSec: 4,
  /**
   * A climax is a downbeat with a level of at least `climaxLevel` that is at least `climaxRise`
   * above the lowest level of the time from `climaxBackSec` to 1 s before it.
   */
  climaxLevel: 0.85,
  climaxRise: 0.12,
  climaxBackSec: 6,
  /** Of the climax downbeats within this time, the downbeat with the largest rise wins. */
  climaxGroupSec: 4,
  /** A climax comes at least this long after the first beat. */
  climaxStartSec: 15,
  /** A piece has one climax for each this time of music, and at least one. */
  climaxEverySec: 80,
  /**
   * Two climaxes are at least this far apart, and the last one is this far before the final chord.
   */
  climaxGapSec: 20,
  /**
   * The final chord: the last start of notes in at least this part of the seats that sound until
   * the end of the sound, within `finalEndSec`, at least `finalMinSec` before the end.
   */
  finalShare: 0.4,
  finalEndSec: 0.15,
  finalMinSec: 1.5,
  /** The final chord starts at most this long before the end of the sound. */
  finalBackSec: 12,
} as const;

/**
 * The sizes and the times of the expression of the conductor (design 5.4). Angles are in
 * radians, lengths in meters, times in seconds. A forte is "more energetic" more than larger
 * (`conductor-technique.md`), so the loud passage changes the speed of the stroke and the body
 * more than the size of the beat.
 */
export const EXPRESSION_MOTION = {
  /** The gesture size of the baton grows by this part in a loud passage. */
  loudSize: 0.2,
  /** The gesture size of the baton shrinks by this part in a soft passage. */
  softSize: 0.3,
  /** In a crescendo, the gesture size grows by this part at the full trend. */
  riseSize: 0.25,
  /**
   * In a loud passage, a stroke takes this much more of the staccato form (`onStroke()` of
   * `conductor-notes.ts`), so a loud legato stroke has more energy and no click.
   */
  loudEnergy: 0.4,
  /** The beat of a loud passage is this much higher in the beat plane. */
  loudLift: 0.04,
  /** The beat of a soft passage is this much lower in the beat plane. */
  softDrop: 0.045,
  /** The forward lean of the upper body in a soft passage. */
  softLean: 7.5 * MathUtils.DEG2RAD,
  /** The head turns down this far in a soft passage. */
  softHead: 6 * MathUtils.DEG2RAD,
  /** In a soft passage, the left hand takes this weight of `LEFT_HAND_PLACES.fade`. */
  softPalm: 0.8,
  /** The knees bend so far that the hips drop this much in a soft passage. */
  softCrouch: 0.018,
  /** The upper body comes up by this angle in a loud passage. */
  loudLean: 2.25 * MathUtils.DEG2RAD,
  /** The head comes up this far in a loud passage. */
  loudHead: 3 * MathUtils.DEG2RAD,
  /**
   * In a crescendo, the chest opens back by this angle, the head comes up, and the shoulders rise.
   */
  riseLean: 1.5 * MathUtils.DEG2RAD,
  riseHead: 3 * MathUtils.DEG2RAD,
  riseShrug: 5 * MathUtils.DEG2RAD,
  /** The breath lifts the chest by this angle back and the head by `breathHead`. */
  breathLean: 3.75 * MathUtils.DEG2RAD,
  breathHead: 6 * MathUtils.DEG2RAD,
  breathShrug: 4 * MathUtils.DEG2RAD,
  /** The breath takes this part of the preparation before the entry: it starts earlier. */
  breathStart: 1.5,
  /** The preparation of a breath is the beat before the entry, within these limits. */
  breathPrepMinSec: 0.3,
  breathPrepMaxSec: 0.8,
  /** The chest comes down in this time after the entry. */
  breathReleaseSec: 0.4,
  /** The chest turns this part of the turn of a cue further toward the cued section. */
  cueTwist: 0.3,
  /**
   * A cue of the left hand takes away this part of a forward lean, so that the head stays clear of
   * the raised paw.
   */
  cueUpright: 0.6,
  /** An accent turns the head down by this angle and the upper body forward by `joltLean`. */
  joltHead: 9 * MathUtils.DEG2RAD,
  joltLean: 3 * MathUtils.DEG2RAD,
  joltShrug: 4 * MathUtils.DEG2RAD,
  /** The jolt starts this long before the beat, is at its peak this long after it, and decays. */
  joltLeadSec: 0.1,
  joltPeakSec: 0.03,
  joltDecaySec: 0.22,
  /** The knees dip so far that the hips drop this much on an accented downbeat. */
  dip: 0.03,
  /** An accent on another beat dips this part of the dip. */
  offbeatDip: 0.5,
  dipLeadSec: 0.15,
  dipPeakSec: 0.06,
  dipDecaySec: 0.4,
  /** At a climax, the upper body comes up by this angle and the head by `climaxHead`. */
  climaxLean: 4.5 * MathUtils.DEG2RAD,
  climaxHead: 10.5 * MathUtils.DEG2RAD,
  climaxShrug: 8 * MathUtils.DEG2RAD,
  /** At a climax, the tip of the baton goes this far out and up in the beat plane. */
  climaxOut: 0.45,
  climaxUp: 0.33,
  /** The beat pattern keeps this part of its motion at the peak of a climax. */
  climaxBeat: 0.2,
  climaxFallBeats: 2,
  /** On the final chord, the baton rises to its hold this much above its beat, in this time. */
  finalRise: 0.12,
  finalRiseSec: 0.5,
  /** On a short final chord, the baton stops at the beat of the chord in this time. */
  finalStopSec: 0.12,
  /** During the hold, the baton rises slowly by this much more, to sustain the sound. */
  finalSustain: 0.04,
  /** The cut-off: one circle of this radius, in this time before the end of the sound. */
  finalCircle: 0.07,
  finalCircleSec: 0.7,
  /** After the cut-off, the baton stops this much lower, in this time. */
  finalClose: 0.06,
  finalCloseSec: 0.2,
  /** On the final chord, the body takes this part of the climax pose. */
  finalBody: 0.6,
} as const;

/** The final chord of a score (design 5.4). */
interface FinalChord {
  /** In song seconds. */
  readonly startSec: number;
  /** The end of the sound, in song seconds: the cut-off. */
  readonly endSec: number;
  readonly beatSec: number;
  /**
   * True for a chord held at least `finalMinSec`: the baton holds it and makes the circle of the
   * release. A short final chord stops the baton at its beat, with no hold.
   */
  readonly held: boolean;
}

/**
 * The expression data of the conductor (design 5.4). Weights are from 0 to 1, times are in
 * seconds, and the time arrays are sorted.
 */
export interface ExpressionTrack {
  readonly beats: Float64Array;
  readonly soft: Float32Array;
  readonly loud: Float32Array;
  readonly rise: Float32Array;
  /** 0 is legato, and 1 is staccato, for the stroke from each beat to the next. */
  readonly snap: Float32Array;
  readonly accent: Float32Array;
  /** The accent, less on a beat that is not a downbeat. */
  readonly dip: Float32Array;
  readonly breaths: Float64Array;
  readonly breathSizes: Float32Array;
  readonly breathPreps: Float32Array;
  readonly climaxes: Float64Array;
  readonly climaxBeats: Float32Array;
  readonly climaxBars: Float32Array;
  readonly final: FinalChord | null;
}

/** The expression of the conductor at one time (design 5.4). Weights are from 0 to 1. */
export interface ExpressionState {
  /** The forward lean of the upper body, in radians. */
  lean: number;
  /** The upward turn of the head, in radians. */
  head: number;
  /** The drop of the hips from a bend of the knees, in meters. */
  drop: number;
  climax: number;
  final: number;
  /** The weight of a held final chord: 0 for a short final chord. */
  hold: number;
  /** The close of the left hand at the final cut-off. */
  close: number;
  soft: number;
  rise: number;
  loud: number;
  /** The turn of each clavicle, in radians. */
  shrug: number;
}

export function createExpressionState(): ExpressionState {
  return {
    lean: 0,
    head: 0,
    drop: 0,
    climax: 0,
    final: 0,
    hold: 0,
    close: 0,
    soft: 0,
    rise: 0,
    loud: 0,
    shrug: 0,
  };
}

/**
 * Gives the onset strength of each beat: the root of the sum of the squares of the loudness of
 * the notes that start on it.
 */
function onsetsOf(
  beats: Float64Array,
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
): Float32Array {
  const r = EXPRESSION_RULES;
  const energy = new Float64Array(beats.length);
  for (const [i, note] of notes.entries()) {
    const k = lastAtOrBefore(beats, note.startSec + r.onBeatBeforeSec);
    const beat = beats[k];
    if (beat !== undefined && note.startSec <= beat + r.onBeatAfterSec) {
      energy[k] = (energy[k] ?? 0) + (loudness[i] ?? 0) ** 2;
    }
  }
  return Float32Array.from(energy, Math.sqrt);
}

/** Gives the accent of each beat, from 0 to 1: strong onsets, well above the onsets before. */
function accentsOf(beats: Float64Array, onsets: Float32Array): Float32Array {
  const r = EXPRESSION_RULES;
  const strong = Array.from(onsets)
    .filter((o) => o > 0)
    .toSorted((a, b) => a - b);
  const top = strong[Math.floor((strong.length - 1) * 0.95)] ?? Infinity;
  const accents = Float32Array.from(beats, (time, k) => {
    const onset = onsets[k] ?? 0;
    const before = meanIn(beats, onsets, time - r.accentWindowSec, time - 1e-6);
    if (before === null) {
      return 0;
    }
    const ratio = onset / Math.max(before, 1e-3);
    return (
      rampOf(ratio, r.accentFrom, r.accentTo) * rampOf(onset / top, r.accentTopFrom, r.accentTopTo)
    );
  });
  // Of two accents within `accentGapSec`, the larger stays, so that the head does not jolt on
  // each beat of a run of strong chords.
  for (const k of Array.from(accents.keys()).toSorted(
    (a, b) => (accents[b] ?? 0) - (accents[a] ?? 0),
  )) {
    const value = accents[k] ?? 0;
    if (value <= 0) {
      continue;
    }
    for (
      let j = k + 1;
      j < beats.length && (beats[j] ?? 0) - (beats[k] ?? 0) < r.accentGapSec;
      j++
    ) {
      if ((accents[j] ?? 0) <= value) {
        accents[j] = 0;
      }
    }
    for (let j = k - 1; j >= 0 && (beats[k] ?? 0) - (beats[j] ?? 0) < r.accentGapSec; j--) {
      if ((accents[j] ?? 0) < value) {
        accents[j] = 0;
      }
    }
  }
  return accents;
}

/**
 * Gives the staccato weight of the stroke from each beat to the next, from 0 to 1, from the
 * legato index of the notes that start in the beat.
 */
function snapsOf(
  beats: Float64Array,
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
): Float32Array {
  const r = EXPRESSION_RULES;
  const sum = new Float64Array(beats.length);
  const weight = new Float64Array(beats.length);
  for (const [i, note] of notes.entries()) {
    const k = Math.max(0, lastAtOrBefore(beats, note.startSec + r.onBeatBeforeSec));
    const start = beats[k] ?? 0;
    const end = beats[k + 1] ?? start + (k > 0 ? start - (beats[k - 1] ?? 0) : 0.5);
    const w = (loudness[i] ?? 0) ** 2;
    sum[k] = (sum[k] ?? 0) + w * Math.min(1, (note.endSec - note.startSec) / (end - start));
    weight[k] = (weight[k] ?? 0) + w;
  }
  const snaps = Float32Array.from(sum, (s, k) => {
    const w = weight[k] ?? 0;
    // A beat with no note start keeps the stroke of the beat before it.
    return w > 0 ? rampOf(s / w, r.legatoFrom, r.staccatoTo) : -1;
  });
  for (let k = 0; k < snaps.length; k++) {
    if ((snaps[k] ?? 0) < 0) {
      snaps[k] = k > 0 ? (snaps[k - 1] ?? 0) : 0;
    }
  }
  return snaps;
}

interface Breaths {
  /** In song seconds, sorted. */
  readonly times: number[];
  /** From 0 to 1. */
  readonly sizes: number[];
  /** In seconds. */
  readonly preps: number[];
}

/**
 * Finds the entries that get a breath (design 5.4): the first beat, the starts of phrases after a
 * time with no note start, and the accents. Of two breaths within `breathGapSec`, the larger
 * stays.
 */
function findBreaths(
  beats: Float64Array,
  starts: Float64Array,
  onsets: Float32Array,
  accents: Float32Array,
): Breaths {
  const r = EXPRESSION_RULES;
  const m = EXPRESSION_MOTION;
  const times: number[] = [];
  const sizes: number[] = [];
  const preps: number[] = [];
  for (const [k, time] of beats.entries()) {
    if ((onsets[k] ?? 0) <= 0) {
      continue;
    }
    const beatSec = k > 0 ? time - (beats[k - 1] ?? 0) : (beats[1] ?? time + 0.5) - time;
    const gap = Math.max(r.phraseGapMinSec, r.phraseGapBeats * beatSec);
    const before = starts[lastAtOrBefore(starts, time - r.onBeatBeforeSec - 1e-6)] ?? -Infinity;
    let size = accents[k] ?? 0;
    if (times.length === 0 || time - before >= gap) {
      size = Math.max(size, times.length === 0 ? 1 : r.phraseBreath);
    }
    if (size < r.minBreath) {
      continue;
    }
    const prep = MathUtils.clamp(beatSec, m.breathPrepMinSec, m.breathPrepMaxSec);
    const last = times.length - 1;
    if (last >= 0 && time - (times[last] ?? 0) < r.breathGapSec) {
      if (size > (sizes[last] ?? 0) && last > 0) {
        times[last] = time;
        sizes[last] = size;
        preps[last] = prep;
      }
      continue;
    }
    times.push(time);
    sizes.push(size);
    preps.push(prep);
  }
  return { times, sizes, preps };
}

/**
 * Finds the beat indices of the climaxes of a score, sorted (design 5.4): a loud downbeat after a
 * rise of the level. Of the climax downbeats within `climaxGroupSec`, the largest rise wins; at
 * most one stays for each `climaxEverySec`, at least `climaxGapSec` apart.
 */
function findClimaxes(
  beats: readonly Beat[],
  times: Float64Array,
  levels: Float32Array,
  finalSec: number,
): number[] {
  const r = EXPRESSION_RULES;
  const first = times[0] ?? 0;
  const groups: { k: number; gain: number }[] = [];
  for (const [k, beat] of beats.entries()) {
    const time = beat.timeSec;
    // A climax needs a build, so the first part of a piece has none.
    if (
      beat.indexInBar !== 0 ||
      time - first < r.climaxStartSec ||
      time > finalSec - r.climaxGapSec
    ) {
      continue;
    }
    const level = levels[k] ?? 0;
    let low = Infinity;
    for (
      let j = lastAtOrBefore(times, time - 1);
      j >= 0 && (times[j] ?? 0) >= time - r.climaxBackSec;
      j--
    ) {
      low = Math.min(low, levels[j] ?? 0);
    }
    const gain = level - low;
    if (level < r.climaxLevel || gain < r.climaxRise) {
      continue;
    }
    const last = groups.at(-1);
    if (last && time - (times[last.k] ?? 0) <= r.climaxGroupSec) {
      if (gain > last.gain) {
        groups[groups.length - 1] = { k, gain };
      }
      continue;
    }
    groups.push({ k, gain });
  }
  const count = Math.max(1, Math.round(((times.at(-1) ?? first) - first) / r.climaxEverySec));
  const found: number[] = [];
  for (const group of groups.toSorted((a, b) => b.gain - a.gain)) {
    const time = times[group.k] ?? 0;
    if (
      found.length < count &&
      found.every((k) => Math.abs((times[k] ?? 0) - time) >= r.climaxGapSec)
    ) {
      found.push(group.k);
    }
  }
  return found.toSorted((a, b) => a - b);
}

/**
 * Finds the final chord of a score (design 5.4): the last start of notes in at least `finalShare`
 * of the seats that sound until the end of the sound.
 */
export function findFinal(
  notes: readonly PlayerNote[],
  times: Float64Array,
  seatCount: number,
): FinalChord | null {
  const r = EXPRESSION_RULES;
  let end = -Infinity;
  for (const note of notes) {
    end = Math.max(end, note.endSec);
  }
  let i = notes.length - 1;
  while (i >= 0) {
    const start = notes[i]?.startSec ?? 0;
    if (start < end - r.finalBackSec) {
      break;
    }
    const seats = new Set<number>();
    while (i >= 0 && (notes[i]?.startSec ?? 0) >= start - r.onBeatBeforeSec) {
      const note = notes[i];
      if (note && note.endSec >= end - r.finalEndSec) {
        seats.add(note.seatIndex);
      }
      i--;
    }
    if (seats.size >= r.finalShare * seatCount) {
      const k = Math.max(0, lastAtOrBefore(times, start + r.onBeatBeforeSec));
      const beatSec = (times[k + 1] ?? end) - (times[k] ?? start);
      return { startSec: start, endSec: end, beatSec, held: end - start >= r.finalMinSec };
    }
  }
  return null;
}

/** Calculates the expression data of the conductor for a score (design 5.4). */
export function buildExpressionTrack(
  beats: readonly Beat[],
  notes: readonly PlayerNote[],
  loudness: ArrayLike<number>,
  seatCount: number,
): ExpressionTrack {
  const r = EXPRESSION_RULES;
  const times = Float64Array.from(beats, (b) => b.timeSec);
  const raw = beatLevels(times, notes, loudness);
  const levels = Float32Array.from(
    times,
    (time) => meanIn(times, raw, time - r.levelSec, time + r.levelSec) ?? 0,
  );
  const soft = Float32Array.from(levels, (l) => rampOf(l, r.softFrom, r.softTo));
  const loud = Float32Array.from(levels, (l) => rampOf(l, r.loudFrom, r.loudTo));
  const rise = Float32Array.from(times, (time) => {
    const before = meanIn(times, raw, time - r.trendSec, time);
    const after = meanIn(times, raw, time + 1e-9, time + r.trendSec);
    return before === null || after === null ? 0 : rampOf(after - before, r.riseFrom, r.riseTo);
  });
  const onsets = onsetsOf(times, notes, loudness);
  const accent = accentsOf(times, onsets);
  const strokes = snapsOf(times, notes, loudness);
  // The stroke follows the notes of about one beat on each side, so that a single short note does
  // not change the style of a legato passage.
  const snap = Float32Array.from(times, (time, k) => {
    const side = Math.max(r.snapSec, (times[k + 1] ?? time) - time);
    return Math.max(meanIn(times, strokes, time - side, time + side) ?? 0, accent[k] ?? 0);
  });
  const dip = Float32Array.from(beats, (beat, k) => {
    const a = accent[k] ?? 0;
    return beat.indexInBar === 0 ? a : a * EXPRESSION_MOTION.offbeatDip;
  });
  const starts = Float64Array.from(notes, (n) => n.startSec);
  const breaths = findBreaths(times, starts, onsets, accent);
  const final = findFinal(notes, times, seatCount);
  const climaxes = findClimaxes(beats, times, levels, final?.startSec ?? Infinity);
  const beatOf = (k: number): number => (times[k + 1] ?? (times[k] ?? 0) + 0.5) - (times[k] ?? 0);
  return {
    beats: times,
    soft: limitRate(times, soft, r.maxRate),
    loud: limitRate(times, loud, r.maxRate),
    rise: limitRate(times, rise, r.maxRate),
    snap,
    accent,
    dip,
    breaths: Float64Array.from(breaths.times),
    breathSizes: Float32Array.from(breaths.sizes),
    breathPreps: Float32Array.from(breaths.preps),
    climaxes: Float64Array.from(climaxes, (k) => times[k] ?? 0),
    climaxBeats: Float32Array.from(climaxes, beatOf),
    climaxBars: Float32Array.from(climaxes, (k) => beatOf(k) * (beats[k]?.beatsInBar ?? 1)),
    final,
  };
}

/**
 * Gives the size of a short motion around a beat, from 0 to 1: it rises from `lead` before the
 * beat to its peak at `peak` after the beat, then decays in `decay`.
 */
function pulseOf(delta: number, lead: number, peak: number, decay: number): number {
  if (delta < peak) {
    return smoothstep((delta + lead) / (lead + peak));
  }
  return 1 - smoothstep((delta - peak) / decay);
}

/** Gives the largest pulse of the beats near `time`, from 0 to 1, each scaled by its value. */
function beatPulse(
  beats: Float64Array,
  values: Float32Array,
  time: number,
  lead: number,
  peak: number,
  decay: number,
): number {
  let out = 0;
  for (let k = lastAtOrBefore(beats, time + lead); k >= 0; k--) {
    const delta = time - (beats[k] ?? 0);
    if (delta > peak + decay) {
      break;
    }
    out = Math.max(out, (values[k] ?? 0) * pulseOf(delta, lead, peak, decay));
  }
  return out;
}

/** Gives the breath of the conductor at `time`, from 0 to 1 (design 5.4). */
function breathAt(track: ExpressionTrack, time: number): number {
  const m = EXPRESSION_MOTION;
  const k = lastAtOrBefore(track.breaths, time);
  let out = 0;
  if (k >= 0) {
    const delta = time - (track.breaths[k] ?? 0);
    out = (track.breathSizes[k] ?? 0) * (1 - smoothstep(delta / m.breathReleaseSec));
  }
  const next = track.breaths[k + 1];
  if (next !== undefined) {
    const prep = track.breathPreps[k + 1] ?? m.breathPrepMinSec;
    const start = next - m.breathStart * prep;
    const rise = smoothstep((time - start) / (next - 0.1 * prep - start));
    out = Math.max(out, (track.breathSizes[k + 1] ?? 0) * rise);
  }
  return out;
}

/**
 * Gives the weight of the open arms of a climax at `time`, from 0 to 1 (design 5.4): the arms
 * open in the preparation, stay open for one bar, and close in `climaxFallBeats` beats.
 */
function climaxAt(track: ExpressionTrack, time: number): number {
  const m = EXPRESSION_MOTION;
  const k = lastAtOrBefore(track.climaxes, time + m.breathPrepMaxSec);
  const at = track.climaxes[k];
  if (at === undefined) {
    return 0;
  }
  const beat = track.climaxBeats[k] ?? 0.5;
  const prep = MathUtils.clamp(beat, m.breathPrepMinSec, m.breathPrepMaxSec);
  const rise = smoothstep((time - at + prep) / prep);
  const fall =
    1 - smoothstep((time - at - (track.climaxBars[k] ?? beat)) / (m.climaxFallBeats * beat));
  return Math.min(rise, fall);
}

/**
 * Writes the expression of the conductor at a song time (design 5.4). The body does not sway to
 * the side with the beat or the bar: the stance stays grounded.
 */
export function expressionAt(track: ExpressionTrack, time: number, out: ExpressionState): void {
  const m = EXPRESSION_MOTION;
  const { beats } = track;
  const soft = valueAt(beats, track.soft, time);
  const loud = valueAt(beats, track.loud, time);
  const breath = breathAt(track, time);
  const jolt = beatPulse(beats, track.accent, time, m.joltLeadSec, m.joltPeakSec, m.joltDecaySec);
  const dip = beatPulse(beats, track.dip, time, m.dipLeadSec, m.dipPeakSec, m.dipDecaySec);
  const rise = valueAt(beats, track.rise, time);
  out.soft = soft;
  out.rise = rise;
  out.loud = loud;
  out.final = finalAt(track, time);
  out.hold = track.final?.held ? out.final : 0;
  out.climax = Math.max(climaxAt(track, time), m.finalBody * out.hold);
  out.close = 0;
  if (track.final) {
    const { endSec } = track.final;
    out.close = smoothstep(1 - (endSec - time) / m.finalCloseSec);
  }

  out.lean =
    m.softLean * soft -
    m.loudLean * loud -
    m.riseLean * rise -
    m.climaxLean * out.climax -
    m.breathLean * breath +
    m.joltLean * jolt;
  out.head =
    -m.softHead * soft +
    m.loudHead * loud +
    m.riseHead * rise +
    m.climaxHead * out.climax +
    m.breathHead * breath -
    m.joltHead * jolt;
  out.shrug = Math.max(
    m.riseShrug * rise,
    m.climaxShrug * out.climax,
    m.breathShrug * breath,
    m.joltShrug * jolt,
  );
  out.drop = m.softCrouch * soft + m.dip * dip;
}

function finalAt(track: ExpressionTrack, time: number): number {
  if (!track.final) {
    return 0;
  }
  const { startSec, held } = track.final;
  const m = EXPRESSION_MOTION;
  return smoothstep((time - startSec) / (held ? m.finalRiseSec : m.finalStopSec));
}

/**
 * Changes `baton` in place by the expression (design 5.4): opens at a climax, holds and circles
 * into the cut-off on a held final chord, and stops on a short final chord.
 */
export function expressBaton(
  track: ExpressionTrack,
  state: ExpressionState,
  time: number,
  chordPoint: BatonState | null,
  baton: BatonState,
): void {
  const m = EXPRESSION_MOTION;
  const open = Math.min(1, state.climax);
  const keep = 1 - (1 - m.climaxBeat) * open;
  baton.x = baton.x * keep + m.climaxOut * open;
  baton.y = baton.y * keep + m.climaxUp * open;

  const final = track.final;
  if (!final || !chordPoint || state.final <= 0) {
    return;
  }
  if (!final.held) {
    const y = chordPoint.y - m.finalClose * smoothstep((time - final.endSec) / m.finalCloseSec);
    baton.x += (chordPoint.x - baton.x) * state.final;
    baton.y += (y - baton.y) * state.final;
    return;
  }
  const holdSec = Math.max(0, final.endSec - m.finalCircleSec - final.startSec);
  const sustain = smoothstep((time - final.startSec) / Math.max(holdSec, 1e-3));
  let x = chordPoint.x + m.climaxOut * m.finalBody;
  let y = chordPoint.y + m.finalRise + m.finalSustain * sustain;
  const circle = (time - (final.endSec - m.finalCircleSec)) / m.finalCircleSec;
  if (circle > 0 && circle < 1) {
    // The circle starts and ends at its bottom, and turns to the right first, so that it comes
    // down into the end with its full speed.
    const turn = 2 * Math.PI * circle ** 1.3;
    x += m.finalCircle * Math.sin(turn);
    y += m.finalCircle * (1 - Math.cos(turn));
  }
  y -= m.finalClose * smoothstep((time - final.endSec) / m.finalCloseSec);
  baton.x += (x - baton.x) * state.final;
  baton.y += (y - baton.y) * state.final;
}
