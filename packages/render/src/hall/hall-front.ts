/** The curved front edge of the stage of the hall (design 4.5, hall), in meters. */
export interface StageFront {
  /** The z of the edge on the stage axis. */
  readonly apex: number;
  readonly radius: number;
}

/** The wanted length of one step of the polyline of the arc, in meters. */
export const FRONT_STEP = 0.9;

/** In meters. `sag` is how far the edge falls back at a side wall. */
export function stageFront(apex: number, halfWidth: number, sag: number): StageFront {
  return { apex, radius: (halfWidth * halfWidth + sag * sag) / (2 * sag) };
}

export function frontCenter(front: StageFront): number {
  return front.apex - front.radius;
}

export function frontZ(front: StageFront, x: number): number {
  const { radius } = front;
  return frontCenter(front) + Math.sqrt(Math.max(0, radius * radius - x * x));
}

/**
 * Gives the x of the corners of the polyline for the arc (`step` in meters). The floor, the front,
 * and the edge of the stage use the same corners, so they meet with no crack.
 */
export function frontCorners(x0: number, x1: number, step: number): readonly number[] {
  const count = Math.max(2, Math.ceil((x1 - x0) / step));
  return Array.from({ length: count + 1 }, (_, k) => x0 + ((x1 - x0) * k) / count);
}
