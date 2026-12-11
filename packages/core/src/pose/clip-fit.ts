import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import type { BoneName, Skeleton } from '../models/rig.ts';
import { bindDepth, boneCorners, sliceBody } from '../models/slice-body.ts';
import type { BodyPart } from '../models/slice-body.ts';
import { toQuat } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import { chainFrames, createFrame, posePoint } from './frames.ts';
import type { Frame } from './frames.ts';
import { hangingArm } from './hang.ts';
import { armRig, solveTwoBone } from './ik.ts';

/**
 * The angles of the line from the shoulder to the wrist of a source arm from straight down, in
 * radians, over which the hanging arm rule fades out (design 4.4). The arms of the walk of the
 * test clips swing to 23° from straight down, so a walk stays in the full rule with a margin. A
 * clap reaches forward at 79° or more, and a T-pose holds 90°, so these keep the plain retarget.
 */
const HANG_FADE = { full: 30 * MathUtils.DEG2RAD, none: 60 * MathUtils.DEG2RAD } as const;

/** The world turns of the bones of one arm from the bind pose. */
export interface RestArm {
  readonly upper: Quat;
  readonly forearm: Quat;
  readonly hand: Quat;
}

/**
 * The rule takes only the side angle of the rest arm (design 5.2), and the source gives the swing
 * and the elbow bend. The forward swing and the elbow bend of the concert rest arm, added to the
 * bend of the source, held the forearms straight forward.
 */
const SIDE_HANG = { forward: 0, bend: 0 } as const;

/**
 * Gives the side arm of a standing body, out to the side by the smallest angle at which it clears
 * the torso and the legs (design 5.2).
 */
export function restArm(model: PlayerModel, side: 'L' | 'R'): RestArm {
  const arm = armRig(model, side);
  const hang = hangingArm(model, arm, SIDE_HANG);
  const shoulder = new Vector3(...arm.bind.shoulder);
  const elbow = new Vector3(...arm.bind.elbow);
  const bindWrist = new Vector3(...arm.bind.wrist);
  const hand = new Quaternion(...hang.hand);
  const lower = new Vector3(0, -1, 0).applyQuaternion(hand);
  const upper = new Vector3(...hang.wrist)
    .addScaledVector(lower, -bindWrist.distanceTo(elbow))
    .normalize();
  const upperTurn = new Quaternion().setFromUnitVectors(
    elbow.clone().sub(shoulder).normalize(),
    upper,
  );
  const lowerTurn = new Quaternion()
    .setFromUnitVectors(bindWrist.sub(elbow).applyQuaternion(upperTurn).normalize(), lower)
    .multiply(upperTurn);
  return { upper: toQuat(upperTurn), forearm: toQuat(lowerTurn), hand: hang.hand };
}

const DOWN = new Vector3(0, -1, 0);

const reach = new Vector3();

/**
 * Gives the share of the hanging arm rule, from 0 to 1, for a source shoulder and wrist in the
 * model axes.
 */
export function hangShare(shoulder: Vector3, wrist: Vector3): number {
  const angle = reach.subVectors(wrist, shoulder).angleTo(DOWN);
  return 1 - MathUtils.smoothstep(angle, HANG_FADE.full, HANG_FADE.none);
}

/**
 * The distances of a source wrist from the middle plane of the chest, in head heights of the
 * source, over which the meeting paw rule fades out (design 4.4). The wrists of the closed clap of
 * the test clip lie 0.17 H from the middle, its open clap 1.2 H, and a hanging arm 0.9 H or more.
 */
const MEET_FADE = { full: 0.4, none: 0.8 } as const;

/** Gives the share of the meeting paw rule, from 0 to 1. `distance` is in head heights. */
export function meetShare(distance: number): number {
  return 1 - MathUtils.smoothstep(Math.abs(distance), MEET_FADE.full, MEET_FADE.none);
}

/**
 * The distances of a source wrist in front of the chest, in head heights of the source, over which
 * the clearance rule starts to lift an arm in place of a free turn (design 4.4). The wrists of the
 * clap of the test clip lie about 2 H in front of the chest, open or closed, and a hanging or
 * walking arm 0.7 H or less.
 */
const FRONT_FADE = { none: 1, full: 1.5 } as const;

/**
 * Gives the share of the lift of the clearance rule, from 0 to 1. `distance` is in head heights.
 */
export function frontShare(distance: number): number {
  return MathUtils.smoothstep(distance, FRONT_FADE.none, FRONT_FADE.full);
}

