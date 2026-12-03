import type { Vec3 } from '../models/tuples.ts';
import { STAGE_LIP, stageOutline } from '../models/stage.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** How far the apron stands out of the skirt of the stage, in meters. It stops a z-fight. */
const APRON_OUT = 0.02;

/**
 * Gives the height of the apron: from the floor of the hall to the foot of the raised lip of the
 * stage.
 *
 * @param room The plan.
 * @returns The height, in meters.
 */
export function apronHeight(room: HallRoom): number {
  return -room.floorY - STAGE_LIP.drop;
}

/**
 * Adds the apron of the stage (design 4.5, hall): a panelled front on each of the eight sides of
 * the skirt, which stands out of the skirt a little. The shader draws a framed panel in each step
 * along the face and a gilded rail on top. The faces are fixed: they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param stageSide The stage side `S`, in meters.
 * @param palette The colors.
 */
export function addApron(
  list: TriangleList,
  room: HallRoom,
  stageSide: number,
  palette: HallPalette,
): void {
  const corners = stageOutline(stageSide, -APRON_OUT);
  const top = room.floorY + apronHeight(room);
  for (const [index, [x0, z0]] of corners.entries()) {
    const [x1, z1] = corners[(index + 1) % corners.length] ?? [x0, z0];
    // The face turns away from the middle of the stage.
    const facing: Vec3 = [x0 + x1, 0, z0 + z1];
    addFacing(
      list,
      [
        [x0, room.floorY, z0],
        [x1, room.floorY, z1],
        [x1, top, z1],
        [x0, top, z0],
      ],
      palette.wood,
      HALL_KIND.apron + FIXED_KIND,
      facing,
    );
  }
}
