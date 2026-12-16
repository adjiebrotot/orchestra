import { MathUtils, Quaternion, Vector3 } from 'three';

import type { InstrumentId } from '../models/instruments/types.ts';
import { boneIndex } from '../models/rig.ts';
import { DIGITS } from '../models/body-format.ts';
import { X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import { lastAtOrBefore } from './blend.ts';
import { instrumentWeight, poseBowed } from './bowed.ts';
import { END_BOW, TURN_STEPS, createEndMotion, stepsLegs, transportEndMotion } from './end-bow.ts';
import type { EndMotion } from './end-bow.ts';
import { createIdleState, idleAt } from './idle.ts';
import {
  BATON_LEAD,
  BEAT_BODY,
  CONDUCTOR_HOLD,
  beatFollowAt,
  leadWeightAt,
  poseConductor,
} from './conductor.ts';
import type { ConductorState } from './conductor.ts';
import { createLeftHandState, eitherWeight, leftHandAt } from './conductor-left.ts';
import {
  EXPRESSION_MOTION,
  createExpressionState,
  expressBaton,
  expressionAt,
} from './conductor-expression.ts';
import type { ExpressionState } from './conductor-expression.ts';
import { batonAt, resumeLift } from './conductor-notes.ts';
import type { BatonState } from './conductor-notes.ts';
import { CUE_MOTION, createCueState, cueStateAt } from './cues.ts';
import type { CueState } from './cues.ts';
import {
  NO_COUNT_IN,
  countInAt,
  createCountIn,
  leaderNodAt,
  noteLayerTime,
  readyAt,
} from './count-in.ts';
import type { CountIn } from './count-in.ts';
import { poseChoir } from './choir.ts';
import { CHOIR_MOTION, choirStateAt, createChoirState } from './choir-notes.ts';
import type { ChoirState } from './choir-notes.ts';
import { BIND_ROTATIONS, NECK_SHARE, chainFrames, createFrame, setBoneRotation } from './frames.ts';
import type { Frame, TorsoFrames } from './frames.ts';
import { createHandState, handStateAt } from './hand-notes.ts';
import { headLeadAt } from './head-lead.ts';
import { poseHands, sideLeanAt } from './hands.ts';
import type { HandsState } from './hands.ts';
import { gestureSize } from './loudness.ts';
import { longRestHeight } from './long-rests.ts';
import { plannedLookAt } from './looks.ts';
import type { PlannedLook } from './looks.ts';
import { accentAt, activityAt, createActivity } from './passages.ts';
import type { Activity } from './passages.ts';
import { pedalLevelAt, posePedalFoot } from './pedal.ts';
import { digitBendsAt } from './piano-digits.ts';
import { PIANO_KEY_COUNT, keyLevelsAt } from './piano-keys.ts';
import { HARP_STRING_COUNT, stringSwingsAt } from './harp-strings.ts';
import { poseHarpFeet } from './harp-feet.ts';
import { pedalNotchesAt } from './harp-pedals.ts';
import { HARP_PEDALS } from '../models/instruments/harp.ts';
import {
  createSmallState,
  cymbalSwingAt,
  posePercussion,
  setWeightAt,
  smallStateAt,
} from './percussion.ts';
import { TAMBOURINE_HOLD } from './percussion-rig.ts';
import { createSwitchState } from './percussion-switch.ts';
import type { PercussionState } from './percussion.ts';
import type { IdleState } from './idle.ts';
import type { HandsLayer, NoteLayer, PlayerPlan, PosePlan } from './plan.ts';
import { clamp01 } from '../math.ts';
import { armsWeight, seatHeight, transportHeight, trunkWeight } from './rest.ts';
import { hipsOffset, plantFeet, sideMoveAt, stanceOffset, stepFeet } from './side-move.ts';
import type { Stance } from './side-move.ts';
import { createStrikeState, strikeStateAt } from './strikes.ts';
import { createDampState, dampStateAt } from './damps.ts';
import { bowStateAt, createBowState } from './strokes.ts';
import type { BowState } from './strokes.ts';
import { createWindState, windStateAt } from './wind-notes.ts';
import type { WindState } from './wind-notes.ts';
import { WIND_BODY, poseWind } from './winds.ts';
import type { AnimalPose, ScenePose, SeatAudibility, Transport } from './types.ts';

/** An animal pose that `poseAt()` writes in place, so that a frame makes no new pose buffers. */
export interface WritablePose extends AnimalPose {
  readonly rotations: Float32Array;
  rootOffset: [number, number, number];
  slideOffset: [number, number, number];
  readonly instrumentOffset: [number, number, number];
  pawTurnL: number | null;
  pawTurnR: number | null;
  pawBendR: number;
  blink: number;
  readonly keys: Float32Array | null;
  readonly strings: Float32Array | null;
  readonly pedals: Float32Array | null;
  readonly digits: Float32Array | null;
  readonly held?: Float32Array | null;
}

export interface ScenePoseBuffer extends ScenePose {
  readonly players: readonly WritablePose[];
  readonly conductor: WritablePose | null;
}

/** The angles of the body layer (design 5.1). */
const BODY_MOTION = {
  breathSpine: 0.6 * MathUtils.DEG2RAD,
  breathChest: 1 * MathUtils.DEG2RAD,
  /** The largest side sway of the spine with the beat, for a gesture size of 1. */
  sway: 2 * MathUtils.DEG2RAD,
  /**
   * A player in the default view is about 110 pixels high, so the base angles move the head about
   * 2 pixels.
   */
  scale: 1.5,
  lookNeck: NECK_SHARE,
  /**
   * The largest turn of the head around y of a wind player in a planned look while it plays: a
   * small turn that keeps the mouthpiece on the lips.
   */
  peek: 4 * MathUtils.DEG2RAD,
  ear: 12 * MathUtils.DEG2RAD,
  tail1: 8 * MathUtils.DEG2RAD,
  tail2: 12 * MathUtils.DEG2RAD,
} as const;

/**
 * The overlap of the ears and the tail (design 5.1): a loose part lags behind the motion of the
 * head and the trunk. The drag is the change of the angle of the head, or of the side sway of the
 * spine, in the last `lagSec`, so the pose stays a function of the times.
 */
const OVERLAP = {
  lagSec: 0.08,
  /** The turn of each ear for each radian of change of the angles of the head. */
  ear: 1,
  /**
   * The largest drag of an ear around each axis. A hanging ear takes `hanging` of it, because the
   * hanging ear of the dog lies near the cello.
   */
  earMax: 10 * MathUtils.DEG2RAD,
  hanging: 0.5,
  /** The turn of the first tail bone for each radian of change of the side sway of the spine. */
  tail: 3,
  tailMax: 8 * MathUtils.DEG2RAD,
} as const;

const BONES = {
  root: boneIndex('root'),
  spine: boneIndex('spine'),
  chest: boneIndex('chest'),
  neck: boneIndex('neck'),
  head: boneIndex('head'),
  earL: boneIndex('earL'),
  earR: boneIndex('earR'),
  tail1: boneIndex('tail1'),
  tail2: boneIndex('tail2'),
  jaw: boneIndex('jaw'),
  slide: boneIndex('slide'),
} as const;

function createPose(player: PlayerPlan): WritablePose {
  const { note } = player;
  return {
    rotations: Float32Array.from(BIND_ROTATIONS),
    rootOffset: [0, 0, 0],
    slideOffset: [0, 0, 0],
    instrumentOffset: [0, 0, 0],
    pawTurnL: null,
    pawTurnR: null,
    pawBendR: 0,
    blink: 0,
    keys: note.family === 'keyboard' && note.keys ? new Float32Array(PIANO_KEY_COUNT) : null,
    strings:
      note.family === 'harp' && note.strings ? new Float32Array(2 * HARP_STRING_COUNT) : null,
    pedals:
      note.family === 'harp' && note.pedals ? new Float32Array(HARP_PEDALS.order.length) : null,
    digits:
      (note.family === 'keyboard' && note.digits) || note.family === 'harp'
        ? new Float32Array(2 * DIGITS)
        : null,
    held: note.family === 'percussion' && note.small ? Float32Array.from([0, 1, 1]) : null,
  };
}

export function createScenePose(plan: PosePlan): ScenePoseBuffer {
  return {
    players: plan.players.map(createPose),
    conductor: plan.conductor ? createPose(plan.conductor) : null,
  };
}

/**
 * Gives the side sway of the beat layer at a song time, from -1 to 1, for sorted `beats` (design
 * 5.1). Its phase is the count of beats since the first beat, which has no jump at a beat or at a
 * change of the tempo. A lag subtracts a part of a beat from the phase, so that a change of the
 * beat length does not move the sway. The sway fades to 0 in the last beat, so that it stops with
 * no jump.
 */
export function beatSway(
  beats: Float64Array,
  time: number,
  beatsPerSide = 1,
  lagBeats = 0,
): number {
  const b = lastAtOrBefore(beats, time);
  const start = beats[b];
  const end = beats[b + 1];
  if (start === undefined || end === undefined || end <= start) {
    return 0;
  }

  const along = (time - start) / (end - start);
  const phase = b + along - lagBeats;
  if (phase <= 0) {
    return 0;
  }

  const fade = b === beats.length - 2 ? 1 - MathUtils.smoothstep(along, 0, 1) : 1;
  return fade * Math.sin((Math.PI * phase) / beatsPerSide);
}

const HEAD_SHARES = [
  [BONES.neck, BODY_MOTION.lookNeck],
  [BONES.head, 1 - BODY_MOTION.lookNeck],
] as const;

const turn = new Quaternion();
const second = new Quaternion();
/** Each frame writes it first. */
const stance: Stance = {
  turn: 0,
  footL: 0,
  footR: 0,
  liftL: 0,
  liftR: 0,
  weight: 0,
  drop: 0,
};
const yawAxis = new Vector3();
const rollAxis = new Vector3();

/** The angles that the motion family of an animal adds to its body layer (design 5.1, 5.3). */
interface BodyAngles {
  /**
   * The share of the idle breath that turns the spine and the chest. A wind player or a singer
   * that plays a phrase breathes with the phrase (5.3).
   */
  breath: number;
  /**
   * The share of the breath turn of the spine and the chest that the neck and the head turn back,
   * so that the gaze stays level: 1 for a free head. A head that holds the instrument follows the
   * chest while it plays: the violin under the chin, and the mouthpiece of a wind player.
   */
  level: number;
  /** In radians. */
  sway: number;
  /**
   * The change of {@link BodyAngles.sway} in the last `OVERLAP.lagSec`, for the drag of the tail.
   */
  swayStep: number;
  /**
   * The change of the sway in the `OVERLAP.lagSec` before that, for the drag of the second tail
   * bone, so that the motion travels down the tail.
   */
  swayStepBefore: number;
  /** The forward lean of the spine, in radians. */
  lean: number;
  /** In radians, on top of {@link BodyAngles.lean}. */
  slouch: number;
  /**
   * The part of the look at the conductor that the head turns. A wind player does not turn the
   * head from the mouthpiece while it plays.
   */
  look: number;
  /**
   * The part of a planned look that a wind player turns as a small turn of the head, at most
   * `BODY_MOTION.peek`, while it plays: the weight of the playing pose, or 0.
   */
  peek: number;
  /** The upward turn of the neck and the head, in radians. */
  lift: number;
  /** The turn of the chest around y, in radians: the sway of a singer. */
  twist: number;
  /**
   * The turn of the upper body around y, in radians: the turn of the conductor to a cued
   * section. The spine and the chest each turn half of it.
   */
  turn: number;
  /** The turn of the neck and the head around y, in radians, on top of the idle look. */
  headTurn: number;
  /**
   * The lean of the count-in of the leader of a chamber group, in radians, on top of
   * {@link BodyAngles.lean} (design 5.4).
   */
  nod: number;
  /** The upward turn of the head with the nod, on top of {@link BodyAngles.lift}. */
  nodHead: number;
  /**
   * The side turn of the neck and the head around z, in radians, on top of the side sway of the
   * spine: a positive roll turns the head to the left, as a positive sway does. A side move behind
   * the notes and the side lean of a pianist turn the head back by the side lean of the spine, so
   * that the eyes stay level.
   */
  roll: number;
  /**
   * The forward lean of the spine, in radians, that the turns of the neck and the head undo in
   * their axes: the look to the side turns the head around the vertical of the world, and the
   * roll around the forward direction of the world. Thus a look to the side keeps the eyes level
   * over a leaned spine.
   */
  upright: number;
}

/**
 * The motion families whose head is free while they play, so that the head of a leader nods with
 * the upper body (design 5.4). A bowed player holds the violin under the chin, and a wind player
 * holds the mouthpiece at the mouth, so their nod is in the upper body only.
 */
const FREE_HEADS: ReadonlySet<NoteLayer['family']> = new Set<NoteLayer['family']>([
  'keyboard',
  'harp',
  'percussion',
  'choir',
]);

/**
 * The instruments that stand on the floor in front of the player (design 5.4). The instrument
 * does not lean with the upper body, so a leader of these lifts the head with the breath and
 * drops it to level on the downbeat, with no lean. A lean of the upper body brought the head of
 * a cellist 0.025 m from the neck of the cello, and a nod of the head down 0.029 m. The nod of
 * 6° put the chest of the harpist 1.6 cm into the treble strings at the downbeat.
 */
const FLOOR_INSTRUMENTS: ReadonlySet<InstrumentId> = new Set<InstrumentId>([
  'cello',
  'contrabass',
  'harp',
]);

function drag(change: number, factor: number, max: number): number {
  return MathUtils.clamp(-factor * change, -max, max);
}

function writeEar(r: Float32Array, bone: number, roll: number, yaw: number, pitch: number): void {
  turn.setFromAxisAngle(Z_AXIS, roll);
  turn.multiply(second.setFromAxisAngle(Y_AXIS, yaw));
  setBoneRotation(r, bone, turn.multiply(second.setFromAxisAngle(X_AXIS, pitch)));
}

/**
 * Gives the share of the turn of the head toward the conductor (design 5.1). A planned look comes
 * before an idle look, and the idle look fills the rest of the turn.
 */
function lookShare(planned: PlannedLook, idle: IdleState, activity: Activity): number {
  return planned.weight + idle.look * (1 - activity.busy) * (1 - clamp01(planned.weight));
}

function peekOf(player: PlayerPlan, planned: PlannedLook, body: BodyAngles): number {
  const m = BODY_MOTION;
  return MathUtils.clamp(player.lookYaw, -m.peek, m.peek) * planned.weight * body.peek;
}

/**
 * Writes the body layer of one animal (design 5.1) and calculates the frames of the torso from
 * which the note layer hangs the arms. The legs keep the bind pose (4.7), except the right leg of
 * a pianist on the damper pedal and the legs of a side move (5.3).
 */
function writeBody(pose: WritablePose, player: PlayerPlan, scratch: FrameScratch): void {
  const m = BODY_MOTION;
  const r = pose.rotations;
  const { idle, body } = scratch;
  const breath = idle.breath * body.breath * bodyScale(player);
  turn.setFromAxisAngle(Y_AXIS, body.turn / 2);
  turn.multiply(second.setFromAxisAngle(Z_AXIS, body.sway));
  setBoneRotation(
    r,
    BONES.spine,
    turn.multiply(
      second.setFromAxisAngle(X_AXIS, -body.lean - body.nod - body.slouch - breath * m.breathSpine),
    ),
  );
  turn.setFromAxisAngle(Y_AXIS, body.twist + body.turn / 2);
  setBoneRotation(
    r,
    BONES.chest,
    turn.multiply(second.setFromAxisAngle(X_AXIS, -breath * m.breathChest)),
  );
  yawAxis.set(0, Math.cos(body.upright), Math.sin(body.upright));
  rollAxis.set(0, -Math.sin(body.upright), Math.cos(body.upright));
  const { planned, activity, activityBefore } = scratch;
  const look = lookShare(planned, idle, activity);
  const peek = peekOf(player, planned, body);
  // The seeded turn and tilt of the head follow the share of the look, so that a wind player keeps
  // the mouthpiece on the lips.
  const { posture } = player;
  const yaw = (player.lookYaw * look + posture.turn) * body.look + peek + body.headTurn;
  const roll = body.roll + posture.tilt * body.look;
  const level = breath * (m.breathSpine + m.breathChest) * body.level;
  const pitch = player.lookPitch * look * body.look + body.lift + body.nodHead + level;
  for (const [bone, part] of HEAD_SHARES) {
    turn.setFromAxisAngle(rollAxis, roll * part);
    turn.multiply(second.setFromAxisAngle(yawAxis, yaw * part));
    setBoneRotation(r, bone, turn.multiply(second.setFromAxisAngle(X_AXIS, pitch * part)));
  }
  const { idleBefore, plannedBefore } = scratch;
  const lookBefore = lookShare(plannedBefore, idleBefore, activityBefore);
  const peekBefore = peekOf(player, plannedBefore, body);
  const o = OVERLAP;
  const earMax = player.earTwitch === 0 ? o.earMax * o.hanging : o.earMax;
  const dragYaw = drag(
    player.lookYaw * (look - lookBefore) * body.look + peek - peekBefore,
    o.ear,
    earMax,
  );
  const dragPitch = drag(player.lookPitch * (look - lookBefore) * body.look, o.ear, earMax);
  const dragRoll = drag(body.swayStep, o.ear, earMax);
  const spread = posture.ear * (player.earTwitch === 0 ? o.hanging : 1);
  const twitchL = idle.earL * player.earTwitch * m.ear + spread;
  const twitchR = -(idle.earR * player.earTwitch * m.ear + spread);
  writeEar(r, BONES.earL, twitchL + dragRoll, dragYaw, dragPitch);
  writeEar(r, BONES.earR, twitchR + dragRoll, dragYaw, dragPitch);
  // The second tail bone takes the idle sway and the drag one `lagSec` later than the first, so
  // that the motion travels down the tail.
  const tail1 = (idle.tail * m.tail1 + drag(body.swayStep, o.tail, o.tailMax)) * player.tailSway;
  const tail2 =
    (idleBefore.tail * m.tail1 + drag(body.swayStepBefore, o.tail, o.tailMax)) * player.tailSway;
  setBoneRotation(r, BONES.tail1, turn.setFromAxisAngle(Y_AXIS, tail1));
  setBoneRotation(r, BONES.tail2, turn.setFromAxisAngle(Y_AXIS, tail2 * (m.tail2 / m.tail1)));
  pose.blink = Math.max(idle.blink, planned.blink);
  chainFrames(player.skeleton, r, scratch.chain, pose.rootOffset);
}

/** Gives the side sway of the spine of a player, in radians (design 5.1, 5.3). */
function swayOf(
  plan: PosePlan,
  player: PlayerPlan,
  noteTime: number,
  weight: number,
  activity: Activity,
): number {
  const size = swaySize(player, weight, activity);
  if (size === 0) {
    return 0;
  }
  const { sign, lag, pulsesPerSide } = player.sway;
  return size * sign * beatSway(plan.pulses, noteTime, pulsesPerSide, lag);
}

/** Gives the angle at the top of a sway side, in radians. */
function swaySize(player: PlayerPlan, weight: number, activity: Activity): number {
  if (activity.weight === 0 || weight === 0) {
    return 0;
  }
  const gesture = gestureSize(activity.loudness, player.amplitude);
  return BODY_MOTION.sway * bodyScale(player) * gesture * activity.weight * weight;
}

/**
 * The largest share of the sway size that the lean of a keyboard player adds to a sway side away
 * from the lean, and the largest share of the lean that the sway takes off a held lean (design
 * 5.3, {@link leanedSway}). A share below 1 keeps the spine on one side in the sway side.
 */
const LEAN_SHARE = 0.8;

/**
 * The part of a pulse in which the lean of a keyboard player comes in from 0 at a turn, or goes
 * out to 0 at a turn ({@link leanedSway}). Reason: with a change over the whole side, the trunk
 * lagged a leap of the paws, and the upper arm went deeper into the shoulder.
 */
const LEAN_RAMP = 0.3;

/** The activity of {@link sideForm} at the middle of a sway side. Each call writes it first. */
const sideActivity = createActivity();

/**
 * Gives the number of pulses since the first pulse, less `lag` in pulses, or -1 out of the pulses.
 */
function swayPhase(pulses: Float64Array, time: number, lag: number): number {
  const b = lastAtOrBefore(pulses, time);
  const start = pulses[b];
  const end = pulses[b + 1];
  if (start === undefined || end === undefined || end <= start) {
    return -1;
  }
  return b + (time - start) / (end - start) - lag;
}

/**
 * Gives the song time of a phase of the beat sway ({@link swayPhase}). `pulses` must have at least
 * 2 times.
 */
function phaseTime(pulses: Float64Array, phase: number, lag: number): number {
  const at = phase + lag;
  const i = MathUtils.clamp(Math.floor(at), 0, pulses.length - 2);
  const start = pulses[i] ?? 0;
  const end = pulses[i + 1] ?? start;
  return start + (at - i) * (end - start);
}

/**
 * Gives the form of the lean of a keyboard player in one sway side, with the sign of the lean at
 * the middle of the side (design 5.3, {@link leanedSway}).
 */
function sideForm(plan: PosePlan, player: PlayerPlan, note: HandsLayer, side: number): number {
  const { sign, lag, pulsesPerSide } = player.sway;
  const time = phaseTime(plan.pulses, (side + 0.5) * pulsesPerSide, lag);
  const lean = sideLeanAt(note.rig, note.left, note.right, time);
  const leanSign = lean < 0 ? -1 : 1;
  if (leanSign === (side % 2 === 0 ? sign : -sign)) {
    return SIDE_TOWARD * leanSign;
  }
  activityAt(player.passages, time, sideActivity);
  return (Math.abs(lean) >= swaySize(player, 1, sideActivity) ? SIDE_HELD : SIDE_AWAY) * leanSign;
}

/**
 * A sway side away from the lean, in which the spine sways across the middle ({@link sideForm}).
 */
const SIDE_AWAY = 1;
/** A sway side away from the lean, in which the lean holds ({@link sideForm}). */
const SIDE_HELD = 2;
/** A sway side toward the lean ({@link sideForm}). */
const SIDE_TOWARD = 3;

/**
 * Adds the side lean of a keyboard player toward its keys to its beat sway, in radians (design
 * 5.3), so that the spine changes its side only at the turns of the beat sway.
 *
 * Reason: with the lean added to the sway, the spine changed its side where the sway came near the
 * lean, or where the lean crossed the middle at a leap of the paws, and a side of 0.1 s to 0.5 s
 * came between two sides of the beat.
 */
function leanedSway(
  plan: PosePlan,
  player: PlayerPlan,
  note: HandsLayer,
  noteTime: number,
  trunk: number,
  activity: Activity,
  sway: number,
): number {
  const lean = sideLeanAt(note.rig, note.left, note.right, noteTime) * trunk;
  const size = swaySize(player, trunk, activity);
  const { pulsesPerSide } = player.sway;
  const phase = swayPhase(plan.pulses, noteTime, player.sway.lag);
  if (size === 0 || lean === 0 || phase <= 0) {
    return sway + lean;
  }
  const side = Math.floor(phase / pulsesPerSide);
  const along = phase / pulsesPerSide - side;
  const swayed = Math.min(Math.abs(sway) / size, 1);
  const form = sideForm(plan, player, note, side);
  if (Math.abs(form) === SIDE_AWAY) {
    return sway + Math.sign(lean) * Math.min(Math.abs(lean), LEAN_SHARE * size) * swayed;
  }
  // The lean of the side keeps the side of the lean at the middle, so that a lean that crosses
  // the middle does not move the spine across it in the side.
  const toward = Math.sign(form);
  const kept = toward * Math.max(0, toward * lean);
  // A share of 0 at a turn changes to the full lean in the first or the last part of the side
  // (LEAN_RAMP), so that the trunk follows a leap.
  const from = turnShare(form, sideForm(plan, player, note, side - 1));
  const to = turnShare(form, sideForm(plan, player, note, side + 1));
  const ramp = LEAN_RAMP / pulsesPerSide;
  const rise = from === 1 ? 1 : MathUtils.smoothstep(along, 0, ramp);
  const fall = to === 1 ? 1 : 1 - MathUtils.smoothstep(along, 1 - ramp, 1);
  const share = Math.max(swayed, Math.min(rise, fall));
  if (Math.abs(form) === SIDE_HELD) {
    // The sway takes at most a part of the lean, so the spine stays on the side of the lean.
    return kept * share + sway * Math.min(1, (LEAN_SHARE * Math.abs(kept) * share) / size);
  }
  return sway + kept * share;
}

function turnShare(form: number, next: number): number {
  return Math.abs(next) !== SIDE_AWAY && Math.sign(next) === Math.sign(form) ? 1 : 0;
}

/** The largest accent lean (design 5.1). */
const ACCENT_LEAN = 1.5 * MathUtils.DEG2RAD;

/**
 * The lean of the spine forward into a full accent of each instrument that leans (`accentAt()`,
 * design 5.1, 5.3), at an effort of 1 (`PlayerPlan.effort`). The keys, the strings of a floor
 * instrument, and the bars stay in place, so these instruments take the angle that their arm gate
 * and clearance sweep permit. The contrabass takes no lean of the spine, because a lean of 0.5°
 * folded the bow arm of the bassist past the base: a bassist nods the head ({@link ACCENT_NODS}).
 */
const ACCENT_LEANS: Partial<Readonly<Record<InstrumentId, number>>> = {
  violin: ACCENT_LEAN,
  viola: ACCENT_LEAN,
  flute: ACCENT_LEAN,
  oboe: ACCENT_LEAN,
  clarinet: ACCENT_LEAN,
  bassoon: ACCENT_LEAN,
  horn: ACCENT_LEAN,
  trumpet: ACCENT_LEAN,
  trombone: ACCENT_LEAN,
  tuba: ACCENT_LEAN,
  piano: ACCENT_LEAN / 3,
  timpani: ACCENT_LEAN,
  xylophone: ACCENT_LEAN / 2,
  cello: ACCENT_LEAN,
  harp: ACCENT_LEAN,
};

/**
 * The nod of the neck and the head down into a full accent ({@link ACCENT_LEANS}) of each
 * instrument that answers an accent with the head only, with the trunk still. Reason: a lean of
 * the spine or of the chest only (1.5° each) folded the bow arm of the bassist past the base, and
 * the arms hang from the chest, so a nod leaves them as they are.
 */
const ACCENT_NODS: Partial<Readonly<Record<InstrumentId, number>>> = {
  contrabass: ACCENT_LEAN,
};

/**
 * Gives the lean of a player into its loud chords, in radians. A positive lean goes forward
 * (design 5.1, 5.3).
 */
function accentLean(
  player: PlayerPlan,
  noteTime: number,
  trunk: number,
  activity: Activity,
  leans: Partial<Readonly<Record<InstrumentId, number>>> = ACCENT_LEANS,
): number {
  const size = leans[player.instrument] ?? 0;
  if (size === 0) {
    return 0;
  }
  const effort = player.effort * activity.weight * trunk;
  return size * effort * accentAt(player.passages, noteTime);
}

function bodyScale(player: PlayerPlan): number {
  return player.seatIndex < 0 || BASE_BODY_INSTRUMENTS.has(player.instrument)
    ? 1
    : BODY_MOTION.scale;
}

/**
 * The instruments whose players keep the base angles of the breath and the sway (design 5.1). A
 * floor instrument does not lean with the body, and a larger sway put the right upper arm of the
 * harpist deeper into the neck of the harp in a part of the play. These players also take no
 * seeded slouch: with it, the upper arm of the harpist went into the neck of the harp in the lift
 * and in the rest.
 */
const BASE_BODY_INSTRUMENTS: ReadonlySet<InstrumentId> = new Set<InstrumentId>([
  'cello',
  'contrabass',
  'harp',
]);

/**
 * The states that `poseAt()` writes for each player, so that a frame makes no new objects. Each
 * call writes each field before it reads it, so the object holds no state from one call to the
 * next.
 */
interface FrameScratch {
  /** The frames of the root, the hips, the spine, and the chest of the current animal. */
  readonly chain: readonly Frame[];
  readonly torso: TorsoFrames;
  readonly idle: IdleState;
  readonly planned: PlannedLook;
  /** The idle motion and the planned look of the current animal `OVERLAP.lagSec` earlier. */
  readonly idleBefore: IdleState;
  readonly plannedBefore: PlannedLook;
  readonly body: BodyAngles;
  /**
   * The activity of the current animal at the song time, `OVERLAP.lagSec` earlier, and two
   * `lagSec` earlier.
   */
  readonly activity: Activity;
  readonly activityBefore: Activity;
  readonly activityEarlier: Activity;
  readonly bow: BowState;
  readonly wind: WindState;
  readonly hands: HandsState;
  readonly choir: ChoirState;
  readonly strikes: PercussionState;
  readonly conductor: ConductorState;
  /** The cue motion of the conductor `CUE_MOTION.headLeadSec` after the song time. */
  readonly leadCue: CueState;
  readonly expression: ExpressionState;
  /** The point of the baton at the start of the final chord (design 5.4). */
  readonly chordPoint: BatonState;
  audibility: readonly (SeatAudibility | undefined)[];
  wallTime: number;
  /** The count-in of the last play, or `NO_COUNT_IN` after a seek during play (5.2, 5.4). */
  countIn: CountIn;
  songTime: number;
  transport: Transport;
  readonly end: EndMotion;
  /** The nod of the leader of a chamber group in the count-in, in radians, or 0 (design 5.4). */
  leaderNod: number;
}

/** The transport of {@link FRAME} before the first call: the rest pose. Each call replaces it. */
const NO_TRANSPORT: Transport = {
  playing: false,
  changedAtWall: null,
  before: null,
  startSec: 0,
  seekStart: false,
  endedAtSong: false,
  holdSec: 0,
  leadSec: 0,
};

/** The audibility of {@link FRAME} between two calls, so that it keeps no array of a caller. */
const NO_SEATS: readonly (SeatAudibility | undefined)[] = [];

function createFrameScratch(): FrameScratch {
  const root = createFrame();
  const chest = createFrame();
  return {
    chain: [root, createFrame(), createFrame(), chest],
    torso: { root, chest },
    idle: createIdleState(),
    planned: { weight: 0, blink: 0 },
    idleBefore: createIdleState(),
    plannedBefore: { weight: 0, blink: 0 },
    body: {
      breath: 1,
      level: 1,
      sway: 0,
      swayStep: 0,
      swayStepBefore: 0,
      lean: 0,
      slouch: 0,
      look: 1,
      peek: 0,
      lift: 0,
      twist: 0,
      turn: 0,
      headTurn: 0,
      nod: 0,
      nodHead: 0,
      roll: 0,
      upright: 0,
    },
    activity: createActivity(),
    activityBefore: createActivity(),
    activityEarlier: createActivity(),
    bow: createBowState(),
    wind: createWindState(),
    hands: { left: createHandState(), right: createHandState() },
    choir: createChoirState(),
    strikes: {
      left: createStrikeState(),
      right: createStrikeState(),
      damp: createDampState(),
      ring: createDampState(),
      swap: createSwitchState(),
      small: createSmallState(),
    },
    conductor: {
      baton: { x: 0, y: 0, rise: 0 },
      batonLead: { x: 0, y: 0, rise: 0 },
      cue: createCueState(),
      ready: 0,
      left: createLeftHandState(),
      lean: 0,
      drop: 0,
      climax: 0,
      shrug: 0,
      follow: 0,
      shift: 0,
    },
    leadCue: createCueState(),
    expression: createExpressionState(),
    chordPoint: { x: 0, y: 0, rise: 0 },
    audibility: NO_SEATS,
    wallTime: 0,
    countIn: NO_COUNT_IN,
    songTime: 0,
    transport: NO_TRANSPORT,
    end: createEndMotion(),
    leaderNod: 0,
  };
}

/** The states of the frame that each call of `poseAt()` writes before it reads them. */
const FRAME = createFrameScratch();

/** The count-in of the frame, which each call of `poseAt()` writes ({@link countInAt}). */
const COUNT_IN_SCRATCH = createCountIn();

function poseBowedAnimal(
  player: PlayerPlan,
  note: Extract<NoteLayer, { family: 'bowed' }>,
  noteTime: number,
  trunk: number,
  held: number,
  floor: boolean,
  activity: Activity,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, bow } = scratch;
  const { hold } = note.rig;
  body.lean = hold.lean * trunk;
  // The head of a carried instrument moves with the instrument, which leads the bow, and a free
  // head leads with the trunk.
  const head = floor ? trunk : instrumentWeight(hold, held);
  body.lift = -hold.headDrop * head + (hold.restHeadLift ?? 0) * (1 - head);
  body.headTurn = hold.headTurn * head;
  // The violin and the viola lie under the chin while they play, so the head follows the chest. A
  // floor instrument leaves the head free.
  body.level = floor ? 1 : 1 - head;
  body.lean += accentLean(player, noteTime, trunk, activity);
  body.nodHead -= accentLean(player, noteTime, trunk, activity, ACCENT_NODS);
  writeBody(pose, player, scratch);
  bowStateAt(note.strokes, note.starts, noteTime, bow);
  pose.pawBendR = hold.pawBendR;
  pose.pawTurnL = poseBowed(
    note.rig,
    scratch.torso,
    bow,
    held,
    pose.rotations,
    pose.instrumentOffset,
  );
}

