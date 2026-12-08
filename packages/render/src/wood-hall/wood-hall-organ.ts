import { MathUtils } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { loftSurface } from './wood-hall-loft.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';
import { planNormal, planPoint } from './wood-hall-room.ts';
import { galleryHeight } from './wood-hall-tiers.ts';

/**
 * A group of pipes of the front of the organ. The pipes stand at an equal space, and their lengths
 * fall from the middle of the group to its two edges. An angle is in degrees around the middle of
 * the plan. A length is in hall units, so the organ keeps its size against the room.
 */
export interface OrganGroup {
  /** The middle of the group, in degrees from the middle of the front. */
  readonly center: number;
  /** Half of the width of the group, in degrees. */
  readonly half: number;
  readonly pipes: number;
  /** The length of a pipe at the edge of the group, and the length at its middle. */
  readonly length: readonly [edge: number, middle: number];
  /** The exponent of the cosine arch that the lengths follow from the middle to the edges. */
  readonly slope: number;
  /** The radius of a pipe, as a part of the space of one pipe. */
  readonly radius: number;
  /** The brightness of the metal of the group, as a factor. */
  readonly tone: number;
}

/**
 * The organ of the wood hall (design 4.5, wood hall): a wide fan of tin pipes that stands on the
 * gallery floor, high behind the stage, in front of a wall of slats. A middle fan of many thin pipes
 * stands between two flanks of tall, thick pipes.
 */
export const WOOD_ORGAN = {
  /** The plan scale of the line of the pipes. */
  reach: 1.33,
  /** The middle fan. */
  fan: { center: 0, half: 8, pipes: 45, length: [0.17, 0.34], slope: 0.8, radius: 0.38, tone: 1 },
  /** The flank on the right side. The flank on the left side is its mirror image. */
  flank: {
    center: 15.8,
    half: 7.8,
    pipes: 18,
    length: [0.4, 0.58],
    slope: 1,
    radius: 0.36,
    tone: 0.8,
  },
  /** The change of the length of a pipe in a run of `group` pipes. */
  ripple: 0.014,
  group: 7,
  /** The foot and the top of the mouth of a pipe above its foot. */
  mouth: [0.022, 0.028],
} as const;

/** The groups of the organ from the left to the right. */
export const ORGAN_GROUPS: readonly OrganGroup[] = [
  { ...WOOD_ORGAN.flank, center: -WOOD_ORGAN.flank.center },
  WOOD_ORGAN.fan,
  WOOD_ORGAN.flank,
];

/** Half of the width of the whole front, in degrees. */
export const ORGAN_HALF_SPAN = Math.max(...ORGAN_GROUPS.map((g) => Math.abs(g.center) + g.half));

/** The wall of slats at the base of the organ, with a wave for its top edge. */
export const WOOD_ORGAN_BASE = {
  /** The plan scale of the wall: a little before the pipes. */
  reach: 1.3,
  /** The height of the wave at its lowest and at its highest point above the gallery, in hall units. */
  height: [0.0275, 0.063],
  /** The count of crests along the wall. */
  waves: 2,
  /** How far the wall goes past the pipes on each side, in degrees. */
  extra: 4,
} as const;

/** The dark wall right behind the pipes, so a dark gap shows between them. */
export const WOOD_ORGAN_BACK = {
  /** The plan scale of the wall: between the pipes and the wall of slats. */
  reach: 1.39,
  /** How far the wall goes past the pipes on each side, in degrees. */
  extra: 1,
  /** How far the wall goes above the longest pipe, in hall units. */
  over: 0.05,
  /** How far the dark part of the wall goes above the pipe at each angle, in hall units. */
  margin: 0.012,
  /** The light share of the lit wall above the dark part, at its foot and at its top. */
  shares: [0.2, 0.4],
} as const;

/** The wall of slats behind the pipes: the bright field of slats around the organ. */
export const WOOD_ORGAN_CASE = {
  /** The plan scale of the wall: behind the pipes. */
  reach: 1.41,
  /** Half of the width of the wall, in degrees. */
  halfSpan: 26,
  /** The height of its top above the stage top, in hall units. */
  top: 0.8,
  /** The count of cells along its width and along its height. */
  cells: [32, 4],
} as const;

/** One pipe of the organ, in meters. */
export interface OrganPipe {
  /** The middle of its foot. */
  readonly foot: Vec3;
  readonly radius: number;
  readonly length: number;
  /** The brightness of the metal, as a factor. */
  readonly tone: number;
  /** The unit direction from the pipe into the room, as an x and a z. */
  readonly toRoom: readonly [number, number];
}

