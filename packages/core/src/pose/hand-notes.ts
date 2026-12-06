import type { Vec3 } from '../models/tuples.ts';
import type { PlayerNote } from '../score/types.ts';
import { lastAtOrBefore } from './blend.ts';
import { gestureSize } from './loudness.ts';
import { groupChords } from './note-groups.ts';
import { clamp01, smoothstep } from '../math.ts';
import { fingerClosesAt } from './harp-fingering.ts';
import type { FingerCloses, HarpFingering } from './harp-fingering.ts';

/** The times and the sizes of the hand motion of the piano and the harp (design 5.3). */
export const HAND_MOTION = {
  /** In seconds. A harp hand takes more time for a long move ({@link HAND_MOTION.placeSpeed}). */
  moveSec: 0.15,
  /** A piano hand moves in at most this part of the gap, and stays on its keys for the rest. */
  strikeMove: 0.6,
  /** A piano hand lifts this high in its move, in meters, at a gesture size of 1. */
  lift: 0.03,
  /**
   * A piano hand lifts its full height for a note at least this long after the note before, in
   * seconds.
   */
  liftGapSec: 0.4,
  /**
   * A piano hand lifts its full height for a move of at least this length, in meters (about 4
   * white keys, `docs/reference/piano-technique.md` section 7).
   */
  liftMove: 0.1,
  /** The share of the lift for a move of length 0, such as a repeated note or one position. */
  liftFloor: 0.25,
  /**
   * The longest time before a thumb pass that the hand starts its move, in seconds
   * (`docs/reference/piano-technique.md` section 9.3).
   */
  passSec: 0.5,
  /**
   * The mean speed of the palm of a piano hand in a leap, in meters per second
   * (`docs/reference/piano-technique.md` section 9.3). With no early start, the right forearm
   * turned faster than 1,000° per second in 384 frames of `bach-bwv1050` at 120 frames per second,
   * against 55 at 1.5 meters per second. At 0.75 meters per second, snaps over 15° in one frame of
   * `boulanger-matin` went from 0 to 2. The length counts the change of `HandTrack.hovers`:
   * without it, a paw coming down from over the other paw snapped the left forearm 25° in one
   * frame at 30 frames per second.
   */
  leapSpeed: 1.5,
  /**
   * The mean speed of the palm of a piano hand moving out of the way of the other hand and back,
   * in meters per second. At 1.2 meters per second, the eased move is at most 1.8 meters per
   * second. A hand that cannot clear in time lifts over the other hand ({@link HAND_MOTION.over}).
   */
  yieldSpeed: 1.2,
  /**
   * The height above its keys at which a piano hand passes over the other hand, in meters: more
   * than the depth of the paw of the polar bear from its palm to its claw tips.
   */
  over: 0.08,
  /** The missing distance of a move at which a hand lifts the full height `over`, in meters. */
  overRamp: 0.05,
  /**
   * The distance that a piano hand draws back toward the player at full `over` height when it
   * makes way for one note and returns, in meters. With no draw back, the paws touched when
   * passing at the same height in `bach-bwv1050`. A draw back toward the fallboard put them 0.1
   * to 0.2 cm into each other, and drawing back every yield added 3 frames over 1,000° per second.
   */
  overBack: 0.03,
  /**
   * The drop of the wrist of a piano hand at the strike of a loud take-off, in radians
   * (`docs/reference/piano-technique.md` section 9.3).
   */
  kickDrop: (5 * Math.PI) / 180,
  /** The rise of the wrist after the release, as a share of the drop of the kick. */
  kickRise: 0.4,
  /** The loudness of a note from which the wrist kicks, and the loudness of the full kick. */
  kickSoft: 0.35,
  kickLoud: 0.7,
  /** The time of the drop of the wrist before the strike, in seconds. */
  kickDropSec: 0.08,
  /** The time of the rise of the wrist after the release, and of its return, in seconds. */
  kickRiseSec: 0.12,
  /** A harp finger rests on its string for this time before the pluck: at most 0.2 of the gap. */
  restSec: 0.04,
  /** A pluck takes this time: at most 0.3 of the gap to the next note of the hand. */
  pluckSec: 0.08,
  /** A pluck pulls the palm this far from the strings, in meters, at a gesture size of 1. */
  pull: 0.025,
  /**
   * The share of the pull that comes after the pluck, as a float of the palm that slows to a stop
   * (`pullAt()`). No source gives the share.
   */
  float: 0.2,
  /** The float after a pluck ends at most this time after the note start, in seconds. */
  floatSec: 0.4,
  /**
   * The share of the pull of a pluck inside a group of a harp hand, where only the fingers move
   * (`docs/reference/harp-technique.md` section 7.3). No source gives the share.
   */
  groupPull: 0.3,
  /** The shortest rest before a harp hand damps its strings, in seconds (section 7.6). */
  dampRestSec: 1.2,
  /**
   * The mean speed of the palm of a harp hand in a move to a new group, in meters per second
   * (`docs/reference/harp-technique.md` section 7.8). With 0.15 s for each move, the right
   * forearm turned 34° in one frame at 30 frames per second, and 32 frames of `boulanger-matin`
   * turned an arm more than 15°, against 14 at this speed.
   */
  placeSpeed: 0.5,
  /** The time that the flat palm stays on the strings in a damp, in seconds. */
  dampSec: 0.5,
  /** The time in which the palm goes onto the strings, and off them, in seconds. */
  dampMoveSec: 0.12,
  /**
   * The distance that the flat palm of a damp moves onto the strings, in meters. With 0.02 m, the
   * right paw went 2.8 cm into the chest, with 0.01 m 1.8 cm, and with 0 it goes 1.4 cm.
   */
  dampPress: 0,
  /** One hand plays the notes of a chord within this span, in semitones. */
  span: 12,
  /** The keys of the left and the right hand before the first note: C3 and C5. */
  startKeys: [48, 72],
} as const;

