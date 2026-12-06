import { MathUtils } from 'three';

import type { HandNote } from './hand-notes.ts';
import type { PianoFingering } from './piano-fingering.ts';
import { PIANO } from '@pawchestra/core/models/instruments/piano.ts';
import { clamp01, smoothstep } from '@pawchestra/core/math.ts';
import { KEY_STRIKE_START, keyPressSec, keyStrike } from './piano-keys.ts';
import { lastAtOrBefore } from './blend.ts';

/** The number of claws of a paw: the digits 1 (the thumb side) to 5. */
const DIGIT_COUNT = 5;

/**
 * The motion of the claws of a piano paw (design 5.3, `docs/reference/piano-technique.md` 9.3). A
 * bend turns a claw around the curl axis of its paw, after the curl of the fingers: + down toward
 * the key, - up. The claw is short (about 3 cm in the app), so the angles stay moderate.
 */
const DIGIT_MOTION = {
  /** The bend of a claw on a key at the key bed. */
  press: 20 * MathUtils.DEG2RAD,
  /**
   * The share of the press of a claw, from the rest bend, that each claw next to it follows. Little
   * of the motion of a striking finger goes into its neighbors [38], so the share is small: about
   * 4° at the full press. A claw does not bend past the press by the spill.
   */
  spill: 0.15,
  /** The bend of a claw that plays no note: a little up, so that the pressing claw shows. */
  rest: -4 * MathUtils.DEG2RAD,
  /**
   * The bend of each claw in the rest pose, when the paw lies on the belly: up, so that the claw
   * tips stay out of the round belly. With no bend, they go 0.9 cm into the belly, with -10° 0.4
   * cm, and with -18° 0.5 cm (`pnpm pose-depth pianist`).
   */
  lap: -10 * MathUtils.DEG2RAD,
  /**
   * The weight of the playing pose at which the lap bend is gone. The paw leaves the belly early
   * in the lift. With a lap bend over the whole lift, the claw tips went 1.7 cm into the front of
   * the case in the lowering onto the keys, and with no lap bend 1.1 cm. With 0.25, they go 1.2 cm
   * into the case and 0.4 cm into the belly (`pnpm pose-depth pianist`).
   */
  lapFade: 0.25,
  /**
   * The lift of each claw before its strike at a slow tempo, from the thumb side: the thumb lifts
   * highest (26.1 mm) and the ring finger lowest (21.7 mm) [39].
   */
  lift: [14, 12.5, 12.5, 11.6, 12.3].map((deg) => deg * MathUtils.DEG2RAD),
  /** The share that the lift grows from 2 notes/s up to {@link DIGIT_MOTION.fastRate} [39]. */
  liftGrowth: 0.3,
  /**
   * The share of the lift of a note of loudness 0. The lift grows to the full lift at loudness
   * 1, as louder notes fall from a greater height. No source gives the share.
   */
  liftSoft: 0.5,
  /**
   * The turn of a claw through the key dip, in radians: the dip of a white key
   * (`PIANO.keyDip`) over a claw of about 3 cm. The claw tip meets the key top at the press bend
   * less this turn.
   */
  keyTravel: PIANO.keyDip / 0.03,
  /** The rate of the notes of a hand, in notes/s, at and above which the overlap starts [40]. */
  fastRate: 8,
  /** The time of the drop from the lift to the key bed at a slow tempo, in seconds. */
  dropSec: 0.08,
  /**
   * The share of the time from the note before at which a fast drop starts: above 1, the claw
   * starts down before the key of the note before reaches the key bed [40].
   */
  fastDrop: 1.2,
  /** The time of the lift before the drop, in seconds. */
  liftSec: 0.12,
  /**
   * The time from the end of the last press of a claw to its next drop below which the claw does
   * not lift: it stays on the keys, as a fast repeat of one finger does.
   */
  stayDownSec: 0.03,
  /**
   * The largest mean speed of a drop, in radians per second. A short drop takes a smaller lift.
   * The strike curve is fastest at the key bed, where the claw follows its key ({@link dropBend}):
   * a claw turns at most about 950° per second at a slow tempo.
   */
  dropSpeed: 650 * MathUtils.DEG2RAD,
  /**
   * The time in which a claw comes back to the rest bend after the note end, in seconds: the
   * release of a key (`KEY_MOTION.releaseSec` of `pose/piano-keys.ts`).
   */
  releaseSec: 0.06,
} as const;

/** The presses of one claw, sorted by the start of the drop. */
interface DigitPresses {
  /** The time at which the claw starts down from its lift. */
  readonly downs: Float64Array;
  /** The note start: the claw is at the key bed. */
  readonly starts: Float64Array;
  /** The note end: the claw comes up. */
  readonly ends: Float64Array;
  /** The bend at the start of the drop, in radians: the lift, or less after a short gap. */
  readonly froms: Float64Array;
  /** The press time of the key of each press, from the touch to the key bottom (`keyPressSec()`). */
  readonly keySecs: Float64Array;
}

