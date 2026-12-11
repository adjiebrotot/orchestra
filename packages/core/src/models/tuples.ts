import type { Quaternion, QuaternionTuple, Vector3, Vector3Tuple } from 'three';

/** A point or a direction in meters, as (x, y, z) (design 5.1, 7.1). */
export type Vec3 = Readonly<Vector3Tuple>;

/** A rotation as a unit quaternion (x, y, z, w). */
export type Quat = Readonly<QuaternionTuple>;

export const IDENTITY: Quat = [0, 0, 0, 1];

export const ORIGIN: Vec3 = [0, 0, 0];

export function toVec3(v: Vector3): Vec3 {
  return [v.x, v.y, v.z];
}

export function toQuat(q: Quaternion): Quat {
  return [q.x, q.y, q.z, q.w];
}
