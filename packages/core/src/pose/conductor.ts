import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import { BATON_ALONG, BATON_TOP } from '../models/instruments/baton.ts';
import { placePoint } from '../models/instruments/hold.ts';
import { toVec3 } from '../models/tuples.ts';
import type { Vec3 } from '../models/tuples.ts';
import { smoothstep } from '../math.ts';
import { X_AXIS, Y_AXIS, Z_AXIS } from './axes.ts';
import { mixPole, mixRotation } from './blend.ts';
import type { BatonState } from './conductor-notes.ts';
import { COUNT_IN, beatLengthAt } from './count-in.ts';
import type { CueState } from './cues.ts';
import type { LeftHandState } from './conductor-left.ts';
import { createFrame, setBoneRotation, setFromBasis } from './frames.ts';
import type { Frame, TorsoFrames } from './frames.ts';
import { hangingArm, hangingHand, hangingWrist } from './hang.ts';
import type { HangingArm } from './hang.ts';
import {
  armRig,
  createArmTask,
  handToward,
  limitReach,
  poseShoulder,
  writeArm,
  writeCurl,
} from './ik.ts';
import type { ArmRig } from './ik.ts';
import { plantedLegs } from './side-move.ts';
import type { PlantedLegs } from './side-move.ts';
import type { Transport } from './types.ts';

/**
 * The hold of the baton and of the left hand of the conductor (design 5.4). The places are in
 * head heights `H` of the bear (0.313 m), in the model axes of the bind pose: the bear faces -z,
 * and its left is -x.
 */