/** The presses of the five claws of one paw (design 5.3). */
export interface DigitTrack {
  readonly digits: readonly DigitPresses[];
}

/**
 * Builds the presses of each claw of a piano paw from its fingering (design 5.3): each key of a
 * hand note is a press of the claw of its finger. The drop takes {@link DIGIT_MOTION.dropSec}, or
 * a share of the time from the note before at {@link DIGIT_MOTION.fastRate} notes/s and faster,
 * so that the claw starts down before the last key reaches the key bed. The lift grows with the
 * rate of the notes and with the loudness ({@link DIGIT_MOTION.liftSoft}), within the largest
 * mean speed of the drop. Each press keeps the press time of its key, so that the claw and the
 * key take the same strike curve ({@link dropBend}).
 *
 * @param notes The notes of the hand, sorted by start.
 * @param fingering The fingering of the hand.
 * @returns The track.
 */
export function buildDigitTrack(notes: readonly HandNote[], fingering: PianoFingering): DigitTrack {
  const m = DIGIT_MOTION;
  const rows: [number, number, number, number, number][][] = Array.from(
    { length: DIGIT_COUNT },
    () => [],
  );
  // The last press of each key, as the key track counts a repeat.
  const lastPress = new Map<number, number>();
  let before = Number.NEGATIVE_INFINITY;
  for (const [i, note] of notes.entries()) {
    const from = fingering.first[i] ?? 0;
    const to = fingering.first[i + 1] ?? from;
    if (to === from) {
      continue;
    }
    const gap = note.start - before;
    before = note.start;
    const rate = gap > 0 ? 1 / gap : 0;
    const growth = 1 + m.liftGrowth * MathUtils.clamp((rate - 2) / (m.fastRate - 2), 0, 1);
    const loud = m.liftSoft + (1 - m.liftSoft) * clamp01(note.loudness);
    const drop = rate >= m.fastRate ? m.fastDrop * gap : Math.min(m.dropSec, gap);
    for (let j = from; j < to; j++) {
      const finger = MathUtils.clamp(fingering.fingers[j] ?? 3, 1, DIGIT_COUNT) - 1;
      const lift = Math.min(
        (m.lift[finger] ?? 0) * growth * loud,
        Math.max(0, drop * m.dropSpeed - m.press),
      );
      const key = fingering.keys[j] ?? 0;
      const keySec = keyPressSec(note.start - (lastPress.get(key) ?? Number.NEGATIVE_INFINITY));
      lastPress.set(key, note.start);
      rows[finger]?.push([
        note.start - drop,
        note.start,
        Math.max(note.end, note.start),
        lift,
        keySec,
      ]);
    }
  }
  return {
    digits: rows.map((row) => {
      const presses = row.toSorted((a, b) => a[0] - b[0]);
      // After a short gap, the claw lifts less, and after no gap, it stays down.
      const froms = Float64Array.from(presses, (p, k) => {
        const gap = p[0] - (presses[k - 1]?.[2] ?? Number.NEGATIVE_INFINITY);
        const share = MathUtils.clamp((gap - m.stayDownSec) / (m.liftSec - m.stayDownSec), 0, 1);
        return m.press + (-p[3] - m.press) * share;
      });
      return {
        downs: Float64Array.from(presses, (p) => p[0]),
        starts: Float64Array.from(presses, (p) => p[1]),
        ends: Float64Array.from(presses, (p) => p[2]),
        froms,
        keySecs: Float64Array.from(presses, (p) => p[4]),
      };
    }),
  };
}

/**
 * Gives the bend of a claw in its drop to the key bed (design 5.3): one strike curve, so that the
 * claw and its key reach the key bottom together at their full speed. The claw eases out of its
 * lift and meets the key top ({@link DIGIT_MOTION.keyTravel} above the press) with the speed at
 * which the key starts ({@link KEY_STRIKE_START}). For the press time of the key, it follows the
 * key on its strike curve ({@link keyStrike}). A claw that starts on the key top or lower, or a
 * drop with only the press time, takes the strike curve for the whole drop.
 *
 * @param from The bend at the start of the drop, in radians.
 * @param down The start of the drop.
 * @param start The note start: the claw is at the key bed.
 * @param keySec The press time of the key, in seconds.
 * @param time The song time, from `down` to `start`.
 * @returns The bend, in radians.
 */
