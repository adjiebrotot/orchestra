import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { ORGAN } from './hall-organ.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList, WallFrame } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** The slat walls at the stage end (design 4.5, hall; `docs/reference/hall-target.webp`). */
export const SPLAY = {
  /** The distance from the stage axis to the edge of the organ case, as a part of the hall unit. */
  inner: ORGAN.halfWidth + 0.015,
  /** How far each wall reaches toward the audience, in bays of the side wall. */
  bays: 2,
} as const;

/** In meters. */
export function splayDepth(room: HallRoom): number {
  return SPLAY.bays * room.bayWidth[0];
}

export interface SplayWall {
  /** The origin is at the inner end, at the edge of the organ. */
  readonly frame: WallFrame;
  /** In meters. */
  readonly length: number;
  /** In meters. */
  readonly bay: number;
}

/** Gives the two slat walls, the left one first. */
export function splayWalls(room: HallRoom): readonly SplayWall[] {
  const inner = SPLAY.inner * room.unit;
  const depth = splayDepth(room);
  const run = room.x1 - inner;
  const length = Math.hypot(run, depth);
  const bays = Math.max(1, Math.round(length / room.bayWidth[1]));
  return [-1, 1].map((side) => ({
    frame: {
      origin: [side * inner, room.z0],
      along: [(side * run) / length, depth / length],
      inward: [(-side * depth) / length, run / length],
    },
    length,
    bay: length / bays,
  }));
}

/**
 * Adds the two slat walls (design 4.5, hall). The faces are fixed: they stand at the stage end, so
 * they never hide a player.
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
    addFacing(list, corners, palette.slat, HALL_KIND.slat + FIXED_KIND, [-side, 0, 1]);
  }
}