/**
 * The share of the upper arm, from the shoulder joint, whose corners the clearance rule does not
 * test. The root of the arm lies in the shoulder, inside the trunk, in each pose.
 */
const ROOT_SHARE = 0.4;

/** The largest number of test points of one arm bone. */
const ARM_POINTS = 32;

/**
 * The space that the clearance rule leaves between an arm and the body, in head heights. The body
 * parts are slices through the corners, and a face between two corners lies a little inside.
 */
const CLEAR_GAP = 0.005;

const CLEAR_STEPS = 12;

const CLEAR_TURN = 20 * MathUtils.DEG2RAD;

/**
 * The largest lift of the arms of a clap above a round belly ({@link liftArms}). A clap of the
 * test clip reaches forward at 79° from straight down, so the paws stay below the top of the head.
 * Past it, the arms turn out to the side, and the paws part.
 */
const LIFT_LIMIT = 60 * MathUtils.DEG2RAD;

/** A corner of an arm bone in the bind pose. */
interface ArmPoint {
  readonly bone: number;
  readonly point: Vec3;
}

export interface ClipBody {
  readonly parts: readonly BodyPart[];
  readonly armL: readonly ArmPoint[];
  readonly armR: readonly ArmPoint[];
  /** In meters. */
  readonly headHeight: number;
}

function armPoints(model: PlayerModel, side: 'L' | 'R'): ArmPoint[] {
  const shoulder = model.skeleton.positions[boneIndex(`upperArm${side}`)] ?? [0, 0, 0];
  const elbow = model.skeleton.positions[boneIndex(`forearm${side}`)] ?? [0, 0, 0];
  const along = new Vector3(...elbow).sub(new Vector3(...shoulder));
  const length = along.length();
  along.normalize();
  const out: ArmPoint[] = [];
  const names: readonly BoneName[] = [
    `upperArm${side}`,
    `forearm${side}`,
    `hand${side}`,
    `fingers${side}`,
  ];
  for (const name of names) {
    const bone = boneIndex(name);
    const corners = boneCorners(model.mesh, bone).filter(
      (p) =>
        bone !== boneIndex(`upperArm${side}`) ||
        new Vector3(...p).sub(new Vector3(...shoulder)).dot(along) > ROOT_SHARE * length,
    );
    const stride = Math.max(1, Math.ceil(corners.length / ARM_POINTS));
    for (let k = 0; k < corners.length; k += stride) {
      const point = corners[k];
      if (point) {
        out.push({ bone, point });
      }
    }
  }
  return out;
}

/** Makes the body of the clearance rule of a clip (design 4.4), one time for each body. */
export function clipBody(model: PlayerModel): ClipBody {
  const h = model.body.headHeight;
  return {
    parts: sliceBody(model.mesh, h).parts,
    armL: armPoints(model, 'L'),
    armR: armPoints(model, 'R'),
    headHeight: h,
  };
}

interface Contact {
  /** In meters. Negative when the arm is clear. */
  depth: number;
  readonly point: Vector3;
  /** The unit direction out of the body, in the model axes. */
  readonly normal: Vector3;
}

const local = new Vector3();
const posed = new Vector3();
const center = new Vector3();
const inverse = new Quaternion();

/**
 * Gives the depth of a posed point in one body part, in meters, or `-Infinity` when the point is
 * above or below the part. Writes `normal` with the direction out of the part, in the model axes.
 */
function partDepth(
  part: BodyPart,
  frame: Frame,
  bind: Vec3,
  point: Vector3,
  normal: Vector3,
): number {
  inverse.copy(frame.rotation).invert();
  local.subVectors(point, frame.position).applyQuaternion(inverse);
  local.x += bind[0];
  local.y += bind[1];
  local.z += bind[2];
  const depth = bindDepth(part, local, normal);
  normal.applyQuaternion(frame.rotation);
  return depth;
}

const normal = new Vector3();

function deepest(
  body: ClipBody,
  points: readonly ArmPoint[],
  skeleton: Skeleton,
  frames: readonly Frame[],
  out: Contact,
): Contact {
  out.depth = -Infinity;
  for (const { bone, point } of points) {
    const frame = frames[bone];
    if (!frame) {
      continue;
    }
    posePoint(frame, skeleton.positions[bone] ?? [0, 0, 0], point, posed);
    for (const part of body.parts) {
      const partFrame = frames[part.bone];
      const bind = skeleton.positions[part.bone] ?? [0, 0, 0];
      if (!partFrame) {
        continue;
      }
      posePoint(partFrame, bind, part.center, center);
      if (center.distanceTo(posed) > part.radius) {
        continue;
      }
      const depth = partDepth(part, partFrame, bind, posed, normal);
      if (depth > out.depth) {
        out.depth = depth;
        out.point.copy(posed);
        out.normal.copy(normal);
      }
    }
  }
  return out;
}