/**
 * The keys that each hand of a player reaches when it crosses over to the side of the other hand.
 */
export interface HandReach {
  readonly leftHighest: number;
  readonly rightLowest: number;
}

const NO_REACH_LIMIT: HandReach = { leftHighest: 127, rightLowest: 0 };

export type HandAction = 'strike' | 'pluck';

/** The notes of a chord that one hand plays. */
export interface HandNote {
  /** In song seconds. */
  readonly start: number;
  /** The latest end of the notes of the chord, in song seconds. */
  readonly end: number;
  readonly low: number;
  readonly high: number;
  /**
   * The keys of the notes, sorted up, each key one time. Empty for a hand that only moves out of
   * the way of the other hand.
   */
  readonly keys: readonly number[];
  /** The highest loudness of the chord. */
  readonly loudness: number;
  /**
   * The start of the last note of either hand before a chord that both hands move to, so that both
   * moves take the same time.
   */
  readonly since?: number;
  /**
   * The semitones that the palm stands away from its keys (+ up) to keep away from the other hand.
   */
  readonly shift?: number;
}

/**
 * Gives the notes of a player to its two hands (design 5.3). A chord wider than `span` (in
 * semitones) or with more than `most` keys splits at its largest interval within `reach`. With a
 * distance `apart` (in semitones), {@link planHands} picks the hands so that the middles of the
 * two hands stay at least `apart` semitones from each other. With `apart` 0, a chord within
 * `span` goes to the nearer hand.
 */
export function splitHands(
  notes: readonly PlayerNote[],
  loudness: readonly number[],
  reach: HandReach = NO_REACH_LIMIT,
  apart = 0,
  span: number = HAND_MOTION.span,
  most = Infinity,
): readonly [left: HandNote[], right: HandNote[]] {
  const chords = groupChords(notes, loudness).map((group): SplitChord => {
    const keys = notes
      .slice(group.first, group.first + group.count)
      .map((n) => n.pitch)
      .toSorted((a, b) => a - b);
    // A chord that no hand reaches whole, also with the slack of the plan, can split too.
    const slack = PLAN_REACH_SLACK;
    const oneHand =
      group.high <= reach.leftHighest + slack || group.low >= reach.rightLowest - slack;
    const wide = group.high - group.low > span || keys.length > most;
    const cut = wide || !oneHand ? wideChordCut(keys, reach) : null;
    return { group, keys, cut };
  });
  const choices = apart > 0 ? planHands(chords, reach, apart, span) : null;
  const left: HandNote[] = [];
  const right: HandNote[] = [];
  let places: HandPlaces = { left: HAND_MOTION.startKeys[0], right: HAND_MOTION.startKeys[1] };
  let lastStart = -Infinity;
  let lastChoice: HandChoice | null = null;
  for (const [index, chord] of chords.entries()) {
    const { group, keys } = chord;
    const choice = choices ? (choices[index] ?? 'right') : nearerHand(chord, places, reach);
    const part = (low: number, high: number, shift = 0): HandNote => ({
      start: group.start,
      end: group.end,
      low,
      high,
      keys: [...new Set(keys.filter((k) => k >= low && k <= high))],
      loudness: group.loudness,
      shift,
    });
    const next = placeHands(chord, choice, places, apart);
    let toLeft: HandNote | null = null;
    let toRight: HandNote | null = null;
    if (choice === 'both') {
      const below = keys[(chord.cut ?? 1) - 1] ?? group.low;
      const above = keys[chord.cut ?? 0] ?? group.high;
      toLeft = part(group.low, below, -next.shift);
      toRight = part(above, group.high, next.shift);
    } else if (choice === 'right') {
      toRight = part(group.low, group.high);
      toLeft = next.left === places.left ? null : makeWay(group.start, next.left);
    } else {
      toLeft = part(group.low, group.high);
      toRight = next.right === places.right ? null : makeWay(group.start, next.right);
    }
    const wait = apart > 0 ? waitAway(choice, lastChoice, places, next, apart) : null;
    const waiting = wait === 'left' ? left : right;
    if (wait && (waiting.at(-1)?.start ?? -Infinity) < lastStart) {
      // The hand waits away from the other hand until the strike of the other hand.
      const key = wait === 'left' ? places.right - apart : places.left + apart;
      waiting.push(makeWay(lastStart, wait === 'left' ? Math.floor(key) : Math.ceil(key)));
    }
    places = next;
    lastChoice = choice;
    if (toLeft && toRight && apart > 0 && Number.isFinite(lastStart)) {
      // Both hands move to the chord in the same time, so that they keep apart in the moves.
      toLeft = { ...toLeft, since: lastStart };
      toRight = { ...toRight, since: lastStart };
    }
    if (toLeft) {
      left.push(toLeft);
    }
    if (toRight) {
      right.push(toRight);
    }
    lastStart = group.start;
  }
  return [left, right];
}