export const CONDUCTOR_HOLD = {
  /**
   * The point of the tip of the baton at beat 1 of each pattern, from the right shoulder joint.
   * With the pivot, it puts the wrist of beat 1 about 0.4 H below the shoulder joint, in front of
   * the lower chest, at the ictus of a real conductor (`conductor-technique.md`, section 1). With
   * the point and the pivot 0.11 H higher, the paws stood at the height of the face. A drop of
   * 0.16 H more stretched the skin of the right paw in the lift to 0.41 of the upper arm (`pnpm
   * arm-check conductor`, limit 0.35), and a wrist 0.25 H nearer to the body put the forearm 6 cm
   * into the belly (`pnpm pose-depth conductor`). With the tip 0.1 H lower, the baton came within
   * 2 cm of the box of the desk in a cue to the left (`beethoven-8-4` 139 s).
   */
  beatPoint: [0.25, 0.15, -2.03],
  /**
   * The baton points from this place to its tip, from the right shoulder joint: forward, up 18°,
   * and 12° inward at beat 1, so that the baton is a longer line of the forearm
   * (`conductor-technique.md` 7a). With 20° inward, the baton stood 53° off the forearm. With
   * 3.5° inward, the baton touched the desk of the stand after the final chord of `beethoven-8-4`.
   * With 25° up, the baton rises past the face in the views from the front. The pivot is about
   * twice as far from the tip as the wrist, so that the wrist follows about half of the motion of
   * the tip in the beat plane.
   */
  batonPivot: [0.85, -0.755, 0.746],
  /**
   * The left elbow points down and out to the side, so that the left arm stays clear of the
   * belly. With (-1, -0.45, -0.3), the left upper arm twisted 30° (p95 of `pnpm arm-check
   * conductor`), and with (-1, -0.5, 0) it twisted 37°.
   */
  poleL: [-1, -0.8, 0],
  /**
   * The right elbow points down and out to the side, so that the forearm points forward and in to
   * the paw and the baton continues its line (`conductor-technique.md` 7a). With (1, -0.4, -0.2),
   * the right upper arm twisted 36° in the count-in. With (1, -1, -0.2), the right elbow went
   * 8.1 cm into the side of the belly in a turn to the left.
   */
  poleR: [1, -1, 0],
  /**
   * The curl of the fingers around the baton, in the play, in the rest pose, and in the bow. With
   * no curl at rest, the open paw of the Tripo bear showed the baton under the tips of its claws.
   * With 50°, the claws stood open above the stick. With 65°, the digits slope 45° down from the
   * palm, as the stick does (`STICK_TO_PALM` of `models/instruments/baton.ts`).
   */
  batonCurl: 65 * MathUtils.DEG2RAD,
  /**
   * The turn of the right paw in the plane of its palm, in each pose (`pawTurnR` of `AnimalPose`),
   * so that the grip does not change (`conductor-technique.md`, section 7a). With the turn of the
   * body toward the forearm (`PAW_TURN` of `models/body-rig.ts`), the stick moved 20° in the paw
   * in the play, across the claws. The value is the median of that turn in the play of all demos.
   */
  pawTurn: 18 * MathUtils.DEG2RAD,
  /**
   * In the rest pose (5.2), the hanging right paw bends this far off the line of its forearm,
   * toward the little finger, in the plane of its palm, so that the tip points down and forward
   * (about 49° from the vertical, in front of the leg). With no bend, the baton points forward,
   * about 78° from the vertical. A turn of 45° on the forearm twisted the skin of the forearm, and
   * the arm gate counted a stretch of 0.36 from the rest (limit 0.35).
   */
  restBend: 35 * MathUtils.DEG2RAD,
  /**
   * The roll of the right paw around the baton from the top up, in radians, positive by the right
   * hand around the direction of the baton. It tilts the palm in to the body, so that the palm
   * faces 45° down and in. With a roll of 40°, the right forearm of the Tripo bear twists 66° to
   * 109° from the bind.
   */
  batonRoll: 11.5 * MathUtils.DEG2RAD,
  cueCurl: 10 * MathUtils.DEG2RAD,
  /**
   * The curl of the fingers of the left hand in the ready gesture: a loose fist. With the open
   * hand of a cue, the claws point up. At 80°, the knuckle crease of the left paw of the Tripo
   * bear folded about 16 faces in each sample of the ready gesture.
   */
  readyCurl: 50 * MathUtils.DEG2RAD,
  /**
   * In the ready gesture of a count-in, the left hand points this far up: level, so that the left
   * paw is at the height of the right paw, below the chin. With 34°, the left paw was 0.53 H
   * higher than the right paw.
   */
  readyLift: 0,
  /**
   * In the ready gesture, the left wrist is this part of the reach of the arm from the shoulder
   * joint. With 0.75, the ready gesture folded 28 faces of the left arm (`pnpm arm-check
   * conductor`, lift, limit 8).
   */
  readyReach: 0.9,
  /**
   * In the ready gesture, the left hand points this far outward, to the left of the front, so
   * that the paw shows beside the body from behind. At 32°, the left paw is 0.16 H further in.
   */
  readyOut: 44 * MathUtils.DEG2RAD,
  /**
   * In the ready gesture, the left paw turns this far around its fingers, by the right hand rule,
   * so that the palm faces in and down, as in the quiet place. With no turn, the left forearm of
   * the Tripo bear twists 94° more from the ready gesture to the quiet place than the arm gate
   * permits.
   */
  readyRoll: -46 * MathUtils.DEG2RAD,
  /**
   * The hanging arms of the rest pose (design 5.2). The search of the swing out to the side starts
   * at `minOut`, and each part then swings out by `extraOut` more. With the angles of a standing
   * player (20° and 60°), the forearms of the Tripo bear lie on the top of its belly. With 4°, the
   * upper arm goes 4.8 cm into the side of the chest at rest, past the limit of 4 cm (`pnpm
   * hold-fit conductor`), with 15° it goes 4.1 cm into it, and with 20° 3.7 cm.
   */
  restArm: {
    forward: 30 * MathUtils.DEG2RAD,
    bend: 20 * MathUtils.DEG2RAD,
    minOut: 16 * MathUtils.DEG2RAD,
    extraOut: 20 * MathUtils.DEG2RAD,
  },
  /**
   * The left elbow of the rest pose points down and back. The elbow of the hanging arm is the
   * bend of a nearly straight arm, so a change of 1° of the swing out to the side turns the upper
   * arm by up to 60°.
   */
  restPoleL: [0, -1, 1],
  restPoleR: [0, -1, 1],
} as const;

/** One place of the left hand between its cues (design 5.4). */
interface LeftHandPlace {
  /** From the left shoulder joint, in head heights `H`, in the model axes. */
  readonly wrist: Vec3;
  /** In the model axes. */
  readonly fingers: Vec3;
  readonly curl: number;
  /**
   * The side to which the palm turns, or none for the palm of the hand direction alone. The paw
   * twists on its forearm toward {@link PALM_TWIST}.
   */
  readonly palm?: keyof typeof PALM_TWIST;
}

