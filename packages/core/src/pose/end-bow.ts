import { MathUtils } from 'three';

import { clamp01, smoothstep } from '../math.ts';
import type { Transport } from './types.ts';

/**
 * The end of a concert for the conductor (design 5.4, `conductor-technique.md` 8). The times are
 * wall seconds after the stop at the song end, so the pose stays a function of the transport. The
 * end card shows after the turn back (`END_CARD` of `apps/web/src/app/end-card.ts`), because the
 * card stands over the podium.
 *
 * ```text
 * wall s  0    0.4        1.4   1.7          3.4               5.3  5.7         7.4
 *         |hold| arms down |still| turn (left) | bow down,hold,up |face| turn back |
 * ```
 */
export const END_BOW = {
  silenceSec: 0.4,
  lowerSec: 1,
  stillSec: 0.3,
  turnSec: 1.7,
  downSec: 0.7,
  holdSec: 0.4,
  upSec: 0.8,
  faceSec: 0.4,
  /**
   * The bend of the spine: a bow from the waist with a straight back. A conductor bows less deeply
   * than a soloist, because the bow accepts the applause for the orchestra.
   */
  angle: 35 * MathUtils.DEG2RAD,
  /** The head bends this part of the bend more, so that the eyes look down. */
  head: 0.5,
  /**
   * The time in which a play during the bow turns the bear back to the orchestra: the steps of
   * {@link TURN_STEPS} from `returnShiftSec` end in it, and the bend and the arms come back in it.
   * It is at most `LIFT_FIT_SEC` of `pose/rest.ts`, because `changeTransport()` cuts the transport
   * before a play after that time, and the end motion then stops.
   */
  returnSec: 1.5,
  /**
   * The share of the turn to the audience below which the arms can lift: the arms lift only when
   * the bear nearly faces the orchestra. A playing arm of a turned body reaches across the body
   * to the beat point, and its paw swings fast.
   */
  armsTurn: 0.3,
} as const;

/**
 * The steps of a turn on the podium (design 5.4, `conductor-technique.md` 8). A foot moves only
 * while it is in the air. The planted foot keeps its place and its turn, and the hips turn over
 * it.
 */
export const TURN_STEPS = {
  /**
   * The first lift of a foot after the start of a full turn. The weight moves over the other foot
   * in this time.
   */
  shiftSec: 0.3,
  /** The first lift after a play during the bow. */
  returnShiftSec: 0.1,
  /** The time in the air of each step. */
  swingSec: 0.3,
  /** The time from the lift of one step to the lift of the next step. */
  pitchSec: 0.35,
  /** The largest turn of one foot past the other foot. */
  gap: 60 * MathUtils.DEG2RAD,
  /** The lift of a foot in a step, in head heights `H` of the body. */
  lift: 0.1,
  /**
   * The move of the hips toward the foot that carries the weight: the share of the way from the
   * middle of the feet to that foot.
   */
  weight: 0.3,
  /** The drop of the hips in the steps, in head heights `H`. */
  knees: 0.04,
  /** The share of the time in the air of a step in which the other foot carries the full weight. */
  carryShare: 0.2,
  /** The weight comes back between the feet in this time after the last step. */
  settleSec: 0.05,
  /** The hips start to turn this time before the first lift. */
  hipsLeadSec: 0.12,
  /** The head turns ahead of the hips by the turn of the hips this time later. */
  headLeadSec: 0.12,
  /** The head moves from its turn at the start to its lead in this time. */
  headEaseSec: 0.3,
} as const;

/** Angles are in radians; turns around +y are positive to the left. */
export interface EndMotion {
  /** The share of the playing pose that the arms keep, from 1 (up) to 0 (down at the sides). */
  arms: number;
  /** The turn of the hips around +y. */
  turn: number;
  /** The turn of the head ahead of the hips around +y. */
  headLead: number;
  /** The bend of the spine of the bow. */
  bend: number;
  footL: number;
  footR: number;
  /** From 0 to 1. */
  stepL: number;
  stepR: number;
  /**
   * The place of the hips between the feet, from -1 (over the right foot) to 1 (over the left
   * foot), as a share of {@link TURN_STEPS.weight}.
   */
  weight: number;
  /** From 0 to 1. */
  knees: number;
}

export function createEndMotion(): EndMotion {
  return {
    arms: 1,
    turn: 0,
    headLead: 0,
    bend: 0,
    footL: 0,
    footR: 0,
    stepL: 0,
    stepR: 0,
    weight: 0,
    knees: 0,
  };
}

export function stepsLegs(motion: EndMotion): boolean {
  return (
    motion.turn !== 0 ||
    motion.footL !== 0 ||
    motion.footR !== 0 ||
    motion.stepL !== 0 ||
    motion.stepR !== 0 ||
    motion.weight !== 0 ||
    motion.knees !== 0
  );
}

const TURN_START = END_BOW.silenceSec + END_BOW.lowerSec + END_BOW.stillSec;

const BOW_START = TURN_START + END_BOW.turnSec;

const BACK_START = BOW_START + END_BOW.downSec + END_BOW.holdSec + END_BOW.upSec + END_BOW.faceSec;

