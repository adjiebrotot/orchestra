import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { RoomPlane, ShotRoom } from '@pawchestra/core/shots/room.ts';

/**
 * The room of the wood hall (design 4.5, wood hall), in hall units ({@link woodHallUnit}) from the
 * stage center. The plan is an egg: two half ellipses that meet at the widest place. The stage
 * stands in the short half at -z, and the audience sits in the long half at +z. The first download
 * holds this module, because the camera and the haze of each frame read it. The lazy modules
 * `wood-hall*.ts` build the room around it.
 */
export const WOOD_ROOM = {
  /** In meters, so that a small stage still stands in a large hall. */
  minUnit: 9,
  /** The middle of the plan, in front of the stage center (+z). */
  centerZ: 0.35,
  halfWidth: 1,
  /** From the middle of the plan to the stage end, and to the audience end. */
  reach: [1.05, 2.15],
  /**
   * The top of the camera room above the stage top. Each form below it stands outside the plan
   * scale 1, and the default view of a wide window stands below it.
   */
  top: 1.05,
  /** The count of flat walls of the camera room. With 16, a corner stands 2% beyond the plan. */
  walls: 16,
  /** In meters (design 5.6). */
  cameraMargin: 0.5,
  /** The plan scale of the plaster wall behind the shells. */
  wall: 1.68,
  /** The height of the top of the plaster dome above the stage top. */
  dome: 1.75,
  /** The part of the wall around the stage end that is smooth dark wood, on each side, from 0 to 0.5. */
  slatShare: 0.2,
} as const;

/**
 * The tiers behind the stage (`WOOD_TIERS` of `wood-hall-tiers.ts`): their count, the plan scale
 * that each tier adds, and the rise of each tier in hall units. The first download holds them,
 * because the stage dressing stands on the gallery behind the tiers.
 */
export const WOOD_GALLERY = { tiers: 3, depth: 0.055, rise: 0.022 } as const;

/** In meters. */
export function woodHallUnit(stageSide: number): number {
  return Math.max(stageSide, WOOD_ROOM.minUnit);
}

/**
 * Gives the x and the z of a point of the plan, in hall units. `angle` is in radians around the
 * middle of the plan, from the stage end (-z) toward +x. `scale` is 1 on the wall of the camera
 * room, and more than 1 behind it.
 */
export function planPoint(angle: number, scale: number): [number, number] {
  const cos = Math.cos(angle);
  const depth = cos >= 0 ? WOOD_ROOM.reach[0] : WOOD_ROOM.reach[1];
  return [scale * WOOD_ROOM.halfWidth * Math.sin(angle), WOOD_ROOM.centerZ - scale * depth * cos];
}

/** Gives the unit normal of the plan at `angle` (in radians), away from the room. */
export function planNormal(angle: number): [number, number] {
  const cos = Math.cos(angle);
  const depth = cos >= 0 ? WOOD_ROOM.reach[0] : WOOD_ROOM.reach[1];
  const x = Math.sin(angle) / WOOD_ROOM.halfWidth;
  const z = -cos / depth;
  const length = Math.hypot(x, z);
  return [x / length, z / length];
}

/**
 * The space in which a camera stands in the wood hall (design 5.6), with `stageSide` in meters:
 * flat walls that touch the plan at the scale 1, moved in by `WOOD_ROOM.cameraMargin`. Each shell
 * stands at a larger scale, so no camera stands in a shell. The floor has no margin, because the
 * wide views look at a target a little under the stage top.
 */
export function woodHallCameraRoom(stageSide: number): ShotRoom {
  const unit = woodHallUnit(stageSide);
  const margin = WOOD_ROOM.cameraMargin;
  const planes: RoomPlane[] = [
    [0, -1, 0, STAGE_THICKNESS],
    [0, 1, 0, WOOD_ROOM.top * unit - margin],
  ];
  for (let k = 0; k < WOOD_ROOM.walls; k++) {
    const angle = (2 * Math.PI * k) / WOOD_ROOM.walls;
    const [x, z] = planPoint(angle, 1);
    const [nx, nz] = planNormal(angle);
    planes.push([nx, 0, nz, (nx * x + nz * z) * unit - margin]);
  }
  return { planes };
}

/** Gives the low corner and the high corner of the room for the room haze, in meters. */
export function woodHallBox(stageSide: number): readonly [Vec3, Vec3] {
  const unit = woodHallUnit(stageSide);
  const { wall, halfWidth, centerZ, reach, dome } = WOOD_ROOM;
  return [
    [-wall * halfWidth * unit, -STAGE_THICKNESS, (centerZ - wall * reach[0]) * unit],
    [wall * halfWidth * unit, dome * unit, (centerZ + wall * reach[1]) * unit],
  ];
}
