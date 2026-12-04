import { MathUtils } from 'three';

import { LAMP_RIG, lampXs } from '../models/beam.ts';
import type { LampSet } from '../models/beam.ts';
import { ceilingPlan } from './hall-ceiling.ts';
import { roomCenter } from './hall-room.ts';
import type { HallRoom } from './hall-room.ts';

/**
 * The lamps in the ceiling of the hall (design 4.5, hall). The front lights of a concert hall hang
 * out of sight: each lamp stands in a slot in the ceiling over the audience, and only its beam
 * shows. A slot is the middle of one coffer of the ceiling.
 */
export const HALL_SLOTS = {
  /**
   * The angle above the stage top of a beam from the middle slot to the foot of the middle beam,
   * in radians. It picks the row of coffers for the slots: the row that a ray with this angle from
   * the foot meets in the ceiling. The front lights of a hall stand about 45° from the subject
   * (`docs/reference/hall-reference.md`).
   */
  elevation: 52 * MathUtils.DEG2RAD,
  /**
   * The half angle of the cone of a beam, in radians. The slots are about 16 m from the stage, so
   * a field angle of 11° gives a pool about as wide as the pool of a lamp of the usual series
   * (10°, 19°, 26°, and 36°).
   */
  halfAngle: 5.5 * MathUtils.DEG2RAD,
  /** The radius of the lens of a lamp, in meters. */
  lens: 0.12,
} as const;

/**
 * Rounds a number to the nearest whole number, with the same rule for a positive and a negative
 * number, so that two mirror values give mirror results.
 *
 * @param value The number.
 * @returns The whole number.
 */
function roundAway(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/**
 * Gives the z of the row of coffers that holds the slots. It is the row nearest to the point where
 * the beam of the middle lamp, at {@link HALL_SLOTS}.elevation, meets the ceiling, and it is no row
 * of chandeliers.
 *
 * @param room The plan of the room.
 * @param stageSide The stage side `S`, in meters.
 * @returns The z of the middle of the row.
 */
function slotRow(room: HallRoom, stageSide: number): number {
  const plan = ceilingPlan(room);
  const length = plan.coffer[1];
  const rows = Math.round((room.z1 - room.z0) / length);
  const taken = new Set(plan.chandeliers.map(([, z]) => Math.round((z - room.z0) / length - 0.5)));
  const wanted = LAMP_RIG.footZ * stageSide + room.top / Math.tan(HALL_SLOTS.elevation) - room.z0;
  let best = 0;
  let gap = Infinity;
  for (let row = 0; row < rows; row++) {
    const away = Math.abs((row + 0.5) * length - wanted);
    if (!taken.has(row) && away < gap) {
      best = row;
      gap = away;
    }
  }
  return room.z0 + (best + 0.5) * length;
}

/**
 * Gives the lamps in the slots of the ceiling ({@link HALL_SLOTS}). The lamps keep the mirror pairs
 * of `LAMP_RIG`, and each one stands in the middle of the coffer that is nearest to its place in
 * the row of the lamps, so a pair stands at mirror coffers.
 *
 * @param room The plan of the room.
 * @param stageSide The stage side `S`, in meters.
 * @returns The lamps, with the places at the ceiling.
 */
export function slotLamps(room: HallRoom, stageSide: number): LampSet {
  const [width] = ceilingPlan(room).coffer;
  const [center] = roomCenter(room);
  const z = slotRow(room, stageSide);
  return {
    places: lampXs(stageSide).map((x): [number, number, number] => [
      center + roundAway((x - center) / width) * width,
      room.top,
      z,
    ]),
    halfAngle: HALL_SLOTS.halfAngle,
    lens: HALL_SLOTS.lens,
  };
}
