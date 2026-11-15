import type { Beat, PlayerNote, Score, SectionId } from '../score/types.ts';

/** The levels of the game (design 2.9). */
export const LEVELS = ['easy', 'medium', 'hard'] as const;

/** One level of the game. */
export type Level = (typeof LEVELS)[number];

/** The number of lanes of the game (design 2.9). Each level uses all of them. */
export const LANE_COUNT = 4;

/** The rules of the chart of one level (design 2.9). */
interface LevelRules {
  /** The least time between two kept moments, in song seconds. */
  readonly minGapSec: number;
  /** The least length of a hold note, in song seconds. A shorter note is a tap. */
  readonly holdMinSec: number;
  /** True if a moment with a wide span of pitches gives a chord of two lanes. */
  readonly chords: boolean;
}

/** The rules of each level (design 2.9). */
export const LEVEL_RULES: Readonly<Record<Level, LevelRules>> = {
  easy: { minGapSec: 0.42, holdMinSec: 0.9, chords: false },
  medium: { minGapSec: 0.21, holdMinSec: 0.65, chords: false },
  hard: { minGapSec: 0.15, holdMinSec: 0.5, chords: true },
};

/** Notes that start within this time are one onset or one moment, in song seconds. */
const ONSET_JOIN_SEC = 0.035;

/** A note that starts this near to a beat is on the beat, in song seconds. */
const ON_BEAT_SEC = 0.05;

/** A seat that rested this long before an onset makes an entry there, in song seconds. */
const ENTRY_REST_SEC = 0.8;

/** The half width of the window of the pitch range of a lane, in song seconds (design 2.9). */
const RANGE_WINDOW_SEC = 4;

/** The least pitch span of a chord of two lanes, in semitones. */
const CHORD_MIN_SPAN = 3;

/** A hold ends this much before the next moment, in song seconds, so that the user can release. */
const HOLD_GAP_SEC = 0.15;

/** A rest of this length or more ends a phrase, in song seconds. */
const PHRASE_REST_SEC = 0.9;

/** A phrase with more moments splits into parts of {@link PHRASE_SPLIT} moments. */
const PHRASE_MAX = 16;

/** The number of moments of each part of a long phrase. */
const PHRASE_SPLIT = 10;

/** A phrase with fewer moments cannot be a gold phrase. */
const GOLD_MIN = 4;

/** Each gold phrase follows this number of other phrases (design 2.9). */
const GOLD_EVERY = 4;

/** The index of the first gold phrase, so that the first one comes soon. */
const GOLD_FIRST = 1;

/** One note of the chart: a gem in one lane (design 2.9). */
export interface ChartNote {
  /** The song time of the note, in song seconds. */
  readonly timeSec: number;
  /** The lane, from 0 (left) to {@link LANE_COUNT} - 1 (right). */
  readonly lane: number;
  /** The end of a hold, in song seconds. It is `timeSec` for a tap note. */
  readonly endSec: number;
  /** True for a note of a gold phrase, which fills the spotlight (design 2.9). */
  readonly gold: boolean;
  /** The index of the moment of the note. The notes of one chord share it. */
  readonly onset: number;
  /** The seat that plays the note. The gem starts at its players (design 2.9). */
  readonly seatIndex: number;
}

/** One phrase of gold notes: the moments from `first` to `last`. */
export interface GoldPhrase {
  readonly first: number;
  readonly last: number;
}

/** The chart of a part at one level (design 2.9). */
export interface Chart {
  /** The seats of the part: one seat, or each seat of the whole orchestra. */
  readonly seats: readonly number[];
  readonly level: Level;
  /** Sorted by time, then by lane. */
  readonly notes: readonly ChartNote[];
  /** The number of moments: a chord is one moment. */
  readonly onsetCount: number;
  readonly goldPhrases: readonly GoldPhrase[];
}

/** One onset of a seat: the notes of the seat that start together. */
interface Onset {
  readonly seatIndex: number;
  readonly timeSec: number;
  /** The highest pitch: the melody of the onset. */
  readonly top: number;
  /** The lowest pitch. */
  readonly bottom: number;
  /** The end of the note of the highest pitch. */
  readonly endSec: number;
  /** True if the seat rested for {@link ENTRY_REST_SEC} before the onset. */
  readonly entry: boolean;
}

/** One moment of the part: the onsets of its seats that start together. */
interface Moment {
  readonly timeSec: number;
  /** The strength of the place in the bar: 2 on a downbeat, 1 on a beat, 0 off the beats. */
  readonly strength: number;
  readonly onsets: readonly Onset[];
}

