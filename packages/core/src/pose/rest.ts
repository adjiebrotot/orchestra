import type { InstrumentId } from '../models/instruments/types.ts';
import { clamp01, smoothstep } from '../math.ts';
import { isInFamily } from './family.ts';
import { hashUnit, mixHash } from './random.ts';
import type { SeatAudibility, Transport } from './types.ts';

/** The times of the rest pose, in wall clock seconds (design 5.2, 5.5). */
export const REST_TIMES = {
  /**
   * The players keep their instruments up for this time after a pause or a stop. A pause in the
   * count-in has no hold (`Transport.holdSec`).
   */
  hold: 3,
} as const;

/** The timing of a lift or a lowering (design 5.2). */
interface RestMove {
  /** In wall clock seconds. */
  readonly delaySec: number;
  /** In wall clock seconds, above 0. */
  readonly durationSec: number;
  /**
   * The seeded skew of the curve of the move, near 1. A value below 1 moves the largest speed
   * nearer to the start, and a value above 1 nearer to the end.
   */
  readonly skew: number;
}

/** The seeded lift and lowering of the instruments of one animal (design 5.2, 5.5). */
export interface RestMotion {
  readonly lift: RestMove;
  readonly lower: RestMove;
  /**
   * The longest lift of the group of the animal, with its delay, in seconds. The players with a
   * carried instrument are one group, and the other players are a second group. A play with a
   * short count-in scales all lifts of a group by one factor, so that they end in time and keep
   * their order ({@link liftScale}). A long rest starts the lift of the animal by this time
   * before the entry (`findLongRests()` of `pose/long-rests.ts`).
   */
  readonly fitSec: number;
}

interface Range {
  readonly min: number;
  readonly max: number;
}

/** The ranges of the seeded lift and lowering of a player, in seconds (design 5.2). */
export const REST_MOTION = {
  /**
   * The duration of the lift of a player. A carried instrument ({@link carriesInstrument}) goes
   * from the lap to the jaw or to the lips, and its lift takes as long as the lowering on the
   * mean, because a real player brings the instrument up calmly. The lift of the other players
   * moves only the paws and the bow, so it is shorter.
   */
  liftSec: {
    carried: { min: 1.1, max: 1.5 },
    others: { min: 0.6, max: 0.9 },
  },
  lowerSec: { min: 1, max: 1.6 },
  /**
   * The delay of the lift of the principal of a seat. The woodwinds and the brass lift a moment
   * before the other seats, because they also take a breath before the first note.
   */
  seatLiftSec: {
    winds: { min: 0, max: 0.1 },
    others: { min: 0.05, max: 0.2 },
  },
  /** The delay of the lowering of the principal of a seat, after the hold. */
  seatLowerSec: { min: 0, max: 0.25 },
  /**
   * The ripple through a seat: the later players of a seat follow the principal, and their delay
   * comes nearer to this value with each player.
   */
  rippleSec: 0.45,
  /** Each player after the principal closes this seeded part of the ripple that remains. */
  rippleStep: { min: 0.3, max: 0.5 },
  skew: { min: 0.8, max: 1.25 },
  /** The lifts of a play end at least this time before its first sound. */
  leadMarginSec: 0.05,
} as const;

/**
 * Tells if a player carries its instrument from the lap to the jaw or to the lips in a lift
 * (design 5.2).
 */
function carriesInstrument(instrument: InstrumentId): boolean {
  return (
    instrument === 'violin' ||
    instrument === 'viola' ||
    isInFamily(instrument, ['woodwind', 'brass'])
  );
}

function liftFitSec(carried: boolean): number {
  const m = REST_MOTION;
  return (
    Math.max(m.seatLiftSec.winds.max, m.seatLiftSec.others.max) +
    m.rippleSec +
    (carried ? m.liftSec.carried.max : m.liftSec.others.max)
  );
}

/**
 * The longest lift of a player, with its delay: the fit of a carried instrument. After it, no
 * player moves for a play (design 5.2).
 */
export const LIFT_FIT_SEC = liftFitSec(true);

/** The longest lowering of a player, with its delay after the hold (design 5.2). */
export const LOWER_MAX_SEC =
  REST_MOTION.seatLowerSec.max + REST_MOTION.rippleSec + REST_MOTION.lowerSec.max;

/**
 * The lift and the lowering of the conductor (design 5.2, 5.4). The conductor gives the count-in,
 * so it does not vary.
 */
export const CONDUCTOR_MOTION: RestMotion = {
  lift: { delaySec: 0, durationSec: 0.3, skew: 1 },
  lower: { delaySec: 0, durationSec: 0.6, skew: 1 },
  fitSec: 0.3,
};

function inRange(range: Range, unit: number): number {
  return range.min + unit * (range.max - range.min);
}

const SEAT_SLOTS = { liftDelay: 0, lowerDelay: 1, liftRipple: 2, lowerRipple: 3 } as const;