/** Picks the hand for a chord with no plan (design 5.3). */
function nearerHand(chord: SplitChord, last: HandPlaces, reach: HandReach): HandChoice {
  const { group } = chord;
  if (chord.cut !== null) {
    return 'both';
  }
  const middle = (group.low + group.high) / 2;
  const fromLeft = Math.abs(middle - last.left);
  const fromRight = Math.abs(middle - last.right);
  const nearerRight = fromRight < fromLeft || (fromRight === fromLeft && middle >= 60);
  return group.low >= reach.rightLowest && (nearerRight || group.high > reach.leftHighest)
    ? 'right'
    : 'left';
}

/**
 * Finds the hand that takes keys nearer than `apart` to the other hand after a chord of the other
 * hand alone (design 5.3), so that it waits clear until that hand has played.
 */
function waitAway(
  choice: HandChoice,
  last: HandChoice | null,
  before: HandPlaces,
  after: HandPlaces,
  apart: number,
): 'left' | 'right' | null {
  if (choice === 'both' || last === 'both' || last === null || last === choice) {
    return null;
  }
  const near =
    choice === 'left' ? before.right - after.left < apart : after.right - before.left < apart;
  return near ? choice : null;
}

interface SplitChord {
  readonly group: ReturnType<typeof groupChords>[number];
  /** The keys of the notes, sorted up. */
  readonly keys: readonly number[];
  /** The index of the lowest key of the right hand in a split chord, or `null` for one hand. */
  readonly cut: number | null;
}

type HandChoice = 'left' | 'right' | 'both';

/** The middles of the keys of the two hands, in semitones. */
interface HandPlaces {
  readonly left: number;
  readonly right: number;
}

/**
 * Gives the middles of the keys of the two hands after a chord, and the shift of a split chord,
 * in semitones (design 5.3).
 */
function placeHands(
  chord: SplitChord,
  choice: HandChoice,
  last: HandPlaces,
  apart: number,
): HandPlaces & { readonly shift: number } {
  const { group, keys, cut } = chord;
  const middle = (group.low + group.high) / 2;
  if (choice === 'both') {
    const lowMiddle = (group.low + (keys[(cut ?? 1) - 1] ?? group.low)) / 2;
    const highMiddle = ((keys[cut ?? 0] ?? group.high) + group.high) / 2;
    const shift = Math.ceil(Math.max(0, apart - (highMiddle - lowMiddle)) / 2);
    return { left: lowMiddle - shift, right: highMiddle + shift, shift };
  }
  if (choice === 'right') {
    const way = apart > 0 && last.left > middle - apart;
    return { left: way ? Math.floor(middle - apart) : last.left, right: middle, shift: 0 };
  }
  const way = apart > 0 && last.right < middle + apart;
  return { left: middle, right: way ? Math.ceil(middle + apart) : last.right, shift: 0 };
}

/** The shortest move time in the cost of {@link planHands}, in seconds. */
const PLAN_MIN_GAP = 0.02;

/** The keys past `HandReach` that {@link planHands} allows at {@link PLAN_REACH_COST} each. */
const PLAN_REACH_SLACK = 3;

const PLAN_REACH_COST = 500;

interface PlanStep {
  readonly choice: HandChoice;
  readonly places: HandPlaces;
  /** The start of the last note or move of each hand, in song seconds. */
  readonly leftAt: number;
  readonly rightAt: number;
  readonly cost: number;
  /** The index of the step before in the chord before, or -1 for the first chord. */
  readonly from: number;
}

/**
 * Plans the hand of each chord by dynamic programming (design 5.3): each move costs the square of
 * its distance in semitones over its time, so fast moves and moves out of the way cost more.
 */
