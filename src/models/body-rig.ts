import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

import type { BodyBoneName } from './biped.ts';
import { BONE_NAMES, boneIndex } from './rig.ts';
import type { Skeleton } from './rig.ts';
import {
  ARM_SEGMENTS,
  DIGITS,
  DIGIT_BONES,
  BODY_ARM_BONES,
  BODY_BONES,
  BODY_LEG_BONES,
  BODY_PARENTS,
  BODY_RAISES,
  BODY_TAIL_BONES,
  unpackBodyMesh,
} from './body-format.ts';
import type {
  Side,
  BodyArmBone,
  Body,
  BodyBone,
  BodyDigit,
  BodyHeads,
  BodyMesh,
  BodyRaise,
  BodyStanding,
} from './body-format.ts';
import { toVec3 } from './tuples.ts';
import type { Quat, Vec3 } from './tuples.ts';
import { clamp01 } from '../math.ts';

/**
 * The bone of the player that each bone of a body follows (design 4.4, 4.7). A bone of the
 * trunk, the head, the legs, or the tail moves as its bone of the player. The root of the tail
 * follows `tail1`, the tip of a tail of two bones follows `tail2`, and the jaw of a beak follows
 * `jaw`, which the choir pose opens (design 5.3). The arm bones of the body take the joints and
 * the hand of the player, with the bend of the elbow of the body and the twist split of the
 * forearm ({@link poseBodyBones}). The arm segments and the elbow helper follow the upper arm or
 * the forearm of their part, the wrist helper the forearm, and the digits of a hand rig the
 * fingers. The readers of the bind mesh, such
 * as the footprints, read the bone of the player of the largest weight.
 */
export const BODY_FOLLOWS = {
  root: 'root',
  hips: 'hips',
  spine: 'spine',
  spine1: 'spine',
  chest: 'chest',
  neck: 'neck',
  head: 'head',
  ear_L: 'earL',
  ear_R: 'earR',
  clavicle_L: 'shoulderL',
  upper_arm_L: 'upperArmL',
  forearm_L: 'forearmL',
  forearm_twist_L: 'forearmL',
  hand_L: 'handL',
  fingers_L: 'fingersL',
  clavicle_R: 'shoulderR',
  upper_arm_R: 'upperArmR',
  forearm_R: 'forearmR',
  forearm_twist_R: 'forearmR',
  hand_R: 'handR',
  fingers_R: 'fingersR',
  thigh_L: 'thighL',
  shin_L: 'shinL',
  foot_L: 'footL',
  toes_L: 'footL',
  thigh_R: 'thighR',
  shin_R: 'shinR',
  foot_R: 'footR',
  toes_R: 'footR',
  tail: 'tail1',
  eye_L: 'eyeL',
  eye_R: 'eyeR',
  tail_tip: 'tail2',
  jaw: 'jaw',
  upper_arm_seg0_L: 'upperArmL',
  upper_arm_seg1_L: 'upperArmL',
  upper_arm_seg2_L: 'upperArmL',
  upper_arm_seg3_L: 'upperArmL',
  forearm_seg0_L: 'forearmL',
  forearm_seg1_L: 'forearmL',
  forearm_seg2_L: 'forearmL',
  forearm_seg3_L: 'forearmL',
  elbow_L: 'upperArmL',
  wrist_L: 'forearmL',
  upper_arm_seg0_R: 'upperArmR',
  upper_arm_seg1_R: 'upperArmR',
  upper_arm_seg2_R: 'upperArmR',
  upper_arm_seg3_R: 'upperArmR',
  forearm_seg0_R: 'forearmR',
  forearm_seg1_R: 'forearmR',
  forearm_seg2_R: 'forearmR',
  forearm_seg3_R: 'forearmR',
  elbow_R: 'upperArmR',
  wrist_R: 'forearmR',
  digit1_L: 'fingersL',
  digit2_L: 'fingersL',
  digit3_L: 'fingersL',
  digit4_L: 'fingersL',
  digit5_L: 'fingersL',
  digit1_R: 'fingersR',
  digit2_R: 'fingersR',
  digit3_R: 'fingersR',
  digit4_R: 'fingersR',
  digit5_R: 'fingersR',
} as const satisfies Readonly<Record<BodyBone, BodyBoneName>>;

/**
 * The share of the twist of the paw that the forearm twist bone takes. Thus the skin of the
 * forearm does not twist as a candy wrapper.
 */
export const TWIST_SHARE = 0.5;

/**
 * The turn of a paw in the plane of its palm toward the forearm (design 4.4). The hand of the
 * player holds the baton across the palm and points the fingers along the places of the left
 * hand, so its fingers stand at 45° to 150° from the forearm in the conductor poses. The skin of
 * a body bends well up to about 50° at the wrist. The turn in the plane of the palm keeps
 * the palm, the baton across it, and the curl of the fingers, and it brings the paw toward the
 * line of the forearm. The right paw turns only by positive angles: toward the baton, which runs
 * forward from the fist. A turn away from the baton takes the baton out of the paw.
 */
export const PAW_TURN = {
  /** The largest turn, in radians. The baton stays in the paw up to about 70°. */
  max: (70 * Math.PI) / 180,
  /**
   * The length of the part of the unit forearm in the plane of the palm, from 0 to 1, below which
   * the turn fades out: a forearm along the palm normal gives no direction in the plane.
   */
  fade: [0.2, 0.5],
  /**
   * The angle of the forearm in the plane of the palm, in radians, from which the turn fades out
   * toward the angle π: there, the angle jumps from π to -π, and with no fade, the turn jumps from
   * the largest turn to the other side in one frame.
   */
  back: (150 * Math.PI) / 180,
} as const;

/** The direction down: the bones of each arm of the player point down in the bind pose. */
const DOWN: Vec3 = [0, -1, 0];

/**
 * The palm of each hand of the player in the bind pose: inward, to the side to which the fingers
 * curl (`writeCurl()` of `pose/ik.ts`). The left side of the animal is -x.
 */
const PALMS: Readonly<Record<Side, Vec3>> = { L: [1, 0, 0], R: [-1, 0, 0] };

/** The constants of one arm of a body for {@link poseBodyBones}. */
interface BodyArm {
  readonly side: Side;
  /** The body bones of the arm, as indices in `BODY_BONES`. */
  readonly bones: Readonly<
    Record<'clavicle' | 'upper' | 'fore' | 'twist' | 'hand' | 'fingers', number>
  >;
  /** The bones of the player that drive the arm, as indices in `BONE_NAMES`. */
  readonly drivers: Readonly<Record<'upper' | 'fore' | 'hand' | 'fingers', number>>;
  /** The unit direction of the upper arm in the bind pose of the body: shoulder to elbow. */
  readonly upper: Vec3;
  /** The unit direction of the forearm in the bind pose of the body: elbow to wrist. */
  readonly fore: Vec3;
  /**
   * The unit axis of the elbow in the bind pose of the body: {@link Body.hinges}, or
   * upper × fore for a bent bind arm.
   */
  readonly hinge: Vec3;
  /** The part of the way from the elbow to the wrist at the head of the twist bone. */
  readonly twistAt: number;
  /**
   * The rotation from the paw of the body in its bind pose to the paw of the player in its bind
   * pose: the fingers down, and the palm inward.
   */
  readonly paw: Quat;
  /**
   * The unit axis around which the fingers of the body curl toward the palm, in the bind pose
   * of the body: the paw axis × the palm normal.
   */
  readonly curl: Vec3;
  /** The direction of the upper arm in the axes of the chest in the pose of the sheet. */
  readonly sheet: Vec3;
  /** The arm segments and the helpers of a body with them, or `null` (design 4.4, 4.7). */
  readonly segments: BodyArmSegments | null;
  /** The digits of a hand rig, from the thumb side, or `null` for a body with no digits. */
  readonly digits: readonly ArmDigit[] | null;
}

/** One digit of a paw of a hand rig for {@link poseBodyBones} (`Body.digits`). */
interface ArmDigit {
  /** The index of the bone of the digit in `BODY_BONES`. */
  readonly index: number;
  /** The head of the bone in the bind pose: the knuckle. */
  readonly head: Vec3;
  /**
   * The unit axis around which the digit bends toward the palm, in the bind pose: the digit ×
   * the palm normal. A digit along the palm normal takes the curl axis of the paw.
   */
  readonly axis: Vec3;
  /**
   * The unit axis around which the digit spreads to the side of the thumb of its paw, in the bind
   * pose: at a right angle to the digit and to its bend axis.
   */
  readonly spread: Vec3;
  /** True for a thumb on the palm (`BodyDigit.onPalm`). */
  readonly onPalm: boolean;
}

