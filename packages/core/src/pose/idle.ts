import { hashUnit, mulberry32 } from './random.ts';
import { riseFallCycle } from './curves.ts';
import { LOOK_BLINK, lookBlink, overshoot } from './looks.ts';

/** The values of the idle layer (design 5.1). Its clock is the wall clock. */
export const IDLE_MOTION = {
  /** The shortest and the longest breath, in seconds. Each player gets a seeded value. */
  breathSec: [3.2, 4.4],
  /**
   * The parts of a breath that the breath in and the breath out take. The pause after the breath
   * out takes the rest. A real breath at rest breathes in for a shorter time than it breathes
   * out, and pauses before the next breath in.
   */
  breathIn: 0.35,
  breathOut: 0.5,
  /**
   * The shortest and the longest window of the blinks, in seconds. Each animal gets a seeded
   * length, and each blink falls at a seeded time in each window. The length is the same in all
   * windows of an animal, so the window of a time is a function of the time alone.
   */
  blinkWindowSec: [2.5, 6],
  /** The part of the windows with a second blink, and its start after the first blink. */
  doubleBlink: 0.15,
  doubleBlinkSec: 0.25,
  /** A look at the conductor can start in each window of this length. */
  lookWindowSec: 9,
  /** The part of the windows that hold a look. */
  lookChance: 0.45,
  /** The length of a look, with the turns of the head. */
  lookSec: 2.4,
  /**
   * The time of the turn of the head to the conductor and of the turn back, each with a pass over
   * its end (`overshoot()`).
   */
  lookTurnSec: 0.5,
  /** An ear twitch can start in each window of this length. */
  earWindowSec: 6,
  earChance: 0.4,
  earSec: 0.3,
  /**
   * The part of the twitches with both ears. In each other twitch, one ear twitches, the left ear
   * or the right ear at even odds, as a real ear turns on its own.
   */
  earBoth: 0.3,
  /** The shortest and the longest time of one sway of the tail. Each animal gets a seeded value. */
  tailSec: [4, 8],
  /**
   * The second, faster sway of the tail: its time as a part of the main time, from the first to
   * the second value, and its size as a part of the main sway. The two sways add, so that the
   * tail does not swing as a pendulum. The range keeps away from a half and a third of the main
   * time, because a second sway near such a part locks to the main sway and flattens one side.
   */
  tailSecond: [0.36, 0.46],
  tailSecondSize: 0.3,
} as const;

/** The seeded idle values of one animal. */
export interface IdleParams {
  /** The seed of the animal, for the windows of the blinks, the looks, and the ears. */
  readonly seed: number;
  /** The length of the windows of the blinks, in seconds. */
  readonly blinkWindowSec: number;
  readonly breathSec: number;
  /** The start of the breath cycle, from 0 to 1. */
  readonly breathPhase: number;
  /** The time of one sway of the tail, and the start of its cycle, from 0 to 1. */
  readonly tailSec: number;
  readonly tailPhase: number;
  /** The time of the second sway of the tail, and the start of its cycle. */
  readonly tailSecondSec: number;
  readonly tailSecondPhase: number;
}

/** The idle motion of one animal at one wall clock time. */
export interface IdleState {
  /** The breath, from -1 (out) to 1 (in): a breath in, a longer breath out, and a pause. */
  breath: number;
  /** 0 is open eyes, 1 is closed eyes. */
  blink: number;
  /** The weight of the look at the conductor, from about -0.1 to about 1.1 with the pass over the end. */
  look: number;
  /** The twitch of the left ear and of the right ear, from 0 to 1. */
  earL: number;
  earR: number;
  /** The sway of the tail, from -1 to 1: a seeded slow sway and a smaller, faster one. */
  tail: number;
}

/** The salts that give each idle motion its own windows. */
const SALT = {
  blink: 0x51ed,
  double: 0xd0b1,
  look: 0x10c4,
  ear: 0xea25,
  earSide: 0x51de,
} as const;

/** The time of one blink: the close and the open of a blink at the start of a look. */
const BLINK_SEC = LOOK_BLINK.closeSec + LOOK_BLINK.openSec;

/**
 * Makes the seeded idle values of one animal.
 *
 * @param seed The seed of the animal.
 * @returns The values.
 */
