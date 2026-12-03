import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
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
 * The organ on the wall behind the stage (design 4.5, hall). The values
 * are parts of the hall unit. The organ has a tower in the middle and a tower on each side, with
 * lower flats of pipes between them.
 */
export const ORGAN = {
  /** The organ spans this distance on each side of the stage axis. */
  halfWidth: 0.5,
  /** The height of the foot of the pipes above the floor. */
  base: 0.46,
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

/** The width of a part of the case that stands out of the wall: a post between two groups. */
const POST = { half: 0.01, depth: 0.045 } as const;

/** The height of the cornice on a group of pipes, and how far it stands out from the wall. */
const CASE_CORNICE = { height: 0.014, depth: 0.05 } as const;

/** The height of the pediment over the middle tower, and its extra width at each side. */
const CASE_PEDIMENT = { height: 0.07, extra: 0.012 } as const;

/** A group of pipes of the case: from `from` to `to` across the organ, as parts of its half width. */
interface CaseGroup {
  /** The least and the largest place across the organ, as a part of the half width. */
  readonly span: readonly [from: number, to: number];
  /** The height of the group, as a part of the hall unit. */
  readonly height: number;
}

/**
 * Gives the groups of the case from the left: the towers of {@link ORGAN}.towers, and a flat in
 * each gap between two towers and at each end.
 *
 * @returns The groups.
 */
function caseGroups(): readonly CaseGroup[] {
  const towers: CaseGroup[] = [];
  for (const tower of ORGAN.towers) {
    for (const sign of tower.middle > 0 ? [-1, 1] : [1]) {
      const middle = sign * tower.middle;
      towers.push({ span: [middle - tower.half, middle + tower.half], height: tower.height });
    }
  }
  const sorted = towers.toSorted((a, b) => a.span[0] - b.span[0]);
  const groups: CaseGroup[] = [];
  let at = -1;
  for (const tower of sorted) {
    if (tower.span[0] > at) {
      groups.push({ span: [at, tower.span[0]], height: ORGAN.flat });
    }
    groups.push(tower);
    at = tower.span[1];
  }
  if (at < 1) {
    groups.push({ span: [at, 1], height: ORGAN.flat });
  }
  return groups;
}

/**
 * Adds the organ (design 4.5, hall): a case of gilded posts, cornices, and a pediment on the wall
 * behind the stage, a ledge, and the gilded pipes in front of a dark back. The back and the posts
 * follow the towers, so the case has the form of the organ and no dark block above its flats. The
 * shader draws the shape of each pipe, so a pipe is one quad.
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
  const margin = 0.04 * unit;
  const gilt = HALL_KIND.gilt + FIXED_KIND;
  const ledgeLow = base - ORGAN.ledge.height * unit;
  const [shellR, shellG, shellB] = palette.shell;
  const back: Rgb = [shellR * 0.28, shellG * 0.28, shellB * 0.28];
  const groups = caseGroups();
  // The back of each group: a dark panel with a margin above its tallest pipe, and a cornice.
  for (const group of groups) {
    const [x0, x1] = [group.span[0] * half, group.span[1] * half];
    const top = base + group.height * unit + margin;
    addFacing(
      list,
      [
        [x0, ledgeLow, z0 + 0.01 * unit],
        [x1, ledgeLow, z0 + 0.01 * unit],
        [x1, top, z0 + 0.01 * unit],
        [x0, top, z0 + 0.01 * unit],
      ],
      back,
      HALL_KIND.organCase,
      front,
    );
    const cornice = CASE_CORNICE;
    const min: Vec3 = [x0 - POST.half * unit, top, z0];
    const max: Vec3 = [
      x1 + POST.half * unit,
      top + cornice.height * unit,
      z0 + cornice.depth * unit,
    ];
    addBox(list, min, max, palette.gold, gilt, ['-z', '-y']);
  }
  // A post at each end of a group, as tall as the taller group beside it.
  const edges = [groups[0]?.span[0] ?? -1, ...groups.map((group) => group.span[1])];
  for (const [k, edge] of edges.entries()) {
    const height = Math.max(groups[k - 1]?.height ?? 0, groups[k]?.height ?? 0);
    const x = edge * half;
    const min: Vec3 = [x - POST.half * unit, ledgeLow, z0];
    const max: Vec3 = [x + POST.half * unit, base + height * unit + margin, z0 + POST.depth * unit];
    addBox(list, min, max, palette.gold, gilt, ['-z', '-y']);
  }
  // The pediment over the cornice of the middle tower.
  const middle = groups.find((group) => group.span[0] < 0 && group.span[1] > 0);
  const topMiddle = base + (middle?.height ?? 0) * unit + margin + CASE_CORNICE.height * unit;
  const reach = (middle?.span[1] ?? 0) * half + CASE_PEDIMENT.extra * unit;
  const pedimentZ = z0 + CASE_CORNICE.depth * unit + 0.002 * unit;
  list.add(
    [
      [-reach, topMiddle, pedimentZ],
      [reach, topMiddle, pedimentZ],
      [0, topMiddle + CASE_PEDIMENT.height * unit, pedimentZ],
    ],
    palette.gold,
    [0, z0],
    gilt,
    [0, 0, 1],
  );
  // The ledge under the pipes: its front, and its top.
  const ledgeZ = z0 + ORGAN.ledge.depth * unit;
  addFacing(
    list,
    [
      [-half - margin, ledgeLow, ledgeZ],
      [half + margin, ledgeLow, ledgeZ],
      [half + margin, base, ledgeZ],
      [-half - margin, base, ledgeZ],
    ],
    palette.shell,
    HALL_KIND.ledge,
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