/**
 * The arm segments and the helpers of one arm, as indices in `BODY_BONES`
 * (`ARM_SEGMENT_BONES` of `models/body-format.ts`).
 */
interface BodyArmSegments {
  /** The segments of the upper arm, from the shoulder out. */
  readonly upper: readonly number[];
  /** The segments of the forearm, from the elbow out. */
  readonly fore: readonly number[];
  /** The elbow helper. */
  readonly elbow: number;
  /** The wrist helper. */
  readonly wrist: number;
}

/**
 * A body that is ready to pose: the unpacked mesh, the skeleton of the player, and the
 * constants of the arms (design 4.4).
 */
export interface BodyRig {
  readonly body: Body;
  readonly mesh: BodyMesh;
  /**
   * The bind positions of the body bones of the player. The trunk, the head, and the legs have the
   * joints of the body. Each arm hangs straight down from the shoulder joint of the body, with
   * the lengths of the arm of the body, as the pose code of section 5 needs.
   */
  readonly positions: Readonly<Record<BodyBoneName, Vec3>>;
  /**
   * The bone of the player that each skin joint follows, as indices in `BONE_NAMES`: one for each
   * body bone. The readers of the bind mesh read the skin by this map.
   */
  readonly follows: Uint8Array;
  readonly arms: Readonly<Record<Side, BodyArm>>;
}

/**
 * The pose of the bones of a body for one frame: one matrix for each bone of the body,
 * then one for each bone of the player, which moves the instrument.
 */
export interface BodyPose {
  /**
   * 16 numbers for each bone, column by column: the move of a point from the bind pose to the
   * pose, in the model axes. The body bones come first, then the bones of `BONE_NAMES`.
   */
  readonly matrices: Float32Array;
  /**
   * The weight of each arm corrective shape, from 0 to 1, in the order of the shapes of a packed
   * body mesh: the left arm down, the right arm down, and the shapes of
   * {@link Body.raises} in their order. It holds {@link BODY_RAISES} weights after the two
   * arm-down shapes, and each weight past the shapes of the body is 0.
   */
  readonly correctives: Float32Array;
}

/**
 * The offsets of a pose of the player that move bones from their bind places (design 5.1): the
 * root offset, and the offsets of the instrument bone and of the slide bone. Two values of the
 * paws also come with them: the turn of the left paw, and the bend of the right paw off its
 * forearm.
 */
interface BoneOffsets {
  /** The offset of the root bone, in the model axes. */
  readonly root: Vec3;
  /** The offset of the `instrument` bone, in the axes of its parent. */
  readonly instrument: Vec3;
  /** The offset of the `slide` bone, in the axes of its parent, the `instrument` bone. */
  readonly slide: Vec3;
  /**
   * The turn of the left paw in the plane of its palm, in radians, in place of the turn toward
   * the forearm ({@link PAW_TURN}), or `null` for that turn (`pawTurnL` of `AnimalPose`).
   */
  readonly pawTurnL: number | null;
  /**
   * The turn of the right paw in the plane of its palm, in radians, in place of the turn toward
   * the forearm ({@link PAW_TURN}), or `null` for that turn (`pawTurnR` of `AnimalPose`).
   */
  readonly pawTurnR: number | null;
  /**
   * The share by which each paw keeps the turn of the hand of the player, in place of the turn
   * toward the forearm ({@link PAW_TURN}), from 0 to 1 (`pawKeep` of `AnimalPose`).
   */
  readonly pawKeep: number;
  /**
   * The bend of the right paw off the line of its forearm, in the plane of its palm, in radians,
   * after the turn toward the forearm ({@link PAW_TURN}): 0 puts the paw on the line of the
   * forearm (`pawBendR` of `AnimalPose`). The bend counts from the forearm, so a new bind of the
   * body keeps the paw in the world.
   */
  readonly pawBendR: number;
  /**
   * The bend of each digit around its axis, in radians, the left paw first (`digits` of
   * `AnimalPose`), or `null` for no bend.
   */
  readonly digits: Float32Array | null;
  /**
   * The spread of each digit to the side of the thumb, in radians, in the order of `digits`
   * (`digitSpreads` of `AnimalPose`), or `null` for no spread.
   */
  readonly digitSpreads: Float32Array | null;
}

/** The offsets of a pose that moves no bone from its bind place. */
export const NO_OFFSETS: BoneOffsets = {
  root: [0, 0, 0],
  instrument: [0, 0, 0],
  slide: [0, 0, 0],
  pawTurnL: null,
  pawTurnR: null,
  pawKeep: 0,
  pawBendR: 0,
  digits: null,
  digitSpreads: null,
};

/** The offsets that a pose of a player holds (`AnimalPose` of `pose/types.ts`, design 5.1). */
interface PoseOffsets {
  /** The offset of the root bone. */
  readonly rootOffset: Vec3;
  /** The offset of the `instrument` bone, or none for no move. */
  readonly instrumentOffset?: Vec3;
  /** The offset of the `slide` bone. */
  readonly slideOffset: Vec3;
  /** The turn of the left paw in the plane of its palm, or none for the turn of the retarget. */
  readonly pawTurnL?: number | null;
  /** The turn of the right paw in the plane of its palm, or none for the turn of the retarget. */
  readonly pawTurnR?: number | null;
  /** The share by which each paw keeps the turn of the hand of the player, or none for 0. */
  readonly pawKeep?: number;
  /** The bend of the right paw off the line of its forearm, in radians, or none for 0. */
  readonly pawBendR?: number;
  /** The bend of each digit, or none for no bend. */
  readonly digits?: Float32Array | null;
  /** The spread of each digit, or none for no spread. */
  readonly digitSpreads?: Float32Array | null;
}

/**
 * Gives the bone offsets of a pose of a player.
 *
 * @param pose The pose.
 * @returns The offsets of the root, the instrument, and the slide.
 */
export function bodyOffsets(pose: PoseOffsets): BoneOffsets {
  return {
    root: pose.rootOffset,
    instrument: pose.instrumentOffset ?? NO_OFFSETS.instrument,
    slide: pose.slideOffset,
    pawTurnL: pose.pawTurnL ?? null,
    pawTurnR: pose.pawTurnR ?? null,
    pawKeep: pose.pawKeep ?? 0,
    pawBendR: pose.pawBendR ?? 0,
    digits: pose.digits ?? null,
    digitSpreads: pose.digitSpreads ?? null,
  };
}

/** The index of the `instrument` bone of the player. */
const INSTRUMENT = boneIndex('instrument');

/** The index of the `slide` bone of the player. */
const SLIDE = boneIndex('slide');

/** The number of matrices of a {@link BodyPose}: the bones of the body, then of the player. */
export const BODY_POSE_BONES = BODY_BONES.length + BONE_NAMES.length;

/**
 * The index of the weight of the first shape of a raised arm or of a bent wrist in
 * {@link BodyPose.correctives}.
 */
const RAISED = 2;

/**
 * Makes a body pose to write.
 *
 * @returns The pose of the bind pose.
 */
export function createBodyPose(): BodyPose {
  const matrices = new Float32Array(BODY_POSE_BONES * 16);
  for (let b = 0; b < BODY_POSE_BONES; b++) {
    matrices.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], b * 16);
  }
  return { matrices, correctives: new Float32Array(RAISED + BODY_RAISES) };
}

/**
 * Gives the rotation that turns the frame (`aFrom`, `bFrom`) into the frame (`aTo`, `bTo`): `a`
 * goes to `a`, and the plane of `a` and `b` goes to the plane of the other `a` and `b`.
 *
 * @param aFrom The first axis of the first frame.
 * @param bFrom A second axis of the first frame, not along `aFrom`.
 * @param aTo The first axis of the second frame.
 * @param bTo A second axis of the second frame.
 * @param out The quaternion to write.
 * @returns `out`.
 */
function alignFrames(
  aFrom: Vector3,
  bFrom: Vector3,
  aTo: Vector3,
  bTo: Vector3,
  out: Quaternion,
): Quaternion {
  basisOf(aFrom, bFrom, fromBasis);
  basisOf(aTo, bTo, toBasis);
  return out.setFromRotationMatrix(toBasis.multiply(fromBasis.transpose()));
}

const fromBasis = new Matrix4();
const toBasis = new Matrix4();
const ax = new Vector3();
const bx = new Vector3();
const cx = new Vector3();

/**
 * Writes the orthonormal frame of two axes: `a`, `b` made normal to `a`, and `a × b`.
 *
 * @param a The first axis.
 * @param b The second axis.
 * @param out The matrix to write, with the three axes as its columns.
 */
function basisOf(a: Vector3, b: Vector3, out: Matrix4): void {
  ax.copy(a).normalize();
  bx.copy(b).addScaledVector(ax, -b.dot(ax)).normalize();
  cx.crossVectors(ax, bx);
  out.makeBasis(ax, bx, cx);
}

