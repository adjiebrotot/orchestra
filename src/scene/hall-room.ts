import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import type { StageFront } from './hall-front.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND } from './hall-shader.ts';

/** One balcony tier of the room, in meters. */
export interface HallTier {
  /** The height of the floor of the balcony: the top of the slab, where the seats stand. */
  readonly floor: number;
  /** The height of the underside of the balcony slab. */
  readonly underside: number;
  /** The height of the top of the rail. */
  readonly rail: number;
  /** The depth of the balcony from its wall. */
  readonly depth: number;
}

/**
 * The plan of the room in meters (design 4.5, hall). The room is a box: the stage stands at the
 * wall at `z0`, and the audience side is at +z. Each geometry builder of the hall reads this plan,
 * so no builder holds a value of the form of the room.
 */
export interface HallRoom {
  /** The hall unit `h`, in meters. */
  readonly unit: number;
  /** The height of the floor. */
  readonly floorY: number;
  /** The height of the ceiling. */
  readonly top: number;
  /** The height of the top of the panelled wall behind the stage. */
  readonly stageWallTop: number;
  /** The x of the inner face of the left wall. */
  readonly x0: number;
  /** The x of the inner face of the right wall. */
  readonly x1: number;
  /** The z of the inner face of the wall behind the stage. */
  readonly z0: number;
  /** The z of the inner face of the wall at the audience end. */
  readonly z1: number;
  /**
   * The front edge of the stage: an arc that bulges toward the audience ({@link StageFront}). The
   * stage fills the room from its side walls and from the wall behind it to this edge, and the
   * stalls start in front of it.
   */
  readonly front: StageFront;
  /** The balcony tiers, from the lowest. */
  readonly tiers: readonly HallTier[];
  /**
   * The width of a bay of the wall, in meters: along z on the side walls, and along x on the
   * walls at the ends. Each wall holds a whole and odd number of bays, so that the middle bay of
   * a wall stands at its middle.
   */
  readonly bayWidth: readonly [number, number];
}

/** The linear colors of the shell. */
export interface HallPalette {
  /** The dark wood of the walls. */
  readonly wood: Rgb;
  /** The gilded edges, frames, and pipes. */
  readonly gold: Rgb;
  /** The cloth of the seats. */
  readonly fabric: Rgb;
  /** The dark underside of a balcony. */
  readonly dark: Rgb;
  /** The cream plaster of the walls and the pilasters. */
  readonly plaster: Rgb;
  /** The light wood of the panelled wall behind the stage. */
  readonly shell: Rgb;
  /** The deep red brown wood of the lower pilasters, of the box caps, and of the stage front. */
  readonly caseWood: Rgb;
  /** The rich orange brown wood of the slats of the slat walls at the stage end. */
  readonly slat: Rgb;
}

/**
 * Gives the odd whole number of bays nearest to a length.
 *
 * @param length The length of the wall, in meters.
 * @param bay The wanted width of a bay, in meters.
 * @returns The number of bays: 1 or more, and odd.
 */
export function oddBays(length: number, bay: number): number {
  return Math.max(1, 2 * Math.round((length / bay - 1) / 2) + 1);
}

/**
 * Gives the middle of the room on the floor.
 *
 * @param room The plan.
 * @returns The x and the z of the middle.
 */
export function roomCenter(room: HallRoom): readonly [number, number] {
  return [(room.x0 + room.x1) / 2, (room.z0 + room.z1) / 2];
}

/**
 * Adds the four walls of the room, each as one quad that turns into the room. The shader draws
 * the pilasters, the panels, and the windows from the world position, so a wall needs no more
 * triangles.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addWalls(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { x0, x1, z0, z1, floorY, top } = room;
  const wall = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, facing: Vec3): void => {
    addFacing(list, [a, b, c, d], palette.wood, HALL_KIND.wall, facing);
  };
  // The wall behind the stage has a panelled part at the foot, and the crown of the room above it.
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
  addFacing(
    list,
    [
      [x0, panelTop, z0],
      [x1, panelTop, z0],
      [x1, top, z0],
      [x0, top, z0],
    ],
    palette.wood,
    HALL_KIND.crown,
    [0, 0, 1],
  );
  wall([x0, floorY, z1], [x1, floorY, z1], [x1, top, z1], [x0, top, z1], [0, 0, -1]);
  wall([x0, floorY, z0], [x0, floorY, z1], [x0, top, z1], [x0, top, z0], [1, 0, 0]);
  wall([x1, floorY, z0], [x1, floorY, z1], [x1, top, z1], [x1, top, z0], [-1, 0, 0]);
}
