import { MathUtils } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { WOOD_KIND } from './wood-hall-mesh.ts';
import type { FaceLook, WoodHallFaces } from './wood-hall-mesh.ts';
import { planNormal, planPoint } from './wood-hall-room.ts';

/**
 * The tiers behind the stage (design 4.5, wood hall): broad curved steps that rise in arcs from the
 * back edge of the stage top, with a gallery floor behind the last one. A plan scale is a factor of
 * the plan (`planPoint()`), and an angle is in degrees from the stage end.
 */
export const WOOD_TIERS = {
  count: 4,
  /** The plan scale of the front of the first tier: the back edge of the stage top. */
  from: 1.1,
  /** The plan scale that each tier adds. */
  depth: 0.075,
  /** The rise of each tier, in meters. */
  rise: 0.46,
  /** The half span of the first tier, and what each next tier takes off each end. */
  halfSpan: 44,
  taper: 4,
  /** The angle between two points of the arc of a tier. */
  step: 2.5,
  /** The plan scale of the wall behind the gallery. */
  wall: 1.68,
} as const;

/**
 * The flight of steps at each side of the tiers: it leaves the end of the first tier and climbs
 * along the front of the balcony. The angle is in degrees from the stage end, the plan scales are
 * the two sides of the flight, and the rise is in meters.
 */
export const WOOD_FLIGHT = {
  from: 45,
  steps: 9,
  step: 2.1,
  rise: 0.36,
  scales: [1.02, 1.11],
} as const;

/** The height of the gallery floor above the stage top, in meters. */
export const GALLERY_HEIGHT = WOOD_TIERS.count * WOOD_TIERS.rise;

/** The light that a tier takes from the lamps above the stage. */
export interface TierLook {
  readonly tread: Rgb;
  readonly riser: Rgb;
  readonly share: number;
}

/** Adds the tiers and the gallery floor behind the stage, with `unit` in meters. */
export function addTiers(faces: WoodHallFaces, unit: number, look: TierLook): void {
  const tiers = WOOD_TIERS;
  const ground = -STAGE_THICKNESS - 0.05;
  const at = (angle: number, scale: number, y: number): Vec3 => {
    const [x, z] = planPoint(angle * MathUtils.DEG2RAD, scale);
    return [x * unit, y, z * unit];
  };
  const toward = (angle: number): Vec3 => {
    const [nx, nz] = planNormal(angle * MathUtils.DEG2RAD);
    return [-nx, 0, -nz];
  };
  // The direction along the arc, away from the middle, at the end of a tier.
  const outward = (end: number, side: number): Vec3 => {
    const [x0, z0] = planPoint(end * MathUtils.DEG2RAD, 1);
    const [x1, z1] = planPoint((end + side) * MathUtils.DEG2RAD, 1);
    return [x1 - x0, 0, z1 - z0];
  };
  const tread: FaceLook = { color: look.tread, kind: WOOD_KIND.deck, share: look.share };
  const riser: FaceLook = { color: look.riser, kind: WOOD_KIND.deck, share: look.share };
  const lamp: FaceLook = { color: look.tread, kind: WOOD_KIND.lamp, share: 1 };

  for (let k = 0; k < tiers.count; k++) {
    const front = tiers.from + k * tiers.depth;
    const back = front + tiers.depth;
    const top = (k + 1) * tiers.rise;
    const bottom = k === 0 ? ground : k * tiers.rise;
    const half = tiers.halfSpan - k * tiers.taper;
    const parts = Math.ceil((2 * half) / tiers.step);

    for (let i = 0; i < parts; i++) {
      const a0 = -half + (2 * half * i) / parts;
      const a1 = -half + (2 * half * (i + 1)) / parts;
      const mid = (a0 + a1) / 2;
      faces.addQuad(
        [at(a0, front, top), at(a1, front, top), at(a1, back, top), at(a0, back, top)],
        tread,
        [0, 1, 0],
      );
      faces.addQuad(
        [at(a0, front, bottom), at(a1, front, bottom), at(a1, front, top), at(a0, front, top)],
        riser,
        toward(mid),
      );
      // The strip lights the edge of the tread, a little out from the face of the riser.
      const out = front - 0.0006;
      faces.addQuad(
        [
          at(a0, out, top - 0.07),
          at(a1, out, top - 0.07),
          at(a1, out, top - 0.02),
          at(a0, out, top - 0.02),
        ],
        lamp,
        toward(mid),
      );
    }

    for (const side of [-1, 1]) {
      const end = side * half;
      faces.addQuad(
        [at(end, front, ground), at(end, back, ground), at(end, back, top), at(end, front, top)],
        riser,
        outward(end, side),
      );
    }
  }

  // The gallery floor, from the last tier to the wall.
  const last = tiers.from + tiers.count * tiers.depth;
  const half = tiers.halfSpan - (tiers.count - 1) * tiers.taper;
  const parts = Math.ceil((2 * half) / tiers.step);
  for (let i = 0; i < parts; i++) {
    const a0 = -half + (2 * half * i) / parts;
    const a1 = -half + (2 * half * (i + 1)) / parts;
    faces.addQuad(
      [
        at(a0, last, GALLERY_HEIGHT),
        at(a1, last, GALLERY_HEIGHT),
        at(a1, tiers.wall, GALLERY_HEIGHT),
        at(a0, tiers.wall, GALLERY_HEIGHT),
      ],
      tread,
      [0, 1, 0],
    );
  }
}

/** Adds the flight of steps of each side, with `unit` in meters. */
export function addFlights(faces: WoodHallFaces, unit: number, look: TierLook): void {
  const flight = WOOD_FLIGHT;
  const ground = -STAGE_THICKNESS - 0.05;
  const [near, far] = flight.scales;
  const tread: FaceLook = { color: look.tread, kind: WOOD_KIND.deck, share: look.share };
  const riser: FaceLook = { color: look.riser, kind: WOOD_KIND.deck, share: look.share };
  for (const side of [-1, 1]) {
    const angleOf = (step: number): number =>
      side * (flight.from + step * flight.step) * MathUtils.DEG2RAD;
    const at = (step: number, scale: number, y: number): Vec3 => {
      const [x, z] = planPoint(angleOf(step), scale);
      return [x * unit, y, z * unit];
    };
    for (let k = 0; k < flight.steps; k++) {
      const top = (k + 1) * flight.rise;
      const low = k * flight.rise;
      const [nx, nz] = planNormal(angleOf(k + 0.5));
      // The tangent of the arc, from the stage end toward the balcony.
      const [ax, az] = planPoint(angleOf(k + 1), 1);
      const [bx, bz] = planPoint(angleOf(k), 1);
      const run: Vec3 = [bx - ax, 0, bz - az];
      faces.addQuad(
        [at(k, near, top), at(k + 1, near, top), at(k + 1, far, top), at(k, far, top)],
        tread,
        [0, 1, 0],
      );
      faces.addQuad(
        [at(k, near, low), at(k, far, low), at(k, far, top), at(k, near, top)],
        riser,
        run,
      );
      faces.addQuad(
        [at(k, near, ground), at(k + 1, near, ground), at(k + 1, near, top), at(k, near, top)],
        riser,
        [-nx, 0, -nz],
      );
      faces.addQuad(
        [at(k, far, ground), at(k + 1, far, ground), at(k + 1, far, top), at(k, far, top)],
        riser,
        [nx, 0, nz],
      );
    }
  }
}
