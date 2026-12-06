import { describe, expect, it } from 'vitest';

import { patchedDemos } from '../test-demos.ts';
import { scoreOf } from '../score/test-score.ts';
import { shardOf } from '../test-shards.ts';
import type { PosedSkeleton } from './test-kinematics.ts';
import { sceneOf } from './test-scene.ts';
import type { TestScene } from './test-scene.ts';
import { depthLimit, pairText, sweepDepths, targetErrors } from './test-sweep.ts';
import type { RoleSweep, SweepPlayer, SweepSample } from './test-sweep.ts';

/** The other checks of a role in one set of samples, such as the gap to a stand. */
export interface RoleChecks {
  readonly visit: (posed: PosedSkeleton, sample: SweepSample) => void;
  /** Checks the results after the last sample of the set. */
  readonly check: () => void;
}

/**
 * Registers the sweep tests of a role in the demos of one shard, from 1 to `shards` (design 9.3).
 * Each shard file calls it with its own shard, so that Vitest runs the shards in separate workers,
 * and a new demo joins a shard with no new file.
 */
export function describeRoleClearance(
  role: RoleSweep,
  shard: number,
  shards: number,
  checksOf?: (scene: TestScene, player: SweepPlayer, set: string) => RoleChecks,
): void {
  describe(`the clearance of the ${role.role} (design 9.3)`, async () => {
    const demos = (await patchedDemos()).filter((demo) => role.hasRole(scoreOf(demo.bytes)));
    for (const demo of shardOf(demos, shard, shards)) {
      describeSceneClearance(role, sceneOf(demo.bytes), demo.file, checksOf);
    }
  });
}

/** Registers the sweep tests of a role in one scene (design 9.3). */
export function describeSceneClearance(
  role: RoleSweep,
  scene: TestScene,
  file: string,
  checksOf?: (scene: TestScene, player: SweepPlayer, set: string) => RoleChecks,
): void {
  for (const player of role.players(scene)) {
    it(`keeps the arms of the ${player.name} out of the body and the instrument in ${file}`, () => {
      for (const { name, samples } of role.sampleSets(scene)) {
        const checks = checksOf?.(scene, player, name);
        for (const pair of sweepDepths(role, player, samples, checks?.visit)) {
          const limit = depthLimit(role, pair, name);
          expect.soft(pair.depth, `${name}: ${pairText(pair)}`).toBeLessThanOrEqual(limit.depth);
        }
        checks?.check();
      }
      for (const { side, error, song } of targetErrors(player)) {
        expect
          .soft(error, `hand ${side} at its note target, song ${song.toFixed(2)} s`)
          .toBeLessThanOrEqual(role.targetError);
      }
    });
  }
}
