import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import { toVec3 } from '../models/tuples.ts';
import type { Vec3 } from '../models/tuples.ts';
import { Z_AXIS } from './axes.ts';
import { createFrame, posePoint, setBoneRotation } from './frames.ts';
import type { Frame } from './frames.ts';

/** The share of the arm length that a hand may reach, so that the elbow keeps a bend. */
export const ARM_REACH = 0.97;

interface ArmJoints {
  readonly elbow: Vector3;
  readonly wrist: Vector3;
}

function createJoints(): ArmJoints {
  return { elbow: new Vector3(), wrist: new Vector3() };
}

/**
 * Gives a distance with a soft limit, in meters (design 4.7), so an arm near its full reach
 * straightens slowly and its elbow does not stop in one frame. `softness` is the length of the
 * curve below the limit, 0 or more.
 */
function softLimit(distance: number, limit: number, softness: number): number {
  if (softness <= 0) {
    return Math.min(distance, limit);
  }
  const start = limit - softness;
  if (distance <= start) {
    return distance;
  }
  return start + softness * (1 - Math.exp(-(distance - start) / softness));
}

const direction = new Vector3();
const bend = new Vector3();

/**
 * Solves the analytic two-bone IK of design 4.7. `pole` must not be parallel to the direction from
 * `shoulder` to `target`. `out` must not hold `shoulder`, `target`, or `pole`. `softness` is the
 * length below the full reach, in meters ({@link softLimit}).
 */
export function solveTwoBone(
  shoulder: Vector3,
  target: Vector3,
  upperLength: number,
  lowerLength: number,
  pole: Vector3,
  out: ArmJoints = createJoints(),
  softness = 0,
): ArmJoints {
  direction.subVectors(target, shoulder);
  const reach = Math.max(
    softLimit(direction.length(), upperLength + lowerLength - 1e-6, softness),
    Math.abs(upperLength - lowerLength) + 1e-6,
  );
  direction.normalize();
  const along = (upperLength ** 2 - lowerLength ** 2 + reach ** 2) / (2 * reach);
  const side = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  bend.copy(pole).addScaledVector(direction, -pole.dot(direction)).normalize();
  out.elbow.copy(shoulder).addScaledVector(direction, along).addScaledVector(bend, side);
  out.wrist.copy(shoulder).addScaledVector(direction, reach);
  return out;
}

/** The bind positions of the three joints of an arm, in the model axes. */
export interface ArmBind {
  /** The `upperArm` bone. */
  readonly shoulder: Vec3;
  /** The `forearm` bone. */
  readonly elbow: Vec3;
  /** The `hand` bone. */
  readonly wrist: Vec3;
  readonly upperLength: number;
  readonly lowerLength: number;
}

const lengthBind = new Vector3();
const lengthFrom = new Vector3();

/**
 * Makes the bind of an arm or a leg from its three joints, with the bind lengths of its two bones,
 * so that a frame does not calculate them again.
 */
export function armBindOf(shoulder: Vec3, elbow: Vec3, wrist: Vec3): ArmBind {
  return {
    shoulder,
    elbow,
    wrist,
    upperLength: lengthBind.fromArray(elbow).sub(lengthFrom.fromArray(shoulder)).length(),
    lowerLength: lengthBind.fromArray(wrist).sub(lengthFrom.fromArray(elbow)).length(),
  };
}

/**
 * The world rotations of the two bones of an arm from their bind direction, and the joints that
 * they reach.
 */
interface ArmPose extends ArmJoints {
  readonly upper: Quaternion;
  readonly lower: Quaternion;
}

export function createArmPose(): ArmPose {
  return { ...createJoints(), upper: new Quaternion(), lower: new Quaternion() };
}

const upperBind = new Vector3();
const lowerBind = new Vector3();
const from = new Vector3();
const to = new Vector3();

/**
 * Solves an arm with {@link solveTwoBone} and gives the world rotations of its two bones. Each
 * bone turns by the smallest rotation from its direction under `parent` (the world rotation of the
 * `shoulder` bone), so the twist of the arm follows the chest. `pole` is in the model axes, and
 * `out` must not hold an input.
 */
