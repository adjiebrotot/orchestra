import { MathUtils } from 'three';

import type { HandNote } from './hand-notes.ts';
import { chordPalm, clawOffset } from './piano-fingering.ts';
import type { PianoFingering, PianoPaw } from './piano-fingering.ts';
import { PIANO, pianoKeyPosition } from '../models/instruments/piano.ts';
import { smoothstep } from '../math.ts';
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
  press: 18 * MathUtils.DEG2RAD,
  /**
   * The share of the press of a claw, from the rest bend, that each claw next to it follows. Little
   * of the motion of a striking finger goes into its neighbors [38], so the share is small: about
   * 4° at the full press. A claw does not bend past the press by the spill.
   */
  spill: 0.1,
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
   * The largest mean speed of a drop, in radians per second. The eased drop is about 1.5 times
   * faster at its middle, so a claw turns less than about 1,000° per second. A short drop takes
   * a smaller lift.
   */
  dropSpeed: 650 * MathUtils.DEG2RAD,
  /**
   * The time in which a claw comes back to the rest bend after the note end, in seconds: the
   * release of a key (`KEY_MOTION.releaseSec` of `pose/piano-keys.ts`).
   */
  releaseSec: 0.06,
  /**
   * The largest spread of a toe to the side, in radians. The toes of a paw stand a fixed distance
   * apart, so the toes of a chord whose keys stand nearer or farther spread to their keys, as the
   * fingers of a pianist spread for a chord. With 35°, the outer toes reach about 3 cm to the
   * side, so the paw spans from about 2.5 to 6.8 white keys.
   */
  spread: 40 * MathUtils.DEG2RAD,
  /** The time in which a toe spreads before its drop, and comes back after its release, in seconds. */
  spreadSec: 0.12,
  /**
   * The bend that a spread toe adds, in radians for each unit of 1 - cos(spread). A toe that
   * spreads to the side turns around its knuckle, so its tip rises. The bend puts the tip back on
   * the key (`pnpm digit-keys`, height).
   */
  spreadPress: 2.0,
  /**
   * The largest distance along the keys from a toe to the key that it holds, in meters. The palm
   * goes to the keys of each new note. A toe that holds the key of a note before then stands
   * over another key, so it lets its key go when the palm leaves: the key stays down for the
   * length of its note, as with the damper pedal, and the toe presses no key that does not sound.
   */
  holdReach: 0.011,
  /** The time before the note that moves the palm at which a toe lets its key go, in seconds. */
  leaveSec: 0.06,
  /** The shortest time that a toe stays on its key, in seconds. */
  minHoldSec: 0.04,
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
  /** The spread of the toe to the side of the thumb in the press, in radians. */
  readonly spreads: Float64Array;
  /** The MIDI key of the press. */
  readonly keys: Uint8Array;
  /**
   * The bend of the press at the key bed, in radians: {@link DIGIT_MOTION.press}, and less for a
   * key that is higher than the place of the palm, such as the black key of a chord with a white
   * key.
   */
  readonly presses: Float64Array;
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
 * rate of the notes. The palm stands at the mean place of the keys of a chord
 * (`fingeredPalmX()` of `pose/hands.ts`), so each toe of a chord spreads to the side by the
 * distance that is left to its key, up to {@link DIGIT_MOTION.spread}.
 *
 * @param notes The notes of the hand, sorted by start.
 * @param fingering The fingering of the hand.
 * @param side The hand.
 * @param paw The paw.
 * @returns The track.
 */
