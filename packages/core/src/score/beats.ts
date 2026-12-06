import type { TimeSignature, Timeline } from './timeline.ts';
import type { Beat } from './types.ts';

/** A conducted beat with its place in the bar, for the felt pulse (design 5.1). */
interface PlacedBeat {
  /** The beat, with no pulse yet. */
  readonly beat: Omit<Beat, 'pulse'>;
  /** The ticks from the downbeat of the bar to the beat. */
  readonly offset: number;
  /** The ticks of the bar. */
  readonly barTicks: number;
  /** The ticks of one conducted beat of the bar. */
  readonly beatTicks: number;
}

/** The pattern of the baton in a bar, and the number of conducted beats of the bar (design 5.4). */
interface BarPattern {
  readonly pattern: Beat['pattern'];
  readonly beatsInBar: number;
  /**
   * The beat units of each conducted beat, for a fast bar of another meter that a conductor
   * beats in groups of 2 and 3 (such as a 7/8 in 2 + 2 + 3), or undefined for equal beats.
   */
  readonly groups?: readonly number[];
}

/**
 * Gives the ticks from the downbeat of a bar to one of its conducted beats.
 *
 * @param groups The beat units of each beat, or undefined for equal beats.
 * @param index The place of the beat in the bar.
 * @param unitTicks The ticks of one beat unit.
 * @param beatTicks The ticks of one equal beat.
 * @returns The ticks.
 */
function groupOffset(
  groups: readonly number[] | undefined,
  index: number,
  unitTicks: number,
  beatTicks: number,
): number {
  if (!groups) {
    return index * beatTicks;
  }
  let units = 0;
  for (let k = 0; k < index; k++) {
    units += groups[k] ?? 0;
  }
  return units * unitTicks;
}

/**
 * Selects the pattern of a bar as {@link barPattern} does, and then makes sure that no conducted
 * beat of the bar is faster than {@link ONE_BEAT_TEMPO} (design 5.4). A tempo change in the bar can
 * make a beat shorter than the tempo of the downbeat gives. Then the bar takes the pattern of the
 * tempo of its shortest beat, which has a larger beat unit, as a conductor beats a bar that
 * speeds up in fewer beats.
 *
 * @param signature The time signature of the bar.
 * @param quarterTempo Quarter notes for each minute at the downbeat.
 * @param secondsOf Gives the song time of a tick.
 * @param bar The tick of the downbeat.
 * @param barTicks The ticks of the bar.
 * @returns The pattern and the number of conducted beats.
 */
function fittedPattern(
  signature: TimeSignature,
  quarterTempo: number,
  secondsOf: (tick: number) => number,
  bar: number,
  barTicks: number,
): BarPattern {
  const unitTicks = barTicks / signature.numerator;
  // The ticks of one quarter note.
  const quarterTicks = (unitTicks * signature.denominator) / 4;
  let tempo = quarterTempo;
  let found = barPattern(signature, tempo);
  // Each pass can only make the beat unit larger, so three passes are sufficient.
  for (let pass = 0; pass < 3; pass++) {
    const beatTicks = found.groups
      ? (found.groups[0] ?? 1) * unitTicks
      : barTicks / found.beatsInBar;
    // The quarter tempo of the fastest conducted beat of the bar.
    let fastest = tempo;
    for (let k = 0; k < found.beatsInBar; k++) {
      const from = groupOffset(found.groups, k, unitTicks, beatTicks);
      const to =
        k + 1 < found.beatsInBar
          ? groupOffset(found.groups, k + 1, unitTicks, beatTicks)
          : barTicks;
      const sec = secondsOf(bar + to) - secondsOf(bar + from);
      if (sec > 0) {
        fastest = Math.max(fastest, (60 * (to - from)) / quarterTicks / sec);
      }
    }
    if (fastest <= tempo) {
      return found;
    }
    tempo = fastest;
    found = barPattern(signature, tempo);
  }
  return found;
}