function poseWindAnimal(
  player: PlayerPlan,
  note: Extract<NoteLayer, { family: 'woodwind' | 'brass' }>,
  noteTime: number,
  weight: number,
  activity: Activity,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, wind } = scratch;
  windStateAt(note.track, noteTime, wind);
  body.breath = 1 - weight * activity.weight;
  body.lean = (note.rig.hold.lean - wind.breath * WIND_BODY.breath * player.amplitude) * weight;
  // The head and the instrument follow the chest, so the mouthpiece stays at the mouth.
  body.lean += accentLean(player, noteTime, weight, activity);
  body.look = 1 - weight;
  body.level = 1 - weight;
  body.peek = weight;
  body.lift = WIND_BODY.headLift * (1 - weight) - note.rig.headBow * weight;
  body.headTurn = note.rig.hold.headTurn * weight;
  writeBody(pose, player, scratch);
  poseWind(note.rig, scratch.torso, wind, weight, pose);
}

function poseHandsAnimal(
  plan: PosePlan,
  player: PlayerPlan,
  note: HandsLayer,
  noteTime: number,
  trunk: number,
  held: number,
  activity: Activity,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, hands } = scratch;
  handStateAt(note.left, noteTime, hands.left);
  handStateAt(note.right, noteTime, hands.right);
  const { lean, restLean, restHeadLift } = note.rig.hold;
  body.lean = restLean + (lean - restLean) * trunk;
  body.lean += accentLean(player, noteTime, trunk, activity);
  body.lift = restHeadLift * (1 - trunk);
  // The head turns back by the side lean toward the far keys, so that the eyes stay level and the
  // muzzle stays over the chest. With the head on the leaned spine, the muzzle of the polar bear
  // came down onto the left forearm at the lowest keys.
  const beat = body.sway;
  body.sway = leanedSway(plan, player, note, noteTime, trunk, activity, beat);
  body.roll = beat - body.sway;
  writeBody(pose, player, scratch);
  poseHands(note.rig, scratch.torso, hands, held, pose.rotations);
  // The damper pedal follows the `slide` bone down, under the right foot of a pianist.
  pose.slideOffset.fill(0);
  if (note.rig.foot) {
    const level = pedalLevelAt(note.pedal, noteTime);
    pose.slideOffset[1] = -posePedalFoot(note.rig.foot, level, held, pose.rotations);
  }
  if (note.keys && pose.keys) {
    keyLevelsAt(note.keys, noteTime, pose.keys);
    for (let k = 0; k < pose.keys.length; k++) {
      pose.keys[k] = (pose.keys[k] ?? 0) * held;
    }
  }
  if (note.strings && pose.strings) {
    stringSwingsAt(note.strings, noteTime, pose.strings);
    for (let k = 0; k < pose.strings.length; k += 2) {
      pose.strings[k] = (pose.strings[k] ?? 0) * held;
    }
  }
  if (note.digits && pose.digits) {
    digitBendsAt(note.digits.left, noteTime, held, pose.digits, 0);
    digitBendsAt(note.digits.right, noteTime, held, pose.digits, DIGITS);
  }
  // The thumb of a harp hand closes on its own after its pluck (digit 1 of each paw).
  if (note.family === 'harp' && pose.digits) {
    const { thumbClosed } = note.rig.hold;
    pose.digits[0] = hands.left.thumb * thumbClosed * held;
    pose.digits[DIGITS] = hands.right.thumb * thumbClosed * held;
  }
  if (note.family === 'harp' && note.pedals && pose.pedals) {
    pedalNotchesAt(note.pedals, noteTime, pose.pedals);
    if (note.rig.feet) {
      poseHarpFeet(note.rig.feet, note.pedals, pose.pedals, noteTime, held, pose.rotations);
    }
  }
}