/** The end of the whole motion: after this time, the bear stands in the rest pose (design 5.2). */
export const END_BOW_SEC = BACK_START + END_BOW.turnSec;

/** The most steps of one turn. A half turn takes 4. */
const MAX_STEPS = 6;

/** A turn smaller than this, in radians, needs no step. */
const NO_TURN = 1e-6;

function ease(a: number, b: number, t0: number, t1: number, t: number): number {
  return t1 <= t0 ? (t < t1 ? a : b) : a + (b - a) * smoothstep((t - t0) / (t1 - t0));
}

interface StepPlan {
  count: number;
  /** 0 for the left foot, 1 for the right foot. */
  first: number;
  /** In radians. */
  readonly yaws: Float64Array;
}

/** Each call of {@link stepTurnAt} writes it first. */
const plan: StepPlan = { count: 0, first: 0, yaws: new Float64Array(MAX_STEPS) };

/** Each call of {@link planSteps} writes it. */
const plannedFeet = new Float64Array(2);

/** Plans the steps of a turn from `from` to `target`, in radians (design 5.4). */
function planSteps(from: EndMotion, target: number, out: StepPlan): void {
  const feet = plannedFeet;
  feet[0] = from.footL;
  feet[1] = from.footR;
  const dir = Math.sign(target - (from.footL + from.footR) / 2) || 1;
  const offL = Math.abs(target - from.footL);
  const offR = Math.abs(target - from.footR);
  if (from.stepL > 0 || from.stepR > 0) {
    out.first = from.stepL >= from.stepR ? 0 : 1;
  } else if (Math.abs(offL - offR) > NO_TURN) {
    out.first = offL > offR ? 0 : 1;
  } else {
    out.first = dir > 0 ? 0 : 1;
  }

  out.count = 0;
  for (let k = 0; k < MAX_STEPS; k++) {
    const moving = (out.first + k) % 2;
    const other = feet[1 - moving] ?? 0;
    const here = feet[moving] ?? 0;
    const lifted = k === 0 && (moving === 0 ? from.stepL : from.stepR) > 0;
    if (!lifted && Math.abs(target - here) < NO_TURN && Math.abs(target - other) < NO_TURN) {
      return;
    }
    const near = Math.abs(target - other) <= TURN_STEPS.gap + NO_TURN;
    const next = near ? target : other + dir * TURN_STEPS.gap;
    feet[moving] = next;
    out.yaws[k] = next;
    out.count = k + 1;
  }
}

function hipsTurnAt(
  start: number,
  target: number,
  shiftSec: number,
  count: number,
  t: number,
): number {
  const s = TURN_STEPS;
  const begin = Math.max(0, shiftSec - s.hipsLeadSec);
  const end = count > 0 ? shiftSec + (count - 1) * s.pitchSec + s.swingSec : shiftSec;
  return ease(start, target, begin, end, t);
}

/**
 * Calculates a turn with steps on the podium to `target`, in radians, at `t` seconds after the
 * start (design 5.4). `from` must not be `out`.
 *
 * ```text
 * t   0      shift    +pitch    +2 pitch  +3 pitch
 *     |weight | L up   | R up    | L up    | R up (close) | settle
 * ```
 */
function stepTurnAt(
  from: EndMotion,
  target: number,
  shiftSec: number,
  t: number,
  out: EndMotion,
): void {
  const s = TURN_STEPS;
  planSteps(from, target, plan);
  const { count, first, yaws } = plan;
  const lead = from.stepL > 0 || from.stepR > 0 ? 0 : shiftSec;

  out.footL = from.footL;
  out.footR = from.footR;
  out.stepL = 0;
  out.stepR = 0;
  let weight = from.weight;
  let weightAt = 0;
  let weighted = false;
  for (let k = 0; k < count; k++) {
    const moving = (first + k) % 2;
    const start = lead + k * s.pitchSec;
    // The foot that stays carries the full weight in the middle of the step.
    const support = moving === 0 ? -1 : 1;
    const carry = start + s.swingSec * (0.5 - s.carryShare / 2);
    const carried = start + s.swingSec * (0.5 + s.carryShare / 2);
    if (!weighted && t < carried) {
      out.weight = ease(weight, support, weightAt, carry, t);
      weighted = true;
    }
    weight = support;
    weightAt = carried;
    if (t < start) {
      break;
    }

    const share = clamp01((t - start) / s.swingSec);
    const before = moving === 0 ? out.footL : out.footR;
    const yaw = before + ((yaws[k] ?? target) - before) * smoothstep(share);
    // A foot in the air at the start comes down from its lift in its first step.
    const lifted = k === 0 ? (moving === 0 ? from.stepL : from.stepR) : 0;
    const lift = share >= 1 ? 0 : Math.sin(Math.PI * share) * (1 - lifted) + lifted * (1 - share);
    if (moving === 0) {
      out.footL = yaw;
      out.stepL = lift;
    } else {
      out.footR = yaw;
      out.stepR = lift;
    }
  }
  const last = count > 0 ? lead + (count - 1) * s.pitchSec + s.swingSec : lead;
  if (!weighted) {
    out.weight = ease(weight, 0, weightAt, last + s.settleSec, t);
  }

  const bent = count > 0 ? 1 : 0;
  const knees = from.knees + (bent - from.knees) * smoothstep(t / shiftSec);
  out.knees = ease(knees, 0, last - s.swingSec, last + s.settleSec, t);

  const start = from.turn;
  out.turn = hipsTurnAt(start, target, lead, count, t);
  const ahead = hipsTurnAt(start, target, lead, count, t + s.headLeadSec) - out.turn;
  // The head leaves the lead of the motion at the start in its own time, with no jump.
  const eased = smoothstep(t / s.headEaseSec);
  out.headLead = ahead * eased + from.headLead * (1 - eased);
}