/**
 * The places of the left hand between its cues (design 5.4). The bear faces -z, and its left is -x.
 */
export const LEFT_HAND_PLACES = {
  /**
   * The quiet hand rests low in front of the left side of the lower chest
   * (`conductor-technique.md`, section 1). With the wrist 0.28 H above the shoulder joint, the paw
   * stood above the chin. With 0.4 H below the shoulder joint, the quiet paw stood higher than the
   * right paw at the ictus.
   */
  quiet: {
    wrist: [-0.5, -0.5, -0.7],
    fingers: [0.25, -0.15, -1],
    curl: 25 * MathUtils.DEG2RAD,
  },
  /**
   * The wrist is at the mirror point of the right wrist at beat 1 ({@link
   * CONDUCTOR_HOLD.beatPoint}), so that the two paws beat in one plane.
   */
  mirror: { wrist: [-0.54, -0.4, -0.68], fingers: [0.1, 0, -1], curl: 15 * MathUtils.DEG2RAD },
  /**
   * The raised hand of a crescendo stays near the chin. With the wrist 0.88 H above the shoulder
   * joint, the paw rose above the head, but most gestures of a conductor stay below the chin
   * (`conductor-technique.md`, section 1).
   */
  swell: {
    wrist: [-0.44, 0.3, -0.85],
    fingers: [0, 0.6, -1],
    curl: 5 * MathUtils.DEG2RAD,
    palm: 'up',
  },
  /**
   * The lowered hand of a diminuendo and of a soft passage stays 0.25 H below the shoulder joint.
   * A palm at the height of the shoulder rose from the low quiet place in a diminuendo. With the
   * fingers 31° down and the wrist at (-0.59, 0.06, -0.78), the left forearm stretched 0.42 of the
   * upper arm (p95 of the arm gate, limit 0.35). With the wrist 0.06 H further in, the left upper
   * arm went 1.6 cm into the shoulder in a turn to the right (limit 1.5 cm).
   */
  fade: {
    wrist: [-0.54, -0.25, -0.78],
    fingers: [-0.3, -0.25, -1],
    curl: 5 * MathUtils.DEG2RAD,
    palm: 'down',
  },
  /**
   * The held palm of a held chord stays below the chin. With the wrist 0.53 H above the shoulder
   * joint, the paw stood above the chin.
   */
  hold: {
    wrist: [-0.44, 0.2, -0.95],
    fingers: [0, 0.3, -1],
    curl: 5 * MathUtils.DEG2RAD,
    palm: 'up',
  },
  /** The open arm of a climax reaches wide and high (`conductor-technique.md`). */
  open: {
    wrist: [-1.1, 0.95, -0.45],
    fingers: [-0.5, 0.8, -0.5],
    curl: 5 * MathUtils.DEG2RAD,
    palm: 'up',
  },
} as const satisfies Readonly<Record<string, LeftHandPlace>>;

/**
 * The left hand moves this part of the motion of the tip of the baton when it mirrors the beat:
 * the part that the right wrist follows.
 */
const MIRROR_SCALE = 0.45;

/**
 * In meters. The mirror moves the left hand at most this far inward, so that the hand mirrors
 * outside of the torso (`conductor-technique.md`). With no limit, the left upper arm went 1.6 cm
 * into the shoulder.
 */
const MIRROR_IN = 0.12;

const MAX_TWIST_L = 45 * MathUtils.DEG2RAD;

/**
 * The twist of the left paw on its forearm for a palm up and a palm down (design 5.4). Each twist
 * is {@link MAX_TWIST_L}: the turn of the palm all the way up asked for 95° to 165° of twist, and
 * the turn all the way down for 65° to 90° (`boulanger-matin`, `mozart-k525`, `beethoven-9`).
 */
const PALM_TWIST = { up: -MAX_TWIST_L, down: MAX_TWIST_L } as const;

/** The curl of the closed left hand of a cut-off. */
const CLOSE_CURL = 80 * MathUtils.DEG2RAD;

/**
 * The rotation of the baton in the bind pose: its tip down the hanging right hand and its top out
 * of the back of the hand (design 4.6, {@link BATON_ALONG}).
 */