/**
 * Gives the strength of a time in the bar: 2 on a downbeat, 1 on another beat, and 0 off the
 * beats.
 *
 * @param beats The beats of the score, sorted by time.
 * @param timeSec The time, in song seconds.
 * @returns The strength.
 */
function beatStrength(beats: readonly Beat[], timeSec: number): number {
  let low = 0;
  let high = beats.length - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if ((beats[mid]?.timeSec ?? 0) <= timeSec) {
      low = mid;
    } else {
      high = mid - 1;
    }
  }
  for (const beat of [beats[low], beats[low + 1]]) {
    if (beat && Math.abs(beat.timeSec - timeSec) <= ON_BEAT_SEC) {
      return beat.indexInBar === 0 ? 2 : 1;
    }
  }
  return 0;
}

/**
 * Joins the notes of one seat into onsets: the notes that start within {@link ONSET_JOIN_SEC}.
 *
 * @param notes The notes of the score, sorted by start.
 * @param seatIndex The seat.
 * @returns The onsets, sorted by time.
 */
function seatOnsets(notes: readonly PlayerNote[], seatIndex: number): Onset[] {
  const onsets: Onset[] = [];
  let group: PlayerNote[] = [];
  let lastEnd = -Infinity;
  const close = (): void => {
    const first = group[0];
    if (!first) {
      return;
    }
    let top = first;
    let bottom = first.pitch;
    let end = first.endSec;
    for (const note of group) {
      if (note.pitch > top.pitch) {
        top = note;
      }
      bottom = Math.min(bottom, note.pitch);
      end = Math.max(end, note.endSec);
    }
    onsets.push({
      seatIndex,
      timeSec: first.startSec,
      top: top.pitch,
      bottom,
      endSec: top.endSec,
      entry: first.startSec - lastEnd >= ENTRY_REST_SEC,
    });
    lastEnd = Math.max(lastEnd, end);
    group = [];
  };

  for (const note of notes) {
    if (note.seatIndex !== seatIndex) {
      continue;
    }
    const first = group[0];
    if (first && note.startSec - first.startSec > ONSET_JOIN_SEC) {
      close();
    }
    group.push(note);
  }
  close();
  return onsets;
}

/**
 * Joins the onsets of the seats of a part into moments: the onsets that start within
 * {@link ONSET_JOIN_SEC} of the first onset of the moment.
 *
 * @param score The score.
 * @param seats The seats of the part.
 * @returns The moments, sorted by time.
 */
function momentsOf(score: Score, seats: readonly number[]): Moment[] {
  const onsets = seats
    .flatMap((seatIndex) => seatOnsets(score.notes, seatIndex))
    .toSorted((a, b) => a.timeSec - b.timeSec || a.seatIndex - b.seatIndex);
  const moments: Moment[] = [];
  let group: Onset[] = [];
  const close = (): void => {
    const first = group[0];
    if (first) {
      moments.push({
        timeSec: first.timeSec,
        strength: beatStrength(score.beats, first.timeSec),
        onsets: group,
      });
    }
    group = [];
  };

  for (const onset of onsets) {
    const first = group[0];
    if (first && onset.timeSec - first.timeSec > ONSET_JOIN_SEC) {
      close();
    }
    group.push(onset);
  }
  close();
  return moments;
}

/**
 * Keeps the moments of a level: no two kept moments are nearer than the least gap. A later
 * moment that is stronger in the bar replaces the last kept moment when the gap to the moment
 * before that one allows it. Thus an easy chart keeps the notes on the beats.
 *
 * @param moments The moments, sorted by time.
 * @param minGapSec The least gap, in song seconds.
 * @returns The kept moments, sorted by time.
 */
function keepMoments(moments: readonly Moment[], minGapSec: number): Moment[] {
  const kept: Moment[] = [];
  for (const moment of moments) {
    const last = kept.at(-1);
    if (!last || moment.timeSec - last.timeSec >= minGapSec) {
      kept.push(moment);
      continue;
    }
    const before = kept.at(-2);
    const fits = !before || moment.timeSec - before.timeSec >= minGapSec;
    if (fits && moment.strength > last.strength) {
      kept[kept.length - 1] = moment;
    }
  }
  return kept;
}

/**
 * Gives the lead onset of each moment: the seat that the gem comes from (design 2.9). A seat
 * that makes an entry leads, because an entry is the cue of a section. Else the lead seat of the
 * moment before keeps the lead, so that a melody stays in one seat. Else the highest pitch leads.
 *
 * @param moments The kept moments.
 * @returns The lead onset of each moment.
 */