export function buildDigitTrack(
  notes: readonly HandNote[],
  fingering: PianoFingering,
  side: 'L' | 'R',
  paw: PianoPaw,
): DigitTrack {
  const m = DIGIT_MOTION;
  const rows: [number, number, number, number, number, number, number][][] = Array.from(
    { length: DIGIT_COUNT },
    () => [],
  );
  // The place of the palm along the keys at each note: the mean of the places at which the toes
  // of the note stand with no spread.
  const placesOf = (i: number): number[] => {
    const places: number[] = [];
    for (let j = fingering.first[i] ?? 0; j < (fingering.first[i + 1] ?? 0); j++) {
      places.push(
        pianoKeyPosition(fingering.keys[j] ?? 60)[0] -
          clawOffset(fingering.fingers[j] ?? 3, side, paw),
      );
    }
    return places;
  };
  const palms = notes.map((_, i) => chordPalm(placesOf(i), side, paw));
  // The end of the hold of a toe on a key: the note end, or the time at which the palm leaves.
  // The toe is then up when the palm stands at the keys of the new note.
  const holdEnd = (i: number, place: number, end: number): number => {
    const start = notes[i]?.start ?? 0;
    // A note that starts while the toe still comes up also moves the palm under the toe.
    for (
      let j = i + 1;
      j < notes.length && (notes[j]?.start ?? Infinity) < end + m.releaseSec;
      j++
    ) {
      const palm = palms[j] ?? Number.NaN;
      if (Number.isFinite(palm) && Math.abs(place - palm) > m.holdReach) {
        return Math.max(start + m.minHoldSec, (notes[j]?.start ?? end) - m.leaveSec);
      }
    }
    return end;
  };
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
    const drop = rate >= m.fastRate ? m.fastDrop * gap : Math.min(m.dropSec, gap);
    // The place along the keys at which each toe stands with no spread, from the palm.
    const places = placesOf(i);
    const palm = palms[i] ?? 0;
    // The palm stands at the mean height of its lowest and its highest key (`palmPoint()` of
    // `pose/hands.ts`). A black key is higher than a white key, so its toe bends less.
    const height = (pianoKeyPosition(note.low)[1] + pianoKeyPosition(note.high)[1]) / 2;
    for (let j = from; j < to; j++) {
      const finger = MathUtils.clamp(fingering.fingers[j] ?? 3, 1, DIGIT_COUNT) - 1;
      const lift = Math.min(
        (m.lift[finger] ?? 0) * growth,
        Math.max(0, drop * m.dropSpeed - m.press),
      );
      // The thumb of the left paw lies toward the high keys, and the thumb of the right paw
      // toward the low keys.
      const toThumb = ((places[j - from] ?? palm) - palm) * (side === 'L' ? 1 : -1);
      const spread = MathUtils.clamp(
        Math.asin(MathUtils.clamp(toThumb / (paw.clawLever[finger] ?? 0.05), -1, 1)),
        -m.spread,
        m.spread,
      );
      rows[finger]?.push([
        note.start - drop,
        note.start,
        holdEnd(i, places[j - from] ?? palm, Math.max(note.end, note.start)),
        lift,
        spread,
        fingering.keys[j] ?? 60,
        m.press + (height - pianoKeyPosition(fingering.keys[j] ?? 60)[1]) / paw.clawDrop,
      ]);
    }
  }
  return {
    digits: rows.map((presses) => {
      presses.sort((a, b) => a[1] - b[1]);
      // A toe starts its next drop only after the end of its press before. In a fast tremolo, the
      // drop of the next press started before the note of the press before, so the toe was up at
      // its own note.
      for (let k = 1; k < presses.length; k++) {
        const press = presses[k];
        const end = presses[k - 1]?.[2] ?? Number.NEGATIVE_INFINITY;
        if (press) {
          press[0] = Math.min(Math.max(press[0], end), press[1]);
        }
      }
      // After a short gap, the claw lifts less, and after no gap, it stays down.
      const froms = Float64Array.from(presses, (p, k) => {
        const gap = p[0] - (presses[k - 1]?.[2] ?? Number.NEGATIVE_INFINITY);
        const share = MathUtils.clamp((gap - m.stayDownSec) / (m.liftSec - m.stayDownSec), 0, 1);
        return p[6] + (-p[3] - p[6]) * share;
      });
      return {
        downs: Float64Array.from(presses, (p) => p[0]),
        starts: Float64Array.from(presses, (p) => p[1]),
        ends: Float64Array.from(presses, (p) => p[2]),
        froms,
        spreads: Float64Array.from(presses, (p) => p[4]),
        keys: Uint8Array.from(presses, (p) => p[5]),
        presses: Float64Array.from(presses, (p) => p[6]),
      };
    }),
  };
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
 * bed at the note start and stays down until the note end, then comes back to the rest bend. Before
 * its next press, it lifts over {@link DIGIT_MOTION.liftSec}, but not before the end of its last
 * press. A claw with no press near the time keeps the rest bend. The claw follows its key: it
 * bends below the key top (a bend of 0) only as far as the key is down, so that it is not in a key
 * that came up before the end of its hand note, or that goes down later than the claw.
 *
 * @param presses The presses of the claw.
 * @param time The song time.
 * @param levels The level of each key of the piano, from 0 (up) to 1 (down), or `null` for keys
 *   that follow the claw.
 * @returns The bend, in radians.
 */