function planHands(
  chords: readonly SplitChord[],
  reach: HandReach,
  apart: number,
  span: number,
): HandChoice[] {
  const steps: PlanStep[][] = [];
  let before: readonly PlanStep[] = [
    {
      choice: 'both',
      places: { left: HAND_MOTION.startKeys[0], right: HAND_MOTION.startKeys[1] },
      leftAt: -Infinity,
      rightAt: -Infinity,
      cost: 0,
      from: -1,
    },
  ];
  for (const chord of chords) {
    const { group } = chord;
    const middle = (group.low + group.high) / 2;
    const options: HandChoice[] = [];
    if (chord.cut !== null) {
      options.push('both');
    }
    if (chord.cut === null || group.high - group.low <= span) {
      const slack = PLAN_REACH_SLACK;
      if (group.high <= reach.leftHighest + slack || group.low < reach.rightLowest - slack) {
        options.push('left');
      }
      if (group.low >= reach.rightLowest - slack) {
        options.push('right');
      }
    }
    const now: PlanStep[] = [];
    for (const choice of options) {
      let best: PlanStep | null = null;
      for (const [from, step] of before.entries()) {
        const places = placeHands(chord, choice, step.places, apart);
        const travel = (a: number, b: number, at: number): number =>
          (a - b) ** 2 / Math.max(PLAN_MIN_GAP, group.start - at);
        // The nearer hand and the side of middle C break a tie.
        const near = choice === 'left' ? middle - step.places.left : step.places.right - middle;
        const side = (choice === 'left') === middle >= 60 ? 1e-9 : 0;
        const past =
          choice === 'left'
            ? Math.max(0, group.high - reach.leftHighest)
            : Math.max(0, reach.rightLowest - group.low);
        const cost =
          step.cost +
          travel(places.left, step.places.left, step.leftAt) +
          travel(places.right, step.places.right, step.rightAt) +
          PLAN_REACH_COST * past +
          1e-6 * Math.abs(near) +
          side;
        if (!best || cost < best.cost) {
          const moved = (a: number, b: number, at: number): number => (a === b ? at : group.start);
          best = {
            choice,
            places,
            leftAt:
              choice === 'right' ? moved(places.left, step.places.left, step.leftAt) : group.start,
            rightAt:
              choice === 'left'
                ? moved(places.right, step.places.right, step.rightAt)
                : group.start,
            cost,
            from,
          };
        }
      }
      if (best) {
        now.push(best);
      }
    }
    steps.push(now);
    before = now;
  }

  const choices: HandChoice[] = Array.from({ length: chords.length }, () => 'right');
  let at = before.reduce((b, s, i) => ((before[b]?.cost ?? Infinity) <= s.cost ? b : i), 0);
  for (let i = chords.length - 1; i >= 0; i--) {
    const step = steps[i]?.[at];
    if (!step) {
      break;
    }
    choices[i] = step.choice;
    at = step.from;
  }
  return choices;
}

/**
 * Makes a note of loudness 0 with no sound for a hand that moves out of the way of the other hand
 * (design 5.3).
 */
function makeWay(start: number, key: number): HandNote {
  return { start, end: start, low: key, high: key, keys: [], loudness: 0 };
}

/**
 * Returns the index of the lowest key of the right hand where a chord splits (design 5.3): the
 * largest interval within `reach`, breaking ties toward the middle, or `null` when none fits.
 */
function wideChordCut(keys: readonly number[], reach: HandReach): number | null {
  const gapAt = (i: number): number => (keys[i] ?? 0) - (keys[i - 1] ?? 0);
  const offMiddle = (i: number): number => Math.abs(i - keys.length / 2);
  let cut: number | null = null;
  for (let i = 1; i < keys.length; i++) {
    if ((keys[i - 1] ?? 0) > reach.leftHighest || (keys[i] ?? 0) < reach.rightLowest) {
      continue;
    }
    if (
      cut === null ||
      gapAt(i) > gapAt(cut) ||
      (gapAt(i) === gapAt(cut) && offMiddle(i) < offMiddle(cut))
    ) {
      cut = i;
    }
  }
  return cut;
}

/** The turns of a piano hand at each note (design 5.3). */
export interface HandTurns {
  /** The roll around the line of the fingers, in radians: + to the thumb side. */
  readonly rolls: Float64Array;
  /** The turn in the plane of the palm, in radians: + toward the high keys. */
  readonly yaws: Float64Array;
  /**
   * The place of the claw along the keys from the palm, in meters, around which the hand turns.
   * 0 for a chord.
   */
  readonly pivots: Float64Array;
}

export interface HandTrack {
  readonly action: HandAction;
  /** The place of the palm before the first note, in the model axes. */
  readonly first: Vec3;
  /** The start of each note of the hand, sorted. */
  readonly starts: Float64Array;
  /**
   * The start and the end of the move of the hand to each note. A strike ends its move at the
   * note start. A pluck ends it a short rest before the note start.
   */
  readonly moveStarts: Float64Array;
  readonly moveEnds: Float64Array;
  /** In seconds. 0 for a strike. */
  readonly pluckTimes: Float64Array;
  /** In the model axes: three numbers for each note. */
  readonly points: Float64Array;
  /**
   * The gesture size of each note (design 5.3). For a strike, it also includes the lift factors.
   */
  readonly gestures: Float64Array;
  /**
   * The start of the lift of a piano hand before each note: the start of the move, or the release
   * of the note before when its key is still down then. `null` for a harp hand.
   */
  readonly liftStarts: Float64Array | null;
  readonly turns: HandTurns | null;
  /** The height above the keys at each note when lifting over the other hand, in meters. */
  readonly hovers: Float64Array | null;
  readonly kicks: WristKicks | null;
  readonly fingering: HarpFingering | null;
  /** The time from the first pluck of a rolled harp chord to the note start, in seconds. */
  readonly rolls: Float64Array | null;
  /**
   * The start and the end of the damp after each harp note, in song seconds: two numbers each,
   * equal for a note with no damp.
   */
  readonly damps: Float64Array | null;
  /** The baked mean side place of the palm for the side lean (`sideLeanAt()`). */
  readonly sideMeans: PalmMeans | null;
}