function leadOnsets(moments: readonly Moment[]): Onset[] {
  const leads: Onset[] = [];
  let lastSeat = -1;
  const highest = (onsets: readonly Onset[]): Onset | undefined =>
    onsets.reduce<Onset | undefined>(
      (best, onset) => (!best || onset.top > best.top ? onset : best),
      undefined,
    );
  for (const moment of moments) {
    const entries = moment.onsets.filter((onset) => onset.entry);
    const lead =
      highest(entries) ??
      moment.onsets.find((onset) => onset.seatIndex === lastSeat) ??
      highest(moment.onsets);
    if (lead) {
      leads.push(lead);
      lastSeat = lead.seatIndex;
    }
  }
  return leads;
}

/**
 * Gives the lane of each lead onset from the contour of the melody (design 2.9). The lane comes
 * from the place of the pitch in the range of the near onsets. Then a higher pitch than the onset
 * before moves at least one lane to the right, a lower pitch at least one lane to the left, and
 * the same pitch keeps the lane.
 *
 * @param onsets The lead onsets, sorted by time.
 * @returns The lane of each onset.
 */
function contourLanes(onsets: readonly Onset[]): number[] {
  const lanes: number[] = [];
  let start = 0;
  let end = 0;
  for (const [i, onset] of onsets.entries()) {
    while ((onsets[start]?.timeSec ?? Infinity) < onset.timeSec - RANGE_WINDOW_SEC) {
      start++;
    }
    while ((onsets[end]?.timeSec ?? Infinity) <= onset.timeSec + RANGE_WINDOW_SEC) {
      end++;
    }
    let low = onset.top;
    let high = onset.top;
    for (let j = start; j < end; j++) {
      const pitch = onsets[j]?.top ?? onset.top;
      low = Math.min(low, pitch);
      high = Math.max(high, pitch);
    }
    const place = high > low ? (onset.top - low) / (high - low) : 0.5;
    let lane = Math.round(place * (LANE_COUNT - 1));
    const before = onsets[i - 1];
    const beforeLane = lanes[i - 1];
    if (before && beforeLane !== undefined) {
      if (onset.top > before.top && lane <= beforeLane) {
        lane = Math.min(LANE_COUNT - 1, beforeLane + 1);
      } else if (onset.top < before.top && lane >= beforeLane) {
        lane = Math.max(0, beforeLane - 1);
      } else if (onset.top === before.top) {
        lane = beforeLane;
      }
    }
    lanes.push(lane);
  }
  return lanes;
}

/**
 * Splits the lead onsets into phrases at the rests, and splits a long phrase into parts.
 *
 * @param onsets The lead onsets, sorted by time.
 * @returns The first and the last moment of each phrase.
 */
function phrasesOf(onsets: readonly Onset[]): GoldPhrase[] {
  const phrases: GoldPhrase[] = [];
  let first = 0;
  const close = (last: number): void => {
    const count = last - first + 1;
    if (count <= PHRASE_MAX) {
      phrases.push({ first, last });
    } else {
      for (let part = first; part <= last; part += PHRASE_SPLIT) {
        phrases.push({ first: part, last: Math.min(last, part + PHRASE_SPLIT - 1) });
      }
    }
    first = last + 1;
  };

  for (let i = 1; i < onsets.length; i++) {
    const gap = (onsets[i]?.timeSec ?? 0) - (onsets[i - 1]?.endSec ?? 0);
    if (gap >= PHRASE_REST_SEC) {
      close(i - 1);
    }
  }
  if (onsets.length > 0) {
    close(onsets.length - 1);
  }
  return phrases;
}

/**
 * Gives the gold phrases (design 2.9): each {@link GOLD_EVERY}th phrase with at least
 * {@link GOLD_MIN} moments, from the phrase {@link GOLD_FIRST}.
 *
 * @param phrases The phrases.
 * @returns The gold phrases.
 */
function goldPhrasesOf(phrases: readonly GoldPhrase[]): GoldPhrase[] {
  const gold: GoldPhrase[] = [];
  let wait = GOLD_FIRST;
  for (const phrase of phrases) {
    if (phrase.last - phrase.first + 1 < GOLD_MIN) {
      continue;
    }
    if (wait === 0) {
      gold.push(phrase);
      wait = GOLD_EVERY - 1;
    } else {
      wait--;
    }
  }
  return gold;
}

/**
 * Gives the second onset of a chord on the hard level (design 2.9): on a beat, the lowest onset of
 * another seat, or the lowest note of the lead seat. A chord needs a span of
 * {@link CHORD_MIN_SPAN} semitones.
 *
 * @param moment The moment.
 * @param lead The lead onset of the moment.
 * @returns The seat of the second gem, or `null` for no chord.
 */
