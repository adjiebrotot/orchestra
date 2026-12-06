import { MathUtils, Vector3 } from 'three';

import type { BodyBones } from '../biped.ts';
import { toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { STRING_SCALES, VIOLIN } from './strings.ts';

/**
 * The cello hold at a seated body (design 4.6, 5.3; `docs/reference/string-technique.md`,
 * section 2.7), derived from the accepted dog hold (`DOG_HOLD` of `pose/bowed-rig.ts`).
 */
export const CELLO_PLACE = {
  /** The share of the way from the hip joints up to the shoulder joints. */
  chest: 0.8,
  /** In radians from the vertical. */
  back: 25.7 * MathUtils.DEG2RAD,
  /** In radians from the vertical, so that the neck passes the head. */
  left: 14 * MathUtils.DEG2RAD,
  /** Turn of the top plate to the right of the front, in radians. */
  turn: 6 * MathUtils.DEG2RAD,
  /** End pin offset to the right of the middle of the body, in head heights. */
  side: 0.18,
  /** In meters. */
  minPin: 0.05,
} as const;

interface CelloAxes {
  /** Unit direction from the end pin to the scroll. */
  readonly axis: Vec3;
  /** Unit normal of the top plate, toward the strings. */
  readonly top: Vec3;
}

/** `left`, `back`, and `turn` are in radians. */
export function celloAxes(
  left: number = CELLO_PLACE.left,
  back: number = CELLO_PLACE.back,
  turn: number = CELLO_PLACE.turn,
): CelloAxes {
  const axis = new Vector3(-Math.tan(left), 1, Math.tan(back)).normalize();
  const front = new Vector3(Math.sin(turn), 0, -Math.cos(turn));
  const top = front.addScaledVector(axis, -front.dot(axis)).normalize();
  return { axis: toVec3(axis), top: toVec3(top) };
}

function celloChestHeight(body: BodyBones): number {
  const hips = body.positions.hips[1];
  const shoulders = (body.positions.upperArmL[1] + body.positions.upperArmR[1]) / 2;
  return hips + CELLO_PLACE.chest * (shoulders - hips);
}

/** Gives the end pin length in meters so the top of the back rests at chest height (design 4.6). */
export function celloPinOf(body: BodyBones, scale: number): number {
  const size = STRING_SCALES.cello * scale;
  const { axis, top } = celloAxes();
  // The back of the body lies half the depth of the ribs behind the axis of the end pin.
  const backY = (-top[1] * VIOLIN.bodyThickness * size) / 2;
  const pin = (celloChestHeight(body) - backY) / axis[1] - VIOLIN.bodyLength * size;
  return Math.max(CELLO_PLACE.minPin, pin);
}