/** The values of a function of the song time at a fixed step, baked at plan time. */
export interface PalmMeans {
  /** In song seconds. */
  readonly start: number;
  /** In seconds. */
  readonly step: number;
  /** Before the first time and after the last time, the nearest value holds. */
  readonly values: Float32Array;
}

interface WristKicks {
  /** In radians; 0 for a note with no kick. */
  readonly drops: Float64Array;
  /** The end of each note, at the latest at the start of the next note. */
  readonly releases: Float64Array;
}

/**
 * Calculates the note data of one hand from `notes` sorted by start (design 5.3). `pointOf` gets
 * `index = -1` for the place before the first note.
 */
export function buildHandTrack(
  notes: readonly HandNote[],
  action: HandAction,
  pointOf: (low: number, high: number, index: number) => Vec3,
  amplitude: number,
  firstKey: number,
  passes: ArrayLike<number> | null = null,
  turns: HandTurns | null = null,
  fingering: HarpFingering | null = null,
): HandTrack {
  const m = HAND_MOTION;
  const plucks = action === 'pluck';
  const gapAfter = (i: number): number => {
    const next = notes[i + 1];
    const note = notes[i];
    return next && note ? next.start - note.start : Infinity;
  };
  const pluckTimes = Float64Array.from(notes, (_, i) =>
    plucks ? Math.min(m.pluckSec, 0.3 * gapAfter(i)) : 0,
  );
  const rests = notes.map((_, i) => (plucks ? Math.min(m.restSec, 0.2 * gapAfter(i - 1)) : 0));
  const moveEnds = Float64Array.from(notes, (n, i) => n.start - (rests[i] ?? 0));
  const gapBefore = (i: number): number => {
    const n = notes[i];
    return n?.since === undefined ? gapAfter(i - 1) : n.start - n.since;
  };
  const points = Float64Array.from(notes.flatMap((n, i) => pointOf(n.low, n.high, i)));
  const first = pointOf(firstKey, firstKey, -1);
  const hovers = plucks ? null : limitYields(notes, points);
  const kicks = plucks ? null : wristKicks(notes);
  // A move to or from a note that only makes way goes at the speed of a yield.
  const yields = (i: number): boolean =>
    notes[i]?.keys.length === 0 || (i > 0 && notes[i - 1]?.keys.length === 0);
  const moveStarts = Float64Array.from(notes, (_, i) => {
    const gap = gapBefore(i);
    const free = plucks ? gap - (rests[i] ?? 0) - (pluckTimes[i - 1] ?? 0) : m.strikeMove * gap;
    const end = moveEnds[i] ?? 0;
    const late = end - Math.min(m.moveSec, free);
    const before = notes[i - 1];
    if (!before || plucks) {
      return late;
    }
    const pass = passes?.[i] ? m.passSec : 0;
    const rise = hovers ? Math.abs((hovers[i] ?? 0) - (hovers[i - 1] ?? 0)) : 0;
    const length = Math.hypot(moveLength(points, first, i), rise);
    const leap = length / (yields(i) ? m.yieldSpeed : m.leapSpeed);
    return Math.min(late, Math.max(before.start, end - Math.max(pass, leap)));
  });
  const harp = fingering
    ? harpPlacing(
        notes,
        fingering,
        rests,
        pluckTimes,
        notes.map((_, i) => moveLength(points, first, i)),
      )
    : null;
  // A piano hand lifts only after the release of the note before, so that the paw does not leave
  // a key that still sounds.
  const liftStarts = plucks
    ? null
    : Float64Array.from(notes, (_, i) => {
        const from = moveStarts[i] ?? 0;
        const release = Math.min(notes[i - 1]?.end ?? from, notes[i]?.start ?? from);
        return Math.min(Math.max(from, release), moveEnds[i] ?? from);
      });
  const share = (i: number): number => {
    if (harp) {
      return harp.pulls[i] ?? 1;
    }
    if (plucks) {
      return 1;
    }
    // The lift shrinks with the part of the move left after the release, so that it is not faster
    // than a lift over the whole move.
    const rise = hovers ? Math.abs((hovers[i] ?? 0) - (hovers[i - 1] ?? 0)) : 0;
    const length = Math.hypot(moveLength(points, first, i), rise);
    const travel = m.liftFloor + (1 - m.liftFloor) * Math.min(1, length / m.liftMove);
    const end = moveEnds[i] ?? 0;
    const span = end - (moveStarts[i] ?? 0);
    const left = span > 0 ? (end - (liftStarts?.[i] ?? end)) / span : 1;
    return Math.min(1, gapBefore(i) / m.liftGapSec) * travel * left;
  };
  return {
    action,
    first,
    starts: Float64Array.from(notes, (n) => n.start),
    moveStarts: harp?.moveStarts ?? moveStarts,
    moveEnds: harp?.moveEnds ?? moveEnds,
    pluckTimes,
    points,
    gestures: Float64Array.from(notes, (n, i) => gestureSize(n.loudness, amplitude) * share(i)),
    liftStarts,
    turns,
    hovers,
    kicks,
    fingering,
    rolls: harp?.rolls ?? null,
    damps: harp?.damps ?? null,
    sideMeans: null,
  };
}

