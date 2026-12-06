import { Quaternion, Vector3 } from 'three';

import type { Vec3 } from '../models/tuples.ts';

/**
 * Mixes two rotations along the shorter path, with a normalized linear mix. For the small
 * changes of a pose, it is near a spherical mix (`Quaternion.slerp()`) and costs less. `out` can
 * be `a` or `b`.
 */
export function mixRotation(a: Quaternion, b: Quaternion, t: number, out: Quaternion): Quaternion {
  const sign = a.dot(b) < 0 ? -1 : 1;
  return out
    .set(
      a.x + (sign * b.x - a.x) * t,
      a.y + (sign * b.y - a.y) * t,
      a.z + (sign * b.z - a.z) * t,
      a.w + (sign * b.w - a.w) * t,
    )
    .normalize();
}

/**
 * Mixes two rotations along the path whose middle is nearer a reference rotation, with a
 * normalized linear mix. When the two rotations are near 180° apart, the shorter path of
 * {@link mixRotation} goes to the other side each time that their dot product crosses 0, and the
 * mix jumps by up to 180° in one frame. The side of this path changes only when one of the two
 * rotations is near 180° from the reference. A reference near both rotations, such as the
 * forearm for two turns of the hand, thus keeps the side. `out` can be `a` or `b`.
 */
export function mixRotationNear(
  a: Quaternion,
  b: Quaternion,
  t: number,
  near: Quaternion,
  out: Quaternion,
): Quaternion {
  // The middle of a + b is nearer `near` than the middle of a - b when both dot products with
  // `near` have the same sign.
  const sign = a.dot(near) * b.dot(near) < 0 ? -1 : 1;
  return out
    .set(
      a.x + (sign * b.x - a.x) * t,
      a.y + (sign * b.y - a.y) * t,
      a.z + (sign * b.z - a.z) * t,
      a.w + (sign * b.w - a.w) * t,
    )
    .normalize();
}

const fromUnit = new Vector3();
const toUnit = new Vector3();
const fullTurn = new Quaternion();
const partTurn = new Quaternion();

/**
 * Mixes two directions with a turn of even speed: the result turns from `a` toward `b` by the
 * share `t` of the angle between them. A normalized linear mix turns fastest in the middle, and
 * an elbow that follows it swings fast there. `out` can be `a` or `b`.
 */
export function mixDirection(a: Vector3, b: Vector3, t: number, out: Vector3): Vector3 {
  fromUnit.copy(a).normalize();
  toUnit.copy(b).normalize();
  fullTurn.setFromUnitVectors(fromUnit, toUnit);
  partTurn.identity().slerp(fullTurn, t);
  return out.copy(fromUnit).applyQuaternion(partTurn);
}

const poleRest = new Vector3();
const polePlay = new Vector3();
const poleTuple: [number, number, number] = [0, 0, 0];

/** Returns the mixed unit direction in a module tuple that the next call writes again. */
export function mixPole(rest: Vec3, play: Vec3, weight: number): Vec3 {
  mixDirection(poleRest.fromArray(rest), polePlay.fromArray(play), weight, poleRest);
  return poleRest.toArray(poleTuple);
}

/**
 * Searches the sorted `times` from `from` to `to` (the index excluded). Returns -1 before the
 * time at `from`.
 */
export function lastAtOrBefore(
  times: Float64Array,
  time: number,
  from = 0,
  to = times.length,
): number {
  let low = from;
  let high = to;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if ((times[mid] ?? 0) <= time) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low > from ? low - 1 : -1;
}
