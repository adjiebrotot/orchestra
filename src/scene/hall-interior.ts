import type { RoomPlane, ShotRoom } from '@pawchestra/core/shots/room.ts';
import { BALCONY } from './hall-balcony.ts';
import { BOXES } from './hall-boxes.ts';
import { chandelierBottom } from './hall-ceiling.ts';
import { hallRoom } from './hall.ts';
import { ORDER } from './hall-order.ts';
import { organBounds } from './hall-organ.ts';
import type { HallRoom } from './hall-room.ts';
import { splayWalls } from './hall-splay.ts';

/**
 * How far the decor of the walls of the stage end stands out of them, as a part of the hall unit:
 * the pilasters of the order on the slat walls (design 4.5, hall). The pilasters of the wall
 * behind the stage stand out as far. The cornice of that wall stands out farther, but it is inside
 * the ledge of the organ ({@link organPlane}). A free camera behind the stage comes near these
 * walls (design 2.5).
 */
const STAGE_END_RELIEF = Math.max(...ORDER.pilaster.map((block) => block.out));

/**
 * Gives the plane of the camera room in front of the organ (design 5.6). The organ hangs on the
 * wall behind the stage, from the foot of its ledge up, and it stands out of the wall by more than
 * the margin. The plane goes from the foot of the wall behind the stage, at the plane of that
 * wall, to the lower front edge of the organ, at the margin, and it leans toward the audience
 * above that edge. Thus a low camera behind the stage keeps most of the space under the organ, and
 * the room stays convex.
 *
 * @param room The plan of the hall.
 * @param back The z of the plane of the wall behind the stage, in meters.
 * @param margin The space between the camera and the organ, in meters.
 * @returns The plane.
 */
function organPlane(room: HallRoom, back: number, margin: number): RoomPlane {
  const { depth, foot } = organBounds();
  const front = room.z0 + depth * room.unit + margin;
  const low = room.floorY + foot * room.unit - margin;
  const run = front - back;
  const rise = low - room.floorY;
  const length = Math.hypot(run, rise);
  const ny = run / length;
  const nz = -rise / length;
  return [0, ny, nz, ny * low + nz * front];
}

/**
 * The space in which a film camera stands in the concert hall (design 5.6): the room inside the
 * fronts of the boxes and of the balconies, in front of the wall behind the stage, of the slat
 * walls, and of the organ, in front of the wall at the audience end, and between the floor and the
 * lowest point of the chandeliers. The fronts stand out of the side walls by the depth of a box
 * with its bulge, and out of the wall at the audience end by the depth of the first balcony. The
 * walls of the stage end keep the margin from the front of their pilasters. The chandeliers hang
 * in a row over the audience axis, where the opening crane of a film goes, so the top plane stands
 * under them in the whole room. Each plane keeps a margin from its wall, except the floor. The
 * default view, the opening, and the high shots look at a target on the stage top or a little
 * under it (`DEFAULT_TARGET`), and the fit of a camera into the room needs its target inside. No
 * shot camera comes near the floor, because each stays above the stage top.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param margin The space between the camera and each wall, in meters.
 * @returns The free space, in the axes of the stage.
 */
export function hallInterior(stageSide: number, margin: number): ShotRoom {
  const room = hallRoom(stageSide);
  const { unit } = room;
  const side = (BOXES.ground.depth + BOXES.bulge) * unit + margin;
  const first = room.tiers[0]?.depth ?? BOXES.ground.depth * unit;
  const end = first + BALCONY.moulding.out * unit + margin;
  const relief = STAGE_END_RELIEF * unit + margin;
  const back = room.z0 + relief;
  const planes: RoomPlane[] = [
    [0, -1, 0, -room.floorY],
    [0, 1, 0, chandelierBottom(room) - margin],
    [0, 0, -1, -back],
    [0, 0, 1, room.z1 - end],
    [-1, 0, 0, -(room.x0 + side)],
    [1, 0, 0, room.x1 - side],
  ];
  for (const wall of splayWalls(room)) {
    // The slat wall stands at the stage end, and it leans out toward the audience. Its plane holds
    // the camera inside the room only along the wall: past its end, the side wall is nearer.
    const [ix, iz] = wall.frame.inward;
    const [ox, oz] = wall.frame.origin;
    planes.push([-ix, 0, -iz, -(ix * ox + iz * oz) - relief]);
  }
  planes.push(organPlane(room, back, margin));
  return { planes };
}

/** The margin of the space of the film camera in the hall, in meters (design 5.6). */
export const HALL_CAMERA_MARGIN = 0.5;

/**
 * Gives the space of the film camera in the hall at its margin ({@link HALL_CAMERA_MARGIN}).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The free space.
 */
export function hallCameraRoom(stageSide: number): ShotRoom {
  return hallInterior(stageSide, HALL_CAMERA_MARGIN);
}
