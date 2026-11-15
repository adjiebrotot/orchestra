import { LANE_COUNT } from './chart.ts';
import type { Chart } from './chart.ts';

/** The result of one note (design 2.9). */
export type Judgment = 'perfect' | 'great' | 'good' | 'miss';

/**
 * The half width of the time window of each hit result, in wall seconds (design 2.9). A tap
 * outside the window of `good` does not hit the note.
 */
export const WINDOWS_SEC = { perfect: 0.045, great: 0.09, good: 0.14 } as const;

/** The points of each result before the multiplier. */
const POINTS: Readonly<Record<Judgment, number>> = { perfect: 100, great: 70, good: 40, miss: 0 };

/** The weight of each result in the accuracy. */
const ACCURACY: Readonly<Record<Judgment, number>> = {
  perfect: 1,
  great: 0.75,
  good: 0.45,
  miss: 0,
};

/** The points of one second of a held hold note, before the multiplier. */
const HOLD_POINTS_PER_SEC = 60;

/** Each run of this many hits adds 1 to the multiplier. */
export const COMBO_STEP = 10;

/** The largest multiplier of the combo. The spotlight doubles it. */
export const MAX_MULTIPLIER = 4;

/** The spotlight that one gold phrase with no miss gives. A full meter is 1. */
const SPOTLIGHT_GAIN = 0.25;

/** The least spotlight that the user can start. */
export const SPOTLIGHT_MIN = 0.5;

/** The spotlight that a second of an active spotlight uses, in song seconds. */
const SPOTLIGHT_DRAIN_PER_SEC = SPOTLIGHT_GAIN / 3.2;

/** A release this near to the end of a hold note completes it, in song seconds. */
const HOLD_RELEASE_GRACE_SEC = 0.12;

/** The combos that show a banner (design 2.9). */
const COMBO_BANNERS: ReadonlySet<number> = new Set([25, 50, 100, 150, 200, 300, 400, 500]);

/** The state of a note in {@link Performance}. */
const PENDING = 0;

/** The code of each result in {@link Performance}, after {@link PENDING}. */
const RESULT_CODES: readonly Judgment[] = ['perfect', 'great', 'good', 'miss'];

/** One event of a performance, for the effects of the page (design 2.9). */
export type PlayEvent =
  | {
      readonly kind: 'hit';
      readonly lane: number;
      readonly note: number;
      readonly judgment: Exclude<Judgment, 'miss'>;
      /** The tap time less the note time, in song seconds. Negative is early. */
      readonly offsetSec: number;
    }
  | { readonly kind: 'miss'; readonly lane: number; readonly note: number }
  | { readonly kind: 'hold-end'; readonly lane: number; readonly full: boolean }
  | { readonly kind: 'gold'; readonly phrase: number }
  | { readonly kind: 'spotlight'; readonly on: boolean }
  | { readonly kind: 'combo'; readonly combo: number };

/** The counts of each result. */
export type JudgmentCounts = Record<Judgment, number>;

/** The grades of a performance, from the best. */
export type Grade = 'S' | 'A' | 'B' | 'C' | 'D';

/** The least accuracy of each grade, from the best. */
const GRADE_ACCURACY: readonly (readonly [Grade, number])[] = [
  ['S', 0.95],
  ['A', 0.86],
  ['B', 0.72],
  ['C', 0.55],
];

/**
 * Gives the grade of an accuracy (design 2.9).
 *
 * @param accuracy The accuracy, from 0 to 1.
 * @returns The grade.
 */
export function gradeOf(accuracy: number): Grade {
  for (const [grade, least] of GRADE_ACCURACY) {
    if (accuracy >= least) {
      return grade;
    }
  }
  return 'D';
}

/**
 * Gives the result of a tap from its distance to the note time.
 *
 * @param offsetSec The tap time less the note time, in song seconds.
 * @param rate The speed of the song: the windows are in wall seconds.
 * @returns The result, or `null` outside the window of `good`.
 */
function judgmentOf(offsetSec: number, rate: number): Exclude<Judgment, 'miss'> | null {
  const distance = Math.abs(offsetSec) / rate;
  if (distance <= WINDOWS_SEC.perfect) {
    return 'perfect';
  }
  if (distance <= WINDOWS_SEC.great) {
    return 'great';
  }
  return distance <= WINDOWS_SEC.good ? 'good' : null;
}

/**
 * The play of one chart (design 2.9): the result of each note, the score, the combo, the holds,
 * and the spotlight. It reads no clock: each call gets the song time. A restart makes a new one.
 */
export class Performance {
  readonly chart: Chart;
  /** The result of each note: {@link PENDING}, or 1 + the index in {@link RESULT_CODES}. */
  readonly #results: Uint8Array;
  /** The gold phrase of each note, or -1. */
  readonly #phraseOf: Int32Array;
  /** The notes of each gold phrase that are not hit yet. */
  readonly #goldLeft: Int32Array;
  /** 1 for each gold phrase with a miss. */
  readonly #goldBroken: Uint8Array;
  /** The note that each lane holds, or -1. */
  readonly #holds: Int32Array;
  /** The song time up to which each note got the points of its hold. */
  readonly #holdScored: Float64Array;
  /** The first note that can still be pending. */
  #next = 0;
  #score = 0;
  #combo = 0;
  #maxCombo = 0;
  readonly #counts: JudgmentCounts = { perfect: 0, great: 0, good: 0, miss: 0 };
  #spotlight = 0;
  #spotlightOn = false;
  /** The song time of the last update, or `null` before the first. */
  #lastSec: number | null = null;