function poseChoirAnimal(
  plan: PosePlan,
  player: PlayerPlan,
  note: Extract<NoteLayer, { family: 'choir' }>,
  noteTime: number,
  weight: number,
  trunk: number,
  activity: Activity,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, choir } = scratch;
  choirStateAt(note.track, noteTime, choir);
  body.breath = 1 - trunk * activity.weight;
  const { lag, size } = player.sway;
  const reach = Math.min(
    CHOIR_MOTION.sway * choir.sway * size,
    CHOIR_MOTION.sway * gestureSize(1, player.amplitude),
  );
  body.twist =
    reach *
    trunk *
    (player.seatIndex % 2 === 0 ? 1 : -1) *
    beatSway(plan.pulses, noteTime, CHOIR_MOTION.swayPulses, lag);
  body.lift = CHOIR_MOTION.headLift * choir.lift * trunk;
  body.lean = -choir.breath * CHOIR_MOTION.breath * player.amplitude * trunk;
  writeBody(pose, player, scratch);
  setBoneRotation(pose.rotations, BONES.jaw, turn.setFromAxisAngle(X_AXIS, -choir.jaw * weight));
  poseChoir(note.rig, scratch.torso, pose.rotations);
}

function posePercussionAnimal(
  player: PlayerPlan,
  note: Extract<NoteLayer, { family: 'percussion' }>,
  noteTime: number,
  trunk: number,
  held: number,
  activity: Activity,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, strikes } = scratch;
  if (note.left) {
    strikeStateAt(note.left, noteTime, strikes.left);
  }
  if (note.right) {
    strikeStateAt(note.right, noteTime, strikes.right);
  }
  dampStateAt(note.damp, noteTime, strikes.damp);
  dampStateAt(note.ring, noteTime, strikes.ring);
  smallStateAt(note.small, note.right, noteTime, strikes.swap, strikes.small);
  if (note.small && pose.held) {
    pose.held.set(strikes.swap.held);
  }
  const { legs } = note.rig;
  const ready = note.rig.hold.ready ? 1 : trunk;
  body.lean = note.rig.hold.lean * ready;
  body.lift = note.rig.hold.headUp * body.lean;
  // At a damp of the bass drum, the upper body turns the left shoulder toward the far head.
  const damp = note.rig.hold.damp;
  if (damp?.kind === 'palm') {
    body.turn = -damp.turn * strikes.damp.weight * ready;
    body.headTurn = -body.turn;
  }
  if (damp?.kind === 'edge') {
    body.lean += damp.lean * strikes.damp.weight * trunk;
  }
  if (damp?.kind === 'fingers') {
    body.lean += damp.lean * strikes.damp.weight * ready;
    // The shoulder of the paw of the damp comes forward: the right shoulder at key 1.
    body.turn = (strikes.damp.key === 1 ? 1 : -1) * damp.turn * strikes.damp.weight * ready;
    body.headTurn = -body.turn;
  }
  if (note.small) {
    body.lean += TAMBOURINE_HOLD.tableLean * strikes.swap.table * ready;
  }
  body.lean += accentLean(player, noteTime, trunk, activity);
  body.upright = body.lean;
  if (note.side && legs) {
    // A positive sway leans to the left, and a positive share moves to the right.
    const share = sideMoveAt(note.side, noteTime) * trunk;
    body.sway -= share * note.side.move.spine;
    body.roll = share * note.side.move.spine;
    hipsOffset(legs, share * note.side.move.hips, pose.rootOffset);
    const [x, y, z] = pose.rootOffset;
    pose.instrumentOffset[0] = -x;
    pose.instrumentOffset[1] = -y;
    pose.instrumentOffset[2] = -z;
  }
  const [px, py, pz] = note.rig.place;
  pose.instrumentOffset[0] += px;
  pose.instrumentOffset[1] += py;
  pose.instrumentOffset[2] += pz;
  writeBody(pose, player, scratch);
  const set = note.rests ? setWeightAt(note.rests, noteTime) : 1;
  posePercussion(note.rig, scratch.torso, strikes, held * set, pose.rotations, pose);
  if (note.side && legs) {
    plantFeet(legs, pose.rootOffset, pose.rotations);
  }
  if (note.swing) {
    const tilt = cymbalSwingAt(note.swing, noteTime) * (1 - strikes.damp.weight);
    setBoneRotation(pose.rotations, BONES.slide, turn.setFromAxisAngle(X_AXIS, tilt));
  }
}