function rippleDelay(seatSeed: number, slot: number, index: number): number {
  const m = REST_MOTION;
  const seed = mixHash(seatSeed, slot);
  let remaining = 1;
  for (let k = 1; k <= index; k++) {
    remaining *= 1 - inRange(m.rippleStep, hashUnit(seed, k));
  }
  return m.rippleSec * (1 - remaining);
}

/**
 * Chooses the seeded lift and lowering of a player (design 5.2). The principal (`index` 0) moves
 * first after the delay of `seatSeed`, and the later players follow in a ripple. Each move has its
 * own duration and curve from `next` in [0, 1), so a player that lifts early does not lower late.
 */
export function restMotion(
  instrument: InstrumentId,
  index: number,
  seatSeed: number,
  next: () => number,
): RestMotion {
  const m = REST_MOTION;
  const winds = isInFamily(instrument, ['woodwind', 'brass']);
  const seatLift = winds ? m.seatLiftSec.winds : m.seatLiftSec.others;
  const carried = carriesInstrument(instrument);
  const s = SEAT_SLOTS;
  return {
    lift: {
      delaySec:
        inRange(seatLift, hashUnit(seatSeed, s.liftDelay)) +
        rippleDelay(seatSeed, s.liftRipple, index),
      durationSec: inRange(carried ? m.liftSec.carried : m.liftSec.others, next()),
      skew: inRange(m.skew, next()),
    },
    lower: {
      delaySec:
        inRange(m.seatLowerSec, hashUnit(seatSeed, s.lowerDelay)) +
        rippleDelay(seatSeed, s.lowerRipple, index),
      durationSec: inRange(m.lowerSec, next()),
      skew: inRange(m.skew, next()),
    },
    fitSec: liftFitSec(carried),
  };
}

/** Eases the linear progress `x`, in [0, 1], with a seeded `skew`, near 1. */
export function easeMove(x: number, skew: number): number {
  return smoothstep(clamp01(x) ** skew);
}

/**
 * The overlap of the parts of the body in a lift and a lowering (design 5.2). In a lift the trunk
 * starts first and the paws settle last, and a lowering takes the reverse order, as a real player
 * sits up before the instrument comes up. The conductor and the winds keep one weight for all
 * parts.
 */
const MOVE_OVERLAP = {
  /** A larger value leads more. */
  trunk: 2,
  /** A larger value follows later. */
  arms: 1.5,
} as const;

/** Gives the weight of the trunk in a move (design 5.2): ahead of `weight`, in [0, 1]. */
export function trunkWeight(weight: number): number {
  return 1 - (1 - weight) ** MOVE_OVERLAP.trunk;
}

/**
 * Gives the weight of the arms and the instrument in a move (design 5.2): behind `weight`, in
 * [0, 1].
 */
export function armsWeight(weight: number): number {
  return weight ** MOVE_OVERLAP.arms;
}

/**
 * Gives the eased progress of a move, in [0, 1], at `elapsed` wall clock seconds since the change
 * (design 5.2). `scale` scales the delay and the duration to fit a short count-in.
 */
export function moveProgress(move: RestMove, elapsed: number, scale: number): number {
  const delay = move.delaySec * scale;
  const duration = move.durationSec * scale;
  if (elapsed <= delay) {
    return 0;
  }
  return duration > 0 ? easeMove((elapsed - delay) / duration, move.skew) : 1;
}

/**
 * Gives the factor, from 0 to 1, by which a play scales the lifts of a group (design 5.2), so they
 * end {@link REST_MOTION.leadMarginSec} before the first sound at `leadSec` wall clock seconds.
 */
export function liftScale(motion: RestMotion, leadSec: number): number {
  return Math.min(1, Math.max(0, leadSec - REST_MOTION.leadMarginSec) / motion.fitSec);
}

/** Gives the time derivative of {@link moveProgress}, in progress each second. */
function moveRate(move: RestMove, elapsed: number, scale: number): number {
  const duration = move.durationSec * scale;
  const x = duration > 0 ? (elapsed - move.delaySec * scale) / duration : 0;
  if (x <= 0 || x >= 1) {
    return 0;
  }
  // The derivative of smoothstep(x ** skew): 6 y (1 - y) × skew × x ** (skew - 1), with
  // y = x ** skew, and y × x ** (skew - 1) written as x ** (2 skew - 1).
  const { skew } = move;
  return (6 * (1 - x ** skew) * skew * x ** (2 * skew - 1)) / duration;
}

/**
 * The height and the speed of the last call of {@link moveAt}. Each call writes both before a
 * caller reads them, so the object holds no state from one call to the next.
 */
const MOVE = {
  /** In [0, 1]. */
  height: 0,
  /** In heights each second. */
  speed: 0,
};

/**
 * Gives the time in which a move brings `speed` (not 0) to 0 (design 5.2): `span` or less, so
 * that the curve keeps the full speed and stays in [0, 1]. The carried part of the curve,
 * `carry × s × (1 - s)²` with `carry` the speed times this time, is at most `4/27 × carry`. So a
 * speed away from `to` takes at most the room to the near limit, multiplied by 27/4. A speed
 * toward `to` takes at most `|to - from| × min(1, skew)²`, because the eased progress of the move
 * stays at least that far from its end.
 */