export function solveArm(
  bind: ArmBind,
  shoulder: Vector3,
  parent: Quaternion,
  target: Vector3,
  pole: Vector3,
  out: ArmPose = createArmPose(),
): ArmPose {
  upperBind.fromArray(bind.elbow).sub(from.fromArray(bind.shoulder));
  lowerBind.fromArray(bind.wrist).sub(from.fromArray(bind.elbow));
  solveTwoBone(shoulder, target, bind.upperLength, bind.lowerLength, pole, out);
  from.copy(upperBind).applyQuaternion(parent).normalize();
  to.subVectors(out.elbow, shoulder).normalize();
  out.upper.setFromUnitVectors(from, to).multiply(parent);
  from.copy(lowerBind).applyQuaternion(out.upper).normalize();
  to.subVectors(out.wrist, out.elbow).normalize();
  out.lower.setFromUnitVectors(from, to).multiply(out.upper);
  return out;
}

interface ArmBones {
  readonly shoulder: number;
  readonly upperArm: number;
  readonly forearm: number;
  readonly hand: number;
  readonly fingers: number;
}

/** One side of the body in the bind pose, in the model axes. */
export interface ArmRig {
  readonly side: 'L' | 'R';
  /** The bind position of the `shoulder` bone. */
  readonly clavicle: Vec3;
  readonly bind: ArmBind;
  /** The palm, from its hand bone. */
  readonly palm: Vec3;
  /** The longest distance from the shoulder joint to the wrist: {@link ARM_REACH} of the arm. */
  readonly reach: number;
  readonly bones: ArmBones;
}

export function armRig(model: PlayerModel, side: 'L' | 'R'): ArmRig {
  const bones: ArmBones = {
    shoulder: boneIndex(`shoulder${side}`),
    upperArm: boneIndex(`upperArm${side}`),
    forearm: boneIndex(`forearm${side}`),
    hand: boneIndex(`hand${side}`),
    fingers: boneIndex(`fingers${side}`),
  };
  const at = (bone: number): Vector3 =>
    new Vector3(...(model.skeleton.positions[bone] ?? [0, 0, 0]));
  const shoulder = at(bones.upperArm);
  const elbow = at(bones.forearm);
  const wrist = at(bones.hand);
  const palm = new Vector3(...(side === 'L' ? model.body.palmL : model.body.palmR));
  return {
    side,
    clavicle: toVec3(at(bones.shoulder)),
    bind: armBindOf(toVec3(shoulder), toVec3(elbow), toVec3(wrist)),
    palm: toVec3(palm.sub(wrist)),
    reach: ARM_REACH * (elbow.distanceTo(shoulder) + wrist.distanceTo(elbow)),
    bones,
  };
}

const clavicleToShoulder = new Vector3();

/**
 * Turns the `shoulder` bone by the local rotation `turn` and gives its posed frame. The position
 * of the frame is the posed shoulder joint: the `upperArm` bone. `out` must not be `chest`.
 */
export function poseShoulder(
  arm: ArmRig,
  chest: Frame,
  chestBind: Vec3,
  turn: Quaternion,
  out: Frame = createFrame(),
): Frame {
  out.rotation.multiplyQuaternions(chest.rotation, turn);
  clavicleToShoulder
    .fromArray(arm.bind.shoulder)
    .sub(from.fromArray(arm.clavicle))
    .applyQuaternion(out.rotation);
  posePoint(chest, chestBind, arm.clavicle, out.position).add(clavicleToShoulder);
  return out;
}

/**
 * A caller in the frame path keeps one task in a module scratch ({@link createArmTask}) and writes
 * its fields before each call of {@link writeArm}, so that a frame makes no new objects.
 */
interface ArmTask {
  arm: ArmRig;
  /** The posed `shoulder` bone, from {@link poseShoulder}. */
  shoulder: Frame;
  /** In the model axes. */
  wrist: Vector3;
  /** The world rotation of the hand. */
  hand: Quaternion;
  /** In the axes of the chest. */
  pole: Vec3;
  /**
   * The largest twist of the hand on its forearm, around the bind axis of the forearm, in radians.
   */
  maxTwist?: number;
  /**
   * A twist of the hand on its forearm, around the bind axis of the forearm, in radians, with no
   * wrap at ±180°.
   */
  twist?: number;
  /** The weight of {@link ArmTask.twist}, from 0 to 1. 0 by default. */
  twistWeight?: number;
}

const NO_ARM: ArmRig = {
  side: 'L',
  clavicle: [0, 0, 0],
  bind: armBindOf([0, 0, 0], [0, 0, 0], [0, 0, 0]),
  palm: [0, 0, 0],
  reach: 0,
  bones: { shoulder: -1, upperArm: -1, forearm: -1, hand: -1, fingers: -1 },
};

