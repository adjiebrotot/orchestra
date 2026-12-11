/**
 * Reads the matrix and the turn of one bone from the packed bone matrices of a posed body
 * (16 numbers for each bone), for the tools that measure the arms (`arm-check`, `arm-shape`, and
 * `carry-check`).
 */
import { Matrix4, Quaternion } from 'three';

/** The bone matrices have 16 numbers each. */
export function matrixOf(matrices: ArrayLike<number>, bone: number): Matrix4 {
  return new Matrix4().fromArray(
    Array.from({ length: 16 }, (...[, k]) => matrices[bone * 16 + k] ?? 0),
  );
}

export function turnOf(matrices: ArrayLike<number>, bone: number): Quaternion {
  return new Quaternion().setFromRotationMatrix(matrixOf(matrices, bone));
}

/** The angle goes into -180° to 180°. */
export function wrap(degrees: number): number {
  return ((((degrees + 180) % 360) + 360) % 360) - 180;
}