const BATON_BIND = setFromBasis(
  new Quaternion(),
  new Vector3(...BATON_ALONG),
  new Vector3(...BATON_TOP),
);

const BATON_INVERSE = BATON_BIND.clone().invert();

export interface ConductorRig {
  readonly chestBind: Vec3;
  /** The bind position of the `spine` bone: the upper body turns around the vertical through it. */
  readonly spineBind: Vec3;
  readonly left: ArmRig;
  readonly right: ArmRig;
  /** The left arm in the rest pose and in the bow at the song end (design 5.2). */
  readonly hangL: HangingArm;
  readonly hangR: HangingArm;
  /** The tip of the baton in the bind pose. */
  readonly tip: Vec3;
  /** The point of beat 1, and the pivot of the baton, in the model axes. */
  readonly beatPoint: Vec3;
  readonly pivot: Vec3;
  /**
   * The level unit axis of the beat plane to the right, in the model axes, square to the baton at
   * beat 1.
   */
  readonly beatRight: Vec3;
  /** The unit axis of the beat plane up and back, in the model axes, square to the baton. */
  readonly beatUp: Vec3;
  readonly headHeight: number;
  readonly readyDirection: Vec3;
  readonly legs: PlantedLegs;
}

/** Calculates `place`, in head heights `H`, from the right shoulder joint in the model axes. */
function fromRightShoulder(right: ArmRig, h: number, place: Vec3): Vec3 {
  return toVec3(new Vector3(...place).multiplyScalar(h).add(new Vector3(...right.bind.shoulder)));
}

/**
 * Finds the point of the tip of the baton at beat 1, in the model axes. The shots need only this
 * point of the rig, and the hanging arms of {@link conductorRig} cost more than the rest of it.
 */
export function conductorBeatPoint(model: PlayerModel): Vec3 {
  return fromRightShoulder(armRig(model, 'R'), model.body.headHeight, CONDUCTOR_HOLD.beatPoint);
}

export function conductorRig(model: PlayerModel): ConductorRig {
  const tip = model.instrument.targets.find((t) => t.kind === 'tip');
  if (!tip) {
    throw new Error('The baton has no tip.');
  }
  const right = armRig(model, 'R');
  const left = armRig(model, 'L');
  const h = model.body.headHeight;
  const beatPoint = fromRightShoulder(right, h, CONDUCTOR_HOLD.beatPoint);
  const pivot = fromRightShoulder(right, h, CONDUCTOR_HOLD.batonPivot);

  const baton = new Vector3(...beatPoint).sub(new Vector3(...pivot)).normalize();
  const beatRight = new Vector3().crossVectors(baton, Y_AXIS).normalize();
  const beatUp = new Vector3().crossVectors(beatRight, baton);

  return {
    chestBind: model.skeleton.positions[boneIndex('chest')] ?? [0, 0, 0],
    spineBind: model.skeleton.positions[boneIndex('spine')] ?? [0, 0, 0],
    left,
    right,
    hangL: hangingArm(model, left, CONDUCTOR_HOLD.restArm),
    hangR: hangingArm(model, right, CONDUCTOR_HOLD.restArm),
    tip: placePoint(model.pieces, { bone: tip.bone, at: tip.from }),
    beatPoint,
    pivot,
    beatRight: toVec3(beatRight),
    beatUp: toVec3(beatUp),
    headHeight: h,
    readyDirection: [
      -Math.sin(CONDUCTOR_HOLD.readyOut) * Math.cos(CONDUCTOR_HOLD.readyLift),
      Math.sin(CONDUCTOR_HOLD.readyLift),
      -Math.cos(CONDUCTOR_HOLD.readyOut) * Math.cos(CONDUCTOR_HOLD.readyLift),
    ],
    legs: plantedLegs(model),
  };
}

export interface ConductorState {
  readonly baton: BatonState;
  /**
   * The move of the beat point of the baton in the next `BATON_LEAD.wristSec`, in the beat plane.
   * The wrist goes to the point of the baton plus this move, and the tip trails it.
   */
  readonly batonLead: BatonState;
  /** The cue motion, with the turns already scaled by the weight of the playing pose. */
  readonly cue: CueState;
  /** The weight of the ready gesture of the left hand in a count-in, from 0 to 1. */
  ready: number;
  readonly left: LeftHandState;
  /** The forward lean of the spine (design 5.4), in radians, scaled by the playing pose. */
  lean: number;
  /** The drop of the hips, in meters, scaled by the playing pose. */
  drop: number;
  /** From 0 to 1. */
  climax: number;
  /** The turn of each clavicle, in radians. */
  shrug: number;
  /**
   * The follow of the body with the beat ({@link beatFollowAt}), scaled by the playing pose, from 0
   * to 1.
   */
  follow: number;
  /** The move of the hips along +x in the steps of the turn at the song end, in meters. */
  shift: number;
}