function chordSeat(moment: Moment, lead: Onset): number | null {
  let other: Onset | null = null;
  if (moment.strength > 0) {
    for (const onset of moment.onsets) {
      if (onset.seatIndex !== lead.seatIndex && (!other || onset.bottom < other.bottom)) {
        other = onset;
      }
    }
  }
  if (other && lead.top - other.bottom >= CHORD_MIN_SPAN) {
    return other.seatIndex;
  }
  const wide = moment.strength > 0 && lead.top - lead.bottom >= CHORD_MIN_SPAN;
  return wide ? lead.seatIndex : null;
}

/**
 * Makes the chart of a part at one level (design 2.9): one gem for each kept moment, from the
 * lead seat of the moment, and a second gem of a chord on the hard level. The chart is a
 * function of the score, so each file gives the same chart each time.
 *
 * @param score The score.
 * @param seats The seats of the part: one seat, or the seats of {@link seatChoices}.
 * @param level The level.
 * @returns The chart.
 */
export function buildChart(score: Score, seats: readonly number[], level: Level): Chart {
  const rules = LEVEL_RULES[level];
  const moments = keepMoments(momentsOf(score, seats), rules.minGapSec);
  const leads = leadOnsets(moments);
  const lanes = contourLanes(leads);
  const goldPhrases = goldPhrasesOf(phrasesOf(leads));
  const gold = new Uint8Array(leads.length);
  for (const phrase of goldPhrases) {
    gold.fill(1, phrase.first, phrase.last + 1);
  }

  const notes: ChartNote[] = [];
  for (const [i, lead] of leads.entries()) {
    const moment = moments[i];
    if (!moment) {
      continue;
    }
    const lane = lanes[i] ?? 0;
    const nextSec = moments[i + 1]?.timeSec ?? Infinity;
    const holdEnd = Math.min(lead.endSec, nextSec - HOLD_GAP_SEC);
    const endSec = holdEnd - lead.timeSec >= rules.holdMinSec ? holdEnd : lead.timeSec;
    const isGold = gold[i] === 1;
    const timeSec = moment.timeSec;
    notes.push({ timeSec, lane, endSec, gold: isGold, onset: i, seatIndex: lead.seatIndex });
    const second = rules.chords ? chordSeat(moment, lead) : null;
    if (second !== null) {
      const otherLane = lane <= 1 ? lane + 2 : lane - 2;
      notes.push({ timeSec, lane: otherLane, endSec, gold: isGold, onset: i, seatIndex: second });
    }
  }
  notes.sort((a, b) => a.timeSec - b.timeSec || a.lane - b.lane);
  return { seats, level, notes, onsetCount: leads.length, goldPhrases };
}

/** The sections that the game does not offer: the drums have no melody. */
const NO_MELODY: ReadonlySet<SectionId> = new Set(['sound-only', 'percussion']);

/** A seat with fewer moments on the medium level is not a seat of the game. */
const MIN_ONSETS = 24;

/** One part that the user can play (design 2.9). */
export interface PartChoice {
  /** The seats of the part. The whole orchestra has more than one. */
  readonly seats: readonly number[];
  /** From 1 (easy to play) to 5, from the moments per second of the medium chart. */
  readonly stars: number;
  /** The moments of the medium chart. */
  readonly onsets: number;
}

/** The moments per second of the medium chart that give one more star. */
const STARS_STEP = 0.85;

/**
 * Gives the stars of the moments of a medium chart.
 *
 * @param moments The kept moments.
 * @returns From 1 to 5.
 */
function starsOf(moments: readonly Moment[]): number {
  const first = moments[0]?.timeSec ?? 0;
  const last = moments.at(-1)?.timeSec ?? first;
  const rate = moments.length / Math.max(1, last - first);
  return Math.min(5, Math.max(1, Math.round(rate / STARS_STEP)));
}

/**
 * Gives the parts that the user can play (design 2.9): first the whole orchestra, then each seat
 * with a melody and enough notes, with their stars.
 *
 * @param score The score.
 * @returns The parts. With no seat to play, the list is empty.
 */
export function partChoices(score: Score): PartChoice[] {
  const minGap = LEVEL_RULES.medium.minGapSec;
  const seats: PartChoice[] = [];
  for (const [seatIndex, seat] of score.seats.entries()) {
    if (NO_MELODY.has(seat.section)) {
      continue;
    }
    const moments = keepMoments(momentsOf(score, [seatIndex]), minGap);
    if (moments.length >= MIN_ONSETS) {
      seats.push({ seats: [seatIndex], stars: starsOf(moments), onsets: moments.length });
    }
  }
  if (seats.length < 2) {
    return seats;
  }
  const all = seats.map((part) => part.seats[0] ?? 0);
  const moments = keepMoments(momentsOf(score, all), minGap);
  return [{ seats: all, stars: starsOf(moments), onsets: moments.length }, ...seats];
}
