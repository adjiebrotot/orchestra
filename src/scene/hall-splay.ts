import type { Vec3 } from '../models/tuples.ts';
import { ORGAN } from './hall-organ.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The slat walls at the stage end (design 4.5, hall), as in `docs/reference/hall-target.webp`: on
 * each side of the organ, a tall wall of vertical slats of wood angles toward the audience, from
 * the edge of the organ to the side wall, like a shell around the stage.
 */
export const SPLAY = {
  /** The distance from the stage axis to the edge of the organ case, as a part of the hall unit. */
  inner: ORGAN.halfWidth + 0.015,
  /** How far each wall reaches toward the audience, in bays of the side wall. */
  bays: 2,
} as const;

/**
 * Gives how far a slat wall reaches toward the audience: from the wall behind the stage to the
 * side wall. The side walls start their balconies and columns here.
 *
 * @param room The plan.
 * @returns The distance from the wall behind the stage, in meters.
 */
export function splayDepth(room: HallRoom): number {
  return SPLAY.bays * room.bayWidth[0];
}

/**
 * Adds the two slat walls (design 4.5, hall): each is one quad from the floor to the ceiling, with
 * the kind `slat`. The shader draws the slats and the warm light from the foot of the wall. The
 * faces are fixed: they stand at the stage end, so they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addSplay(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, floorY, top, z0, x1 } = room;
  const inner = SPLAY.inner * unit;
  const depth = splayDepth(room);
  for (const side of [-1, 1]) {
    const corners: readonly [Vec3, Vec3, Vec3, Vec3] = [
      [side * inner, floorY, z0],
      [side * x1, floorY, z0 + depth],
      [side * x1, top, z0 + depth],
      [side * inner, top, z0],
    ];
    addFacing(list, corners, palette.caseWood, HALL_KIND.slat + FIXED_KIND, [-side, 0, 1]);
  }
}
