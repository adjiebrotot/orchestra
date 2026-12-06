import type { TimeSignature, Timeline } from './timeline.ts';
import type { Beat } from './types.ts';

interface PlacedBeat {
  readonly beat: Omit<Beat, 'pulse'>;
  /** In ticks from the downbeat of the bar. */
  readonly offset: number;
  readonly barTicks: number;
  readonly beatTicks: number;
}

interface BarPattern {
  readonly pattern: Beat['pattern'];
  readonly beatsInBar: number;
  /** Beat units of each conducted beat for grouped meters (such as 7/8 in 2 + 2 + 3). */
  readonly groups?: readonly number[];
}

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
 * Selects the pattern of a bar (design 5.4), re-fitting when a tempo change inside the bar makes
 * a conducted beat faster than {@link ONE_BEAT_TEMPO}.
 */
function fittedPattern(
  signature: TimeSignature,
  quarterTempo: number,
  secondsOf: (tick: number) => number,
  bar: number,
  barTicks: number,
): BarPattern {
  const unitTicks = barTicks / signature.numerator;
  const quarterTicks = (unitTicks * signature.denominator) / 4;
  let tempo = quarterTempo;
  let found = barPattern(signature, tempo);
  // Each pass can only make the beat unit larger, so three passes are sufficient.
  for (let pass = 0; pass < 3; pass++) {
    const beatTicks = found.groups
      ? (found.groups[0] ?? 1) * unitTicks
      : barTicks / found.beatsInBar;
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
 * The beat tempo (beat units for each minute) from which a bar gets fewer conducted beats
 * (design 5.4).
 */
const ONE_BEAT_TEMPO = 168;

/**
 * The beat tempo from which a triple bar (3/x or 9/8) gets one conducted beat (design 5.4,
 * `conductor-technique.md`, section 1). At 140 beats for each minute, a Presto in 3/8 got three
 * beats of 0.43 s in each bar.
 */
const ONE_BEAT_TRIPLE_TEMPO = 132;

/** The beat tempo from which a bar of 6/8 or 6/4 gets two dotted beats (design 5.4). */
const TWO_BEAT_TEMPO = 150;

/** The most conducted beats of a file (design 3.3). */
export const MAX_BEATS = 100_000;

/** The highest tempo of the felt pulse, in pulses for each minute (design 5.1). */
const PULSE_TEMPO = 120;

/**
 * Builds the conducted beats of a file, or `undefined` for more than {@link MAX_BEATS} beats
 * (design 5.4). A first bar shorter than the last beat of the second bar is replaced by one
 * upbeat before the song start on the grid of the second bar.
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
 * Marks the beats of the felt pulse (design 5.1) using one pulse length in ticks for the whole
 * song, so the pulse keeps its note value through a ritardando that changes the conducted pattern.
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

function isMultiple(ticks: number, unit: number): boolean {
  const ratio = ticks / unit;
  return Math.abs(ratio - Math.round(ratio)) < 1e-6;
}

function beatTempoOf(signature: TimeSignature, quarterTempo: number): number {
  // A file stores whole microseconds, so 168 BPM reads as 167.99997. Round to 0.01 BPM.
  return Math.round((quarterTempo * signature.denominator * 100) / 4) / 100;
}

/** Design 5.4. */
function barPattern(signature: TimeSignature, quarterTempo: number): BarPattern {
  const meter = meterPattern(signature, quarterTempo);
  const { numerator } = signature;
  // A fast bar of another meter groups into 2 beat units, with 3 in the last group when odd.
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

/** Design 5.4. */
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