/**
 * The lead of the wrist of the conductor before the tip of the baton (design 5.4,
 * `conductor-technique.md`): 0.03 s is about 2 frames at 60 frames each second.
 */
export const BATON_LEAD = {
  wristSec: 0.03,
  /** The wall time for the lead to go out after a pause, in seconds. */
  outSec: 0.3,
} as const;

/**
 * Gives the weight of the leads of the conductor (design 5.4), from 0 to 1. A lead is a time
 * offset on a curve of the song time, so it is correct only while the song time runs. It is 0
 * before the first sound of a play, comes in over the conducted beat after it, and goes out in
 * `BATON_LEAD.outSec` of wall time after a pause.
 */
export function leadWeightAt(
  beats: Float64Array,
  transport: Transport,
  time: number,
  wallTime: number,
): number {
  const changed = transport.changedAtWall;
  if (changed === null) {
    return 0;
  }
  const from = transport.before ? leadWeightAt(beats, transport.before, time, changed) : 0;
  const out = from * (1 - smoothstep((wallTime - changed) / BATON_LEAD.outSec));
  if (!transport.playing) {
    return out;
  }
  // A seek during play has no count-in (`NO_COUNT_IN`), so the song time runs at once.
  const since = transport.seekStart ? Number.POSITIVE_INFINITY : time - transport.startSec;
  const beat = Math.min(COUNT_IN.maxBeatSec, beatLengthAt(beats, transport.startSec));
  return Math.max(since < 0 ? 0 : smoothstep(since / beat), out);
}

/**
 * The follow of the body with the beat (design 5.4, `conductor-technique.md`, section 8). Each
 * value is the turn at the top of the rebound, scaled by `BatonState.rise`, which is 0 at each
 * ictus so the motion has no step. The body does not sway to the side, and the knees do not bob
 * (section 6).
 */
export const BEAT_BODY = {
  /** The backward lean of the upper body, in radians. */
  lean: 1.5 * MathUtils.DEG2RAD,
  /** The upward turn of the head, in radians. */
  head: 3 * MathUtils.DEG2RAD,
  /** The rise of the right clavicle, in radians. */
  shoulder: 3 * MathUtils.DEG2RAD,
  /**
   * A conducted beat of this length or shorter has no follow, so that the head does not bob at a
   * fast tempo.
   */
  fromSec: 0.35,
  /** A conducted beat of this length or longer has the full follow. */
  toSec: 0.7,
} as const;

/**
 * Gives the weight of the follow of the body with the beat ({@link BEAT_BODY}), from 0 to 1. The
 * beat length changes only at a beat, where `rise` is 0, so the weight has no step.
 */
export function beatFollowAt(beats: Float64Array, time: number, rise: number): number {
  const b = BEAT_BODY;
  return rise * smoothstep((beatLengthAt(beats, time) - b.fromSec) / (b.toSec - b.fromSec));
}

/**
 * The power of the ease of the turn of the right paw in the lift and in the lowering of the arms
 * (design 5.2, 5.4), so that the baton comes up early and stays out at the right of the desk.
 * With a plain mix (1), the baton pointed 24° down at the middle.
 */
const LIFT_HAND_EASE = 3;

/**
 * The part of the forward lean of the expression that the beat plane follows (design 5.4). With a
 * full lean of 10°, the tip moved 13 cm down and came onto the desk of the conductor stand in a
 * soft passage (`beethoven-8-4` 694 s).
 */
const BATON_LEAN = 0.4;

const right = createFrame();
const left = createFrame();
/**
 * The frame of a hanging arm: the posed shoulder joint with the rotation of the root, so that in
 * the bow at the song end the paws hang beside the body and do not swing into the belly.
 */
const hangFrame = createFrame();

