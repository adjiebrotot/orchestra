/**
 * The curved front edge of the stage of the hall (design 4.5, hall): an arc of a circle that
 * bulges toward the audience. The apex is on the stage axis, and the edge falls back toward each
 * side wall.
 */
export interface StageFront {
  /** The z of the edge on the stage axis, in meters. */
  readonly apex: number;
  /** The radius of the arc, in meters. */
  readonly radius: number;
}

/** The wanted length of one straight step of the polyline of the arc, in meters. */
export const FRONT_STEP = 0.9;

/**
 * Gives the arc of the front edge of a stage.
 *
 * @param apex The z of the edge on the stage axis, in meters.
 * @param halfWidth The distance from the stage axis to a side wall, in meters.
 * @param sag How far the edge falls back at a side wall, in meters.
 * @returns The arc.
 */
export function stageFront(apex: number, halfWidth: number, sag: number): StageFront {
  return { apex, radius: (halfWidth * halfWidth + sag * sag) / (2 * sag) };
}

/**
 * Gives the z of the center of the circle of the arc.
 *
 * @param front The arc.
 * @returns The z of the center, on the stage axis.
 */
export function frontCenter(front: StageFront): number {
  return front.apex - front.radius;
}

/**
 * Gives the z of the front edge at a place across the stage.
 *
 * @param front The arc.
 * @param x The x of the place.
 * @returns The z of the edge.
 */
export function frontZ(front: StageFront, x: number): number {
  const { radius } = front;
  return frontCenter(front) + Math.sqrt(Math.max(0, radius * radius - x * x));
}

/**
 * Gives the x of the corners of the polyline that stands for the arc: whole steps from the left
 * wall to the right wall. The floor, the front, and the edge of the stage use the same corners, so
 * they meet with no crack.
 *
 * @param x0 The x of the left wall.
 * @param x1 The x of the right wall.
 * @param step The wanted length of one step, in meters.
 * @returns The x of each corner, from the left.
 */
export function frontCorners(x0: number, x1: number, step: number): readonly number[] {
  const count = Math.max(2, Math.ceil((x1 - x0) / step));
  return Array.from({ length: count + 1 }, (_, k) => x0 + ((x1 - x0) * k) / count);
}
