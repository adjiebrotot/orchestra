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
 * How far the decor of the walls of the stage end stands out, as a part of the hall unit
 * (design 4.5, hall). The cornice stands out farther, but it is inside the ledge of the organ
 * ({@link organPlane}). A free camera behind the stage comes near these walls (design 2.5).
 */
const STAGE_END_RELIEF = Math.max(...ORDER.pilaster.map((block) => block.out));

/**
 * Gives the plane of the camera room in front of the organ (design 5.6), with `back` and `margin`
 * in meters. The plane goes from the foot of the wall behind the stage to the lower front edge of
 * the organ, so a low camera behind the stage keeps most of the space under the organ, and the
 * room stays convex.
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
 * The space in which a film camera stands in the concert hall (design 5.6), with `stageSide` and
 * `margin` in meters. The chandeliers hang in a row over the audience axis, where the opening
 * crane of a film goes, so the top plane stands under them in the whole room. Each plane keeps a
 * margin from its wall, except the floor: the default view, the opening, and the high shots look
 * at a target on the stage top or a little under it (`DEFAULT_TARGET`), and the fit of a camera
 * into the room needs its target inside.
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
    // Its plane holds the camera inside the room only along the wall: past its end, the side wall
    // is nearer.
    const [ix, iz] = wall.frame.inward;
    const [ox, oz] = wall.frame.origin;
    planes.push([-ix, 0, -iz, -(ix * ox + iz * oz) - relief]);
  }
  planes.push(organPlane(room, back, margin));
  return { planes };
}

/** In meters (design 5.6). */
export const HALL_CAMERA_MARGIN = 0.5;

/** `stageSide` is in meters. */
export function hallCameraRoom(stageSide: number): ShotRoom {
  return hallInterior(stageSide, HALL_CAMERA_MARGIN);
}