/**
 * Makes an arm task for a module scratch. The caller writes each field before each call of
 * {@link writeArm}.
 */
export function createArmTask(): ArmTask {
  return {
    arm: NO_ARM,
    shoulder: createFrame(),
    wrist: new Vector3(),
    hand: new Quaternion(),
    pole: [0, 0, 0],
  };
}

const twistAxis = new Vector3();
const twistTurn = new Quaternion();

/** Gives the twist of `q` around the unit `axis`, in radians, from -π to π. */
function twistOf(q: Quaternion, axis: Vector3): number {
  const along = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const twist = 2 * Math.atan2(along, q.w);
  if (twist > Math.PI) {
    return twist - 2 * Math.PI;
  }
  return twist < -Math.PI ? twist + 2 * Math.PI : twist;
}

/**
 * Turns the twist of `q` around the unit `axis` toward `task.twist` and limits it, in place, with
 * no wrap so the swing stays. Reason: a limit on a twist near 180° turned the hand 90° in one
 * frame, from one limit to the other.
 */
function turnTwist(q: Quaternion, axis: Vector3, task: ArmTask): Quaternion {
  const now = twistOf(q, axis);
  const weight = task.twistWeight ?? 0;
  let goal = task.twist === undefined ? now : now + (task.twist - now) * weight;
  if (task.maxTwist !== undefined) {
    goal = MathUtils.clamp(goal, -task.maxTwist, task.maxTwist);
  }
  if (goal === now) {
    return q;
  }
  return q.multiply(twistTurn.setFromAxisAngle(axis, goal - now));
}

const solved = createArmPose();
const turnedPole = new Vector3();
const local = new Quaternion();

/**
 * Solves one arm and writes the local rotations of its upper arm, its forearm, and its hand.
 * `chest` is the world rotation of the chest, which turns the pole.
 */
export function writeArm(task: ArmTask, chest: Quaternion, rotations: Float32Array): void {
  const { arm, shoulder } = task;
  const parent = shoulder.rotation;
  turnedPole.fromArray(task.pole).applyQuaternion(chest);
  solveArm(arm.bind, shoulder.position, parent, task.wrist, turnedPole, solved);
  setBoneRotation(
    rotations,
    arm.bones.upperArm,
    local.copy(parent).invert().multiply(solved.upper),
  );
  setBoneRotation(
    rotations,
    arm.bones.forearm,
    local.copy(solved.upper).invert().multiply(solved.lower),
  );
  local.copy(solved.lower).invert().multiply(task.hand);
  if (task.maxTwist !== undefined || task.twist !== undefined) {
    twistAxis.fromArray(arm.bind.wrist).sub(from.fromArray(arm.bind.elbow)).normalize();
    turnTwist(local, twistAxis, task);
  }
  setBoneRotation(rotations, arm.bones.hand, local);
}

/** Writes the curl of the fingers, in radians. A positive curl closes the fingers of each side. */
export function writeCurl(arm: ArmRig, curl: number, rotations: Float32Array): void {
  local.setFromAxisAngle(Z_AXIS, arm.side === 'L' ? curl : -curl);
  setBoneRotation(rotations, arm.bones.fingers, local);
}

/**
 * Moves `wrist` in place toward `shoulder` until it lies within `arm.reach`. `softness` is the
 * length below the reach, in meters ({@link softLimit}), 0 by default.
 */
export function limitReach(arm: ArmRig, shoulder: Vector3, wrist: Vector3, softness = 0): Vector3 {
  const distance = wrist.distanceTo(shoulder);
  if (distance <= arm.reach - softness) {
    return wrist;
  }
  return wrist
    .sub(shoulder)
    .multiplyScalar(softLimit(distance, arm.reach, softness) / distance)
    .add(shoulder);
}

/**
 * Gives the world rotation of a hand that hangs along the line from `shoulder` to `grip`, so that
 * the wrist lies between them. `out` must not be the rotation of `shoulder`.
 */
export function handToward(shoulder: Frame, grip: Vector3, out: Quaternion): Quaternion {
  from.set(0, 1, 0).applyQuaternion(shoulder.rotation).normalize();
  to.subVectors(shoulder.position, grip).normalize();
  return out.setFromUnitVectors(from, to).multiply(shoulder.rotation);
}