/**
 * The beat tempo from which a bar gets fewer conducted beats (design 5.4): a bar of 2/x gets one
 * beat, and a bar of 4/x gets two beats, as a conductor beats a fast 4/4 in 2 (alla breve). The
 * beat tempo counts the beat units (the denominator of the time signature) for each minute. A bar
 * of 4/x gets one beat from twice this tempo, and a bar of 12/8 gets two dotted beats from a
 * dotted tempo of this value. A triple bar has its own tempo ({@link ONE_BEAT_TRIPLE_TEMPO}).
 */
const ONE_BEAT_TEMPO = 168;

/**
 * The beat tempo from which a triple bar gets one conducted beat (design 5.4): a bar of 3/x, or a
 * bar of 9/8 in dotted beats. A conductor beats a fast waltz in 3/4 and a scherzo in 3/8 in one
 * (`conductor-technique.md`, section 1). Three beats in a bar look busy before two beats do, so
 * this tempo is lower than {@link ONE_BEAT_TEMPO}. At 140 beats for each minute, a Presto in 3/8
 * got three beats of 0.43 s in each bar.
 */
const ONE_BEAT_TRIPLE_TEMPO = 132;

/** The beat tempo from which a bar of 6/8 or 6/4 gets two dotted beats (design 5.4). */
const TWO_BEAT_TEMPO = 150;

/**
 * The most conducted beats of a file (design 3.3). A file with more is not valid for the app.
 * This limit keeps the cost of the beats in proportion to the size of the file.
 */
export const MAX_BEATS = 100_000;

/**
 * The highest tempo of the felt pulse, in pulses for each minute (design 5.1): the preferred
 * tempo of a listener. A song whose median conducted
 * beat is faster has a pulse of two or more conducted beats.
 */
const PULSE_TEMPO = 120;

/**
 * Builds the conducted beats of a file from its time signatures and its tempo map (design 5.4).
 * The first bar starts at tick 0, and each time signature starts a new bar. The tempo at the
 * downbeat of a bar selects the pattern of the bar ({@link fittedPattern}). The beats stop before
 * the end of the song. Then {@link markPulses} marks the beats of the felt pulse.
 *
 * A first bar that is shorter than the last conducted beat of the second bar is a short pickup.
 * Its conducted beats go, and the grid of the second bar continues back: one beat before the song
 * start, which the conductor gives at the end of the count-in, and the pickup sounds in it.
 *
 * @param timeline The time signatures, the tempo map, and the length of the file.
 * @returns The beats, sorted by time, or undefined for more than {@link MAX_BEATS} beats.
 */