interface HarpPlacing {
  readonly moveStarts: Float64Array;
  readonly moveEnds: Float64Array;
  /** The share of the pull of each pluck ({@link HAND_MOTION.groupPull}). */
  readonly pulls: Float64Array;
  readonly rolls: Float64Array;
  readonly damps: Float64Array;
}

/**
 * Calculates the moves, pulls, rolls, and damps of a harp hand from its fingering (design 5.3,
 * `docs/reference/harp-technique.md` section 7.2).
 */
function harpPlacing(
  notes: readonly HandNote[],
  fingering: HarpFingering,
  rests: readonly number[],
  pluckTimes: Float64Array,
  lengths: readonly number[],
): HarpPlacing {
  const m = HAND_MOTION;
  const { first, plucks, groups, places } = fingering;
  const rolls = Float64Array.from(notes, (n, i) => {
    let earliest = n.start;
    for (let j = first[i] ?? 0; j < (first[i + 1] ?? 0); j++) {
      earliest = Math.min(earliest, plucks[j] ?? earliest);
    }
    return n.start - earliest;
  });
  const damps = new Float64Array(2 * notes.length);
  let ends = -Infinity;
  for (const [i, note] of notes.entries()) {
    ends = Math.max(ends, note.end);
    const next = notes[i + 1];
    const nextPluck = next ? next.start - (rolls[i + 1] ?? 0) : Infinity;
    const free = nextPluck - ends;
    const length = Math.min(m.dampSec, free - 2 * m.dampMoveSec);
    if (note.keys.length > 0 && free >= m.dampRestSec && length > 0) {
      damps[2 * i] = ends;
      damps[2 * i + 1] = ends + length;
    } else {
      damps[2 * i] = note.start;
      damps[2 * i + 1] = note.start;
    }
  }

  const moveStarts = new Float64Array(notes.length);
  const moveEnds = new Float64Array(notes.length);
  const pulls = new Float64Array(notes.length);
  let lastStart = -Infinity;
  for (const [i, note] of notes.entries()) {
    const group = groups[i] ?? 0;
    const startsGroup = i === 0 || groups[i - 1] !== group;
    const end = note.start - (rolls[i] ?? 0) - (rests[i] ?? 0);
    // A move that starts at the damp end skips the release of the damp: the forearm turned up to
    // 40° and the fingers closed fully in 1/240 s.
    const before = i > 0 ? (notes[i - 1]?.start ?? 0) + (pluckTimes[i - 1] ?? 0) : -Infinity;
    const dampFrom = i > 0 ? (damps[2 * i - 2] ?? 0) : 0;
    const dampTo = i > 0 ? (damps[2 * i - 1] ?? 0) : 0;
    const damped = dampTo > dampFrom ? dampTo + m.dampMoveSec : -Infinity;
    const place = startsGroup ? (places[group] ?? end) : before;
    const time = Math.max(m.moveSec, (lengths[i] ?? 0) / m.placeSpeed);
    const earliest = i > 0 ? (notes[i - 1]?.start ?? 0) : -Infinity;
    const early = startsGroup ? Math.max(earliest, Math.min(place, end - time)) : place;
    const start = Math.min(end, Math.max(early, damped, lastStart));
    moveStarts[i] = start;
    moveEnds[i] = Math.max(start, Math.min(start + time, end));
    lastStart = start;
    pulls[i] = groups[i + 1] === group ? m.groupPull : 1;
  }
  return { moveStarts, moveEnds, pulls, rolls, damps };
}

/**
 * Limits the moves of notes with no keys to {@link HAND_MOTION.yieldSpeed}, moving `points` in
 * place (design 5.3). Returns the heights above the keys, in meters, or `null` when no hand lifts
 * over.
 */
