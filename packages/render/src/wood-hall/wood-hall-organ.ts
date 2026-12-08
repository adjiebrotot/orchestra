import { MathUtils } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { loftSurface } from './wood-hall-loft.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';
import { planNormal, planPoint } from './wood-hall-room.ts';
import { galleryHeight } from './wood-hall-tiers.ts';

/**
 * The organ of the wood hall (design 4.5, wood hall): a mountain of plain pipes that stands on the
 * gallery floor, high behind the stage, in front of a wall of slats. An angle is in degrees around
 * the middle of the plan. A length is in hall units, so the organ keeps its size against the room.
 */
export const WOOD_ORGAN = {
  /** The plan scale of the line of the pipes. */
  reach: 1.33,
  /** Half of the width of the front, in degrees. */
  halfSpan: 7,
  /** The count of pipes across the front. */
  pipes: 44,
  /** The length of the shortest pipe, and what the middle adds. */
  length: [0.0865, 0.169],
  /** The exponent of the fall of the lengths from the middle to the sides. */
  slope: 1.35,
  /** The pipes of one group, and the change of length across a group. */
  group: 7,
  ripple: 0.014,
  /** The radius of a pipe, as a part of the space of one pipe. */
  radius: 0.36,
  /** The foot and the top of the mouth of a pipe above its foot. */
  mouth: [0.022, 0.028],
} as const;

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

/** The wall of slats behind the pipes: the bright field of slats around the organ. */
export const WOOD_ORGAN_CASE = {
  /** The plan scale of the wall: behind the pipes. */
  reach: 1.41,
  /** Half of the width of the wall, in degrees. */
  halfSpan: 22,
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
  /** The unit direction from the pipe into the room, as an x and a z. */
  readonly toRoom: readonly [number, number];
}

/** Gives the pipes of the front from -x to +x, with `unit` in meters. */
export function organPipes(unit: number): OrganPipe[] {
  const organ = WOOD_ORGAN;
  const space = (2 * organ.halfSpan * MathUtils.DEG2RAD * organ.reach * unit) / organ.pipes;
  const pipes: OrganPipe[] = [];
  for (let k = 0; k < organ.pipes; k++) {
    const across = ((k + 0.5) / organ.pipes) * 2 - 1;
    const angle = across * organ.halfSpan * MathUtils.DEG2RAD;
    const ripple = ((k % organ.group) / (organ.group - 1) - 0.5) * organ.ripple;
    const [x, z] = planPoint(angle, organ.reach);
    const [nx, nz] = planNormal(angle);
    pipes.push({
      foot: [x * unit, galleryHeight(unit), z * unit],
      radius: space * organ.radius,
      length:
        (organ.length[0] + organ.length[1] * (1 - Math.abs(across)) ** organ.slope + ripple) * unit,
      toRoom: [-nx, -nz],
    });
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
  const half = (WOOD_ORGAN.halfSpan + base.extra) * MathUtils.DEG2RAD;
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
