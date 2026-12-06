import { smoothstep } from '@pawchestra/core/math.ts';

/**
 * Gives one cycle of a motion that rises, falls, and rests (design 5.1), such as a breath: a rise
 * from -1 to 1, a fall back to -1, and a rest at -1 for the remaining part of the cycle. Each step
 * eases in and out, so the motion has no jump of speed, also from one cycle to the next.
 *
 * @param phase The progress through the cycle, from 0 to 1. A value outside wraps around.
 * @param riseShare The part of the cycle that the rise takes.
 * @param fallShare The part of the cycle that the fall takes. The rest is `1 - rise - fall`.
 * @returns The value, from -1 to 1.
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