function digitBendAt(presses: DigitPresses, time: number, levels: Float32Array | null): number {
  const m = DIGIT_MOTION;
  const i = lastAtOrBefore(presses.downs, time);
  let bend: number = m.rest;
  let end = Number.NEGATIVE_INFINITY;
  if (i >= 0) {
    const down = presses.downs[i] ?? 0;
    const start = presses.starts[i] ?? 0;
    end = presses.ends[i] ?? 0;
    const lift = presses.froms[i] ?? m.rest;
    const press = presses.presses[i] ?? m.press;
    if (time < start) {
      bend = lift + (press - lift) * ramp(down, start, time);
    } else if (time <= end) {
      bend = press;
    } else {
      bend = press + (m.rest - press) * ramp(end, end + m.releaseSec, time);
    }
    // The top of the key of the press is at the bend of the press less the bend of the key dip.
    const level = levels ? (levels[(presses.keys[i] ?? 60) - PIANO.keys[0]] ?? 1) : 1;
    const top = press - m.press;
    bend = Math.min(bend, Math.max(top + m.press * level, Math.min(bend, top)));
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
 * @param levels The level of each key of the piano in the pose, or `null`.
 */
export function digitBendsAt(
  track: DigitTrack,
  time: number,
  weight: number,
  out: Float32Array,
  offset: number,
  levels: Float32Array | null,
): void {
  const m = DIGIT_MOTION;
  for (let k = 0; k < DIGIT_COUNT; k++) {
    const presses = track.digits[k];
    ownBends[k] = presses ? digitBendAt(presses, time, levels) : 0;
  }
  for (let k = 0; k < DIGIT_COUNT; k++) {
    // Each claw follows a part of the press of the claws next to it, as the tendons join them.
    const press = (j: number): number => Math.max(0, (ownBends[j] ?? m.rest) - m.rest);
    const own = ownBends[k] ?? 0;
    const play = Math.min(Math.max(own, m.press), own + m.spill * (press(k - 1) + press(k + 1)));
    out[offset + k] = play * weight + m.lap * (1 - smoothstep(weight / m.lapFade));
  }
}

/**
 * Gives the spread of one toe at a song time (design 5.3). The toe has the spread of its press
 * from the start of its drop to the note end. It goes there in {@link DIGIT_MOTION.spreadSec}
 * before the drop, and comes back to no spread in that time after the note end.
 *
 * @param presses The presses of the toe.
 * @param time The song time.
 * @returns The spread to the side of the thumb, in radians.
 */
function digitSpreadAt(presses: DigitPresses, time: number): number {
  const m = DIGIT_MOTION;
  const i = lastAtOrBefore(presses.downs, time);
  let spread = 0;
  let end = Number.NEGATIVE_INFINITY;
  if (i >= 0) {
    end = presses.ends[i] ?? 0;
    const own = presses.spreads[i] ?? 0;
    spread = time <= end ? own : own * (1 - ramp(end, end + m.spreadSec, time));
  }
  const next = i + 1;
  if (next < presses.downs.length) {
    const down = presses.downs[next] ?? 0;
    const from = Math.max(end, down - m.spreadSec);
    if (time > from && down > from) {
      spread += ((presses.spreads[next] ?? 0) - spread) * ramp(from, down, time);
    }
  }
  return spread;
}

/**
 * Writes the spreads of the five toes of a paw at a song time (design 5.3), and adds the bend
 * that puts the tip of each spread toe back on its key ({@link DIGIT_MOTION.spreadPress}). Call
 * it after {@link digitBendsAt}.
 *
 * @param track The presses of the toes of the paw.
 * @param time The song time.
 * @param weight The weight of the playing pose: the toes do not spread in the rest pose.
 * @param spreads The spreads of both paws, the left paw first.
 * @param bends The bends of both paws, the left paw first.
 * @param offset The index of the first toe of the paw: 0 or 5.
 */
export function digitSpreadsAt(
  track: DigitTrack,
  time: number,
  weight: number,
  spreads: Float32Array,
  bends: Float32Array,
  offset: number,
): void {
  for (let k = 0; k < DIGIT_COUNT; k++) {
    const presses = track.digits[k];
    const spread = presses ? digitSpreadAt(presses, time) * weight : 0;
    spreads[offset + k] = spread;
    bends[offset + k] =
      (bends[offset + k] ?? 0) + DIGIT_MOTION.spreadPress * (1 - Math.cos(spread));
  }
}

/** The bends of the claws of one paw before the spill. Each call writes it before it reads it. */
const ownBends = new Float64Array(DIGIT_COUNT);