/**
 * The part of the turn of the upper body that a hanging arm follows. In the bow at the song end,
 * arms that follow the whole bend swing the paws into the belly of the bear (2.8 cm at a bend of
 * 32°).
 */
const HANG_FOLLOW = 0.5;
const tip = new Vector3();
const leadTip = new Vector3();
const trail = new Quaternion();
const lifted: BatonState = { x: 0, y: 0, rise: 0 };
const along = new Vector3();
const top = new Vector3();
const offset = new Vector3();
const wristBind = new Vector3();
const wrist = new Vector3();
const hand = new Quaternion();
const hanging = new Vector3();
const restHand = new Quaternion();
const restBend = new Quaternion();
const direction = new Vector3();
const toCue = new Vector3();
const readyTurn = new Quaternion();
const pivot = new Vector3();
const place = new Vector3();
const fingers = new Vector3();
const toPlace = new Vector3();
const bodyTurn = new Quaternion();
const shrugTurn = new Quaternion();

/**
 * Moves a point of the model axes in place with the expression of the body (design 5.4), scaling
 * the lean of the spine by `leanShare`.
 */
function followBody(
  rig: ConductorRig,
  point: Vector3,
  state: ConductorState,
  leanShare = 1,
): Vector3 {
  if (state.lean === 0 && state.drop === 0 && state.shift === 0) {
    return point;
  }
  const [x, y, z] = rig.spineBind;
  bodyTurn.setFromAxisAngle(X_AXIS, -state.lean * leanShare);
  point.x -= x;
  point.y -= y;
  point.z -= z;
  point.applyQuaternion(bodyTurn);
  point.x += x + state.shift;
  point.y += y - state.drop;
  point.z += z;
  return point;
}

/**
 * Turns a point of the model axes in place around the vertical through the `spine` bone. `yaw` is
 * positive to the left.
 */
function turnWithTorso(rig: ConductorRig, point: Vector3, yaw: number): Vector3 {
  const [x, , z] = rig.spineBind;
  point.x -= x;
  point.z -= z;
  point.applyAxisAngle(Y_AXIS, yaw);
  point.x += x;
  point.z += z;
  return point;
}

/**
 * Writes the point of the tip of the baton in the model axes (design 5.4), turning the beat plane
 * with the upper body toward a cued section. With half of a turn to the left, the low right paw
 * reached out to the side of the turned chest, and the right upper arm twisted 64° (`pnpm
 * arm-check conductor`, `bach-bwv1047`, limit 55°).
 */
function batonPoint(rig: ConductorRig, state: ConductorState, out: Vector3): Vector3 {
  out
    .fromArray(rig.beatPoint)
    .addScaledVector(offset.fromArray(rig.beatRight), lifted.x)
    .addScaledVector(offset.fromArray(rig.beatUp), lifted.y);
  return turnWithTorso(rig, followBody(rig, out, state, BATON_LEAN), state.cue.torsoYaw);
}

/**
 * Writes the module vectors `wrist` and `hand` with the tip of the baton at `point`, pointing
 * from `from` with its top up.
 */
function batonHand(rig: ConductorRig, point: Vector3, from: Vector3): void {
  along.copy(point).sub(from).normalize();
  top.set(0, 1, 0).addScaledVector(along, -along.y);
  if (top.length() > 1e-6) {
    top.normalize();
  } else {
    top.set(0, 0, 1);
  }
  top.applyAxisAngle(along, CONDUCTOR_HOLD.batonRoll);
  setFromBasis(hand, along, top).multiply(BATON_INVERSE);
  offset.fromArray(rig.tip).sub(wristBind.fromArray(rig.right.bind.wrist)).applyQuaternion(hand);
  wrist.copy(point).sub(offset);
}

/** Writes the unit direction from a turn `yaw` (positive to the left) and an angle `lift` up. */
function directionOf(yaw: number, lift: number, out: Vector3): Vector3 {
  const level = Math.cos(lift);
  return out.set(-Math.sin(yaw) * level, Math.sin(lift), -Math.cos(yaw) * level);
}

const rightTask = createArmTask();

/**
 * Writes the arms and the fingers of the conductor (design 5.4, 4.7). `weight` is the eased
 * weight of the playing pose: 0 is the rest pose (design 5.2).
 */