export interface PawMeets {
  readonly L: PawMeet;
  readonly R: PawMeet;
}

interface PawMeet {
  /** The share from {@link meetShare}. */
  share: number;
  /**
   * The wanted signed distance of the wrist from the middle plane, in meters, along +x of the
   * chest.
   */
  distance: number;
}

const lateral = new Vector3();
const wrist = new Vector3();
const elbow = new Vector3();
const swing = new Quaternion();
const upperTurn = new Quaternion();
const lowerTurn = new Quaternion();
const handTurn = new Quaternion();
const joints = { elbow: new Vector3(), wrist: new Vector3() };
const pole = new Vector3();
const from = new Vector3();
const to = new Vector3();

/**
 * Moves each wrist of a pose to its wanted distance from the middle plane of the chest by the
 * meeting paw rule (design 4.4). Each arm bone turns by the smallest swing, so the roll of the arm
 * stays, and the hand keeps its world turn. Writes the arm rotations in `rotations`, relative to
 * the parents.
 */
export function meetPaws(
  skeleton: Skeleton,
  rotations: Float32Array,
  frames: readonly Frame[],
  meet: PawMeets,
): void {
  const chest = boneIndex('chest');
  for (const side of ['L', 'R'] as const) {
    const { share, distance } = meet[side];
    if (share <= 0) {
      continue;
    }
    chainFrames(skeleton, rotations, frames);
    const ids = {
      shoulder: boneIndex(`shoulder${side}`),
      upper: boneIndex(`upperArm${side}`),
      forearm: boneIndex(`forearm${side}`),
      hand: boneIndex(`hand${side}`),
    };
    const [shoulderFrame, upperFrame, forearmFrame, handFrame, chestFrame] = [
      frames[ids.shoulder],
      frames[ids.upper],
      frames[ids.forearm],
      frames[ids.hand],
      frames[chest],
    ];
    if (!shoulderFrame || !upperFrame || !forearmFrame || !handFrame || !chestFrame) {
      continue;
    }
    const bind = (bone: number): Vector3 => new Vector3(...(skeleton.positions[bone] ?? [0, 0, 0]));
    const upperLength = bind(ids.forearm).distanceTo(bind(ids.upper));
    const lowerLength = bind(ids.hand).distanceTo(bind(ids.forearm));

    lateral.set(1, 0, 0).applyQuaternion(chestFrame.rotation);
    const shoulder = upperFrame.position;
    elbow.copy(forearmFrame.position);
    wrist.copy(handFrame.position);
    const own = to.subVectors(wrist, chestFrame.position).dot(lateral);
    const target = from.copy(wrist).addScaledVector(lateral, distance - own);
    const line = to.subVectors(wrist, shoulder).normalize();
    pole.subVectors(elbow, shoulder).addScaledVector(line, -pole.dot(line));
    if (pole.lengthSq() < 1e-10) {
      pole.copy(lateral).multiplyScalar(side === 'L' ? -1 : 1);
    }
    solveTwoBone(shoulder, target, upperLength, lowerLength, pole, joints);

    handTurn.copy(handFrame.rotation);
    swing.setFromUnitVectors(
      from.subVectors(elbow, shoulder).normalize(),
      to.subVectors(joints.elbow, shoulder).normalize(),
    );
    upperTurn.copy(swing).multiply(upperFrame.rotation);
    from.subVectors(wrist, elbow).applyQuaternion(swing).normalize();
    to.subVectors(joints.wrist, joints.elbow).normalize();
    lowerTurn.setFromUnitVectors(from, to).multiply(swing).multiply(forearmFrame.rotation);
    upperTurn.copy(world.copy(upperFrame.rotation).slerp(upperTurn, share));
    lowerTurn.copy(world.copy(forearmFrame.rotation).slerp(lowerTurn, share));

    parentInverse.copy(shoulderFrame.rotation).invert();
    world
      .copy(parentInverse)
      .multiply(upperTurn)
      .toArray(rotations, ids.upper * 4);
    world
      .copy(upperTurn)
      .invert()
      .multiply(lowerTurn)
      .toArray(rotations, ids.forearm * 4);
    world
      .copy(lowerTurn)
      .invert()
      .multiply(handTurn)
      .toArray(rotations, ids.hand * 4);
  }
}

