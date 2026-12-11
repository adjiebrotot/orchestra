import { describeRoleClearance } from './test-role-clearance.ts';
import { FLUTIST_SWEEP } from './test-sweep-roles.ts';

/**
 * The number of shard files of the test of the flutist clearance
 * (`flutist-clearance-<shard>.test.ts`, design 9.3).
 */
export const FLUTIST_CLEARANCE_SHARDS = 3;

/**
 * Registers the tests of the clearance of the flutist in one shard, from 1 to
 * {@link FLUTIST_CLEARANCE_SHARDS} (design 4.4, 5.3).
 */
export function describeFlutistClearanceShard(shard: number): void {
  describeRoleClearance(FLUTIST_SWEEP, shard, FLUTIST_CLEARANCE_SHARDS);
}