/** Gives the pipes of the front from -x to +x, with `unit` in meters. */
export function organPipes(unit: number): OrganPipe[] {
  const organ = WOOD_ORGAN;
  const pipes: OrganPipe[] = [];
  for (const group of ORGAN_GROUPS) {
    const space = (2 * group.half * MathUtils.DEG2RAD * organ.reach * unit) / group.pipes;
    for (let k = 0; k < group.pipes; k++) {
      const across = ((k + 0.5) / group.pipes) * 2 - 1;
      const angle = (group.center + across * group.half) * MathUtils.DEG2RAD;
      const ripple = ((k % organ.group) / (organ.group - 1) - 0.5) * organ.ripple;
      const [x, z] = planPoint(angle, organ.reach);
      const [nx, nz] = planNormal(angle);
      pipes.push({
        foot: [x * unit, galleryHeight(unit), z * unit],
        radius: space * group.radius,
        tone: group.tone,
        length:
          (group.length[0] +
            (group.length[1] - group.length[0]) * Math.cos((Math.PI / 2) * across) ** group.slope +
            ripple) *
          unit,
        toRoom: [-nx, -nz],
      });
    }
  }
  return pipes;
}

/** How far the grid of a pipe goes around it from the side of the room, in radians. */
const PIPE_TURN = 1.75;

/**
 * Gives the half of a pipe that shows to the room, as a grid. The first value of its `uvs` goes
 * from -1 to 1 around the pipe, and the second is the height above the foot in meters.
 */
export function pipeGrid(pipe: OrganPipe): SurfaceGrid {
  const [fx, fz] = pipe.toRoom;
  const grid = loftSurface(
    (s, t) => {
      const turn = (2 * s - 1) * PIPE_TURN;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      return [
        pipe.foot[0] + pipe.radius * (fx * cos - fz * sin),
        pipe.foot[1] + pipe.length * t,
        pipe.foot[2] + pipe.radius * (fz * cos + fx * sin),
      ];
    },
    6,
    1,
    [pipe.foot[0] + fx * 100, pipe.foot[1], pipe.foot[2] + fz * 100],
  );
  const width = grid.columns + 1;
  for (let k = 0; k < width * 2; k++) {
    grid.uvs[k * 2] = ((k % width) / grid.columns) * 2 - 1;
    grid.uvs[k * 2 + 1] = k < width ? 0 : pipe.length;
  }
  return grid;
}

/** Gives the wall at the base of the organ as a grid, with `unit` in meters. */
export function organBaseGrid(unit: number): SurfaceGrid {
  const base = WOOD_ORGAN_BASE;
  const half = (ORGAN_HALF_SPAN + base.extra) * MathUtils.DEG2RAD;
  return loftSurface(
    (s, t) => {
      const wave = 0.5 + 0.5 * Math.sin(2 * Math.PI * (base.waves * s + 0.25));
      const height = (base.height[0] + (base.height[1] - base.height[0]) * wave) * unit;
      const [x, z] = planPoint((2 * s - 1) * half, base.reach);
      return [x * unit, galleryHeight(unit) + t * height, z * unit];
    },
    64,
    1,
    [0, 0, 100 * unit],
  );
}

/** Gives the wall behind the pipes as a grid, with `unit` in meters. */
export function organCaseGrid(unit: number): SurfaceGrid {
  const wall = WOOD_ORGAN_CASE;
  const half = wall.halfSpan * MathUtils.DEG2RAD;
  const floor = galleryHeight(unit);
  return loftSurface(
    (s, t) => {
      const [x, z] = planPoint((2 * s - 1) * half, wall.reach);
      return [x * unit, floor + (wall.top * unit - floor) * t, z * unit];
    },
    wall.cells[0],
    wall.cells[1],
    [0, 0, 100 * unit],
  );
}

/** The count of cells along the walls behind the pipes. */
const BACK_COLUMNS = 64;

/** Gives the height of the longest pipe at an angle in degrees, in meters, with `unit` in meters. */
function pipeEnvelope(angle: number, unit: number): number {
  const organ = WOOD_ORGAN;
  let height = 0;
  for (const group of ORGAN_GROUPS) {
    const across = Math.min(Math.abs(angle - group.center) / group.half, 1);
    const length =
      group.length[0] +
      (group.length[1] - group.length[0]) * Math.cos((Math.PI / 2) * across) ** group.slope;
    height = Math.max(height, length + organ.ripple / 2);
  }
  return height * unit;
}

/**
 * Gives a wall behind the pipes as a grid, with `unit` in meters. The `gap` wall goes up to a
 * little above the longest pipe at each angle, so a dark gap shows between the pipes. The `above`
 * wall goes from there up to the top of the organ.
 */
export function organBackGrid(unit: number, part: 'gap' | 'above'): SurfaceGrid {
  const wall = WOOD_ORGAN_BACK;
  const span = ORGAN_HALF_SPAN + wall.extra;
  const floor = galleryHeight(unit);
  const top = Math.max(...organPipes(unit).map((pipe) => pipe.length)) + wall.over * unit;
  return loftSurface(
    (s, t) => {
      const angle = (2 * s - 1) * span;
      const [x, z] = planPoint(angle * MathUtils.DEG2RAD, wall.reach);
      const edge = Math.min(pipeEnvelope(angle, unit) + wall.margin * unit, top);
      const height = part === 'gap' ? edge * t : edge + (top - edge) * t;
      return [x * unit, floor + height, z * unit];
    },
    BACK_COLUMNS,
    1,
    [0, 0, 100 * unit],
  );
}
