import { MathUtils, Quaternion, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import type { BoneName } from '../models/rig.ts';
import { toQuat, toVec3 } from '../models/tuples.ts';
import type { Quat, Vec3 } from '../models/tuples.ts';
import type { Frame } from './frames.ts';
import type { ArmRig } from './ik.ts';

/** The arm of a standing player in the rest pose (design 5.2). */
export interface HangingArm {
  /** The wrist, from the shoulder joint, in the axes of the `shoulder` bone. */
  readonly wrist: Vec3;
  /** The rotation of the `hand` bone, from the rotation of the `shoulder` bone. */
  readonly hand: Quat;
  /** The direction to which the elbow points, in the axes of the chest. */
  readonly pole: Vec3;
}

/** The forward angles of a hanging arm, in radians. */
export interface HangAngles {
  /** The forward swing of the upper arm. */
  readonly forward: number;
  /** The forward bend of the elbow. */
  readonly bend: number;
  /** The smallest swing out to the side of the search. `HANG.minOut` when absent. */
  readonly minOut?: number;
  /**
   * A swing out to the side that each part adds to the swing of the search, so that the arm keeps
   * clear of a round belly in 3D, or holds a violin out at the side of the thigh. The search sees
   * the body only along x. 0 when absent.
   */
  readonly extraOut?: number;
}

const HANG = {
  /**
   * The arm hangs in front of the widest part of the hips, so that it comes nearer to the side:
   * with 8°, the arm stands 8° further out.
   */
  forward: 20 * MathUtils.DEG2RAD,
  /**
   * The palms rest at the hips, as an animal of the reference images holds its arms at its belly.
   * With 30° and the short standing legs, the palms hang 0.19 H to 0.25 H below the hip joints,
   * near the knees.
   */
  bend: 60 * MathUtils.DEG2RAD,
  /** The paws of the bear rest on the front of its round belly: at 8°, they go 2.2 cm into it. */
  minOut: 16 * MathUtils.DEG2RAD,
  maxOut: 50 * MathUtils.DEG2RAD,
  step: 1 * MathUtils.DEG2RAD,
} as const;

/**
 * The angles of the free left arm of the bass drum player at rest (design 5.2): it hangs relaxed
 * at the side, with a small bend of the elbow. The spine of the player leans 13° over the drum
 * (`PercussionHold.lean`), and the shoulder bone carries the lean, so the upper arm swings forward
 * by {@link HANG} less the lean. With {@link HANG}, the forearm stood level and forward, and the
 * open paw stayed in the air beside the hoop.
 */
export const FREE_HANG: HangAngles = {
  forward: 7 * MathUtils.DEG2RAD,
  bend: 20 * MathUtils.DEG2RAD,
};

/** The parts of the body that a hanging arm keeps clear of. */
const BODY: readonly BoneName[] = ['hips', 'spine', 'chest', 'thighL', 'thighR', 'shinL', 'shinR'];

interface SideTriangle {
  readonly y: readonly [number, number, number];
  readonly z: readonly [number, number, number];
  readonly x: readonly [number, number, number];
}

function bodyTriangles(model: PlayerModel): SideTriangle[] {
  const wanted = new Set(BODY.map(boneIndex));
  const { positions, bones } = model.mesh;
  const at = (v: number, k: number): number => positions[v * 3 + k] ?? 0;
  const out: SideTriangle[] = [];
  for (let v = 0; v + 2 < bones.length; v += 3) {
    if (wanted.has(bones[v] ?? -1)) {
      out.push({
        x: [at(v, 0), at(v + 1, 0), at(v + 2, 0)],
        y: [at(v, 1), at(v + 1, 1), at(v + 2, 1)],
        z: [at(v, 2), at(v + 1, 2), at(v + 2, 2)],
      });
    }
  }
  return out;
}

/**
 * Finds the outermost point of the body on `side` (-1 for the left side and 1 for the right side),
 * on the line along x through `point` (its x does not count). The result is the distance from
 * x = 0 on that side, or -Infinity if the line misses the body.
 */
function outermost(triangles: readonly SideTriangle[], point: Vector3, side: number): number {
  let far = -Infinity;
  for (const { x, y, z } of triangles) {
    const area = (y[1] - y[0]) * (z[2] - z[0]) - (y[2] - y[0]) * (z[1] - z[0]);
    if (Math.abs(area) < 1e-12) {
      continue;
    }
    const wb = ((point.y - y[0]) * (z[2] - z[0]) - (y[2] - y[0]) * (point.z - z[0])) / area;
    const wc = ((y[1] - y[0]) * (point.z - z[0]) - (point.y - y[0]) * (z[1] - z[0])) / area;
    const wa = 1 - wb - wc;
    if (wa >= 0 && wb >= 0 && wc >= 0) {
      far = Math.max(far, side * (wa * x[0] + wb * x[1] + wc * x[2]));
    }
  }
  return far;
}

/**
 * Finds the inner half width of `bones` in the bind pose, in meters: how far corners below `below`
 * reach from `axis` toward the middle of the body (`side` is -1 for the left arm and 1 for the
 * right arm). The test of the arm against the side of the body counts only this side. The front
 * and the back of a part can reach further, as the front of the upper arm of the tan fox does:
 * 0.140 m against 0.061 m on the inner side.
 */
function radiusOf(
  model: PlayerModel,
  bones: readonly BoneName[],
  axis: Vec3,
  below: number,
  side: number,
): number {
  const wanted = new Set(bones.map(boneIndex));
  const { positions, bones: cornerBones } = model.mesh;
  let radius = 0;
  for (let v = 0; v < cornerBones.length; v++) {
    const y = positions[v * 3 + 1] ?? 0;
    if (wanted.has(cornerBones[v] ?? -1) && y <= below) {
      radius = Math.max(radius, side * (axis[0] - (positions[v * 3] ?? 0)));
    }
  }
  return radius;
}

/**
 * Finds the length of a paw, in meters: the largest drop of a corner of the hand or the fingers
 * below the wrist in the bind pose, where the arm hangs straight down.
 */
function pawLength(model: PlayerModel, arm: ArmRig): number {
  const wanted = new Set([boneIndex(`hand${arm.side}`), boneIndex(`fingers${arm.side}`)]);
  const { positions, bones } = model.mesh;
  let length = 0;
  for (let v = 0; v < bones.length; v++) {
    if (wanted.has(bones[v] ?? -1)) {
      length = Math.max(length, arm.bind.wrist[1] - (positions[v * 3 + 1] ?? 0));
    }
  }
  return length;
}

function downward(out: number, forward: number, side: number, result: Vector3): Vector3 {
  return result.set(
    side * Math.sin(out) * Math.cos(forward),
    -Math.cos(out) * Math.cos(forward),
    -Math.sin(forward),
  );
}

/** The swings of a hanging arm out to the side, in radians. */
interface HangOut {
  readonly upper: number;
  readonly lower: number;
}

/**
 * Finds the smallest swings of a hanging arm out to the side, from `minOut`, at which each part
 * touches the side of the torso and the legs of the bind pose, seen along x, as the arms of the
 * reference images do (design 5.2).
 */
function hangOut(model: PlayerModel, arm: ArmRig, angles: HangAngles, minOut: number): HangOut {
  const { forward, bend } = angles;
  const side = arm.side === 'L' ? -1 : 1;
  const shoulder = new Vector3(...arm.bind.shoulder);
  const elbow = new Vector3(...arm.bind.elbow);
  const wrist = new Vector3(...arm.bind.wrist);
  const upperLength = elbow.distanceTo(shoulder);
  const lowerLength = wrist.distanceTo(elbow);
  const triangles = bodyTriangles(model);
  const s = arm.side;
  const radii = {
    upper: radiusOf(model, [`upperArm${s}`], arm.bind.shoulder, shoulder.y, side),
    elbow: radiusOf(model, [`forearm${s}`], arm.bind.elbow, Infinity, side),
    lower: radiusOf(model, [`forearm${s}`], arm.bind.elbow, Infinity, side),
    hand: radiusOf(model, [`hand${s}`, `fingers${s}`], arm.bind.wrist, Infinity, side),
  };
  // The shoulder ball sinks into the torso.
  const paw = pawLength(model, arm);
  const checks: readonly (readonly [part: 'upper' | 'elbow' | 'lower' | 'hand', along: number])[] =
    [
      ['upper', 0.5],
      ['upper', 0.75],
      ['elbow', 0],
      ['lower', 0.33],
      ['lower', 0.67],
      ['lower', 1],
      ['hand', paw / 3],
      ['hand', (2 * paw) / 3],
      ['hand', paw],
    ];

  const upper = new Vector3();
  const lower = new Vector3();
  const point = new Vector3();
  const isClear = (outUpper: number, outLower: number, parts: readonly string[]): boolean => {
    downward(outUpper, forward, side, upper);
    downward(outLower, forward + bend, side, lower);
    return checks.every(([part, along]) => {
      if (!parts.includes(part)) {
        return true;
      }
      point.copy(shoulder);
      if (part === 'upper' || part === 'elbow') {
        point.addScaledVector(upper, part === 'upper' ? along * upperLength : upperLength);
      } else {
        point.addScaledVector(upper, upperLength);
        point.addScaledVector(lower, part === 'lower' ? along * lowerLength : lowerLength);
        if (part === 'hand') {
          point.addScaledVector(lower, along);
        }
      }
      const body = outermost(triangles, point, side);
      return side * point.x - body >= radii[part];
    });
  };

  let outUpper = minOut;
  while (outUpper < HANG.maxOut && !isClear(outUpper, outUpper, ['upper', 'elbow'])) {
    outUpper += HANG.step;
  }
  let outLower = minOut;
  while (outLower < HANG.maxOut && !isClear(outUpper, outLower, ['lower', 'hand'])) {
    outLower += HANG.step;
  }
  return { upper: outUpper, lower: outLower };
}

/**
 * Finds the hanging arm of a standing player for the rest pose (design 5.2), using {@link hangOut}
 * and then adding any `extraOut` swing.
 */
export function hangingArm(model: PlayerModel, arm: ArmRig, angles: HangAngles = HANG): HangingArm {
  const { forward, bend } = angles;
  const side = arm.side === 'L' ? -1 : 1;
  const shoulder = new Vector3(...arm.bind.shoulder);
  const elbow = new Vector3(...arm.bind.elbow);
  const upperLength = elbow.distanceTo(shoulder);
  const lowerLength = new Vector3(...arm.bind.wrist).distanceTo(elbow);
  const out = hangOut(model, arm, angles, angles.minOut ?? HANG.minOut);
  const extra = angles.extraOut ?? 0;
  const upper = downward(out.upper + extra, forward, side, new Vector3());
  const lower = downward(out.lower + extra, forward + bend, side, new Vector3());
  const hangWrist = upper.clone().multiplyScalar(upperLength).addScaledVector(lower, lowerLength);
  const along = hangWrist.clone().normalize();
  const pole = upper.clone().addScaledVector(along, -upper.dot(along)).normalize();
  return {
    wrist: toVec3(hangWrist),
    hand: toQuat(new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), lower)),
    pole: toVec3(pole),
  };
}

/**
 * Finds the out swing that an arm needs beside the trunk, in radians (design 5.3, "Free round
 * arms"): the smallest swing of the hanging upper arm from 0 at which it and the elbow clear the
 * body in the bind pose.
 */
export function armOut(model: PlayerModel, arm: ArmRig): number {
  return hangOut(model, arm, HANG, 0).upper;
}

const offset = new Vector3();

/** Writes the wrist of a hanging arm from its posed `shoulder` bone into `out` (design 5.2). */
export function hangingWrist(hang: HangingArm, shoulder: Frame, out: Vector3): Vector3 {
  return out
    .copy(offset.fromArray(hang.wrist).applyQuaternion(shoulder.rotation))
    .add(shoulder.position);
}

const turn = new Quaternion();

/**
 * Writes the world rotation of the hand of a hanging arm from its posed `shoulder` bone into
 * `out`. `out` must not be the rotation of `shoulder`.
 */
export function hangingHand(hang: HangingArm, shoulder: Frame, out: Quaternion): Quaternion {
  return out.multiplyQuaternions(shoulder.rotation, turn.fromArray(hang.hand));
}