function carrySec(speed: number, from: number, to: number, skew: number, span: number): number {
  const delta = to - from;
  const room =
    speed * delta > 0
      ? Math.abs(delta) * Math.min(1, skew) ** 2
      : (speed > 0 ? 1 - from : from) * (27 / 4);
  return Math.min(span, Math.max(0, room) / Math.abs(speed));
}

/**
 * Writes the height and the speed of one move into {@link MOVE} (design 5.2). A Hermite term
 * keeps the speed at the change: `speed × T × s × (1 - s)²`, with `T` from {@link carrySec} and
 * `s` the part of `T` since the change. The term starts with the speed `speed` and ends with no
 * height and no speed.
 */
function moveAt(
  from: number,
  speed: number,
  to: number,
  move: RestMove,
  elapsed: number,
  holdSec: number,
  scale: number,
): void {
  const delta = to - from;
  MOVE.height = from + delta * moveProgress(move, elapsed - holdSec, scale);
  MOVE.speed = delta * moveRate(move, elapsed - holdSec, scale);
  if (speed === 0 || elapsed < 0) {
    return;
  }
  const span = carrySec(speed, from, to, move.skew, move.durationSec * scale);
  if (elapsed >= span) {
    return;
  }
  const s = elapsed / span;
  MOVE.height += speed * span * s * (1 - s) ** 2;
  MOVE.speed += speed * (1 - s) * (1 - 3 * s);
}

/**
 * Writes the height (0 for the rest pose, 1 for the playing pose) and the speed of the instruments
 * of an animal from the transport into {@link MOVE} (design 5.2). Each move starts from the height
 * and the speed at the change, in `transport.before`, so fast changes make no jump and no stop.
 */
function transportMove(motion: RestMotion, transport: Transport, wallTime: number): void {
  const changed = transport.changedAtWall;
  MOVE.height = 0;
  MOVE.speed = 0;
  if (changed === null) {
    return;
  }
  if (transport.before) {
    transportMove(motion, transport.before, changed);
  }
  const { height, speed } = MOVE;
  if (transport.playing) {
    const scale = liftScale(motion, transport.leadSec);
    moveAt(height, speed, 1, motion.lift, wallTime - changed, 0, scale);
  } else {
    moveAt(height, speed, 0, motion.lower, wallTime - changed, transport.holdSec, 1);
  }
}

/**
 * Calculates the height of the instruments of an animal, in [0, 1], at `wallTime` seconds from the
 * transport (design 5.2).
 */
export function transportHeight(
  motion: RestMotion,
  transport: Transport,
  wallTime: number,
): number {
  transportMove(motion, transport, wallTime);
  return MOVE.height;
}

/**
 * Writes the height (1 for audible, 0 for silent) and the speed of the instruments of a player
 * from the audibility of its seat into {@link MOVE} (design 5.5). Each move starts from the height
 * and the speed at the change, in `audibility.before`.
 */
function seatMove(
  motion: RestMotion,
  audibility: SeatAudibility | undefined,
  wallTime: number,
): void {
  if (!audibility) {
    MOVE.height = 1;
    MOVE.speed = 0;
    return;
  }
  const changed = audibility.changedAtWall;
  seatMove(motion, audibility.before ?? undefined, changed);
  const { height, speed } = MOVE;
  const { audible } = audibility;
  moveAt(
    height,
    speed,
    audible ? 1 : 0,
    audible ? motion.lift : motion.lower,
    wallTime - changed,
    0,
    1,
  );
}

/**
 * Calculates the height of the instruments of a player, in [0, 1], at `wallTime` seconds from the
 * audibility of its seat (design 5.5). With `undefined`, the seat has no change and the height is
 * 1.
 */
export function seatHeight(
  motion: RestMotion,
  audibility: SeatAudibility | undefined,
  wallTime: number,
): number {
  seatMove(motion, audibility, wallTime);
  return MOVE.height;
}

/**
 * Tells if all animals end the move of a transport by `wallTime` seconds (design 5.2). After that
 * time, the height of each animal is the end of the move, whatever came before the transport.
 */
export function transportSettled(transport: Transport, wallTime: number): boolean {
  const changed = transport.changedAtWall;
  if (changed === null) {
    return true;
  }
  const end = transport.playing ? LIFT_FIT_SEC : transport.holdSec + LOWER_MAX_SEC;
  return wallTime - changed >= end;
}

/**
 * Tells if all players of a seat end the move of its audibility by `wallTime` seconds (design
 * 5.5).
 */
export function seatSettled(audibility: SeatAudibility, wallTime: number): boolean {
  const end = audibility.audible ? LIFT_FIT_SEC : LOWER_MAX_SEC;
  return wallTime - audibility.changedAtWall >= end;
}