/**
 * Gives the angle of the twist of a rotation around an axis (the swing and twist split).
 *
 * @param q The rotation.
 * @param axis The unit axis.
 * @returns The angle, from -π to π.
 */
export function twistAngle(q: Quaternion, axis: Vector3): number {
  const angle = 2 * Math.atan2(q.x * axis.x + q.y * axis.y + q.z * axis.z, q.w);
  return ((((angle + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
}

/**
 * Gives the bind positions of the body bones of the player for a body. The arms hang
 * straight down, because the pose code reads the hanging arm of the bind pose (design 4.7, 5.2).
 *
 * @param body The body.
 * @returns The positions.
 */
function playerPositions(body: Body): Record<BodyBoneName, Vec3> {
  const h = body.heads;
  const below = (from: Vec3, length: number): Vec3 => [from[0], from[1] - length, from[2]];
  const length = (a: Vec3, b: Vec3): number => new Vector3(...a).distanceTo(new Vector3(...b));
  const arm = (side: Side) => {
    const shoulder = h[`upper_arm_${side}`];
    const elbow = below(shoulder, length(shoulder, h[`forearm_${side}`]));
    const wrist = below(elbow, length(h[`forearm_${side}`], h[`hand_${side}`]));
    const knuckle = below(wrist, length(h[`hand_${side}`], h[`fingers_${side}`]));
    return { clavicle: h[`clavicle_${side}`], shoulder, elbow, wrist, knuckle };
  };
  const left = arm('L');
  const right = arm('R');
  return {
    root: [0, 0, 0],
    hips: h.hips,
    spine: h.spine,
    chest: h.chest,
    neck: h.neck,
    head: h.head,
    jaw: h.jaw ?? body.nose,
    eyeL: h.eye_L,
    eyeR: h.eye_R,
    earL: h.ear_L,
    earR: h.ear_R,
    tail1: h.tail,
    tail2: h.tail_tip ?? h.tail,
    trunk1: h.head,
    trunk2: h.head,
    trunk3: h.head,
    shoulderL: left.clavicle,
    upperArmL: left.shoulder,
    forearmL: left.elbow,
    handL: left.wrist,
    fingersL: left.knuckle,
    shoulderR: right.clavicle,
    upperArmR: right.shoulder,
    forearmR: right.elbow,
    handR: right.wrist,
    fingersR: right.knuckle,
    thighL: h.thigh_L,
    shinL: h.shin_L,
    footL: h.foot_L,
    thighR: h.thigh_R,
    shinR: h.shin_R,
    footR: h.foot_R,
  };
}

/**
 * Gives the turns of the standing pose of a seated body: each leg bone, each bone of a tail
 * of two bones, and each bone of a reclined trunk.
 *
 * @param standing The standing pose.
 * @returns The world turn from the bind pose of each bone that has a turn of its own.
 */
function standingTurns(standing: BodyStanding): Map<BodyBone, Quat> {
  const turns = new Map<BodyBone, Quat>(
    BODY_LEG_BONES.map((bone) => [bone, standing.turns[bone]] as const),
  );
  const tail = standing.tailTurns;
  if (tail) {
    for (const bone of BODY_TAIL_BONES) {
      turns.set(bone, tail[bone]);
    }
  }
  for (const [bone, turn] of Object.entries(standing.trunkTurns ?? {})) {
    if (turn && isBodyBone(bone)) {
      turns.set(bone, turn);
    }
  }
  return turns;
}

/**
 * Finds if a text names a bone of a body.
 *
 * @param name The text.
 * @returns True for a bone of `BODY_BONES`.
 */
function isBodyBone(name: string): name is BodyBone {
  return BODY_BONES.some((bone) => bone === name);
}

/** A body with its unpacked mesh, in the stance of a player. */
interface PosedBody {
  /** The body, with the bind places of its bones in the stance. */
  readonly body: Body;
  /** The mesh, with its bind places in the stance and the arm corrective shapes only. */
  readonly mesh: BodyMesh;
  /**
   * The move of each bone from the bind pose of the export to the stance, with the lift or the
   * drop of the body: 16 numbers for each bone of `BODY_BONES`, column by column. A tool that
   * skins the mesh of the export puts it before the pose of a frame (`pnpm pose-preview`).
   */
  readonly stance: Float32Array;
}

/**
 * Gives the number of the arm corrective shapes of a body, the first shapes of its packed
 * mesh: the two arm-down shapes, and the shapes of a raised arm or of a bent wrist of the body.
 *
 * @param body The body.
 * @returns The number.
 */
function armCorrectives(body: Body): number {
  return RAISED + (body.raises?.length ?? 0);
}

/** The bones of a body in a pose of world turns from the bind pose. */
interface ChainPose {
  /** The matrix of each bone, in the order of `BODY_BONES`. */
  readonly matrices: Float32Array;
  /** The posed head of each bone that has a head. */
  readonly heads: Partial<Record<BodyBone, Vec3>>;
  /** The world turn of each turned bone from the bind pose. */
  readonly turns: ReadonlyMap<BodyBone, Quaternion>;
}

/**
 * Poses the bones of a body by world turns from the bind pose: each bone with a turn of its
 * own turns around its head, each other bone turns with its parent, and the heads follow their
 * parents from the root out. A bone with no turn of its own and no turned parent keeps its place.
 *
 * @param body The body.
 * @param own The world turn of each bone that has a turn of its own.
 * @returns The pose.
 */
function chainPose(body: Body, own: ReadonlyMap<BodyBone, Quat>): ChainPose {
  const pose = createBodyPose();
  const heads: Partial<Record<BodyBone, Vec3>> = { ...body.heads };
  const turns = new Map<BodyBone, Quaternion>();
  for (const bone of BODY_BONES) {
    const parent = BODY_PARENTS[bone];
    const parentTurn = parent ? turns.get(parent) : undefined;
    const quat = own.get(bone);
    const turn = quat ? new Quaternion(...quat) : parentTurn?.clone();
    const place = body.heads[bone];
    if (!turn || !place) {
      continue;
    }
    const from = new Vector3(...place);
    const to =
      parent && parentTurn
        ? from
            .clone()
            .sub(new Vector3(...(body.heads[parent] ?? [0, 0, 0])))
            .applyQuaternion(parentTurn)
            .add(new Vector3(...(heads[parent] ?? [0, 0, 0])))
        : from.clone();
    turns.set(bone, turn);
    heads[bone] = toVec3(to);
    writeMatrix(pose.matrices, BODY_BONES.indexOf(bone), turn, from, to);
  }
  return { matrices: pose.matrices.slice(0, BODY_BONES.length * 16), heads, turns };
}

/**
 * Solves the arm corrective shapes of a standing body again (`BodyStanding.armTurns`): the move
 * of each vertex of an arm shape in the standing bind pose that the arms of the pose of the sheet
 * take to the one blend of the clip of the sheet. That blend is the seated bind with all corrective
 * shapes, except the shapes of a raised arm or of a bent wrist, and the world turns of the standing
 * pose and of the arms of the sheet. The vertex blends the moves of its bones from the standing
 * bind to the sheet, and the solve inverts that blend, as `correctives()` of
 * `tools/blender/rig_mesh.py` does for the seated bind. Each move splits into the left and the
 * right shape as the shapes of the export split it. Each shape of a raised arm or of a bent wrist
 * turns with the blend of the standing turns of its vertex.
 *
 * @param body The seated body.
 * @param mesh The unpacked mesh of the body.
 * @param own The world turn of each bone with a turn of its own in the standing pose.
 * @param stand The standing pose.
 * @param standing The skin of the standing pose with the leg shapes, before its lift.
 * @param arms The world turn of each arm bone in the pose of the sheet.
 * @returns The arm corrective shapes of the standing body.
 */
function standingArmCorrectives(
  body: Body,
  mesh: BodyMesh,
  own: ReadonlyMap<BodyBone, Quat>,
  stand: ChainPose,
  standing: Float32Array,
  arms: Readonly<Record<BodyArmBone, Quat>>,
): Float32Array[] {
  const sheetTurns = new Map(own);
  for (const bone of BODY_ARM_BONES) {
    sheetTurns.set(bone, arms[bone]);
  }
  const sheet = chainPose(body, sheetTurns);
  const all = new Float32Array(mesh.correctives.length).fill(1);
  all.fill(0, RAISED, armCorrectives(body));
  const target = skinBodyMesh(mesh, { matrices: sheet.matrices, correctives: all });

  // The move of each bone from the standing bind to the sheet, and the turn of each bone from the
  // seated bind to the standing bind.
  const second = BODY_BONES.map((_, b) =>
    new Matrix4()
      .fromArray(sheet.matrices, b * 16)
      .multiply(new Matrix4().fromArray(stand.matrices, b * 16).invert()),
  );
  const first = BODY_BONES.map((_, b) => new Matrix4().fromArray(stand.matrices, b * 16));

  const moves = mesh.correctives.slice(0, armCorrectives(body)).map((part) => part.slice());
  const [left, right, ...raised] = moves;
  if (!left || !right) {
    return moves;
  }
  const blend = new Matrix4();
  const part = new Matrix4();
  const move = new Vector3();
  const total = new Vector3();
  const leftMove = new Vector3();
  const raise = new Vector3();
  for (let v = 0; v < standing.length / 3; v++) {
    const at = v * 3;
    total.set(
      (left[at] ?? 0) + (right[at] ?? 0),
      (left[at + 1] ?? 0) + (right[at + 1] ?? 0),
      (left[at + 2] ?? 0) + (right[at + 2] ?? 0),
    );
    let turn: Matrix3 | null = null;
    for (const extra of raised) {
      raise.fromArray(extra, at);
      if (raise.lengthSq() > 0) {
        turn ??= new Matrix3().setFromMatrix4(blended(mesh, v, first, blend, part));
        raise.applyMatrix3(turn).toArray(extra, at);
      }
    }
    if (total.lengthSq() === 0) {
      continue;
    }
    // d = A⁻¹ (target − b) − p, with the blend A p + b of the moves of the bones of the vertex.
    blended(mesh, v, second, blend, part);
    move
      .fromArray(target, at)
      .sub(new Vector3().setFromMatrixPosition(blend))
      .applyMatrix3(new Matrix3().setFromMatrix4(blend).invert())
      .sub(new Vector3().fromArray(standing, at));
    const share = clamp01(leftMove.fromArray(left, at).dot(total) / total.lengthSq());
    move.clone().multiplyScalar(share).toArray(left, at);
    move.multiplyScalar(1 - share).toArray(right, at);
  }
  return moves;
}

/**
 * Writes the blend of the matrices of the bones of a vertex by its weights.
 *
 * @param mesh The skin of the mesh.
 * @param v The index of the vertex.
 * @param matrices The matrix of each bone, in the order of `BODY_BONES`.
 * @param out The matrix to write.
 * @param part A scratch matrix.
 * @returns `out`.
 */
function blended(
  mesh: Pick<BodyMesh, 'joints' | 'weights'>,
  v: number,
  matrices: readonly Matrix4[],
  out: Matrix4,
  part: Matrix4,
): Matrix4 {
  out.set(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
  for (let k = 0; k < 4; k++) {
    const w = mesh.weights[v * 4 + k] ?? 0;
    const m = matrices[mesh.joints[v * 4 + k] ?? 0];
    if (w > 0 && m) {
      part.copy(m).multiplyScalar(w);
      for (let e = 0; e < 16; e++) {
        out.elements[e] = (out.elements[e] ?? 0) + (part.elements[e] ?? 0);
      }
    }
  }
  return out;
}

/**
 * Makes the standing body of a seated body that also stands, such as the violinist rabbit
 * as a soloist (design 4.4). The legs take the turns of the pose of the sheet, with the leg
 * corrective shapes of the body at their full weight, and the body moves from its seat to stand
 * over the origin. A body with a reclined trunk also turns its trunk upright, and solves its arm
 * corrective shapes again ({@link BodyStanding.armTurns}). The bind places of the mesh, of the
 * bones, and of the points of the holds become the standing places, so that the rig poses the
 * standing body as it poses a body that the body built standing.
 *
 * @param body The seated body, with its standing pose.
 * @param mesh The unpacked mesh of the body, with the leg corrective shapes after the arm shapes.
 * @returns The standing body and its mesh, with the arm corrective shapes only, and the move of
 *   each bone from the bind pose to the stance.
 * @throws Error if the body has no standing pose.
 */
export function standingBody(body: Body, mesh: BodyMesh): PosedBody {
  const standing = body.standing;
  if (!standing) {
    throw new Error('The body has no standing pose.');
  }

  const own = standingTurns(standing);
  const stand = chainPose(body, own);
  const weights = new Float32Array(mesh.correctives.length).fill(1, armCorrectives(body));
  const positions = skinBodyMesh(mesh, { matrices: stand.matrices, correctives: weights });
  const correctives = standing.armTurns
    ? standingArmCorrectives(body, mesh, own, stand, positions, standing.armTurns)
    : mesh.correctives.slice(0, armCorrectives(body));

  // The body stands with its lowest point, a sole, on the floor. The straight legs of the sheet
  // can put a heel a little below the seated soles, which the lift of the export puts on the floor.
  let low = Infinity;
  for (let v = 1; v < positions.length; v += 3) {
    low = Math.min(low, positions[v] ?? 0);
  }
  const lift = new Vector3(...standing.lift);
  lift.y = -low;
  moveAll(positions, lift);
  return {
    body: {
      ...body,
      ...stancePlaces(body, stand, lift),
      floor: [0, 0, 0],
      seatHeight: null,
      standing: null,
    },
    mesh: { ...mesh, positions, correctives },
    stance: movedMatrices(stand.matrices, lift),
  };
}

/**
 * Gives a copy of the matrices of the bones that adds one move after each matrix.
 *
 * @param matrices 16 numbers for each bone, column by column.
 * @param move The move.
 * @returns The new matrices.
 */
function movedMatrices(matrices: Float32Array, move: Vector3): Float32Array {
  const out = matrices.slice();
  for (let b = 0; b < out.length; b += 16) {
    out[b + 12] = (out[b + 12] ?? 0) + move.x;
    out[b + 13] = (out[b + 13] ?? 0) + move.y;
    out[b + 14] = (out[b + 14] ?? 0) + move.z;
  }
  return out;
}

/**
 * Moves each point of a list of x, y, z by one move, in place.
 *
 * @param positions The points.
 * @param move The move.
 */
function moveAll(positions: Float32Array, move: Vector3): void {
  for (let v = 0; v < positions.length; v += 3) {
    positions[v] = (positions[v] ?? 0) + move.x;
    positions[v + 1] = (positions[v + 1] ?? 0) + move.y;
    positions[v + 2] = (positions[v + 2] ?? 0) + move.z;
  }
}

/**
 * Gives the places of a body in a new stance: the head of each bone in a chain pose, and the
 * points of the holds, which move with their bones: the head center, the nose, and the mouth of a
 * body with a mouth of its own with the head, and each finger tip and palm with its fingers. Each
 * place then takes one more move.
 *
 * @param body The body in its bind pose.
 * @param pose The chain pose of the stance.
 * @param lift The move of the body after the pose.
 * @returns The places of the stance.
 */
function stancePlaces(
  body: Body,
  pose: ChainPose,
  lift: Vector3,
): Pick<
  Body,
  'heads' | 'palms' | 'fingerTips' | 'digits' | 'headCenter' | 'nose' | 'mouth' | 'eyes'
> {
  const lifted = (p: Vec3): Vec3 => toVec3(new Vector3(...p).add(lift));
  const moved = (bone: BodyBone, p: Vec3): Vec3 =>
    lifted(toVec3(new Vector3(...p).applyMatrix4(boneMatrix(pose, bone))));
  const turned = (bone: BodyBone, d: Vec3): Vec3 =>
    toVec3(new Vector3(...d).applyQuaternion(pose.turns.get(bone) ?? new Quaternion()));
  const places = {
    // SAFETY: the entries hold each bone of the body one time: each bone of BODY_BONES with a
    // head.
    heads: Object.fromEntries(
      BODY_BONES.flatMap((bone) => {
        const place = pose.heads[bone];
        return place ? [[bone, lifted(place)]] : [];
      }),
    ) as BodyHeads,
    palms: { L: turned('fingers_L', body.palms.L), R: turned('fingers_R', body.palms.R) },
    fingerTips: {
      L: moved('fingers_L', body.fingerTips.L),
      R: moved('fingers_R', body.fingerTips.R),
    },
    headCenter: moved('head', body.headCenter),
    nose: moved('head', body.nose),
    eyes: body.eyes
      ? {
          ...body.eyes,
          directions: {
            L: turned('eye_L', body.eyes.directions.L),
            R: turned('eye_R', body.eyes.directions.R),
          },
        }
      : null,
  };
  // The arm bones keep their bind turns in a stance, so each digit moves with its paw.
  const digits = body.digits && {
    L: body.digits.L.map((d) => ({ ...d, tip: moved('hand_L', d.tip) })),
    R: body.digits.R.map((d) => ({ ...d, tip: moved('hand_R', d.tip) })),
  };
  const withDigits = digits ? { ...places, digits } : places;
  // With the mouth of the bind pose, the mouthpiece of the standing pig hornist was below its chin.
  return body.mouth ? { ...withDigits, mouth: moved('head', body.mouth) } : withDigits;
}

/**
 * Gives the matrix of a bone of a chain pose.
 *
 * @param pose The pose.
 * @param bone The bone.
 * @returns The matrix.
 */
function boneMatrix(pose: ChainPose, bone: BodyBone): Matrix4 {
  return new Matrix4().fromArray(pose.matrices, BODY_BONES.indexOf(bone) * 16);
}

/**
 * Gives the digits of one paw of a hand rig for the pose (design 4.4, "Hand rig"). Each digit
 * bends around the axis at a right angle to it and to the palm normal, so that a thumb that
 * points to the side closes under the palm, and a finger of a fan closes in its own plane.
 *
 * @param body The body.
 * @param side The side of the paw.
 * @param digits The digits of the paw, from the thumb side.
 * @returns The digits of the arm.
 */
function armDigits(body: Body, side: Side, digits: readonly BodyDigit[]): ArmDigit[] {
  const h = body.heads;
  const palm = new Vector3(...body.palms[side]);
  const pawCurl = new Vector3()
    .subVectors(new Vector3(...h[`fingers_${side}`]), new Vector3(...h[`hand_${side}`]))
    .cross(palm)
    .normalize();
  const bones = DIGIT_BONES.filter((bone) => bone.endsWith(side));
  return digits.flatMap((digit, k) => {
    const bone = bones[k];
    const head = bone ? h[bone] : undefined;
    if (!bone || !head) {
      return [];
    }
    const along = new Vector3(...digit.tip).sub(new Vector3(...head)).normalize();
    const cross = along.clone().cross(palm);
    const axis = cross.lengthSq() < 0.05 ? pawCurl.clone() : cross.normalize();
    // A turn around axis x along takes the tip of a left digit toward its thumb, and the tip of a
    // right digit away from it, because the right paw is the mirror of the left paw.
    const spread = axis
      .clone()
      .cross(along)
      .normalize()
      .multiplyScalar(side === 'L' ? 1 : -1);
    return [
      {
        index: BODY_BONES.indexOf(bone),
        head,
        axis: toVec3(axis),
        spread: toVec3(spread),
        onPalm: digit.onPalm === true,
      },
    ];
  });
}

/**
 * Prepares a body to pose (design 4.4): unpacks its mesh, and finds the skeleton of the
 * player and the constants of the arms. A seated body that also stands gets its standing body
 * ({@link standingBody}) for a player that stands. Each other body keeps the stance of its role.
 *
 * @param bound The body, as the export wrote it.
 * @param stands True for a player that stands.
 * @returns The rig.
 */
export function bodyRig(bound: Body, stands = false): BodyRig {
  const unpacked = unpackBodyMesh(bound.mesh);
  const { body, mesh }: Pick<PosedBody, 'body' | 'mesh'> =
    stands && bound.standing
      ? standingBody(bound, unpacked)
      : {
          body: bound,
          mesh: {
            ...unpacked,
            correctives: unpacked.correctives.slice(0, armCorrectives(bound)),
          },
        };
  const h = body.heads;
  const unit = (from: Vec3, to: Vec3): Vector3 =>
    new Vector3(...to).sub(new Vector3(...from)).normalize();
  const arm = (side: Side): BodyArm => {
    const upper = unit(h[`upper_arm_${side}`], h[`forearm_${side}`]);
    const fore = unit(h[`forearm_${side}`], h[`hand_${side}`]);
    const twistAt =
      new Vector3(...h[`forearm_twist_${side}`]).distanceTo(new Vector3(...h[`forearm_${side}`])) /
      new Vector3(...h[`hand_${side}`]).distanceTo(new Vector3(...h[`forearm_${side}`]));
    const paw = alignFrames(
      unit(h[`hand_${side}`], h[`fingers_${side}`]),
      new Vector3(...body.palms[side]),
      new Vector3(...DOWN),
      new Vector3(...PALMS[side]),
      new Quaternion(),
    );
    return {
      side,
      bones: {
        clavicle: BODY_BONES.indexOf(`clavicle_${side}`),
        upper: BODY_BONES.indexOf(`upper_arm_${side}`),
        fore: BODY_BONES.indexOf(`forearm_${side}`),
        twist: BODY_BONES.indexOf(`forearm_twist_${side}`),
        hand: BODY_BONES.indexOf(`hand_${side}`),
        fingers: BODY_BONES.indexOf(`fingers_${side}`),
      },
      drivers: {
        upper: boneIndex(`upperArm${side}`),
        fore: boneIndex(`forearm${side}`),
        hand: boneIndex(`hand${side}`),
        fingers: boneIndex(`fingers${side}`),
      },
      upper: toVec3(upper),
      fore: toVec3(fore),
      hinge: body.hinges?.[side] ?? toVec3(new Vector3().crossVectors(upper, fore).normalize()),
      twistAt,
      paw: [paw.x, paw.y, paw.z, paw.w],
      curl: toVec3(
        new Vector3()
          .crossVectors(
            unit(h[`hand_${side}`], h[`fingers_${side}`]),
            new Vector3(...body.palms[side]),
          )
          .normalize(),
      ),
      sheet: body.sheetArms[side],
      segments: h[`elbow_${side}`]
        ? {
            upper: segmentIndices('upper_arm', side),
            fore: segmentIndices('forearm', side),
            elbow: BODY_BONES.indexOf(`elbow_${side}`),
            wrist: BODY_BONES.indexOf(`wrist_${side}`),
          }
        : null,
      digits: body.digits ? armDigits(body, side, body.digits[side]) : null,
    };
  };
  return {
    body,
    mesh,
    positions: playerPositions(body),
    follows: skinFollows(),
    arms: { L: arm('L'), R: arm('R') },
  };
}

/**
 * Gives the indices of the segments of one arm part in `BODY_BONES`, from the joint at its start
 * out.
 *
 * @param part The arm part.
 * @param side The side of the arm.
 * @returns The indices.
 */
function segmentIndices(part: 'upper_arm' | 'forearm', side: Side): number[] {
  return Array.from({ length: ARM_SEGMENTS }, (_, k) => {
    const name = `${part}_seg${String(k)}_${side}`;
    return BODY_BONES.findIndex((bone) => bone === name);
  });
}

/**
 * Gives the share of the twist that the segment k of an arm part takes: the middle of the segment,
 * from 0 at the joint at the start of the part to 1 at the joint at its end (`segment_share()` of
 * `tools/blender/rig_mesh.py`).
 *
 * @param k The index of the segment from the start of the part.
 * @returns The share, from 0 to 1.
 */
function segmentShare(k: number): number {
  return (k + 0.5) / ARM_SEGMENTS;
}

/**
 * Gives the bone of the player that each skin joint of a body follows
 * ({@link BodyRig.follows}): the bone of {@link BODY_FOLLOWS} for each body bone. Thus a vertex
 * of the upper arm stays on the upper arm for the readers of the bind mesh, such as the parts of the clearance sweep.
 *
 * @returns The bone of the player for each index of a skin joint, up to {@link BODY_POSE_BONES}.
 */
function skinFollows(): Uint8Array {
  const follows = new Uint8Array(BODY_POSE_BONES);
  for (const [k, bone] of BODY_BONES.entries()) {
    follows[k] = boneIndex(BODY_FOLLOWS[bone]);
  }
  return follows;
}

/** The world rotation of each bone of the player. Each call writes them before it reads them. */
const rotations = BONE_NAMES.map(() => new Quaternion());

/** The posed position of each bone of the player. Each call writes them before it reads them. */
const places = BONE_NAMES.map(() => new Vector3());

const local = new Quaternion();
const offset = new Vector3();
const bind = new Vector3();
const shoulder = new Vector3();
const elbow = new Vector3();
const wrist = new Vector3();
const upper = new Vector3();
const fore = new Vector3();
const hinge = new Vector3();
const upperBind = new Vector3();
const foreBind = new Vector3();
const hingeBind = new Vector3();
const upperTurn = new Quaternion();
const foreTurn = new Quaternion();
const handTurn = new Quaternion();
const fingersTurn = new Quaternion();
const palmTurn = new Quaternion();
const curlTurn = new Quaternion();
const spreadTurn = new Quaternion();
const curlAxis = new Vector3();
const digitAt = new Vector3();
const X_AXIS = new Vector3(1, 0, 0);
const twistTurn = new Quaternion();
const segmentTurn = new Quaternion();
const rollFrame = new Quaternion();
const rollAxis = new Vector3();
const rollEnd = new Vector3();
const relative = new Quaternion();
const paw = new Quaternion();
const chestInverse = new Quaternion();
const head = new Vector3();
const matrix = new Matrix4();
const scaleY = new Matrix4();
const lidTurn = new Matrix4();
const lidAxis = new Vector3();
const span = new Vector3();
const current = new Vector3();

/** The turn of an arm bone for {@link raiseWeight}. Each call writes it before it reads it. */
const raiseTurn: [number, number, number, number] = [0, 0, 0, 0];

/** The index of the `chest` bone of the player. */
const CHEST = boneIndex('chest');

/**
 * The smallest y scale of a closed eye. A scale of 0 makes the bone matrix singular, so a closed
 * eye keeps a thin line. A lid is closed at this scale (`Body.lids`).
 */
export const CLOSED_EYE_SCALE = 0.05;

/** The indices of the eye bones of the body, and of the bones of the player that they follow. */
const EYE_BONES = [BODY_BONES.indexOf('eye_L'), BODY_BONES.indexOf('eye_R')] as const;

/** The names of the heads of the arm bones of each side in {@link BodyHeads}. */
const ARM_HEADS = {
  L: {
    upper: 'upper_arm_L',
    fore: 'forearm_L',
    twist: 'forearm_twist_L',
    hand: 'hand_L',
    fingers: 'fingers_L',
  },
  R: {
    upper: 'upper_arm_R',
    fore: 'forearm_R',
    twist: 'forearm_twist_R',
    hand: 'hand_R',
    fingers: 'fingers_R',
  },
} as const satisfies Record<Side, Record<string, keyof BodyHeads>>;

/**
 * Writes the matrix that moves a point from the bind pose to the pose: `T(head) R T(-bind)`.
 *
 * @param out The matrices.
 * @param index The bone index in the matrices.
 * @param turn The world rotation from the bind pose.
 * @param from The bind position of the bone.
 * @param to The posed position of the bone.
 */
function writeMatrix(
  out: Float32Array,
  index: number,
  turn: Quaternion,
  from: Vector3,
  to: Vector3,
): void {
  matrix.makeRotationFromQuaternion(turn);
  offset.copy(from).applyQuaternion(turn);
  matrix.setPosition(to.x - offset.x, to.y - offset.y, to.z - offset.z);
  matrix.toArray(out, index * 16);
}

/**
 * Gives the roll of an upper arm from the chest: the twist of the turn of the upper arm around its
 * bind axis, from the frame with no roll, which is the chest swung onto the upper arm.
 *
 * @param armTurn The world turn of the upper arm from the bind pose.
 * @param chestTurn The world turn of the chest from the bind pose.
 * @param armBind The unit direction of the upper arm in the bind pose.
 * @returns The roll, in radians, from -π to π.
 */
function upperRoll(armTurn: Quaternion, chestTurn: Quaternion, armBind: Vector3): number {
  rollAxis.copy(armBind).applyQuaternion(chestTurn);
  rollFrame.setFromUnitVectors(rollAxis, rollEnd.copy(armBind).applyQuaternion(armTurn));
  rollFrame.multiply(chestTurn).invert().multiply(armTurn);
  return twistAngle(rollFrame, armBind);
}

/**
 * Calculates the bones of a body from a pose of the player (design 4.4, 5.1): the
 * retarget. Each bone of the trunk, the head, the legs, and the tail moves as its bone of the
 * player. Each arm of the body takes the posed shoulder, elbow, and wrist of the player: the
 * upper arm and the forearm turn with the elbow axis of the body onto the plane of the arm, so
 * that the elbow bends as the body built it. The paw takes the rotation of the hand of the
 * player, turned in the plane of its palm toward the forearm by up to {@link PAW_TURN} (the right
 * paw only toward the baton), or by the turn of the pose (`pawTurnL`, `pawTurnR`). The right
 * paw then bends past it by the bend of the pose (`pawBendR`), and the
 * forearm twist bone takes {@link TWIST_SHARE} of the twist
 * from the forearm to the paw. The fingers of the body curl around their own axis by the curl
 * of the fingers of the player. The arm-down shape of each arm takes its weight from the
 * direction of the upper arm between the bind pose of the body and the pose of the sheet, as in
 * the body. Each shape of a raised arm takes its weight from the turn of its upper arm, each
 * shape of a bent elbow from the turn of its forearm from the upper arm, and each shape of a bent
 * wrist from the turn of its paw from the forearm ({@link raiseWeight}). The eyes
 * scale on y for a blink, or the lids of a body with lids turn down over the eyes. The bones of the player follow, for the instrument, with the offsets of
 * the instrument and of the slide, as the scene moves them (design 5.1).
 *
 * @param rig The body rig.
 * @param skeleton The skeleton of the player, with the positions of {@link BodyRig.positions}.
 * @param pose The local rotations of the bones of the player, four numbers for each bone.
 * @param offsets The offsets of the root, the instrument, and the slide.
 * @param eyeScale The scale of the eyes on y: 1 is open. A lid turns by the share of the way from
 *   1 to {@link CLOSED_EYE_SCALE}, so that it closes when a bead eye closes.
 * @param out The pose to write.
 * @returns `out`.
 */
export function poseBodyBones(
  rig: BodyRig,
  skeleton: Skeleton,
  pose: Float32Array,
  offsets: BoneOffsets,
  eyeScale: number,
  out: BodyPose,
): BodyPose {
  const bodyCount = BODY_BONES.length;
  for (let i = 0; i < places.length; i++) {
    const place = places[i] ?? offset;
    const rotation = rotations[i] ?? local;
    local.fromArray(pose, i * 4);
    place.fromArray(skeleton.positions[i] ?? [0, 0, 0]);
    const parentIndex = skeleton.parents[i] ?? -1;
    const parent = rotations[parentIndex];
    const parentPlace = places[parentIndex];
    if (!parent || !parentPlace || parentIndex >= i) {
      rotation.copy(local);
      place.add(offset.fromArray(offsets.root));
    } else {
      place.sub(offset.fromArray(skeleton.positions[parentIndex] ?? [0, 0, 0]));
      if (i === INSTRUMENT || i === SLIDE) {
        place.add(offset.fromArray(i === INSTRUMENT ? offsets.instrument : offsets.slide));
      }
      place.applyQuaternion(parent).add(parentPlace);
      rotation.multiplyQuaternions(parent, local);
    }
    writeMatrix(
      out.matrices,
      bodyCount + i,
      rotation,
      bind.fromArray(skeleton.positions[i] ?? [0, 0, 0]),
      place,
    );
  }

  // The rigid bones of the body move as their bones of the player.
  for (let s = 0; s < bodyCount; s++) {
    out.matrices.copyWithin(
      s * 16,
      (bodyCount + (rig.follows[s] ?? 0)) * 16,
      (bodyCount + (rig.follows[s] ?? 0) + 1) * 16,
    );
  }
  const lids = rig.body.lids;
  for (const s of EYE_BONES) {
    const a = rig.follows[s] ?? 0;
    matrix.makeRotationFromQuaternion(rotations[a] ?? new Quaternion());
    if (lids) {
      // T(place) R L T(-bind): the lid turns about its hinge axis through the middle of the eye.
      const shut = Math.min(1, (1 - eyeScale) / (1 - CLOSED_EYE_SCALE));
      lidAxis.fromArray(s === EYE_BONES[0] ? lids.axes.L : lids.axes.R);
      matrix.multiply(lidTurn.makeRotationAxis(lidAxis, shut * lids.angle));
    } else {
      // T(place) R S T(-bind): the eye scales on y around its bone.
      matrix.multiply(scaleY.makeScale(1, eyeScale, 1));
    }
    bind.fromArray(skeleton.positions[a] ?? [0, 0, 0]).applyMatrix4(matrix);
    const p = places[a] ?? new Vector3();
    matrix.setPosition(p.x - bind.x, p.y - bind.y, p.z - bind.z);
    matrix.toArray(out.matrices, s * 16);
  }

  chestInverse.copy(rotations[CHEST] ?? local).invert();
  const raises = rig.body.raises ?? [];
  out.correctives.fill(0, RAISED);
  for (let side = 0; side < 2; side++) {
    const arm = side === 0 ? rig.arms.L : rig.arms.R;
    poseArm(rig, arm, pose, offsets, out);
    // The corrective weight: the place of the upper arm on the way from the bind pose of the
    // body to the pose of the sheet, in the axes of the chest.
    current.copy(upper).applyQuaternion(chestInverse);
    span.fromArray(arm.sheet).sub(upperBind.fromArray(arm.upper));
    const weight = current.sub(upperBind).dot(span) / span.lengthSq();
    out.correctives[arm.side === 'L' ? 0 : 1] = clamp01(weight);
    for (let k = 0; k < raises.length; k++) {
      const raise = raises[k];
      if (!raise || raise.side !== arm.side) {
        continue;
      }
      // The shape of a bent wrist reads the turn of the paw from the forearm, the shape of a bent
      // elbow the turn of the forearm from the upper arm, and the shape of a raised arm the turn
      // of the upper arm in the axes of the chest.
      if (raise.bone === 'hand') {
        relative.copy(foreTurn).invert().multiply(handTurn);
      } else if (raise.bone === 'forearm') {
        relative.copy(upperTurn).invert().multiply(foreTurn);
      } else {
        relative.copy(chestInverse).multiply(upperTurn);
      }
      raiseTurn[0] = relative.x;
      raiseTurn[1] = relative.y;
      raiseTurn[2] = relative.z;
      raiseTurn[3] = relative.w;
      out.correctives[RAISED + k] = raiseWeight(raise, raiseTurn);
    }
  }
  return out;
}

/**
 * Gives the weight of the corrective shape of a raised arm from the turn of its upper arm (design
 * 4.4): 1 while the turn is at most the first angle of the fade from the turn of the shape, 0
 * from the second angle, and a smooth step between them. The angle of a turn is the angle of the
 * rotation from one turn to the other, so a quaternion and its negative give one weight.
 *
 * @param raise The pose of the shape.
 * @param turn The world turn of the upper arm from the bind pose, in the axes of the chest.
 * @returns The weight, from 0 to 1.
 */
export function raiseWeight(raise: BodyRaise, turn: Quat): number {
  const [x, y, z, w] = raise.turn;
  const dot = Math.abs(x * turn[0] + y * turn[1] + z * turn[2] + w * turn[3]);
  const angle = 2 * Math.acos(Math.min(1, dot));
  const [full, none] = raise.fade;
  const t = clamp01((none - angle) / (none - full));
  return t * t * (3 - 2 * t);
}

const palmFore = new Vector3();
const palmHand = new Quaternion();

/**
 * Gives the turn of a paw in the plane of its palm toward the forearm ({@link PAW_TURN}, design
 * 4.4): the angle of the forearm in the plane of the palm, faded where the forearm comes near the
 * palm normal and near the back of the palm, and limited to `PAW_TURN.max`. The right paw turns
 * only toward the baton. The pose of a carried violin uses it too, so that the instrument hangs
 * from the paw that the viewer sees (`carryLift()` of `pose/bowed.ts`).
 *
 * @param side The side of the arm.
 * @param hand The world rotation of the hand of the player. Its x axis is the normal of its palm.
 * @param forearm The unit direction of the forearm, from the elbow to the wrist.
 * @returns The angle of the turn around the x axis of the hand, in radians.
 */
export function palmTurnAngle(side: Side, hand: Quaternion, forearm: Vector3): number {
  palmFore.copy(forearm).applyQuaternion(palmHand.copy(hand).invert());
  const inPlane = Math.hypot(palmFore.y, palmFore.z);
  const [low, high] = PAW_TURN.fade;
  const fade = clamp01((inPlane - low) / (high - low));
  const planeAngle = Math.atan2(-palmFore.z, -palmFore.y);
  // Near π, the angle jumps to the other side, so the turn fades out there.
  const back = clamp01((Math.PI - Math.abs(planeAngle)) / (Math.PI - PAW_TURN.back));
  const angle = planeAngle * fade * fade * (3 - 2 * fade);
  const limited =
    Math.min(PAW_TURN.max, Math.max(-PAW_TURN.max, angle)) * back * back * (3 - 2 * back);
  return side === 'R' ? Math.max(0, limited) : limited;
}

/** The bind of the paw of one body arm that the twist of the paw counts from. */
export type PawBind = Pick<BodyArm, 'fore' | 'hinge' | 'paw'>;

/**
 * Copies the bind of a paw of a body arm, so that a pose rig holds plain values only.
 *
 * @param arm The body arm.
 * @returns The bind of its paw.
 */
export function pawBindOf(arm: PawBind): PawBind {
  return { fore: arm.fore, hinge: arm.hinge, paw: arm.paw };
}

const twistUpper = new Vector3();
const twistFore = new Vector3();
const twistHinge = new Vector3();
const twistForeBind = new Vector3();
const twistHingeBind = new Vector3();
const twistFrame = new Quaternion();
const twistHand = new Quaternion();
const twistPaw = new Quaternion();

/**
 * Gives the turn of the forearm bone of a body arm from its bind, as {@link poseBodyBones}
 * gives it: the bind forearm goes to the posed forearm, and the bind elbow hinge to the posed
 * hinge. The turn of a paw on its forearm counts in this frame.
 *
 * @param pawBind The bind of the paw of the arm ({@link BodyRig.arms}).
 * @param shoulderAt The posed shoulder joint.
 * @param elbowAt The posed elbow joint.
 * @param wristAt The posed wrist joint.
 * @param out The quaternion to write.
 * @returns `out`.
 */
export function bodyForearmTurn(
  pawBind: PawBind,
  shoulderAt: Vector3,
  elbowAt: Vector3,
  wristAt: Vector3,
  out: Quaternion,
): Quaternion {
  twistUpper.subVectors(elbowAt, shoulderAt).normalize();
  twistFore.subVectors(wristAt, elbowAt).normalize();
  twistHinge.crossVectors(twistUpper, twistFore);
  if (twistHinge.lengthSq() < 1e-8) {
    twistHinge.set(1, 0, 0);
  }
  return alignFrames(
    twistForeBind.fromArray(pawBind.fore),
    twistHingeBind.fromArray(pawBind.hinge),
    twistFore,
    twistHinge,
    out,
  );
}

/**
 * Gives the twist of a paw of a body arm on its forearm from the bind of the body, as the
 * twist bone of the arm takes it (design 4.4, 5.2). A pose that moves a paw through a large turn
 * reads it, so that the twist stays between -π and π on the way and the twist bone does not turn
 * over.
 *
 * @param pawBind The bind of the paw of the arm ({@link BodyRig.arms}).
 * @param shoulderAt The posed shoulder joint.
 * @param elbowAt The posed elbow joint.
 * @param wristAt The posed wrist joint.
 * @param hand The world rotation of the hand of the player.
 * @param turn The turn of the paw in the plane of its palm, in radians ({@link palmTurnAngle}).
 * @returns The twist, from -π to π.
 */
export function bodyPawTwist(
  pawBind: PawBind,
  shoulderAt: Vector3,
  elbowAt: Vector3,
  wristAt: Vector3,
  hand: Quaternion,
  turn: number,
): number {
  bodyForearmTurn(pawBind, shoulderAt, elbowAt, wristAt, twistFrame);
  twistForeBind.fromArray(pawBind.fore);
  twistHand
    .copy(hand)
    .multiply(twistPaw.setFromAxisAngle(X_AXIS, turn))
    .multiply(twistPaw.fromArray(pawBind.paw));
  return twistAngle(twistFrame.invert().multiply(twistHand), twistForeBind);
}

/**
 * Writes the bones of one arm of a body: the upper arm, the forearm, the twist bone, the
 * paw, and the fingers. It leaves the module vector `upper` at the posed direction of the upper
 * arm.
 *
 * @param rig The body rig.
 * @param arm The arm.
 * @param pose The local rotations of the bones of the player.
 * @param offsets The offsets of the pose: the turn of each paw in the plane of its palm, and the
 *   bend of the right paw off its forearm.
 * @param out The pose to write.
 */
function poseArm(
  rig: BodyRig,
  arm: BodyArm,
  pose: Float32Array,
  offsets: BoneOffsets,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  shoulder.copy(places[arm.drivers.upper] ?? shoulder);
  elbow.copy(places[arm.drivers.fore] ?? elbow);
  wrist.copy(places[arm.drivers.hand] ?? wrist);
  upper.subVectors(elbow, shoulder).normalize();
  fore.subVectors(wrist, elbow).normalize();
  hinge.crossVectors(upper, fore);
  if (hinge.lengthSq() < 1e-8) {
    // A straight arm has no plane: the elbow axis of the player, +x in its bind pose, turns
    // with the upper arm of the player.
    hinge.set(1, 0, 0).applyQuaternion(rotations[arm.drivers.upper] ?? local);
  }
  upperBind.fromArray(arm.upper);
  foreBind.fromArray(arm.fore);
  hingeBind.fromArray(arm.hinge);
  alignFrames(upperBind, hingeBind, upper, hinge, upperTurn);
  alignFrames(foreBind, hingeBind, fore, hinge, foreTurn);

  // The paw turns in the plane of its palm toward the forearm, or by the turn of the pose. The
  // right paw then bends off the forearm by the bend of the pose.
  const hand = rotations[arm.drivers.hand] ?? local;
  const ownTurn = arm.side === 'L' ? offsets.pawTurnL : offsets.pawTurnR;
  const bend = arm.side === 'R' ? offsets.pawBendR : 0;
  palmTurn.setFromAxisAngle(
    X_AXIS,
    (ownTurn ?? (1 - offsets.pawKeep) * palmTurnAngle(arm.side, hand, fore)) + bend,
  );
  paw.fromArray(arm.paw);
  handTurn.copy(hand).multiply(palmTurn).multiply(paw);

  // The fingers of the player curl around the z axis of the hand. The fingers of the body take
  // the same angle around their own axis.
  const curlLocal = relative.fromArray(pose, arm.drivers.fingers * 4);
  const curl = 2 * Math.atan2(curlLocal.z, curlLocal.w) * (arm.side === 'L' ? 1 : -1);
  curlTurn.setFromAxisAngle(curlAxis.fromArray(arm.curl), curl);
  fingersTurn.copy(handTurn).multiply(curlTurn);
  relative.copy(foreTurn).invert().multiply(handTurn);
  const twist = twistAngle(relative, foreBind);
  twistTurn.setFromAxisAngle(foreBind, TWIST_SHARE * twist).premultiply(foreTurn);

  const side = arm.side;
  const keys = ARM_HEADS[side];
  writeMatrix(out.matrices, arm.bones.upper, upperTurn, bind.fromArray(h[keys.upper]), shoulder);
  writeMatrix(out.matrices, arm.bones.fore, foreTurn, bind.fromArray(h[keys.fore]), elbow);
  head.copy(elbow).lerp(wrist, arm.twistAt);
  writeMatrix(out.matrices, arm.bones.twist, twistTurn, bind.fromArray(h[keys.twist]), head);
  writeMatrix(out.matrices, arm.bones.hand, handTurn, bind.fromArray(h[keys.hand]), wrist);
  // The fingers start at the knuckle of the turned paw.
  head
    .fromArray(h[keys.fingers])
    .sub(bind.fromArray(h[keys.hand]))
    .applyQuaternion(handTurn)
    .add(wrist);
  writeMatrix(out.matrices, arm.bones.fingers, fingersTurn, bind.fromArray(h[keys.fingers]), head);
  if (arm.digits) {
    poseDigits(rig, arm, offsets.digits, offsets.digitSpreads, wrist, head, out);
  }
  if (arm.segments) {
    poseSegments(rig, arm.segments, side, twist, out);
  }
}

/**
 * Writes the digit bones of one paw of a hand rig (design 4.4, 5.3) from the turns of the paw and
 * of the fingers that {@link poseArm} leaves in the module values. A digit on the fingers takes
 * the turn of the fingers, then its own bend around its axis, and it turns around its head on the
 * posed fingers. A thumb on the palm takes the turn of the paw and its own bend, so the curl of
 * the fingers does not move it. A positive bend turns the tip of the digit toward the palm.
 *
 * @param rig The body rig.
 * @param arm The arm, with its digits.
 * @param bends The bend of each digit, the left paw first, or `null` for no bend.
 * @param spreads The spread of each digit to the side of the thumb, or `null` for no spread. A
 *   digit bends first, and then spreads around its knuckle.
 * @param wristAt The posed head of the paw.
 * @param fingersAt The posed head of the fingers.
 * @param out The pose to write.
 */
function poseDigits(
  rig: BodyRig,
  arm: BodyArm,
  bends: Float32Array | null,
  spreads: Float32Array | null,
  wristAt: Vector3,
  fingersAt: Vector3,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  const keys = ARM_HEADS[arm.side];
  const first = arm.side === 'L' ? 0 : DIGITS;
  for (const [k, digit] of (arm.digits ?? []).entries()) {
    curlTurn.setFromAxisAngle(curlAxis.fromArray(digit.axis), bends?.[first + k] ?? 0);
    const parentTurn = digit.onPalm ? handTurn : fingersTurn;
    segmentTurn.copy(parentTurn);
    const spread = spreads?.[first + k] ?? 0;
    if (spread !== 0) {
      segmentTurn.multiply(spreadTurn.setFromAxisAngle(curlAxis.fromArray(digit.spread), spread));
    }
    segmentTurn.multiply(curlTurn);
    digitAt
      .fromArray(digit.head)
      .sub(bind.fromArray(h[digit.onPalm ? keys.hand : keys.fingers]))
      .applyQuaternion(parentTurn)
      .add(digit.onPalm ? wristAt : fingersAt);
    writeMatrix(out.matrices, digit.index, segmentTurn, bind.fromArray(digit.head), digitAt);
  }
}

/**
 * Writes the arm segments and the helpers of one arm (design 4.4, 4.7) from the turns of the arm
 * that {@link poseArm} leaves in the module values. Each segment of the upper arm takes its share
 * ({@link segmentShare}) of the roll of the upper arm from the chest, and each segment of the
 * forearm its share of the twist from the forearm to the paw. The elbow helper turns halfway from
 * the upper arm to the forearm, and the wrist helper halfway from the forearm with all of the
 * twist to the paw, as the helpers of the Rigify rabbit (`driven_turns()` of
 * `tools/blender/rig_mesh.py`). Each bone turns around the joint at its start.
 *
 * @param rig The body rig.
 * @param segments The bones of the arm.
 * @param side The side of the arm.
 * @param twist The twist from the forearm to the paw around the bind axis of the forearm.
 * @param out The pose to write.
 */
function poseSegments(
  rig: BodyRig,
  segments: BodyArmSegments,
  side: Side,
  twist: number,
  out: BodyPose,
): void {
  const h = rig.body.heads;
  const keys = ARM_HEADS[side];
  const roll = upperRoll(upperTurn, rotations[CHEST] ?? local, upperBind);
  for (let k = 0; k < ARM_SEGMENTS; k++) {
    const share = segmentShare(k);
    segmentTurn.setFromAxisAngle(upperBind, (share - 1) * roll).premultiply(upperTurn);
    writeMatrix(
      out.matrices,
      segments.upper[k] ?? 0,
      segmentTurn,
      bind.fromArray(h[keys.upper]),
      shoulder,
    );
    segmentTurn.setFromAxisAngle(foreBind, share * twist).premultiply(foreTurn);
    writeMatrix(
      out.matrices,
      segments.fore[k] ?? 0,
      segmentTurn,
      bind.fromArray(h[keys.fore]),
      elbow,
    );
  }
  segmentTurn.copy(upperTurn).slerp(foreTurn, 0.5);
  writeMatrix(out.matrices, segments.elbow, segmentTurn, bind.fromArray(h[keys.fore]), elbow);
  segmentTurn.setFromAxisAngle(foreBind, twist).premultiply(foreTurn).slerp(handTurn, 0.5);
  writeMatrix(out.matrices, segments.wrist, segmentTurn, bind.fromArray(h[keys.hand]), wrist);
}

/**
 * Moves the vertices of a body mesh to a pose, as the GPU does (design 4.4): the corrective
 * shapes by their weights in the bind pose, then the blend of up to four bones.
 *
 * @param mesh The body mesh.
 * @param pose The pose of the bones.
 * @returns The posed places, three numbers for each vertex.
 */
export function skinBodyMesh(mesh: BodyMesh, pose: BodyPose): Float32Array {
  const out = new Float32Array(mesh.positions.length);
  const m = pose.matrices;
  const count = mesh.positions.length / 3;
  for (let v = 0; v < count; v++) {
    let x = mesh.positions[v * 3] ?? 0;
    let y = mesh.positions[v * 3 + 1] ?? 0;
    let z = mesh.positions[v * 3 + 2] ?? 0;
    for (const [c, corrective] of mesh.correctives.entries()) {
      const w = pose.correctives[c] ?? 0;
      x += w * (corrective[v * 3] ?? 0);
      y += w * (corrective[v * 3 + 1] ?? 0);
      z += w * (corrective[v * 3 + 2] ?? 0);
    }
    let px = 0;
    let py = 0;
    let pz = 0;
    for (let k = 0; k < 4; k++) {
      const w = mesh.weights[v * 4 + k] ?? 0;
      if (w === 0) {
        continue;
      }
      const b = (mesh.joints[v * 4 + k] ?? 0) * 16;
      px += w * ((m[b] ?? 0) * x + (m[b + 4] ?? 0) * y + (m[b + 8] ?? 0) * z + (m[b + 12] ?? 0));
      py +=
        w * ((m[b + 1] ?? 0) * x + (m[b + 5] ?? 0) * y + (m[b + 9] ?? 0) * z + (m[b + 13] ?? 0));
      pz +=
        w * ((m[b + 2] ?? 0) * x + (m[b + 6] ?? 0) * y + (m[b + 10] ?? 0) * z + (m[b + 14] ?? 0));
    }
    out[v * 3] = px;
    out[v * 3 + 1] = py;
    out[v * 3 + 2] = pz;
  }
  return out;
}
