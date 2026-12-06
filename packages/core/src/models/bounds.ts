import type { Vec3 } from './tuples.ts';

/** An axis-aligned box: the smallest and the largest x, y, and z. */
export interface Bounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/**
 * Makes the box of a given size around a center.
 *
 * @param center The center of the box.
 * @param size The extent on each axis.
 * @returns The box.
 */
export function centeredBox(center: Vec3, size: Vec3): Bounds {
  return {
    min: [center[0] - size[0] / 2, center[1] - size[1] / 2, center[2] - size[2] / 2],
    max: [center[0] + size[0] / 2, center[1] + size[1] / 2, center[2] + size[2] / 2],
  };
}