function armsLimit(share: number): number {
  return 1 - smoothstep(share / END_BOW.armsTurn);
}

function noEndMotion(out: EndMotion): EndMotion {
  out.arms = 1;
  out.turn = 0;
  out.headLead = 0;
  out.bend = 0;
  out.footL = 0;
  out.footR = 0;
  out.stepL = 0;
  out.stepR = 0;
  out.weight = 0;
  out.knees = 0;
  return out;
}

function copyEndMotion(from: EndMotion, out: EndMotion): EndMotion {
  out.arms = from.arms;
  out.turn = from.turn;
  out.headLead = from.headLead;
  out.bend = from.bend;
  out.footL = from.footL;
  out.footR = from.footR;
  out.stepL = from.stepL;
  out.stepR = from.stepR;
  out.weight = from.weight;
  out.knees = from.knees;
  return out;
}

/** Each call writes it first. */
const turnFrom = createEndMotion();

function turnShare(motion: EndMotion, audienceTurn: number): number {
  return audienceTurn === 0 ? 0 : Math.min(1, Math.abs(motion.turn / audienceTurn));
}

/**
 * Calculates the motion of the conductor at `elapsed` wall seconds after the stop at the song end
 * (design 5.4). The arms factor comes back to 1 in the turn back. The transport lowers the arms of
 * the conductor before that (`REST_TIMES.hold` and the lowering of `CONDUCTOR_MOTION` end before
 * {@link BACK_START}), so this change does not show, and a play after the bow lifts the arms with
 * the normal lift.
 */
function endMotionAt(elapsed: number, audienceTurn: number, out: EndMotion): EndMotion {
  const b = END_BOW;
  noEndMotion(turnFrom);
  if (elapsed < BACK_START) {
    stepTurnAt(turnFrom, audienceTurn, TURN_STEPS.shiftSec, elapsed - TURN_START, out);
  } else {
    // The turn to the audience ends with the feet and the hips at the turn, and the weight
    // between the feet.
    turnFrom.turn = audienceTurn;
    turnFrom.footL = audienceTurn;
    turnFrom.footR = audienceTurn;
    stepTurnAt(turnFrom, 0, TURN_STEPS.shiftSec, elapsed - BACK_START, out);
  }
  const lowered = smoothstep((elapsed - b.silenceSec) / b.lowerSec);
  const raised = elapsed > BACK_START ? armsLimit(turnShare(out, audienceTurn)) : 0;
  out.arms = 1 - lowered * (1 - raised);

  const down = smoothstep((elapsed - BOW_START) / b.downSec);
  const up = smoothstep((elapsed - BOW_START - b.downSec - b.holdSec) / b.upSec);
  out.bend = b.angle * (down - up);
  return out;
}

/**
 * Calculates the motion of the conductor at the song end from the transport at `wallTime` seconds
 * (design 5.4). `audienceTurn` is the turn to the audience, in radians, positive to the left
 * (`ConductorLayer.audienceTurn`). The steps end before `changeTransport()` cuts a transport from
 * the chain, because a cut needs at least `LIFT_FIT_SEC` after a play.
 */
export function transportEndMotion(
  transport: Transport,
  wallTime: number,
  audienceTurn: number,
  out: EndMotion,
): EndMotion {
  const changed = transport.changedAtWall;
  if (changed === null) {
    return noEndMotion(out);
  }
  if (!transport.playing && transport.endedAtSong) {
    return endMotionAt(wallTime - changed, audienceTurn, out);
  }
  if (!transport.before) {
    return noEndMotion(out);
  }

  transportEndMotion(transport.before, changed, audienceTurn, out);
  const elapsed = wallTime - changed;
  if (elapsed <= 0 || !stepsLegs(out)) {
    out.bend *= elapsed > 0 ? 1 - smoothstep(elapsed / END_BOW.returnSec) : 1;
    if (elapsed > 0) {
      out.arms += (1 - out.arms) * smoothstep(elapsed / END_BOW.returnSec);
    }
    return out;
  }
  copyEndMotion(out, turnFrom);
  stepTurnAt(turnFrom, 0, TURN_STEPS.returnShiftSec, elapsed, out);
  const back = smoothstep(elapsed / END_BOW.returnSec);
  out.bend = turnFrom.bend * (1 - back);
  out.arms = Math.min(
    turnFrom.arms + (1 - turnFrom.arms) * back,
    armsLimit(turnShare(out, audienceTurn)),
  );
  return out;
}
