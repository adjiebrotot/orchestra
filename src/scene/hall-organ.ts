import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** One arched bay of the organ: a group of pipes under a round arch. */
interface OrganBay {
  /** The number of pipes of the bay. */
  readonly pipes: number;
  /** The change of the length from one pipe to the next, as a part of the length. */
  readonly stagger: number;
  /** The height of the springing of the arch above the foot of the pipes, as a part of the hall unit. */
  readonly spring: number;
}

/**
 * The organ on the wall behind the stage (design 4.5, hall), as the organ of
 * `docs/reference/hall-target.webp`: a case of warm wood with gilded pipes in arched bays. The
 * values are parts of the hall unit. The bays go from the left: a flat, a tower, the large middle
 * bay, a tower, and a flat. The bays at the sides are lower than the middle bay.
 */
export const ORGAN = {
  /** The organ spans this distance on each side of the stage axis. */
  halfWidth: 0.405,
  /** The height of the foot of the pipes above the floor. */
  base: 0.4,
  /** The width of a pipe, with the gap to the next pipe. The bays hold a whole number of pipes. */
  pipe: 0.018,
  /**
   * The bays of the right half, from the middle outward. The left half mirrors them. The pipes of
   * a tower and of a flat have lengths that step down and up, as the front pipes of a real organ.
   */
  bays: [
    { pipes: 6, spring: 0.36, stagger: 0.12 },
    { pipes: 9, spring: 0.28, stagger: 0.1 },
  ] satisfies readonly OrganBay[],
  /**
   * The number of pipes of the middle bay. It is odd, so that a pipe stands on the stage axis. Its
   * pipes follow the arch of the bay.
   */
  middle: { pipes: 15, spring: 0.46, stagger: 0 },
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

/** A bay of the case, in meters across the organ from its middle. */
interface BayPlace {
  /** The x of the left edge, from the stage axis. */
  readonly from: number;
  /** The x of the right edge. */
  readonly to: number;
  /** The height of the springing of the arch above the foot of the pipes. */
  readonly spring: number;
  /** The change of the length from one pipe to the next, as a part of the length. */
  readonly stagger: number;
}

/** The part of the stagger that each pipe of a repeat of four takes: long, short, shorter, short. */
const STAGGER_STEPS = [0, 0.5, 1, 0.5] as const;

/** The number of segments of the curve of an arch. */
const ARCH_STEPS = 8;

/**
 * Gives the bays of the case from the left, with their edges on the grid of the pipes.
 *
 * @param unit The hall unit, in meters.
 * @returns The bays.
 */
function bayPlaces(unit: number): readonly BayPlace[] {
  const width = ORGAN.pipe * unit;
  const sides: readonly OrganBay[] = ORGAN.bays;
  const order: readonly OrganBay[] = [...sides.toReversed(), ORGAN.middle, ...sides];
  const total = order.reduce((sum, bay) => sum + bay.pipes, 0);
  const places: BayPlace[] = [];
  let at = (-total * width) / 2;
  for (const bay of order) {
    places.push({
      from: at,
      to: at + bay.pipes * width,
      spring: bay.spring * unit,
      stagger: bay.stagger,
    });
    at += bay.pipes * width;
  }
  return places;
}

/**
 * Gives the height of the top of an arch of a bay at a place across it.
 *
 * @param bay The bay.
 * @param x The x of the place.
 * @returns The height above the foot of the pipes.
 */
function archHeight(bay: BayPlace, x: number): number {
  const radius = (bay.to - bay.from) / 2;
  const across = x - (bay.from + bay.to) / 2;
  return bay.spring + Math.sqrt(Math.max(0, radius * radius - across * across));
}

/**
 * Gives the pipes of the organ. A whole number of pipes fills the width, so that the shader finds
 * the pipe from the x of a point. The top of a pipe follows the round arch of its bay.
 *
 * @param unit The hall unit, in meters.
 * @returns The width of a pipe, and the pipes from the left.
 */
export function organPipes(unit: number): OrganPipes {
  const width = ORGAN.pipe * unit;
  const pipes: OrganPipe[] = [];
  for (const bay of bayPlaces(unit)) {
    const count = Math.round((bay.to - bay.from) / width);
    for (let k = 0; k < count; k++) {
      const x = bay.from + (k + 0.5) * width;
      const short = STAGGER_STEPS[k % STAGGER_STEPS.length] ?? 0;
      pipes.push({ x, height: archHeight(bay, x) * 0.96 * (1 - bay.stagger * short) });
    }
  }
  return { width, pipes };
}

/** The post of the case between two bays: its half width, and how far it stands out of the wall. */
const POST = { half: 0.012, depth: 0.05 } as const;

/** The cornice over a bay: its height, and how far it stands out of the wall. */
const CASE_CORNICE = { height: 0.016, depth: 0.055 } as const;

/** The gilded fillet on the cornice: its height. */
const CASE_FILLET = 0.005;

/** The ornament of the middle bay: the height of its pediment, and its extra width on each side. */
const CASE_PEDIMENT = { height: 0.05, extra: 0.01 } as const;

/**
 * Adds the organ (design 4.5, hall): a case of warm wood on the wall behind the stage, with an
 * arched bay for each group of pipes. A bay has a dark back, wooden spandrels in the corners of its
 * arch, and a cornice of wood with a gilded fillet. A post of wood stands between two bays. A
 * ledge of wood with panels stands under the pipes, and the gilded pipes stand in front of the
 * back. The shader draws the shape of each pipe, so a pipe is one quad.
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
  const margin = 0.012 * unit;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const gilt = HALL_KIND.gilt + FIXED_KIND;
  const ledgeLow = base - ORGAN.ledge.height * unit;
  const [woodR, woodG, woodB] = palette.caseWood;
  const back: Rgb = [woodR * 0.18, woodG * 0.18, woodB * 0.18];
  const backZ = z0 + 0.01 * unit;
  const spandrelZ = z0 + 0.016 * unit;
  const bays = bayPlaces(unit);
  for (const bay of bays) {
    const radius = (bay.to - bay.from) / 2;
    const middle = (bay.from + bay.to) / 2;
    const spring = base + bay.spring;
    const top = spring + radius;
    addFacing(
      list,
      [
        [bay.from, ledgeLow, backZ],
        [bay.to, ledgeLow, backZ],
        [bay.to, top, backZ],
        [bay.from, top, backZ],
      ],
      back,
      HALL_KIND.organCase,
      front,
    );
    // The two spandrels: the part of the bay between the arch and the corner of the top.
    for (const side of [-1, 1]) {
      const edge = side < 0 ? bay.from : bay.to;
      const curve: Vec3[] = Array.from({ length: ARCH_STEPS + 1 }, (_, i) => {
        const angle = (i / ARCH_STEPS) * (Math.PI / 2);
        return [
          middle + side * radius * Math.cos(angle),
          spring + radius * Math.sin(angle),
          spandrelZ,
        ];
      });
      const corner: Vec3 = [edge, top, spandrelZ];
      for (let i = 0; i < ARCH_STEPS; i++) {
        const a = curve[i] ?? corner;
        const b = curve[i + 1] ?? corner;
        const tri: [Vec3, Vec3, Vec3] = side < 0 ? [a, b, corner] : [a, corner, b];
        list.add(tri, palette.caseWood, [middle, z0], HALL_KIND.organCase, [0, 0, 0]);
      }
    }
    // The cornice over the bay, with a gilded fillet on it.
    const cornice = CASE_CORNICE;
    const min: Vec3 = [bay.from - POST.half * unit, top, z0];
    const max: Vec3 = [
      bay.to + POST.half * unit,
      top + cornice.height * unit,
      z0 + cornice.depth * unit,
    ];
    addBox(list, min, max, palette.caseWood, block, ['-z', '-y']);
    addBox(
      list,
      [min[0], max[1], z0],
      [max[0], max[1] + CASE_FILLET * unit, z0 + (cornice.depth + 0.004) * unit],
      palette.gold,
      gilt,
      ['-z', '-y'],
    );
  }
  // A post at each edge of a bay, as tall as the taller bay beside it.
  const edges = [bays[0]?.from ?? -half, ...bays.map((bay) => bay.to)];
  const tops = bays.map((bay) => base + bay.spring + (bay.to - bay.from) / 2);
  for (const [k, x] of edges.entries()) {
    const height = Math.max(tops[k - 1] ?? 0, tops[k] ?? 0);
    const min: Vec3 = [x - POST.half * unit, ledgeLow, z0];
    const max: Vec3 = [x + POST.half * unit, height + margin, z0 + POST.depth * unit];
    addBox(list, min, max, palette.caseWood, block, ['-z', '-y']);
  }
  // The pediment over the cornice of the middle bay.
  const middleBay = bays.find((bay) => bay.from < 0 && bay.to > 0);
  const topMiddle =
    base +
    (middleBay?.spring ?? 0) +
    ((middleBay?.to ?? 0) - (middleBay?.from ?? 0)) / 2 +
    (CASE_CORNICE.height + CASE_FILLET) * unit;
  const reach = (middleBay?.to ?? 0) + CASE_PEDIMENT.extra * unit;
  const pedimentZ = z0 + CASE_CORNICE.depth * unit + 0.006 * unit;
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
    palette.caseWood,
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