function poseConductorAnimal(
  plan: PosePlan,
  player: PlayerPlan,
  note: Extract<NoteLayer, { family: 'conductor' }>,
  noteTime: number,
  weight: number,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  const { body, conductor, expression, chordPoint, end } = scratch;
  transportEndMotion(scratch.transport, scratch.wallTime, note.audienceTurn, end);
  const arms = weight * end.arms;
  conductor.ready = readyAt(scratch.countIn, noteTime);
  batonAt(note.baton, noteTime, conductor.baton, conductor.ready);
  // The wrist leads the tip of the baton by the move of the beat curve in the time
  // `BATON_LEAD.wristSec` (`poseConductor()`), only while the song time runs.
  const lead = leadWeightAt(plan.beats, scratch.transport, noteTime, scratch.wallTime);
  const { batonLead } = conductor;
  batonAt(note.baton, noteTime + BATON_LEAD.wristSec, batonLead, conductor.ready);
  batonLead.x = (batonLead.x - conductor.baton.x) * lead;
  batonLead.y = (batonLead.y - conductor.baton.y) * lead;
  expressionAt(note.expression, noteTime, expression);
  const { final } = note.expression;
  if (final) {
    batonAt(note.baton, final.startSec, chordPoint);
  }
  expressBaton(note.expression, expression, noteTime, final ? chordPoint : null, conductor.baton);
  conductor.baton.y += resumeLift(note.baton, scratch.countIn, scratch.songTime);
  const { cue } = conductor;
  cueStateAt(note.cues, noteTime, scratch.audibility, scratch.wallTime, cue);
  // The head leads the upper body by `CUE_MOTION.headLeadSec`: it takes the aim of the head and
  // the upper body together at that later time, on the upper body of the song time. The weight of
  // the leads scales this time.
  const { leadCue } = scratch;
  const ahead = noteTime + CUE_MOTION.headLeadSec * lead;
  cueStateAt(note.cues, ahead, scratch.audibility, scratch.wallTime, leadCue);
  cue.headYaw = leadCue.headYaw + leadCue.torsoYaw - cue.torsoYaw;
  cue.headPitch = leadCue.headPitch;
  leftHandAt(note.left, noteTime, conductor.left);
  const { left } = conductor;
  left.fade = eitherWeight(left.fade, EXPRESSION_MOTION.softPalm * expression.soft);
  left.hold = eitherWeight(left.hold, expression.hold);
  left.close = eitherWeight(left.close, expression.close * expression.final);
  cue.torsoYaw *= arms;
  cue.headYaw *= arms;
  cue.headPitch *= arms;
  body.turn = cue.torsoYaw;
  body.headTurn = cue.headYaw + end.headLead;
  const upright = 1 - EXPRESSION_MOTION.cueUpright * cue.hand;
  conductor.lean = expression.lean * arms * (expression.lean > 0 ? upright : 1);
  conductor.climax = expression.climax * arms;
  conductor.shrug = expression.shrug * arms;
  // The upper body twists further toward a cued section, and the head keeps its aim.
  body.twist = EXPRESSION_MOTION.cueTwist * cue.torsoYaw;
  body.headTurn -= body.twist;
  cue.handYaw += body.twist;
  const stepping = stepsLegs(end);
  if (stepping) {
    const height = note.rig.headHeight;
    stance.turn = end.turn;
    stance.footL = end.footL;
    stance.footR = end.footR;
    stance.liftL = end.stepL * TURN_STEPS.lift * height;
    stance.liftR = end.stepR * TURN_STEPS.lift * height;
    stance.weight = end.weight * TURN_STEPS.weight;
    stance.drop = end.knees * TURN_STEPS.knees * height + expression.drop * arms;
    stanceOffset(note.rig.legs, stance, pose.rootOffset);
  } else {
    pose.rootOffset[0] = 0;
    pose.rootOffset[1] = -expression.drop * arms;
    pose.rootOffset[2] = 0;
  }
  conductor.shift = pose.rootOffset[0];
  conductor.drop = -pose.rootOffset[1];
  body.lean = end.bend + conductor.lean;
  body.lift = cue.headPitch - end.bend * END_BOW.head + expression.head * arms;
  conductor.follow = beatFollowAt(note.baton.beats, noteTime, conductor.baton.rise) * arms;
  body.lean -= BEAT_BODY.lean * conductor.follow;
  body.lift += BEAT_BODY.head * conductor.follow;
  setBoneRotation(pose.rotations, BONES.root, turn.setFromAxisAngle(Y_AXIS, end.turn));
  writeBody(pose, player, scratch);
  if (stepping) {
    stepFeet(note.rig.legs, stance, pose.rootOffset, pose.rotations);
  } else if (conductor.drop > 0 || conductor.shift !== 0) {
    plantFeet(note.rig.legs, pose.rootOffset, pose.rotations);
  }
  poseConductor(note.rig, scratch.torso, conductor, arms, pose.rotations);
  // The grip of the baton does not change, so the right paw keeps one turn.
  pose.pawTurnR = CONDUCTOR_HOLD.pawTurn;
}