function limitYields(notes: readonly HandNote[], points: Float64Array): Float64Array | null {
  const yields = notes.flatMap((n, i) => (n.keys.length === 0 && i > 0 ? [i] : []));
  if (yields.length === 0) {
    return null;
  }
  const targets = Float64Array.from(points);
  const reach = (i: number, j: number): number =>
    HAND_MOTION.yieldSpeed * Math.abs((notes[j]?.start ?? 0) - (notes[i]?.start ?? 0));
  for (const i of yields) {
    pullToward(points, i, i - 1, reach(i, i - 1));
  }
  for (const i of yields.toReversed()) {
    if (i + 1 < notes.length) {
      pullToward(points, i, i + 1, reach(i, i + 1));
    }
  }
  const hovers = new Float64Array(notes.length);
  for (const i of yields) {
    const missing = Math.hypot(
      ...[0, 1, 2].map((k) => (targets[3 * i + k] ?? 0) - (points[3 * i + k] ?? 0)),
    );
    const share = smoothstep(missing / HAND_MOTION.overRamp);
    hovers[i] = HAND_MOTION.over * share;
    // A lifted hand that comes back to its keys after this note also draws back toward the player
    // (+z), so two paws that pass at the same height do not touch.
    if (notes[i + 1]?.keys.length) {
      points[3 * i + 2] = (points[3 * i + 2] ?? 0) + HAND_MOTION.overBack * share;
    }
  }
  return hovers;
}

function pullToward(points: Float64Array, i: number, j: number, most: number): void {
  const offset = [0, 1, 2].map((k) => (points[3 * i + k] ?? 0) - (points[3 * j + k] ?? 0));
  const length = Math.hypot(...offset);
  if (length <= most) {
    return;
  }
  for (let k = 0; k < 3; k++) {
    points[3 * i + k] = (points[3 * j + k] ?? 0) + ((offset[k] ?? 0) * most) / length;
  }
}

function moveLength(points: Float64Array, first: Vec3, i: number): number {
  let sum = 0;
  for (let k = 0; k < 3; k++) {
    const a = i > 0 ? (points[3 * i - 3 + k] ?? 0) : (first[k] ?? 0);
    sum += ((points[3 * i + k] ?? 0) - a) ** 2;
  }
  return Math.sqrt(sum);
}

export interface HandState {
  /** In the model axes. */
  readonly point: [number, number, number];
  /** In meters. */
  lift: number;
  /** In meters. */
  pull: number;
  /** From 0 to 1. For a harp hand with a fingering, fingers 2 to 4 close as one group. */
  closed: number;
  /** From 0 to 1, for a harp hand with a fingering. */
  thumb: number;
  /** The share of the flat palm in a harp damp, from 0 to 1. */
  flat: number;
  /** In radians (`HandTurns.rolls`). */
  roll: number;
  /** In radians (`HandTurns.yaws`). */
  yaw: number;
  /** In meters (`HandTurns.pivots`). */
  pivot: number;
  /** In radians (`wristKickAt()`). */
  kick: number;
}

export function createHandState(): HandState {
  return {
    point: [0, 0, 0],
    lift: 0,
    pull: 0,
    closed: 0,
    thumb: 0,
    flat: 0,
    roll: 0,
    yaw: 0,
    pivot: 0,
    kick: 0,
  };
}

/** Calculates the motion of one hand at a song time and writes it into `out` (design 5.3). */
export function handStateAt(track: HandTrack, time: number, out: HandState): void {
  const i = lastAtOrBefore(track.moveStarts, time);
  const p = track.points;
  const moveStart = track.moveStarts[i];
  const moveEnd = track.moveEnds[i];
  const start = track.starts[i];
  if (moveStart === undefined || moveEnd === undefined || start === undefined) {
    out.point[0] = track.first[0];
    out.point[1] = track.first[1];
    out.point[2] = track.first[2];
    out.lift = 0;
    out.pull = 0;
    out.closed = 0;
    out.thumb = 0;
    out.flat = 0;
    out.roll = 0;
    out.yaw = 0;
    out.pivot = 0;
    out.kick = 0;
    return;
  }
  const progress = clamp01((time - moveStart) / (moveEnd - moveStart));
  const eased = smoothstep(progress);
  for (let k = 0; k < 3; k++) {
    const a = (i > 0 ? p[3 * i - 3 + k] : track.first[k]) ?? 0;
    out.point[k] = a + ((p[3 * i + k] ?? a) - a) * eased;
  }
  const { turns } = track;
  out.roll = turns ? easeTurn(turns.rolls, i, eased) : 0;
  out.yaw = turns ? easeTurn(turns.yaws, i, eased) : 0;
  out.pivot = turns ? easeTurn(turns.pivots, i, eased) : 0;
  const gesture = track.gestures[i] ?? 1;
  if (track.action === 'strike') {
    const hover = track.hovers ? easeTurn(track.hovers, i, eased) : 0;
    const liftStart = track.liftStarts?.[i] ?? moveStart;
    const lifted =
      time >= liftStart && time < moveEnd
        ? strikeLift((time - liftStart) / (moveEnd - liftStart)) * HAND_MOTION.lift * gesture
        : 0;
    out.lift = hover + lifted;
    out.pull = 0;
    out.closed = 0;
    out.thumb = 0;
    out.flat = 0;
    out.kick = track.kicks ? wristKickAt(track.kicks, track.starts, time) : 0;
    return;
  }
  // In a rolled chord, the hand pulls away only at `start`. The move to the next group can start
  // before the previous pull ends, so `before` eases from `pullAt` at `time`.
  const before =
    i > 0 ? (track.gestures[i - 1] ?? 1) * pullAt(track, i - 1, time) * (1 - eased) : 0;
  const pluck = time < start ? 0 : pluckAt(track, i, time);
  out.lift = 0;
  out.kick = 0;
  out.pull = HAND_MOTION.pull * (time < start ? before : gesture * pullAt(track, i, time));
  if (track.fingering) {
    fingerClosesAt(track.fingering, time, closes);
    out.closed = closes.fingers;
    out.thumb = closes.thumb;
  } else {
    out.closed = time < start ? (i > 0 ? 1 - eased : 0) : pluck;
    out.thumb = 0;
  }
  const flat = track.damps ? dampShare(track.damps, i, time) : 0;
  out.flat = flat;
  out.pull = out.pull * (1 - flat) - HAND_MOTION.dampPress * flat;
}