export function buildBeats(timeline: Timeline): Beat[] | undefined {
  const { durationSec, tempoMap } = timeline;
  const signatures = timeline.timeSignatures;
  const placed: PlacedBeat[] = [];
  // The tick of the downbeat of the second bar: the end of the first bar.
  let secondBar = -1;
  for (const [s, signature] of signatures.entries()) {
    const endTick = signatures[s + 1]?.tick ?? Infinity;
    const barTicks = (signature.numerator * 4 * timeline.ticksPerQuarter) / signature.denominator;
    for (let bar = signature.tick; bar < endTick; bar += barTicks) {
      if (secondBar < 0) {
        secondBar = Math.min(bar + barTicks, endTick);
      }
      if (tempoMap.toSeconds(bar) >= durationSec) {
        return markPulses(placed);
      }
      const quarterTempo = 60_000_000 / tempoMap.tempoAt(bar);
      const { pattern, beatsInBar, groups } = fittedPattern(
        signature,
        quarterTempo,
        (tick) => tempoMap.toSeconds(tick),
        bar,
        barTicks,
      );
      const unitTicks = barTicks / signature.numerator;
      const beatTicks = groups ? (groups[0] ?? 1) * unitTicks : barTicks / beatsInBar;
      if (bar === secondBar) {
        // The last conducted beat of this bar, before its next downbeat.
        const lastOffset = groupOffset(groups, beatsInBar - 1, unitTicks, beatTicks);
        const lastTicks = barTicks - lastOffset;
        if (bar < lastTicks) {
          // A short pickup: its beats go, and one beat on the grid of this bar comes before
          // the song start, at the tempo of this downbeat.
          const tickSec = tempoMap.tempoAt(bar) / 1_000_000 / timeline.ticksPerQuarter;
          const timeSec = tempoMap.toSeconds(bar) - lastTicks * tickSec;
          const index = beatsInBar - 1;
          placed.length = 0;
          placed.push({
            beat: { timeSec, indexInBar: index, beatsInBar, pattern },
            offset: lastOffset,
            barTicks,
            beatTicks: lastTicks,
          });
        }
      }
      for (let indexInBar = 0; indexInBar < beatsInBar; indexInBar += 1) {
        const offset = groupOffset(groups, indexInBar, unitTicks, beatTicks);
        const timeSec = tempoMap.toSeconds(bar + offset);
        if (bar + offset >= endTick || timeSec >= durationSec) {
          break;
        }
        placed.push({
          beat: { timeSec, indexInBar, beatsInBar, pattern },
          offset,
          barTicks,
          beatTicks,
        });
        if (placed.length > MAX_BEATS) {
          return undefined;
        }
      }
    }
  }
  return markPulses(placed);
}

/**
 * Marks the beats of the felt pulse (design 5.1): the beats at which the sway of a player changes
 * its side. The median tempo of the conducted beats selects one pulse length for the whole song,
 * in ticks: the conducted beat of that tempo, times the smallest power of 2 that brings the tempo
 * to at most {@link PULSE_TEMPO}. Thus the pulse keeps its note value through a tempo change. In
 * a ritardando that changes the conducted pattern, the pulse slows down with the music, and it
 * does not double its speed with the new beats. A pulse starts at each beat whose place in its
 * bar is a multiple of the pulse length. A bar whose length is no multiple of it has one pulse,
 * at its downbeat.
 *
 * @param placed The conducted beats with their places, sorted by time.
 * @returns The beats, with the mark of the pulse.
 */
function markPulses(placed: readonly PlacedBeat[]): Beat[] {
  const tempos: { tempo: number; beatTicks: number }[] = [];
  for (let k = 1; k < placed.length; k++) {
    const gap = (placed[k]?.beat.timeSec ?? 0) - (placed[k - 1]?.beat.timeSec ?? 0);
    if (gap > 0) {
      tempos.push({ tempo: 60 / gap, beatTicks: placed[k - 1]?.beatTicks ?? 0 });
    }
  }
  const median = tempos.toSorted((a, b) => a.tempo - b.tempo)[Math.floor(tempos.length / 2)];
  // As in barPattern(), round to 0.01 BPM, because a file stores whole microseconds.
  const medianTempo = Math.round((median?.tempo ?? 0) * 100) / 100;
  let fold = 1;
  while (medianTempo / fold > PULSE_TEMPO) {
    fold *= 2;
  }
  const pulseTicks = fold * (median?.beatTicks ?? 1);

  return placed.map(({ beat, offset, barTicks }) => ({
    ...beat,
    pulse: isMultiple(barTicks, pulseTicks) ? isMultiple(offset, pulseTicks) : offset === 0,
  }));
}

/**
 * Tells if a number of ticks is a whole multiple of another, with a small tolerance, because a
 * beat of a bar can fall between two ticks.
 *
 * @param ticks The ticks.
 * @param unit The ticks of the unit, above 0.
 * @returns True for a whole multiple, 0 too.
 */
function isMultiple(ticks: number, unit: number): boolean {
  const ratio = ticks / unit;
  return Math.abs(ratio - Math.round(ratio)) < 1e-6;
}