function poseAnimal(
  plan: PosePlan,
  player: PlayerPlan,
  noteTime: number,
  weight: number,
  scratch: FrameScratch,
  pose: WritablePose,
): void {
  pose.rotations.set(BIND_ROTATIONS);
  pose.rootOffset.fill(0);
  pose.instrumentOffset.fill(0);
  pose.pawTurnL = null;
  pose.pawTurnR = null;
  pose.pawBendR = 0;
  const note = player.note;
  const body = scratch.body;
  const lagged = noteTime - OVERLAP.lagSec;
  const earlier = lagged - OVERLAP.lagSec;
  const { activity, activityBefore, activityEarlier } = scratch;
  activityAt(player.passages, noteTime, activity);
  activityAt(player.passages, lagged, activityBefore);
  activityAt(player.passages, earlier, activityEarlier);
  // The conductor does not sway with the beat. It sways with the phrase (design 5.4).
  const sways = note.family !== 'conductor';
  // In a lift, the trunk leads, and the held parts (the arms, the paws, and the instrument)
  // follow. A lowering takes the reverse order. The conductor gives the count-in, so it moves as
  // one. The arms of a wind player go into the chest in the middle of a move, and late arms stay
  // longer in that part, so a wind player also moves as one (design 5.2).
  const overlaps = sways && note.family !== 'woodwind' && note.family !== 'brass';
  const trunk = overlaps ? trunkWeight(weight) : weight;
  const held = overlaps ? armsWeight(weight) : weight;
  body.sway = sways ? swayOf(plan, player, noteTime, trunk, activity) : 0;
  const swayBefore = sways ? swayOf(plan, player, lagged, trunk, activityBefore) : 0;
  body.swayStep = body.sway - swayBefore;
  body.swayStepBefore =
    swayBefore - (sways ? swayOf(plan, player, earlier, trunk, activityEarlier) : 0);
  body.breath = 1;
  body.level = 1;
  body.lean = 0;
  body.look = 1;
  body.peek = 0;
  plannedLookAt(player.looks, noteTime, scratch.planned);
  plannedLookAt(player.looks, lagged, scratch.plannedBefore);
  // A planned look follows the weight of the trunk, so that it comes with the lift and goes with
  // the lowering. The song time jumps at a play (to the count-in) and at a seek, and a look that
  // held at rest snapped the head in one frame (design 5.1).
  for (const look of [scratch.planned, scratch.plannedBefore]) {
    look.weight *= trunk;
    look.blink *= trunk;
  }
  idleAt(player.idle, scratch.wallTime - OVERLAP.lagSec, scratch.idleBefore);
  body.lift = 0;
  body.twist = 0;
  body.turn = 0;
  body.headTurn = 0;
  const floor = FLOOR_INSTRUMENTS.has(player.instrument);
  body.slouch = BASE_BODY_INSTRUMENTS.has(player.instrument) ? 0 : player.posture.slouch;
  body.nod = floor ? 0 : scratch.leaderNod;
  body.roll = 0;
  body.upright = 0;
  const freeNod = FREE_HEADS.has(note.family) ? -scratch.leaderNod : 0;
  body.nodHead = floor ? Math.max(0, -scratch.leaderNod) : freeNod;
  // A planned look at the conductor comes first.
  body.nodHead -=
    headLeadAt(player.headLead, noteTime) * trunk * (1 - clamp01(scratch.planned.weight));
  switch (note.family) {
    case 'bowed': {
      poseBowedAnimal(player, note, noteTime, trunk, held, floor, activity, scratch, pose);
      break;
    }
    case 'woodwind':
    case 'brass': {
      poseWindAnimal(player, note, noteTime, weight, activity, scratch, pose);
      break;
    }
    case 'keyboard':
    case 'harp': {
      poseHandsAnimal(plan, player, note, noteTime, trunk, held, activity, scratch, pose);
      break;
    }
    case 'choir': {
      poseChoirAnimal(plan, player, note, noteTime, weight, trunk, activity, scratch, pose);
      break;
    }
    case 'percussion': {
      posePercussionAnimal(player, note, noteTime, trunk, held, activity, scratch, pose);
      break;
    }
    case 'conductor': {
      poseConductorAnimal(plan, player, note, noteTime, weight, scratch, pose);
      break;
    }
    default: {
      const unhandled: never = note;
      throw new Error(`The note layer ${JSON.stringify(unhandled)} has no known motion family.`);
    }
  }
}

