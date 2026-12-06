import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { addPrism } from './hall-mesh.ts';
import type { PrismFace, TriangleList, WallFrame } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import { SPLAY } from './hall-splay.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** The pilasters on the walls (design 4.5, hall), as parts of the hall unit. */
export const PILASTER = {
  width: 0.045,
  depth: 0.02,
  base: 0.035,
  capital: 0.02,
} as const;

export interface WallSpot {
  /** The x and the z on the wall. */
  readonly at: readonly [number, number];
  /** The unit direction into the room. */
  readonly inward: readonly [number, number];
}

export function spotFrame(spot: WallSpot): WallFrame {
  return { origin: spot.at, along: [-spot.inward[1], spot.inward[0]], inward: spot.inward };
}

export function addWallBox(
  list: TriangleList,
  spot: WallSpot,
  size: readonly [half: number, depth: number],
  span: readonly [low: number, high: number],
  look: readonly [color: Rgb, kind: number, rests: boolean],
): void {
  const [half, depth] = size;
  const skip: PrismFace[] = ['back'];
  if (look[2]) {
    skip.push('bottom');
  }
  addPrism(
    list,
    spotFrame(spot),
    { s: [-half, half], d: [0, depth], y: span },
    look[0],
    look[1],
    skip,
  );
}

/**
 * Adds a pilaster on a wall. The faces are fixed ({@link FIXED_KIND}): they stand on a wall, so
 * they never hide a player.
 */
export function addPilaster(
  list: TriangleList,
  spot: WallSpot,
  unit: number,
  span: readonly [floor: number, top: number],
  palette: HallPalette,
  body: Rgb = palette.plaster,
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
  part(1.4, 1.4, [floor, baseTop], [body, block, true]);
  part(1, 1, [baseTop, capitalBottom], [body, shaft, true]);
  part(1.15, 1.15, [capitalBottom, capitalBottom + ring], [palette.gold, block, false]);
  part(1.5, 1.3, [capitalBottom + ring, top - ring], [palette.gold, block, false]);
  part(1.7, 1.5, [top - ring, top], [body, block, false]);
}

/**
 * Adds the pilasters under the lowest balcony. The corners belong to the wall behind the stage and
 * to the wall at the audience end.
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