/**
 * Gives the beat tempo of a bar: the beat units (the denominator of the time signature) for each
 * minute.
 *
 * @param signature The time signature of the bar.
 * @param quarterTempo Quarter notes for each minute.
 * @returns The beat tempo.
 */
function beatTempoOf(signature: TimeSignature, quarterTempo: number): number {
  // A file stores whole microseconds, so 168 BPM reads as 167.99997. Round to 0.01 BPM.
  return Math.round((quarterTempo * signature.denominator * 100) / 4) / 100;
}

/**
 * Selects the pattern of the conductor for a bar from its time signature and its tempo (the
 * table of design 5.4): the pattern of the meter ({@link meterPattern}), and groups of 2 and 3
 * beat units for a fast bar of another meter.
 *
 * @param signature The time signature of the bar.
 * @param quarterTempo Quarter notes for each minute at the downbeat.
 * @returns The pattern and the number of conducted beats.
 */
function barPattern(signature: TimeSignature, quarterTempo: number): BarPattern {
  const meter = meterPattern(signature, quarterTempo);
  const { numerator } = signature;
  // A conductor beats a fast bar of another meter in groups of 2 beat units, and the last group
  // of an odd meter has 3 (such as a 7/8 in 2 + 2 + 3).
  if (
    meter.pattern === 'generic' &&
    numerator >= 4 &&
    beatTempoOf(signature, quarterTempo) >= ONE_BEAT_TEMPO
  ) {
    const groups = Array.from({ length: Math.floor(numerator / 2) }, () => 2);
    groups[groups.length - 1] = 2 + (numerator % 2);
    return { pattern: 'generic', beatsInBar: groups.length, groups };
  }
  return meter;
}

/**
 * Selects the pattern of the meter for a bar from its time signature and its tempo at the
 * downbeat (design 5.4): the beats that a listener counts, each of one length. A fast bar of 2/x,
 * 3/x, 4/x, 6/x, 9/8, or 12/8 has fewer beats of a larger unit. A bar of another meter has one
 * beat for each beat unit.
 *
 * @param signature The time signature of the bar.
 * @param quarterTempo Quarter notes for each minute at the downbeat.
 * @returns The pattern and the number of beats.
 */
function meterPattern(signature: TimeSignature, quarterTempo: number): BarPattern {
  const { numerator, denominator } = signature;
  const beatTempo = beatTempoOf(signature, quarterTempo);
  if (numerator === 2 || numerator === 3) {
    return beatTempo >= (numerator === 3 ? ONE_BEAT_TRIPLE_TEMPO : ONE_BEAT_TEMPO)
      ? { pattern: 1, beatsInBar: 1 }
      : { pattern: numerator, beatsInBar: numerator };
  }
  if (numerator === 4) {
    if (beatTempo >= 2 * ONE_BEAT_TEMPO) {
      return { pattern: 1, beatsInBar: 1 };
    }
    return beatTempo >= ONE_BEAT_TEMPO
      ? { pattern: 2, beatsInBar: 2 }
      : { pattern: 4, beatsInBar: 4 };
  }
  if (numerator === 6 && (denominator === 8 || denominator === 4)) {
    return beatTempo >= TWO_BEAT_TEMPO
      ? { pattern: 2, beatsInBar: 2 }
      : { pattern: 6, beatsInBar: 6 };
  }
  // A bar of 9/8 or 12/8 has dotted beats of three beat units.
  if (numerator === 9 && denominator === 8) {
    return beatTempo / 3 >= ONE_BEAT_TRIPLE_TEMPO
      ? { pattern: 1, beatsInBar: 1 }
      : { pattern: 3, beatsInBar: 3 };
  }
  if (numerator === 12 && denominator === 8) {
    return beatTempo / 3 >= ONE_BEAT_TEMPO
      ? { pattern: 2, beatsInBar: 2 }
      : { pattern: 4, beatsInBar: 4 };
  }
  return { pattern: 'generic', beatsInBar: numerator };
}