export function poseConductor(
  rig: ConductorRig,
  frames: TorsoFrames,
  state: ConductorState,
  weight: number,
  rotations: Float32Array,
): void {
  const hold = CONDUCTOR_HOLD;
  const chest = frames.chest;
  const { cue } = state;

  shrugTurn.setFromAxisAngle(Z_AXIS, state.shrug + BEAT_BODY.shoulder * state.follow);
  poseShoulder(rig.right, chest, rig.chestBind, shrugTurn, right);
  setBoneRotation(rotations, rig.right.bones.shoulder, shrugTurn);
  lifted.x = state.baton.x;
  // A baton cue raises the rebound into its entry, so that the lift is 0 at each ictus.
  lifted.y = state.baton.y + cue.batonLift * state.baton.rise;
  batonPoint(rig, state, tip);
  turnWithTorso(rig, followBody(rig, pivot.fromArray(rig.pivot), state, BATON_LEAN), cue.torsoYaw);
  // The wrist leads the tip by `BATON_LEAD.wristSec`, and the hand turns the baton back toward
  // the tip of the song time, so that the tip follows through behind the wrist.
  lifted.x += state.batonLead.x;
  lifted.y += state.batonLead.y;
  batonPoint(rig, state, leadTip);
  batonHand(rig, leadTip, pivot);
  along.subVectors(leadTip, wrist).normalize();
  top.subVectors(tip, wrist).normalize();
  hand.premultiply(trail.setFromUnitVectors(along, top));
  levelOf(right, frames.root);
  hangingWrist(rig.hangR, hangFrame, hanging);
  limitReach(rig.right, right.position, wrist);
  restBend.setFromAxisAngle(X_AXIS, -hold.restBend);
  hangingHand(rig.hangR, hangFrame, restHand).multiply(restBend);
  const mix = 1 - (1 - weight) ** LIFT_HAND_EASE;
  mixRotation(restHand, hand, mix, hand);
  rightTask.arm = rig.right;
  rightTask.shoulder = right;
  rightTask.wrist = wrist.lerpVectors(hanging, wrist, weight);
  rightTask.hand = hand;
  rightTask.pole = mixPole(hold.restPoleR, hold.poleR, weight);
  writeArm(rightTask, chest.rotation, rotations);
  writeCurl(rig.right, hold.batonCurl, rotations);

  poseLeftHand(rig, frames, state, weight, rotations);
}

/**
 * Mixes the wrist of the hanging arm (`from`) and the wrist of the playing pose (`to`, written in
 * place), keeping the distance from `shoulder` at least at the mix of the two distances (design
 * 5.4). A straight mix passed near the shoulder in the lift, and the inner elbow of the Tripo bear
 * folded 9 faces at 0.2 s of the lift.
 */
function mixWrist(shoulder: Vector3, from: Vector3, to: Vector3, weight: number): Vector3 {
  const reach = MathUtils.lerp(from.distanceTo(shoulder), to.distanceTo(shoulder), weight);
  to.lerpVectors(from, to, weight);
  const distance = to.distanceTo(shoulder);
  if (distance < reach && distance > 1e-6) {
    to.sub(shoulder)
      .multiplyScalar(reach / distance)
      .add(shoulder);
  }
  return to;
}

function levelOf(shoulder: Frame, root: Frame): void {
  hangFrame.position.copy(shoulder.position);
  hangFrame.rotation.slerpQuaternions(root.rotation, shoulder.rotation, HANG_FOLLOW);
}

/**
 * Writes the module vectors `place` and `fingers` in the model axes for a place of the left hand.
 * `torsoYaw` is positive to the left.
 */
function placeOf(
  rig: ConductorRig,
  of: LeftHandPlace,
  state: ConductorState,
  torsoYaw: number,
  baton: BatonState | null,
): void {
  place.fromArray(of.wrist).multiplyScalar(rig.headHeight);
  if (baton) {
    // A move to +x is a move inward, toward the middle of the body.
    place.x += Math.min(MIRROR_IN, -MIRROR_SCALE * baton.x);
    place.y += MIRROR_SCALE * baton.y;
  }
  place.add(toPlace.fromArray(rig.left.bind.shoulder));
  turnWithTorso(rig, followBody(rig, place, state), torsoYaw);
  fingers.fromArray(of.fingers).normalize().applyAxisAngle(Y_AXIS, torsoYaw);
}

const leftTask = createArmTask();

