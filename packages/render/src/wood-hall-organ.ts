import { MathUtils } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { loftSurface } from './wood-hall-loft.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';
import { planNormal, planPoint } from './wood-hall-room.ts';

/**
 * The organ of the wood hall (design 4.5, wood hall): a front of plain pipes on a wood ledge, high
 * behind the stage, in the gap between the two sails at the stage axis. An angle is in degrees
 * around the middle of the plan, and a height is in hall units above the stage top.
 */
export const WOOD_ORGAN = {
  /**
   * The plan scale of the line of the pipes, of the front of the ledge, and of the panel behind the
   * pipes.
   */
  reach: 1.52,
  ledge: 1.45,
  panel: 1.57,
  /** Half of the width of the front, in degrees. */
  halfSpan: 11.5,
  /** The top of the ledge. */
  foot: 0.31,
  /** The top of the panel behind the pipes. */
  top: 1.15,
  /** The groups of pipes across the front, and the pipes of one group. */
  groups: 5,
  pipes: 7,
  /** The length of the shortest pipe, and what the longest pipe of a group adds. */
  length: [0.42, 0.26],
  /** The radius of the shortest pipe and of the longest pipe, as parts of the space of one pipe. */
  radius: [0.3, 0.46],
  /** The foot and the top of the mouth of a pipe above its foot, in meters. */
  mouth: [0.5, 0.62],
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
  const count = organ.groups * organ.pipes;
  const space = (2 * organ.halfSpan * MathUtils.DEG2RAD * organ.reach * unit) / count;
  const pipes: OrganPipe[] = [];
  for (let k = 0; k < count; k++) {
    const angle = (((k + 0.5) / count) * 2 - 1) * organ.halfSpan * MathUtils.DEG2RAD;
    const group = Math.floor(k / organ.pipes);
    // From 0 at the two ends of a group to 1 at its middle. Each second group has its long pipes
    // at its ends, so the tops of the front make a wave.
    const peak = 1 - Math.abs(((k % organ.pipes) + 0.5) / organ.pipes - 0.5) * 2;
    const share = group % 2 === 0 ? peak : 1 - peak;
    const [x, z] = planPoint(angle, organ.reach);
    const [nx, nz] = planNormal(angle);
    pipes.push({
      foot: [x * unit, organ.foot * unit, z * unit],
      radius: space * (organ.radius[0] + (organ.radius[1] - organ.radius[0]) * share),
      length: (organ.length[0] + organ.length[1] * share) * unit,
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
