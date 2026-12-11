import type { Vec3 } from '../models/tuples.ts';
import { smoothstep } from '../math.ts';
import type { ShotKind } from './types.ts';
import { defaultDistance } from './view.ts';

/**
 * The factor of the opacity of the visible beam in a close view (design 4.5, 5.6). A close camera
 * outside the cone sees the additive beam over the full image, and at the factor 1 it washed out
 * the image.
 */
export const CLOSE_BEAM_OPACITY = 0.15;

/** The factor of the opacity of the visible beam for each kind of shot (design 5.6). */
export const SHOT_BEAM_OPACITY = {
  wide: 1,
  high: 1,
  conductor: CLOSE_BEAM_OPACITY,
  side: CLOSE_BEAM_OPACITY,
  section: CLOSE_BEAM_OPACITY,
  solo: CLOSE_BEAM_OPACITY,
  insert: CLOSE_BEAM_OPACITY,
} as const satisfies Record<ShotKind, number>;

/**
 * The range of the fade of the beam in Free mode (design 2.5, 4.5): the distance from the camera
 * to the stage center, as a factor of the default distance. With the range 0.45 to 0.5, 2 wheel
 * steps removed most of the beam. The wide shots stand at 0.51 or more and the high shots at 0.74
 * (design 4.5), and the planner keeps each close camera nearer than the second value (design 5.6),
 * so a change from a close shot to Free mode never gives the full beam.
 */
export const FREE_BEAM_FADE = [0.2, 0.45] as const;

/**
 * Calculates the factor of the opacity of the visible beam in Free mode (design 2.5, 4.5), from
 * {@link CLOSE_BEAM_OPACITY} to 1. A wheel step multiplies the distance by a constant factor, so
 * the logarithm changes the factor by about the same amount in each step. `stageSide` is in meters.
 */
export function freeBeamOpacity(stageSide: number, aspect: number, position: Vec3): number {
  const ratio = Math.hypot(...position) / defaultDistance(stageSide, aspect);
  const [near, far] = FREE_BEAM_FADE;
  const w = smoothstep(Math.log(ratio / near) / Math.log(far / near));
  return CLOSE_BEAM_OPACITY + (1 - CLOSE_BEAM_OPACITY) * w;
}
