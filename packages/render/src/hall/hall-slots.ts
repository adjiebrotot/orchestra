import { MathUtils } from 'three';

import { LAMP_RIG, lampBeam, lampXs } from '@pawchestra/core/models/beam.ts';
import type { LampSet } from '@pawchestra/core/models/beam.ts';
import { ceilingPlan } from './hall-ceiling.ts';
import { roomCenter } from './hall-room.ts';
import type { HallRoom } from './hall-room.ts';
import { LAMP_SLOTS } from './hall-shader.ts';

/** The lamp slots in the ceiling of the hall (design 4.5, hall). */
export const HALL_SLOTS = {
  /** Along x and along z, as parts of the hall unit. */
  half: [0.065, 0.03],
  /**
   * The angle above the stage top of the middle beam, in radians, which picks the row of coffers.
   * The front lights of a hall stand about 45° from the subject
   * (`docs/reference/hall-reference.md`).
   */
  elevation: 52 * MathUtils.DEG2RAD,
  /**
   * The half angle of the cone of a beam, in radians. The slots are about 16 m from the stage, so
   * a field angle of 11° gives a pool about as wide as the pool of a lamp of the usual series.
   */
  halfAngle: 5.5 * MathUtils.DEG2RAD,
  /** The radius of the lens of a lamp, in meters. */
  lens: 0.12,
  /** The linear light of the lens: a dim warm point, so that a lens in a slot is no glare spot. */
  lensLight: [0.55, 0.3, 0.12],
  /** In linear values, as a factor of the plaster of the ceiling. */
  inside: 0.015,
} as const;

/** Rounds symmetrically around 0, so that two mirror values give mirror results. */
function roundAway(value: number): number {
  return Math.sign(value) * Math.round(Math.abs(value));
}

/**
 * Gives the z of the row of coffers for the slots (`stageSide` in meters): the row nearest to
 * where the beam at {@link HALL_SLOTS}.elevation meets the ceiling, and no row of chandeliers.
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
 * Gives the lamps in the slots of the ceiling (`stageSide` in meters). Each lamp stands in the
 * coffer nearest to its place in `LAMP_RIG`, so mirror pairs stand at mirror coffers.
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

export type SlotAim = readonly [x: number, z: number, axisX: number, axisZ: number];

/** Gives the lens place and the beam axis of each slot (`stageSide` in meters). */
export function slotAims(stageSide: number, lamps: LampSet): SlotAim[] {
  return lamps.places.slice(0, LAMP_SLOTS).map((place, i) => {
    const { axis } = lampBeam(stageSide, i, undefined, lamps);
    return [place[0], place[2], axis[0], axis[2]];
  });
}
