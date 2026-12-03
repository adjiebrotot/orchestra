import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import { SPLAY } from './hall-splay.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The pilasters on the walls (design 4.5, hall), as parts of the hall unit. A pilaster has a base,
 * a fluted shaft, and a capital, and it stands out of the wall, so that it casts a silhouette and
 * shows depth when the camera moves.
 */
export const PILASTER = {
  /** The width of the shaft. */
  width: 0.045,
  /** The depth of the shaft from the wall. */
  depth: 0.02,
  /** The height of the base. */
  base: 0.035,
  /** The height of the capital, with its neck ring and its slab. */
  capital: 0.02,
} as const;

/** A place on a wall: the point on the wall and the direction into the room, on the floor plan. */
export interface WallSpot {
  /** The x and the z of the point on the wall. */
  readonly at: readonly [number, number];
  /** The unit direction from the wall into the room: along an axis. */
  readonly inward: readonly [number, number];
}

/**
 * Gives the face of a box on a wall that touches the wall.
 *
 * @param inward The unit direction from the wall into the room, along an axis.
 * @returns The face that points into the wall.
 */
function backFace(inward: readonly [number, number]): BoxFace {
  if (inward[0] !== 0) {
    return inward[0] > 0 ? '-x' : '+x';
  }
  return inward[1] > 0 ? '-z' : '+z';
}

/**
 * Adds a box that stands on a wall. It leaves out the face on the wall, and the foot when it
 * stands on the part below it.
 *
 * @param list The triangles of the shell.
 * @param spot The place on the wall.
 * @param size The half width along the wall, and the depth from the wall.
 * @param span The height of the foot and the height of the top.
 * @param look The linear color, the kind (with the offset of a fixed face), and whether the foot
 *   rests on a part below it.
 */
export function addWallBox(
  list: TriangleList,
  spot: WallSpot,
  size: readonly [half: number, depth: number],
  span: readonly [low: number, high: number],
  look: readonly [color: Rgb, kind: number, rests: boolean],
): void {
  const [x, z] = spot.at;
  const [dx, dz] = spot.inward;
  const [half, depth] = size;
  const along = dx === 0 ? ([half, 0] as const) : ([0, half] as const);
  // The far edge of the box is at the depth from the wall, and the near edge is on the wall.
  const farX = x + along[0] + dx * depth;
  const farZ = z + along[1] + dz * depth;
  const min: Vec3 = [Math.min(x - along[0], farX), span[0], Math.min(z - along[1], farZ)];
  const max: Vec3 = [Math.max(x + along[0], farX), span[1], Math.max(z + along[1], farZ)];
  const skip: BoxFace[] = [backFace(spot.inward)];
  if (look[2]) {
    skip.push('-y');
  }
  addBox(list, min, max, look[0], look[1], skip);
}

/**
 * Adds a pilaster on a wall: a base, a fluted shaft, a neck ring, a capital, and a slab on top.
 * The faces are fixed ({@link FIXED_KIND}): the pilaster stands on a wall, so it never hides a
 * player.
 *
 * @param list The triangles of the shell.
 * @param spot The place of the middle of the pilaster on the wall.
 * @param unit The hall unit.
 * @param span The height of the foot and the height of the top of the capital.
 * @param palette The colors.
 */
export function addPilaster(
  list: TriangleList,
  spot: WallSpot,
  unit: number,
  span: readonly [floor: number, top: number],
  palette: HallPalette,
): void {
  const [floor, top] = span;
  const half = (PILASTER.width * unit) / 2;
  const depth = PILASTER.depth * unit;
  const baseTop = floor + PILASTER.base * unit;
  const capitalBottom = top - PILASTER.capital * unit;
  const ring = 0.008 * unit;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const shaft = HALL_KIND.column + FIXED_KIND;
  const part = (
    reach: number,
    out: number,
    heights: readonly [number, number],
    look: readonly [Rgb, number, boolean],
  ): void => {
    addWallBox(list, spot, [half * reach, depth * out], heights, look);
  };
  part(1.4, 1.4, [floor, baseTop], [palette.plaster, block, true]);
  part(1, 1, [baseTop, capitalBottom], [palette.plaster, shaft, true]);
  part(1.15, 1.15, [capitalBottom, capitalBottom + ring], [palette.gold, block, false]);
  part(1.5, 1.3, [capitalBottom + ring, top - ring], [palette.gold, block, false]);
  part(1.7, 1.5, [top - ring, top], [palette.plaster, block, false]);
}

/**
 * Adds the pilasters of the two side walls and of the wall at the audience end, under the lowest
 * balcony, where the cameras see them. A pilaster stands at each edge of a bay. The corners
 * belong to the wall behind the stage and to the wall at the audience end.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addWallPilasters(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, floorY, x0, x1, z0, z1 } = room;
  const tier = room.tiers[0];
  if (!tier) {
    return;
  }
  const span: readonly [number, number] = [floorY, tier.underside - 0.004 * unit];
  const half = (PILASTER.width * unit) / 2;
  const [bayZ, bayX] = room.bayWidth;
  const sides = Math.round((z1 - z0) / bayZ);
  for (let k = SPLAY.bays; k < sides; k++) {
    const z = Math.min(z1 - half, Math.max(z0 + half, z0 + k * bayZ));
    addPilaster(list, { at: [x0, z], inward: [1, 0] }, unit, span, palette);
    addPilaster(list, { at: [x1, z], inward: [-1, 0] }, unit, span, palette);
  }
  const ends = Math.round((x1 - x0) / bayX);
  for (let k = 0; k <= ends; k++) {
    const x = Math.min(x1 - half, Math.max(x0 + half, x0 + k * bayX));
    addPilaster(list, { at: [x, z1], inward: [0, -1] }, unit, span, palette);
  }
}
