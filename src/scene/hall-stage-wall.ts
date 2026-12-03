import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The panelled wall behind the stage (design 4.5, hall). The values are parts of the hall unit.
 * The wall is the backdrop of nearly each shot, so it has real depth: pilasters with a base and a
 * capital, a stepped cornice, and a lintel over each door. The shader draws the dado, the boards,
 * the framed panels, the gilded frieze, and the doors ({@link HALL_KIND}.stageWall).
 */
export const STAGE_WALL = {
  /** The height of the panelled wall. The organ stands on its cornice. */
  height: 0.34,
  /** The height of the cornice at the top of the wall. */
  cornice: 0.03,
  /** The height of the gilded frieze under the cornice. */
  frieze: 0.04,
  /** The width and the depth of the shaft of a pilaster. */
  pilaster: { width: 0.045, depth: 0.02 },
  /** The height of the base of a pilaster. */
  base: 0.035,
  /** The height of the capital of a pilaster. */
  capital: 0.02,
  /** The door: its height, and its half width. */
  door: { height: 0.21, half: 0.055 },
} as const;

/**
 * Gives the number of bays from the middle bay of the wall to the bay of a door. The door stands
 * one bay out of the stage on each side. A narrow wall has it at the first bay.
 *
 * @param bays The number of bays of the wall.
 * @returns The number of bays from the middle bay to the bay of the door.
 */
export function stageDoorBay(bays: number): number {
  return Math.max(1, Math.floor(bays / 2) - 1);
}

/** The faces that a part on the floor and on the wall leaves out: its back and its foot. */
const ON_FLOOR: readonly BoxFace[] = ['-z', '-y'];

/** The face that a part on the wall leaves out: its back. */
const ON_WALL: readonly BoxFace[] = ['-z'];

/** A step of the cornice: the heights of its lower and upper face below the top, and its depth. */
interface CorniceStep {
  /** The distance of the lower face under the top of the wall. */
  readonly low: number;
  /** The distance of the upper face under the top of the wall. */
  readonly high: number;
  /** The distance that the step stands out from the wall. */
  readonly out: number;
  /** Tells if the step is gilded. */
  readonly gilded: boolean;
}

/** The steps of the cornice, as parts of the hall unit: each stands out more than the one below. */
const CORNICE: readonly CorniceStep[] = [
  { low: 0.03, high: 0.018, out: 0.012, gilded: false },
  { low: 0.018, high: 0.008, out: 0.024, gilded: true },
  { low: 0.008, high: 0, out: 0.04, gilded: false },
];

/**
 * Adds a box on the wall behind the stage.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param box The box: its middle x, its half width, its low and high y, and its depth from the wall.
 * @param color The linear color.
 * @param kind The kind of the faces, with the offset of a fixed face.
 * @param skip The faces to leave out.
 */
function addOnWall(
  list: TriangleList,
  room: HallRoom,
  box: readonly [x: number, half: number, low: number, high: number, depth: number],
  color: Rgb,
  kind: number,
  skip: readonly BoxFace[],
): void {
  const [x, half, low, high, depth] = box;
  const min: Vec3 = [x - half, low, room.z0];
  const max: Vec3 = [x + half, high, room.z0 + depth];
  addBox(list, min, max, color, kind, skip);
}

/**
 * Adds the relief of the wall behind the stage: the pilasters at the edges of the bays, the
 * cornice along the top, and a lintel over each door. The faces are fixed: they stand on the wall,
 * so they never hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addStageWall(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, floorY, x0, x1 } = room;
  const bay = room.bayWidth[1];
  const bays = Math.round((x1 - x0) / bay);
  const wall = STAGE_WALL;
  const top = room.stageWallTop;
  const shaft = HALL_KIND.column + FIXED_KIND;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const half = (wall.pilaster.width * unit) / 2;
  const depth = wall.pilaster.depth * unit;
  const baseTop = floorY + wall.base * unit;
  const capitalTop = top - (wall.cornice + wall.frieze) * unit;
  const capitalBottom = capitalTop - wall.capital * unit;
  const ring = 0.008 * unit;
  for (let k = 0; k <= bays; k++) {
    const x = Math.min(x1 - half, Math.max(x0 + half, x0 + k * bay));
    // The base, the shaft, the neck ring, the capital, and the slab on top.
    addOnWall(
      list,
      room,
      [x, half * 1.4, floorY, baseTop, depth * 1.4],
      palette.plaster,
      block,
      ON_FLOOR,
    );
    addOnWall(
      list,
      room,
      [x, half, baseTop, capitalBottom, depth],
      palette.plaster,
      shaft,
      ON_FLOOR,
    );
    addOnWall(
      list,
      room,
      [x, half * 1.15, capitalBottom, capitalBottom + ring, depth * 1.15],
      palette.gold,
      block,
      ON_WALL,
    );
    addOnWall(
      list,
      room,
      [x, half * 1.5, capitalBottom + ring, capitalTop - ring, depth * 1.3],
      palette.gold,
      block,
      ON_WALL,
    );
    addOnWall(
      list,
      room,
      [x, half * 1.7, capitalTop - ring, capitalTop, depth * 1.5],
      palette.plaster,
      block,
      ON_WALL,
    );
  }
  for (const step of CORNICE) {
    const color = step.gilded ? palette.gold : palette.plaster;
    const box: [number, number, number, number, number] = [
      0,
      (x1 - x0) / 2,
      top - step.low * unit,
      top - step.high * unit,
      step.out * unit,
    ];
    addOnWall(list, room, box, color, block, ON_WALL);
  }
  const doorX = stageDoorBay(bays) * bay;
  const lintel = (wall.door.half + 0.015) * unit;
  const doorTop = floorY + wall.door.height * unit;
  for (const x of [-doorX, doorX]) {
    addOnWall(
      list,
      room,
      [x, lintel, doorTop, doorTop + 0.02 * unit, 0.015 * unit],
      palette.gold,
      block,
      ON_WALL,
    );
    addOnWall(
      list,
      room,
      [x, lintel + 0.01 * unit, doorTop + 0.02 * unit, doorTop + 0.032 * unit, 0.025 * unit],
      palette.plaster,
      block,
      ON_WALL,
    );
  }
}
