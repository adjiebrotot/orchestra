import type { Vec3 } from '../models/tuples.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** A tower of the organ: a group of tall pipes. */
interface OrganTower {
  /** The place of its middle across the organ, as a part of the half width. */
  readonly middle: number;
  /** Its half width, as a part of the half width of the organ. */
  readonly half: number;
  /** The height of its middle pipe, as a part of the hall unit. */
  readonly height: number;
}

/**
 * The organ on the wall behind the stage, above the choir terrace (design 4.5, hall). The values
 * are parts of the hall unit. The organ has a tower in the middle and a tower on each side, with
 * lower flats of pipes between them.
 */
export const ORGAN = {
  /** The organ spans this distance on each side of the stage axis. */
  halfWidth: 0.5,
  /** The height of the foot of the pipes above the floor. */
  base: 0.5,
  /** The width of a pipe, with the gap to the next pipe. */
  pipe: 0.036,
  /** The towers: the one in the middle, and one on each side. The flats between them are lower. */
  towers: [
    { middle: 0, half: 0.2, height: 0.62 },
    { middle: 0.62, half: 0.16, height: 0.46 },
  ] satisfies readonly OrganTower[],
  /** The height of a pipe of a flat. */
  flat: 0.3,
  /** How much shorter the outer pipe of a tower is than its middle pipe, as a part of its height. */
  taper: 0.18,
  /** The distance of the pipes from the wall. */
  depth: 0.03,
  /** The ledge under the pipes: its height, and how far it stands out from the wall. */
  ledge: { height: 0.12, depth: 0.08 },
} as const;

/** One pipe of the organ, in meters. */
export interface OrganPipe {
  /** The x of its middle. */
  readonly x: number;
  /** Its height. */
  readonly height: number;
}

/** The pipes of the organ and the width of one pipe, in meters. */
export interface OrganPipes {
  /** The width of a pipe, with the gap to the next pipe. */
  readonly width: number;
  /** The pipes, from the left. */
  readonly pipes: readonly OrganPipe[];
}

/**
 * Gives the pipes of the organ. A whole number of pipes fills the width, so that the shader finds
 * the pipe from the x of a point.
 *
 * @param unit The hall unit, in meters.
 * @returns The width of a pipe, and the pipes from the left.
 */
export function organPipes(unit: number): OrganPipes {
  const half = ORGAN.halfWidth * unit;
  const count = Math.max(1, Math.round((2 * half) / (ORGAN.pipe * unit)));
  const width = (2 * half) / count;
  const pipes: OrganPipe[] = [];
  for (let k = 0; k < count; k++) {
    const x = -half + (k + 0.5) * width;
    const t = Math.abs(x) / half;
    let height: number = ORGAN.flat;
    for (const tower of ORGAN.towers) {
      const reach = Math.abs(t - tower.middle) / tower.half;
      if (reach <= 1) {
        height = Math.max(height, tower.height * (1 - ORGAN.taper * reach));
      }
    }
    pipes.push({ x, height: height * unit });
  }
  return { width, pipes };
}

/**
 * Adds the organ (design 4.5, hall): a dark case on the wall behind the stage, a ledge, and the
 * gilded pipes in front of the case. The shader draws the shape of each pipe, so a pipe is one
 * quad.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addOrgan(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, z0 } = room;
  const half = ORGAN.halfWidth * unit;
  const base = room.floorY + ORGAN.base * unit;
  const front: Vec3 = [0, 0, 1];
  const { width, pipes } = organPipes(unit);
  const tallest = Math.max(...pipes.map((pipe) => pipe.height));
  // The case: the dark back of the pipes, with a margin above the tallest pipe.
  const margin = 0.04 * unit;
  addFacing(
    list,
    [
      [-half - margin, base - ORGAN.ledge.height * unit, z0 + 0.01 * unit],
      [half + margin, base - ORGAN.ledge.height * unit, z0 + 0.01 * unit],
      [half + margin, base + tallest + margin, z0 + 0.01 * unit],
      [-half - margin, base + tallest + margin, z0 + 0.01 * unit],
    ],
    palette.dark,
    HALL_KIND.organCase,
    front,
  );
  // The ledge under the pipes: its front, and its top.
  const ledgeZ = z0 + ORGAN.ledge.depth * unit;
  const ledgeLow = base - ORGAN.ledge.height * unit;
  addFacing(
    list,
    [
      [-half - margin, ledgeLow, ledgeZ],
      [half + margin, ledgeLow, ledgeZ],
      [half + margin, base, ledgeZ],
      [-half - margin, base, ledgeZ],
    ],
    palette.wood,
    HALL_KIND.organCase,
    front,
  );
  addFacing(
    list,
    [
      [-half - margin, base, z0 + 0.01 * unit],
      [half + margin, base, z0 + 0.01 * unit],
      [half + margin, base, ledgeZ],
      [-half - margin, base, ledgeZ],
    ],
    palette.gold,
    HALL_KIND.rail,
    [0, 1, 0],
  );
  const pipeZ = z0 + ORGAN.depth * unit;
  for (const pipe of pipes) {
    const x0 = pipe.x - width / 2;
    const x1 = pipe.x + width / 2;
    addFacing(
      list,
      [
        [x0, base, pipeZ],
        [x1, base, pipeZ],
        [x1, base + pipe.height, pipeZ],
        [x0, base + pipe.height, pipeZ],
      ],
      palette.gold,
      HALL_KIND.pipe,
      front,
    );
  }
}
