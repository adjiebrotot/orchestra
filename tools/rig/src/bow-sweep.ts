/**
 * Measures the bow of a player in the samples of a sweep at a point at each 1 cm along each edge
 * of the bow (`bowPoints()` of `tools/rig/src/lap-rest.ts`). The stick is one long box, so its
 * corners alone miss a thigh or an arm that the middle of the stick goes through.
 * `pnpm pose-depth --soloist` measures the standing soloist with it.
 */
import type { Vector3 } from 'three';

import { armSurface, bowPoints } from './lap-rest.ts';
import { closedDepth } from '@pawchestra/core/pose/test-clearance.ts';
import type { ClosedSurface } from '@pawchestra/core/pose/test-clearance.ts';
import type { PosedSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import type { PairDepth, PairGap, SweepVisit } from '@pawchestra/core/pose/test-sweep.ts';

export const BOW_PART = 'bow';

const ARMS_OBSTACLE = 'arms';

const FLOOR = 'floor';

interface BowSample {
  readonly depths: ReadonlyMap<string, number>;
  readonly floor: number;
}

/** The paws hold the bow, so they do not count. */
function measureBow(
  points: readonly Vector3[],
  surfaces: ReadonlyMap<string, ClosedSurface>,
  arms: ClosedSurface,
): BowSample | null {
  if (points.length === 0) {
    return null;
  }
  const depths = new Map<string, number>();
  for (const [name, surface] of [...surfaces, [ARMS_OBSTACLE, arms] as const]) {
    depths.set(name, closedDepth(points, surface).depth);
  }
  return { depths, floor: Math.min(...points.map((p) => p.y)) };
}

interface BowSweep {
  readonly visit: SweepVisit;
  readonly depths: () => PairDepth[];
  readonly floor: () => PairGap;
}

/** A sample with no bow point counts as no sample. */
export function bowSweep(): BowSweep {
  const deepest = new Map<string, PairDepth>();
  let lowest: PairGap = {
    part: BOW_PART,
    into: FLOOR,
    gap: Infinity,
    song: 0,
    wall: 0,
    bone: null,
  };
  const visit: SweepVisit = (posed: PosedSkeleton, [song, wall], surfaces) => {
    const bow = measureBow(bowPoints(posed), surfaces, armSurface(posed));
    if (!bow) {
      return;
    }
    for (const [into, depth] of bow.depths) {
      const best = deepest.get(into) ?? {
        part: BOW_PART,
        into,
        depth: 0,
        song: 0,
        wall: 0,
        bone: null,
        along: Number.NaN,
      };
      deepest.set(into, depth > best.depth ? { ...best, depth, song, wall, bone: 'bow' } : best);
    }
    if (bow.floor < lowest.gap) {
      lowest = { ...lowest, gap: bow.floor, song, wall, bone: 'bow' };
    }
  };
  return { visit, depths: () => [...deepest.values()], floor: () => lowest };
}
