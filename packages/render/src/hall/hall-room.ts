import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { StageFront } from './hall-front.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND } from './hall-shader.ts';

/** One balcony tier of the room, in meters. */
export interface HallTier {
  readonly floor: number;
  readonly underside: number;
  readonly rail: number;
  readonly depth: number;
}

/**
 * The plan of the room in meters (design 4.5, hall). The stage stands at `z0`, and the audience
 * side is at +z.
 */
export interface HallRoom {
  /** The hall unit `h`, in meters. */
  readonly unit: number;
  readonly floorY: number;
  readonly top: number;
  readonly stageWallTop: number;
  readonly x0: number;
  readonly x1: number;
  readonly z0: number;
  readonly z1: number;
  readonly front: StageFront;
  /** From the lowest. */
  readonly tiers: readonly HallTier[];
  /**
   * Along z on the side walls, and along x on the walls at the ends. Each wall holds an odd number
   * of bays, so that the middle bay of a wall stands at its middle.
   */
  readonly bayWidth: readonly [number, number];
}

/** The linear colors of the shell. */
export interface HallPalette {
  readonly wood: Rgb;
  readonly gold: Rgb;
  readonly fabric: Rgb;
  readonly dark: Rgb;
  readonly plaster: Rgb;
  /** The light wood of the panelled wall behind the stage. */
  readonly shell: Rgb;
  readonly caseWood: Rgb;
  readonly slat: Rgb;
}

export function oddBays(length: number, bay: number): number {
  return Math.max(1, 2 * Math.round((length / bay - 1) / 2) + 1);
}

export function roomCenter(room: HallRoom): readonly [number, number] {
  return [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2];
}

/**
 * Adds the four walls of the room, each as one quad. The shader draws the pilasters, the panels,
 * and the windows from the world position.
 */
export function addWalls(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { x0, x1, z0, z1, floorY, top } = room;
  const wall = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, facing: Vec3): void => {
    addFacing(list, [a, b, c, d], palette.wood, HALL_KIND.wall, facing);
  };
  const panelTop = room.stageWallTop;
  addFacing(
    list,
    [
      [x0, floorY, z0],
      [x1, floorY, z0],
      [x1, panelTop, z0],
      [x0, panelTop, z0],
    ],
    palette.wood,
    HALL_KIND.stageWall,
    [0, 0, 1],
  );
  wall([x0, panelTop, z0], [x1, panelTop, z0], [x1, top, z0], [x0, top, z0], [0, 0, 1]);
  wall([x0, floorY, z1], [x1, floorY, z1], [x1, top, z1], [x0, top, z1], [0, 0, -1]);
  wall([x0, floorY, z0], [x0, floorY, z1], [x0, top, z1], [x0, top, z0], [1, 0, 0]);
  wall([x1, floorY, z0], [x1, floorY, z1], [x1, top, z1], [x1, top, z0], [-1, 0, 0]);
}
