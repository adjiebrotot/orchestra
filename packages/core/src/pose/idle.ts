import { hashUnit, mulberry32 } from './random.ts';
import { riseFallCycle } from './curves.ts';
import { LOOK_BLINK, lookBlink, overshoot } from './looks.ts';

/** The values of the idle layer (design 5.1). Its clock is the wall clock. */
export const IDLE_MOTION = {
  breathSec: [3.2, 4.4],
  /**
   * The parts of a breath that the breath in and the breath out take. The pause after the breath
   * out takes the rest. A real breath at rest breathes in for a shorter time than it breathes
   * out, and pauses before the next breath in.
   */
  breathIn: 0.35,
  breathOut: 0.5,
  /**
   * The length is the same in all windows of an animal, so the window of a time is a function of
   * the time alone.
   */
  blinkWindowSec: [2.5, 6],
  doubleBlink: 0.15,
  doubleBlinkSec: 0.25,
  lookWindowSec: 9,
  lookChance: 0.45,
  /** The length of a look, with the turns of the head. */
  lookSec: 2.4,
  lookTurnSec: 0.5,
  earWindowSec: 6,
  earChance: 0.4,
  earSec: 0.3,
  /**
   * The part of the twitches with both ears. In each other twitch, one ear twitches, the left ear
   * or the right ear at even odds, as a real ear turns on its own.
   */
  earBoth: 0.3,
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

/** The phases are from 0 to 1. */
export interface IdleParams {
  readonly seed: number;
  readonly blinkWindowSec: number;
  readonly breathSec: number;
  readonly breathPhase: number;
  readonly tailSec: number;
  readonly tailPhase: number;
  readonly tailSecondSec: number;
  readonly tailSecondPhase: number;
}

export interface IdleState {
  /** From -1 (out) to 1 (in). */
  breath: number;
  /** 0 is open eyes, 1 is closed eyes. */
  blink: number;
  /** From about -0.1 to about 1.1 with the pass over the end. */
  look: number;
  /** From 0 to 1. */
  earL: number;
  earR: number;
  /** From -1 to 1. */
  tail: number;
}

const SALT = {
  blink: 0x51ed,
  double: 0xd0b1,
  look: 0x10c4,
  ear: 0xea25,
  earSide: 0x51de,
} as const;

const BLINK_SEC = LOOK_BLINK.closeSec + LOOK_BLINK.openSec;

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

export function createIdleState(): IdleState {
  return { breath: 0, blink: 0, look: 0, earL: 0, earR: 0, tail: 0 };
}

/**
 * Gives the time since the start of a seeded event in the window of `time`, or -1 outside the
 * event. `durationSec` is shorter than `windowSec`.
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
 * Calculates the idle motion of one animal at `wallTime` seconds (design 5.1). The motion depends
 * only on the seeded values and the wall clock, so the animals stay alive while the music stops.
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