/**
 * Writes the left arm and its fingers (design 5.4). `weight` is the eased weight of the playing
 * pose: 0 is the rest pose (design 5.2).
 */
function poseLeftHand(
  rig: ConductorRig,
  frames: TorsoFrames,
  state: ConductorState,
  weight: number,
  rotations: Float32Array,
): void {
  const { cue, left: weights } = state;
  const { chest } = frames;
  const places = LEFT_HAND_PLACES;
  shrugTurn.setFromAxisAngle(Z_AXIS, -state.shrug);
  poseShoulder(rig.left, chest, rig.chestBind, shrugTurn, left);
  setBoneRotation(rotations, rig.left.bones.shoulder, shrugTurn);
  // The places turn with the upper body to each side. When the places stayed in a turn to the
  // right, the left arm reached back across the turned chest: the left forearm stretched 0.58 of
  // the upper arm, and the left upper arm went 2.4 cm into the shoulder at a climax.
  const turn = cue.torsoYaw;
  placeOf(rig, places.quiet, state, turn, null);
  wrist.copy(place);
  direction.copy(fingers);
  let curl: number = places.quiet.curl;
  let palmTwist = 0;
  let palmWeight = 0;
  const steps: readonly (readonly [LeftHandPlace, number])[] = [
    [places.mirror, weights.mirror],
    [places.swell, weights.swell],
    [places.fade, weights.fade],
    [places.hold, weights.hold],
    [places.open, state.climax],
  ];
  for (const [of, w] of steps) {
    if (w > 0) {
      placeOf(rig, of, state, turn, of === places.mirror ? state.baton : null);
      wrist.lerp(place, w);
      direction.lerp(fingers, w);
      curl += (of.curl - curl) * w;
      if (of.palm) {
        // The twist is the mean of the twists of the places by their weights, so a place that
        // starts with a small weight changes it only a little.
        const kept = palmWeight * (1 - w);
        palmTwist = (palmTwist * kept + PALM_TWIST[of.palm] * w) / (kept + w);
        palmWeight = kept + w;
      } else {
        palmWeight *= 1 - w;
      }
    }
  }
  curl += (CLOSE_CURL - curl) * weights.close;

  const ready = state.ready * (1 - cue.hand);
  const lift = Math.max(cue.hand, state.ready);
  if (lift > 0) {
    toCue.fromArray(rig.readyDirection).applyAxisAngle(Y_AXIS, turn).multiplyScalar(ready);
    if (cue.hand > 0) {
      toCue.addScaledVector(directionOf(cue.handYaw, cue.handLift, fingers), cue.hand);
    }
    toCue.normalize();
    const reach =
      (ready * CONDUCTOR_HOLD.readyReach + cue.hand * cue.handReach) / (ready + cue.hand);
    place.copy(left.position).addScaledVector(toCue, reach * rig.left.reach);
    wrist.lerp(place, lift);
    direction.lerp(toCue, lift);
    const liftCurl =
      (ready * CONDUCTOR_HOLD.readyCurl + cue.hand * CONDUCTOR_HOLD.cueCurl) / (ready + cue.hand);
    curl += (liftCurl - curl) * lift;
    palmWeight *= 1 - lift;
  }
  limitReach(rig.left, left.position, wrist);
  handToward(left, place.copy(left.position).add(direction.normalize()), hand);
  if (ready > 0) {
    hand.premultiply(readyTurn.setFromAxisAngle(direction, CONDUCTOR_HOLD.readyRoll * ready));
  }
  levelOf(left, frames.root);
  hangingWrist(rig.hangL, hangFrame, hanging);
  leftTask.arm = rig.left;
  leftTask.shoulder = left;
  leftTask.wrist = mixWrist(left.position, hanging, wrist, weight);
  leftTask.hand = mixRotation(hangingHand(rig.hangL, hangFrame, restHand), hand, weight, hand);
  leftTask.pole = mixPole(CONDUCTOR_HOLD.restPoleL, CONDUCTOR_HOLD.poleL, weight);
  leftTask.maxTwist = MAX_TWIST_L;
  leftTask.twist = palmTwist;
  leftTask.twistWeight = palmWeight * weight;
  writeArm(leftTask, chest.rotation, rotations);
  writeCurl(rig.left, curl * weight, rotations);
}