/**
 * Gives the share of a pluck, from 0 to 1 (design 5.3): `1 - (1 - x)²` starts at full speed and
 * slows to a stop, as a release does.
 */
function pluckAt(track: HandTrack, k: number, time: number): number {
  const x = clamp01((time - (track.starts[k] ?? 0)) / (track.pluckTimes[k] || 1));
  return x * (2 - x);
}

/**
 * Gives the pull of a harp palm after a pluck, from 0 to 1, for `time` at or after the note start
 * (design 5.3). The palm floats on after the pluck so that it does not stop dead, ending by the
 * next move.
 */
function pullAt(track: HandTrack, k: number, time: number): number {
  const m = HAND_MOTION;
  const start = track.starts[k] ?? 0;
  const pluck = pluckAt(track, k, time);
  const span = Math.min(m.floatSec, (track.moveStarts[k + 1] ?? Infinity) - start);
  if (span <= (track.pluckTimes[k] ?? 0)) {
    return pluck;
  }
  const y = clamp01((time - start) / span);
  return (1 - m.float) * pluck + m.float * y * (2 - y);
}

/** The highest value of `sin(πx) sin²(πx / 2)`, at x = 2/3. */
const STRIKE_LIFT_TOP = (3 * Math.sqrt(3)) / 8;

/**
 * Gives the share of the lift for `x` from 0 to 1 (design 5.3): it starts with no speed and comes
 * down to the keys at full speed.
 */
function strikeLift(x: number): number {
  const half = Math.sin((Math.PI / 2) * x);
  return (Math.sin(Math.PI * x) * half * half) / STRIKE_LIFT_TOP;
}

/** The scratch closes of {@link handStateAt}. Each call writes them before it reads them. */
const closes: FingerCloses = { thumb: 0, fingers: 0 };

function dampShare(damps: Float64Array, i: number, time: number): number {
  const from = damps[2 * i] ?? 0;
  const to = damps[2 * i + 1] ?? 0;
  if (to <= from) {
    return 0;
  }
  const t = HAND_MOTION.dampMoveSec;
  return smoothstep((time - from) / t) * (1 - smoothstep((time - to) / t));
}

/**
 * Finds the wrist kick of each piano note (design 5.3, `docs/reference/piano-technique.md` section
 * 9.3). A note kicks only when the rise and the return of the note before end before its drop, so
 * two kicks do not add up.
 */
function wristKicks(notes: readonly HandNote[]): WristKicks {
  const m = HAND_MOTION;
  const releases = Float64Array.from(notes, (n, i) =>
    Math.min(n.end, notes[i + 1]?.start ?? n.end),
  );
  const free = (i: number): boolean =>
    i === 0 || (releases[i - 1] ?? 0) + 2 * m.kickRiseSec + m.kickDropSec <= (notes[i]?.start ?? 0);
  const drops = Float64Array.from(notes, (n, i) =>
    n.keys.length === 0 || !free(i)
      ? 0
      : m.kickDrop * clamp01((n.loudness - m.kickSoft) / (m.kickLoud - m.kickSoft)),
  );
  return { drops, releases };
}

/** Calculates the drop of the wrist of a piano hand, in radians: + down (design 5.3). */
function wristKickAt(kicks: WristKicks, starts: Float64Array, time: number): number {
  const m = HAND_MOTION;
  let sum = 0;
  for (let j = lastAtOrBefore(starts, time + m.kickDropSec); j >= 0; j--) {
    const drop = kicks.drops[j] ?? 0;
    const release = kicks.releases[j] ?? 0;
    if (drop > 0) {
      const down = smoothstep((time - (starts[j] ?? 0) + m.kickDropSec) / m.kickDropSec);
      const up = smoothstep((time - release) / m.kickRiseSec);
      const back = smoothstep((time - release - m.kickRiseSec) / m.kickRiseSec);
      sum += drop * (down - (1 + m.kickRise) * up + m.kickRise * back);
    }
    // A release is at the latest at the next start, so the notes before end their kicks earlier.
    if (release + 2 * m.kickRiseSec < time) {
      break;
    }
  }
  return sum;
}

function easeTurn(values: Float64Array, i: number, eased: number): number {
  const a = i > 0 ? (values[i - 1] ?? 0) : 0;
  return a + ((values[i] ?? 0) - a) * eased;
}