  /**
   * Starts the play of a chart.
   *
   * @param chart The chart.
   */
  constructor(chart: Chart) {
    this.chart = chart;
    const count = chart.notes.length;
    this.#results = new Uint8Array(count);
    this.#holdScored = new Float64Array(count);
    this.#holds = new Int32Array(LANE_COUNT).fill(-1);
    this.#phraseOf = new Int32Array(count).fill(-1);
    this.#goldLeft = new Int32Array(chart.goldPhrases.length);
    this.#goldBroken = new Uint8Array(chart.goldPhrases.length);
    for (const [p, phrase] of chart.goldPhrases.entries()) {
      for (const [i, note] of chart.notes.entries()) {
        if (note.onset >= phrase.first && note.onset <= phrase.last) {
          this.#phraseOf[i] = p;
          this.#goldLeft[p] = (this.#goldLeft[p] ?? 0) + 1;
        }
      }
    }
  }

  /** The score. */
  get score(): number {
    return this.#score;
  }

  /** The hits in a row since the last miss. */
  get combo(): number {
    return this.#combo;
  }

  /** The longest combo of the play. */
  get maxCombo(): number {
    return this.#maxCombo;
  }

  /** The multiplier of the combo, from 1 to {@link MAX_MULTIPLIER}, with no spotlight. */
  get multiplier(): number {
    return Math.min(MAX_MULTIPLIER, 1 + Math.floor(this.#combo / COMBO_STEP));
  }

  /** The share of the combo toward the next multiplier, from 0 to 1, or 1 at the largest. */
  get multiplierShare(): number {
    if (this.multiplier >= MAX_MULTIPLIER) {
      return 1;
    }
    return (this.#combo % COMBO_STEP) / COMBO_STEP;
  }

  /** The spotlight meter, from 0 to 1. */
  get spotlight(): number {
    return this.#spotlight;
  }

  /** True while the spotlight doubles the points. */
  get spotlightOn(): boolean {
    return this.#spotlightOn;
  }

  /** The counts of each result. */
  get counts(): Readonly<JudgmentCounts> {
    return this.#counts;
  }

  /** The number of judged notes. */
  get judged(): number {
    const c = this.#counts;
    return c.perfect + c.great + c.good + c.miss;
  }

  /** The accuracy of the judged notes, from 0 to 1, or 1 before the first. */
  get accuracy(): number {
    const judged = this.judged;
    if (judged === 0) {
      return 1;
    }
    const c = this.#counts;
    let sum = 0;
    for (const judgment of RESULT_CODES) {
      sum += c[judgment] * ACCURACY[judgment];
    }
    return sum / judged;
  }

  /** True when each note has a result. */
  get done(): boolean {
    return this.judged >= this.chart.notes.length;
  }

  /**
   * Gives the result of a note.
   *
   * @param note The index of the note in the chart.
   * @returns The result, or `null` while the note is pending.
   */
  resultOf(note: number): Judgment | null {
    const code = this.#results[note] ?? PENDING;
    return code === PENDING ? null : (RESULT_CODES[code - 1] ?? null);
  }

  /**
   * Tells if a lane holds a hold note.
   *
   * @param lane The lane.
   * @returns The index of the held note, or -1.
   */
  heldNote(lane: number): number {
    return this.#holds[lane] ?? -1;
  }

  /** The points of one hit or of one second of a hold: the multiplier and the spotlight. */
  get #factor(): number {
    return this.multiplier * (this.#spotlightOn ? 2 : 1);
  }

  /**
   * Judges a tap in a lane: it hits the nearest pending note of the lane in the window.
   *
   * @param lane The lane.
   * @param songSec The song time of the tap.
   * @param rate The speed of the song.
   * @returns The events of the tap: none for a tap with no note in the window.
   */
  tap(lane: number, songSec: number, rate: number): PlayEvent[] {
    const notes = this.chart.notes;
    const window = WINDOWS_SEC.good * rate;
    let best = -1;
    let bestDistance = Infinity;
    for (let i = this.#next; i < notes.length; i++) {
      const note = notes[i];
      if (!note || note.timeSec > songSec + window) {
        break;
      }
      if (note.lane !== lane || this.#results[i] !== PENDING) {
        continue;
      }
      const distance = Math.abs(note.timeSec - songSec);
      if (distance < bestDistance) {
        best = i;
        bestDistance = distance;
      }
    }
    const note = notes[best];
    if (!note) {
      return [];
    }
    const offsetSec = songSec - note.timeSec;
    const judgment = judgmentOf(offsetSec, rate);
    if (!judgment) {
      return [];
    }

    const events: PlayEvent[] = [{ kind: 'hit', lane, note: best, judgment, offsetSec }];
    this.#results[best] = RESULT_CODES.indexOf(judgment) + 1;
    this.#counts[judgment]++;
    this.#combo++;
    this.#maxCombo = Math.max(this.#maxCombo, this.#combo);
    if (COMBO_BANNERS.has(this.#combo)) {
      events.push({ kind: 'combo', combo: this.#combo });
    }
    this.#score += POINTS[judgment] * this.#factor;
    if (note.endSec > note.timeSec) {
      this.#holds[lane] = best;
      this.#holdScored[best] = Math.max(note.timeSec, songSec);
    }
    const phrase = this.#phraseOf[best] ?? -1;
    if (phrase >= 0) {
      const left = (this.#goldLeft[phrase] ?? 0) - 1;
      this.#goldLeft[phrase] = left;
      if (left === 0 && this.#goldBroken[phrase] === 0) {
        this.#spotlight = Math.min(1, this.#spotlight + SPOTLIGHT_GAIN);
        events.push({ kind: 'gold', phrase });
      }
    }
    return events;
  }

  /**
   * Ends the hold of a lane at a release. A release before the end of the hold breaks its tail,
   * with no miss.
   *
   * @param lane The lane.
   * @param songSec The song time of the release.
   * @returns The events of the release.
   */
  release(lane: number, songSec: number): PlayEvent[] {
    const held = this.#holds[lane] ?? -1;
    const note = this.chart.notes[held];
    if (!note) {
      return [];
    }
    this.#scoreHold(held, songSec);
    this.#holds[lane] = -1;
    return [{ kind: 'hold-end', lane, full: songSec >= note.endSec - HOLD_RELEASE_GRACE_SEC }];
  }

  /**
   * Starts the spotlight when the meter allows it (design 2.9).
   *
   * @returns The events: none when the meter is too low or the spotlight is on.
   */
  startSpotlight(): PlayEvent[] {
    if (this.#spotlightOn || this.#spotlight < SPOTLIGHT_MIN) {
      return [];
    }
    this.#spotlightOn = true;
    return [{ kind: 'spotlight', on: true }];
  }

  /**
   * Moves the play to a song time: the notes that passed their window are misses, the held
   * notes get their points, and the spotlight uses its meter.
   *
   * @param songSec The song time.
   * @param rate The speed of the song.
   * @returns The events of the update.
   */
  update(songSec: number, rate: number): PlayEvent[] {
    const events: PlayEvent[] = [];
    const notes = this.chart.notes;
    const window = WINDOWS_SEC.good * rate;
    while (this.#next < notes.length) {
      const note = notes[this.#next];
      if (!note) {
        break;
      }
      if (this.#results[this.#next] !== PENDING) {
        this.#next++;
        continue;
      }
      if (note.timeSec + window >= songSec) {
        break;
      }
      this.#miss(this.#next, events);
      this.#next++;
    }
    // A pending note after `#next` can pass its window when an earlier note waits.
    for (let i = this.#next; i < notes.length; i++) {
      const note = notes[i];
      if (!note || note.timeSec + window >= songSec) {
        break;
      }
      if (this.#results[i] === PENDING) {
        this.#miss(i, events);
      }
    }

    for (const [lane, held] of this.#holds.entries()) {
      const note = notes[held];
      if (!note) {
        continue;
      }
      this.#scoreHold(held, songSec);
      if (songSec >= note.endSec) {
        this.#holds[lane] = -1;
        events.push({ kind: 'hold-end', lane, full: true });
      }
    }

    const last = this.#lastSec;
    this.#lastSec = songSec;
    if (this.#spotlightOn && last !== null && songSec > last) {
      this.#spotlight -= (songSec - last) * SPOTLIGHT_DRAIN_PER_SEC;
      if (this.#spotlight <= 0) {
        this.#spotlight = 0;
        this.#spotlightOn = false;
        events.push({ kind: 'spotlight', on: false });
      }
    }
    return events;
  }

  /**
   * Records a miss: the combo ends, and the gold phrase of the note breaks.
   *
   * @param note The index of the note.
   * @param events The events of the call, which get the miss.
   */
  #miss(note: number, events: PlayEvent[]): void {
    this.#results[note] = RESULT_CODES.indexOf('miss') + 1;
    this.#counts.miss++;
    this.#combo = 0;
    const phrase = this.#phraseOf[note] ?? -1;
    if (phrase >= 0) {
      this.#goldBroken[phrase] = 1;
    }
    events.push({ kind: 'miss', lane: this.chart.notes[note]?.lane ?? 0, note });
  }

  /**
   * Gives a held note the points of its hold up to a song time.
   *
   * @param held The index of the held note.
   * @param songSec The song time.
   */
  #scoreHold(held: number, songSec: number): void {
    const note = this.chart.notes[held];
    if (!note) {
      return;
    }
    const until = Math.min(songSec, note.endSec);
    const from = this.#holdScored[held] ?? until;
    if (until > from) {
      this.#score += (until - from) * HOLD_POINTS_PER_SEC * this.#factor;
      this.#holdScored[held] = until;
    }
  }
}
