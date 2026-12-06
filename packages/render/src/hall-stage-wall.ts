import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { addBox } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { PILASTER, addPilaster } from './hall-pilaster.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** The panelled wall behind the stage (design 4.5, hall), as parts of the hall unit. */
export const STAGE_WALL = {
  /** The organ stands on its cornice. */
  height: 0.34,
  cornice: 0.03,
  frieze: 0.04,
  /** The door of the wall at the audience end: its height, and its half width. */
  door: { height: 0.21, half: 0.055 },
} as const;

/** Gives the number of bays from the middle bay to a door on the wall at the audience end. */
export function stageDoorBay(bays: number): number {
  return Math.max(1, Math.floor(bays / 2) - 1);
}

const ON_WALL: readonly BoxFace[] = ['-z'];

/** `low` and `high` are distances under the top of the wall. */
interface CorniceStep {
  readonly low: number;
  readonly high: number;
  readonly out: number;
  readonly gilded: boolean;
}

/** As parts of the hall unit. */
const CORNICE: readonly CorniceStep[] = [
  { low: 0.03, high: 0.018, out: 0.012, gilded: false },
  { low: 0.018, high: 0.008, out: 0.024, gilded: true },
  { low: 0.008, high: 0, out: 0.04, gilded: false },
];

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
 * Adds the pilasters and the cornice of the wall behind the stage. The faces are fixed: they never
 * hide a player.
 */
export function addStageWall(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, floorY, x0, x1 } = room;
  const bay = room.bayWidth[1];
  const bays = Math.round((x1 - x0) / bay);
  const wall = STAGE_WALL;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const half = (PILASTER.width * unit) / 2;
  const capitalTop = room.stageWallTop - (wall.cornice + wall.frieze) * unit;
  for (let k = 0; k <= bays; k++) {
    const x = Math.min(x1 - half, Math.max(x0 + half, x0 + k * bay));
    addPilaster(list, { at: [x, room.z0], inward: [0, 1] }, unit, [floorY, capitalTop], palette);
  }
  const top = room.stageWallTop;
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
}
