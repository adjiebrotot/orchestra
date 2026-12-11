import { smoothstep } from '../math.ts';

/**
 * Gives one cycle of a motion from -1 to 1 that rises, falls, and rests (design 5.1). Each step
 * eases in and out, so the motion has no jump of speed, also from one cycle to the next. `phase`
 * is from 0 to 1 and wraps around.
 */
export function riseFallCycle(phase: number, riseShare: number, fallShare: number): number {
  const p = phase - Math.floor(phase);
  if (p < riseShare) {
    return 2 * smoothstep(p / riseShare) - 1;
  }
  if (p < riseShare + fallShare) {
    return 1 - 2 * smoothstep((p - riseShare) / fallShare);
  }
  return -1;
}
