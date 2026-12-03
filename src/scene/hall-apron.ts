import { addBox, addFacing } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The edge of the stage of the hall (design 4.5, hall), in meters: the gilded nosing along the
 * front edge. It is a little higher than the boards, and it covers the end of the boards, so the
 * edge has no crack.
 */
export const NOSING = {
  /** How far the nosing stands above the boards. */
  height: 0.012,
  /** How far the nosing goes down over the front. The front stops here. */
  drop: 0.05,
  /** How far the nosing stands out of the front, and how far it goes back over the boards. */
  out: 0.03,
  back: 0.04,
} as const;

/** The faces of the nosing that the front or a wall hides: the bottom and the two ends. */
const HIDDEN: readonly BoxFace[] = ['-y', '-x', '+x'];

/**
 * Gives the height of the front of the stage: from the floor of the hall to the foot of the
 * nosing.
 *
 * @param room The plan.
 * @returns The height, in meters.
 */
export function apronHeight(room: HallRoom): number {
  return -room.floorY - NOSING.drop;
}

/**
 * Adds the front of the stage (design 4.5, hall): a panelled face along the front edge from one
 * side wall to the other, and the gilded nosing on top of it. The shader draws a framed panel in
 * each step along the face. The faces are fixed: they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addApron(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { x0, x1, floorY, stageFront: z } = room;
  const top = floorY + apronHeight(room);
  addFacing(
    list,
    [
      [x0, floorY, z],
      [x1, floorY, z],
      [x1, top, z],
      [x0, top, z],
    ],
    palette.wood,
    HALL_KIND.apron + FIXED_KIND,
    [0, 0, 1],
  );
  addBox(
    list,
    [x0, -NOSING.drop, z - NOSING.back],
    [x1, NOSING.height, z + NOSING.out],
    palette.gold,
    HALL_KIND.rail + FIXED_KIND,
    HIDDEN,
  );
}