export function idleParams(seed: number): IdleParams {
  const next = mulberry32(seed);
  const between = ([low, high]: readonly [number, number]): number => low + (high - low) * next();
  const breathSec = between(IDLE_MOTION.breathSec);
  const breathPhase = next();
  const tailPhase = next();
  const tailSec = between(IDLE_MOTION.tailSec);
  return {
    seed,
    breathSec,
    breathPhase,
    tailSec,
    tailPhase,
    tailSecondSec: tailSec * between(IDLE_MOTION.tailSecond),
    tailSecondPhase: next(),
    blinkWindowSec: between(IDLE_MOTION.blinkWindowSec),
  };
}

/**
 * Makes an idle state with no motion.
 *
 * @returns The state.
 */
export function createIdleState(): IdleState {
  return { breath: 0, blink: 0, look: 0, earL: 0, earR: 0, tail: 0 };
}

/**
 * Gives the progress of an event that falls at a seeded time in each window of the wall clock.
 *
 * @param seed The seed of the animal and the event.
 * @param time The wall clock time, in seconds.
 * @param windowSec The length of a window.
 * @param chance The part of the windows that hold the event.
 * @param durationSec The length of the event. It is shorter than the window.
 * @returns The time since the start of the event, or -1 outside the event.
 */
function windowEvent(
  seed: number,
  time: number,
  windowSec: number,
  chance: number,
  durationSec: number,
): number {
  const window = Math.floor(time / windowSec);
  const u = hashUnit(seed, window);
  if (u >= chance) {
    return -1;
  }
  const start = window * windowSec + (u / chance) * (windowSec - durationSec);
  const dt = time - start;
  return dt >= 0 && dt <= durationSec ? dt : -1;
}

/**
 * Calculates the idle motion of one animal (design 5.1): the breath, the blinks, the looks at
 * the conductor, the ears, and the tail. The motion depends only on the seeded values and the
 * wall clock, so the animals stay alive while the music stops.
 *
 * @param params The seeded values of the animal.
 * @param wallTime The wall clock time, in seconds.
 * @param out The state to write.
 */
export function idleAt(params: IdleParams, wallTime: number, out: IdleState): void {
  const m = IDLE_MOTION;
  out.breath = riseFallCycle(
    wallTime / params.breathSec + params.breathPhase,
    m.breathIn,
    m.breathOut,
  );
  const main = Math.sin(2 * Math.PI * (wallTime / params.tailSec + params.tailPhase));
  const faster = Math.sin(2 * Math.PI * (wallTime / params.tailSecondSec + params.tailSecondPhase));
  out.tail = (main + m.tailSecondSize * faster) / (1 + m.tailSecondSize);

  // A blink closes fast and opens slower, as the blink of a look. A seeded part of the windows
  // holds a second blink.
  const window = params.blinkWindowSec;
  const blink = windowEvent(
    params.seed ^ SALT.blink,
    wallTime,
    window,
    1,
    m.doubleBlinkSec + BLINK_SEC,
  );
  const double = hashUnit(params.seed ^ SALT.double, Math.floor(wallTime / window)) < m.doubleBlink;
  out.blink =
    blink < 0 ? 0 : Math.max(lookBlink(blink), double ? lookBlink(blink - m.doubleBlinkSec) : 0);

  const look = windowEvent(
    params.seed ^ SALT.look,
    wallTime,
    m.lookWindowSec,
    m.lookChance,
    m.lookSec,
  );
  // The head turns a little past each end of the look and settles, and a blink starts the turn.
  if (look >= 0) {
    const back = m.lookSec - m.lookTurnSec;
    out.look =
      look < back ? overshoot(look / m.lookTurnSec) : 1 - overshoot((look - back) / m.lookTurnSec);
    out.blink = Math.max(out.blink, lookBlink(look));
  } else {
    out.look = 0;
  }

  const ear = windowEvent(params.seed ^ SALT.ear, wallTime, m.earWindowSec, m.earChance, m.earSec);
  const twitch = ear < 0 ? 0 : Math.sin((Math.PI * ear) / m.earSec);
  const side = hashUnit(params.seed ^ SALT.earSide, Math.floor(wallTime / m.earWindowSec));
  const left = side < m.earBoth + (1 - m.earBoth) / 2;
  const right = side < m.earBoth || !left;
  out.earL = left ? twitch : 0;
  out.earR = right ? twitch : 0;
}
