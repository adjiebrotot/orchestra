import type { Vec3 } from '../models/tuples.ts';
import { FRONT_STEP, frontCenter, frontCorners, frontZ } from './hall-front.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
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
 * Gives a point at a distance from the arc of the front edge, along the radius through a corner.
 *
 * @param room The plan.
 * @param x The x of the corner on the arc.
 * @param offset The distance from the arc: positive toward the audience.
 * @param y The height.
 * @returns The point.
 */
function onArc(room: HallRoom, x: number, offset: number, y: number): Vec3 {
  const z = frontZ(room.front, x);
  const radial = z - frontCenter(room.front);
  const length = Math.hypot(x, radial) || 1;
  return [x + (x / length) * offset, y, z + (radial / length) * offset];
}

/**
 * Adds the front of the stage (design 4.5, hall): a panelled face along the curved front edge
 * from one side wall to the other, and the gilded nosing on top of it. The face is a polyline of
 * the corners of {@link frontCorners}, the same corners as the edge of the boards. The shader
 * draws a framed panel in each step along the arc. The faces are fixed: they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addApron(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { floorY } = room;
  const top = floorY + apronHeight(room);
  const side = HALL_KIND.rail + FIXED_KIND;
  const nosing = [
    { offset: NOSING.out, low: -NOSING.drop, high: NOSING.height },
    { offset: -NOSING.back, low: NOSING.height, high: NOSING.height },
  ] as const;
  const corners = frontCorners(room.x0, room.x1, FRONT_STEP);
  for (const [k, x] of corners.entries()) {
    const next = corners[k + 1];
    if (next === undefined) {
      break;
    }
    const outward: Vec3 = [-(frontZ(room.front, next) - frontZ(room.front, x)), 0, next - x];
    addFacing(
      list,
      [
        onArc(room, x, 0, floorY),
        onArc(room, next, 0, floorY),
        onArc(room, next, 0, top),
        onArc(room, x, 0, top),
      ],
      palette.wood,
      HALL_KIND.apron + FIXED_KIND,
      outward,
    );
    // The nosing: the face that stands out of the front, and the top that covers the boards.
    const [face, cover] = nosing;
    addFacing(
      list,
      [
        onArc(room, x, face.offset, face.low),
        onArc(room, next, face.offset, face.low),
        onArc(room, next, face.offset, face.high),
        onArc(room, x, face.offset, face.high),
      ],
      palette.gold,
      side,
      outward,
    );
    addFacing(
      list,
      [
        onArc(room, x, cover.offset, cover.high),
        onArc(room, next, cover.offset, cover.high),
        onArc(room, next, face.offset, face.high),
        onArc(room, x, face.offset, face.high),
      ],
      palette.gold,
      side,
      [0, 1, 0],
    );
    addFacing(
      list,
      [
        onArc(room, x, face.offset, face.low),
        onArc(room, next, face.offset, face.low),
        onArc(room, next, 0, face.low),
        onArc(room, x, 0, face.low),
      ],
      palette.gold,
      side,
      [0, -1, 0],
    );
  }
}