/**
 * Calculates the weight of the playing pose of one player, from 0 to 1 (design 5.2, 5.5): 0 is the
 * rest pose, and 1 is the playing pose. An `undefined` `seat` sounds, and `wallTime` and
 * `noteTime` are in seconds.
 */
export function playerWeight(
  player: PlayerPlan,
  transport: Transport,
  seat: SeatAudibility | undefined,
  wallTime: number,
  noteTime: number,
): number {
  const { motion } = player;
  return (
    transportHeight(motion, transport, wallTime) *
    seatHeight(motion, seat, wallTime) *
    longRestHeight(player.longRests, motion, noteTime)
  );
}

/**
 * Calculates the poses of all players and of the conductor for one frame, as a pure function of
 * the inputs (design 5.1, 5.2, 5.5). `songTime` and `wallTime` are in seconds. A missing or
 * `undefined` entry of `audibility` sounds. `needed` is a flag for each player, then one for the
 * conductor, or `null` for all. A pose with the flag 0 keeps its old values (design 9.7).
 */
export function poseAt(
  plan: PosePlan,
  songTime: number,
  wallTime: number,
  transport: Transport,
  audibility: readonly (SeatAudibility | undefined)[],
  out: ScenePoseBuffer = createScenePose(plan),
  needed: Uint8Array | null = null,
): ScenePose {
  // The inputs of the frame come first, so that no value of the last call stays.
  const scratch = FRAME;
  scratch.audibility = audibility;
  scratch.wallTime = wallTime;
  scratch.countIn = transport.seekStart
    ? NO_COUNT_IN
    : countInAt(plan.beats, transport.startSec, COUNT_IN_SCRATCH);
  scratch.songTime = songTime;
  scratch.transport = transport;
  scratch.leaderNod = 0;
  // In the count-in after a pause, the note layers hold the pause point (design 5.2).
  const noteTime = noteLayerTime(scratch.countIn, songTime);
  for (let i = 0; i < plan.players.length; i++) {
    const player = plan.players[i];
    const pose = out.players[i];
    if (!player || !pose || needed?.[i] === 0) {
      continue;
    }
    idleAt(player.idle, wallTime, scratch.idle);
    const own = noteTime - player.timeOffset;
    const weight = playerWeight(player, transport, audibility[player.seatIndex], wallTime, own);
    scratch.leaderNod = i === plan.leader ? leaderNodAt(scratch.countIn, songTime) * weight : 0;
    poseAnimal(plan, player, own, weight, scratch, pose);
  }
  scratch.leaderNod = 0;
  const { conductor } = plan;
  if (conductor && out.conductor && needed?.[plan.players.length] !== 0) {
    idleAt(conductor.idle, wallTime, scratch.idle);
    poseAnimal(
      plan,
      conductor,
      noteTime,
      transportHeight(conductor.motion, transport, wallTime),
      scratch,
      out.conductor,
    );
  }
  scratch.audibility = NO_SEATS;
  scratch.transport = NO_TRANSPORT;
  return out;
}