function dropBend(from: number, down: number, start: number, keySec: number, time: number): number {
  const m = DIGIT_MOTION;
  if (start <= down) {
    return m.press;
  }
  const top = m.press - m.keyTravel;
  const press = Math.min(keySec, start - down);
  const touch = start - press;
  if (from >= top || touch <= down || press <= 0) {
    return from + (m.press - from) * keyStrike((time - down) / (start - down));
  }
  if (time >= touch) {
    return top + (m.press - top) * keyStrike((time - touch) / press);
  }
  // A cubic Hermite step from no speed to the speed of the key at the touch, at most 3 times its
  // mean speed, so that it does not overshoot.
  const free = touch - down;
  const y = clamp01((time - down) / free);
  const speed = Math.min(3, (KEY_STRIKE_START * m.keyTravel * free) / (press * (top - from)));
  return from + (top - from) * y * y * (3 - 2 * y + speed * (y - 1));
}

/**
 * Gives the eased share of the way from one time to another, from 0 to 1.
 *
 * @param from The start time.
 * @param to The end time.
 * @param time The time.
 * @returns The share.
 */
function ramp(from: number, to: number, time: number): number {
  return to > from ? smoothstep((time - from) / (to - from)) : 1;
}

/**
 * Gives the bend of one claw at a song time (design 5.3). The claw drops from its lift to the key
 * bed at the note start on the strike curve of its key ({@link dropBend}), and stays down until
 * the note end, then comes back to the rest bend. Before
 * its next press, it lifts over {@link DIGIT_MOTION.liftSec}, but not before the end of its last
 * press. A claw with no press near the time keeps the rest bend.
 *
 * @param presses The presses of the claw.
 * @param time The song time.
 * @returns The bend, in radians.
 */
function digitBendAt(presses: DigitPresses, time: number): number {
  const m = DIGIT_MOTION;
  const i = lastAtOrBefore(presses.downs, time);
  let bend: number = m.rest;
  let end = Number.NEGATIVE_INFINITY;
  if (i >= 0) {
    const down = presses.downs[i] ?? 0;
    const start = presses.starts[i] ?? 0;
    end = presses.ends[i] ?? 0;
    const lift = presses.froms[i] ?? m.rest;
    if (time < start) {
      bend = dropBend(lift, down, start, presses.keySecs[i] ?? 0, time);
    } else if (time <= end) {
      bend = m.press;
    } else {
      bend = m.press + (m.rest - m.press) * ramp(end, end + m.releaseSec, time);
    }
  }
  const next = i + 1;
  if (next < presses.downs.length) {
    const down = presses.downs[next] ?? 0;
    const from = Math.max(end, down - m.liftSec);
    if (time > from && down > from) {
      const lift = presses.froms[next] ?? m.rest;
      bend += (lift - bend) * ramp(from, down, time);
    }
  }
  return bend;
}

/**
 * Writes the bends of the five claws of a paw at a song time (design 5.3): only from the track, the
 * time, and the weight, so a seek or a speed change is correct. Between the rest pose and the
 * play, the bend blends to the bend of the play. The lap bend is gone at the weight
 * {@link DIGIT_MOTION.lapFade}.
 *
 * @param track The presses of the claws of the paw.
 * @param time The song time.
 * @param weight The weight of the playing pose: 0 is the rest pose, with the bend
 *   {@link DIGIT_MOTION.lap}.
 * @param out The bends of both paws, the left paw first.
 * @param offset The index of the first claw of the paw in `out`: 0 or 5.
 */
export function digitBendsAt(
  track: DigitTrack,
  time: number,
  weight: number,
  out: Float32Array,
  offset: number,
): void {
  const m = DIGIT_MOTION;
  for (let k = 0; k < DIGIT_COUNT; k++) {
    const presses = track.digits[k];
    ownBends[k] = presses ? digitBendAt(presses, time) : 0;
  }
  for (let k = 0; k < DIGIT_COUNT; k++) {
    // Each claw follows a part of the press of the claws next to it, as the tendons join them.
    const own = ownBends[k] ?? 0;
    const spill = m.spill * (pressOf(k - 1) + pressOf(k + 1));
    const play = Math.min(Math.max(own, m.press), own + spill);
    out[offset + k] = play * weight + m.lap * (1 - smoothstep(weight / m.lapFade));
  }
}

/**
 * Gives the press of one claw past the rest bend, from {@link ownBends}.
 *
 * @param k The index of the claw, or an index out of the paw for no claw.
 * @returns The press, in radians: 0 or more.
 */
function pressOf(k: number): number {
  return Math.max(0, (ownBends[k] ?? DIGIT_MOTION.rest) - DIGIT_MOTION.rest);
}

/** The bends of the claws of one paw before the spill. Each call writes it before it reads it. */
const ownBends = new Float64Array(DIGIT_COUNT);