const contact: Contact = { depth: 0, point: new Vector3(), normal: new Vector3() };
const parentInverse = new Quaternion();
const axis = new Vector3();
const arm = new Vector3();
const turn = new Quaternion();
const world = new Quaternion();
const gradient = new Vector3();

/** Turns the upper arm of one side about the shoulder joint, in the model axes. */
function turnUpper(
  skeleton: Skeleton,
  rotations: Float32Array,
  frames: readonly Frame[],
  upper: number,
  by: Quaternion,
): void {
  const parent = skeleton.parents[upper] ?? -1;
  parentInverse.identity();
  if (frames[parent]) {
    parentInverse.copy(frames[parent].rotation).invert();
  }
  world
    .copy(frames[upper]?.rotation ?? world)
    .premultiply(by)
    .premultiply(parentInverse);
  world.toArray(rotations, upper * 4);
}

/**
 * Lifts the arms of a pose that reach in front of the chest out of the body (design 4.4). A turn
 * about the side axis of the chest keeps the distance of each wrist from the middle plane, and the
 * same angle keeps the paws at one height, so the paws of a clap meet above a round belly.
 */
function liftArms(
  body: ClipBody,
  skeleton: Skeleton,
  rotations: Float32Array,
  frames: readonly Frame[],
  sides: readonly ('L' | 'R')[],
): void {
  let lifted = 0;
  for (let step = 0; step < CLEAR_STEPS && sides.length > 0; step++) {
    chainFrames(skeleton, rotations, frames);
    axis.set(1, 0, 0).applyQuaternion(frames[boneIndex('chest')]?.rotation ?? turn.identity());
    let angle = 0;
    for (const side of sides) {
      const upper = boneIndex(`upperArm${side}`);
      deepest(body, side === 'L' ? body.armL : body.armR, skeleton, frames, contact);
      arm.subVectors(contact.point, frames[upper]?.position ?? contact.point);
      const lever = gradient.crossVectors(arm, contact.normal).dot(axis);
      if (contact.depth > 0 && Math.abs(lever) > 1e-6) {
        const need = Math.min(
          (contact.depth + CLEAR_GAP * body.headHeight) / Math.abs(lever),
          CLEAR_TURN,
        );
        if (need > Math.abs(angle)) {
          angle = Math.sign(lever) * need;
        }
      }
    }
    if (angle === 0 || lifted + Math.abs(angle) > LIFT_LIMIT) {
      return;
    }
    lifted += Math.abs(angle);
    turn.setFromAxisAngle(axis, angle);
    for (const side of sides) {
      turnUpper(skeleton, rotations, frames, boneIndex(`upperArm${side}`), turn);
    }
  }
}

/**
 * Turns each arm of a pose out of the body (design 4.4). The forearm and the paw keep their turns
 * from the upper arm, so the motion of a clip keeps its form: a wave still waves beside the head.
 * Returns the largest depth of an arm that remains, in meters.
 */
export function clearArms(
  body: ClipBody,
  skeleton: Skeleton,
  rotations: Float32Array,
  frames: readonly Frame[],
  front: { readonly L: number; readonly R: number },
): number {
  liftArms(
    body,
    skeleton,
    rotations,
    frames,
    (['L', 'R'] as const).filter((side) => front[side] > 0.5),
  );
  let remains = 0;
  for (const side of ['L', 'R'] as const) {
    const points = side === 'L' ? body.armL : body.armR;
    const upper = boneIndex(`upperArm${side}`);
    for (let step = 0; step <= CLEAR_STEPS; step++) {
      chainFrames(skeleton, rotations, frames);
      deepest(body, points, skeleton, frames, contact);
      if (contact.depth <= 0 || step === CLEAR_STEPS) {
        remains = Math.max(remains, contact.depth);
        break;
      }
      arm.subVectors(contact.point, frames[upper]?.position ?? contact.point);
      axis.crossVectors(arm, contact.normal);
      const lever = axis.length();
      if (lever < 1e-6) {
        remains = Math.max(remains, contact.depth);
        break;
      }
      const angle = Math.min((contact.depth + CLEAR_GAP * body.headHeight) / lever, CLEAR_TURN);
      turn.setFromAxisAngle(axis.divideScalar(lever), angle);
      turnUpper(skeleton, rotations, frames, upper, turn);
    }
  }
  return remains;
}

export function clearFrames(skeleton: Skeleton): Frame[] {
  return skeleton.parents.map(() => createFrame());
}
