import { MathUtils } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { WOOD_KIND } from './wood-hall-mesh.ts';
import type { FaceLook, WoodHallFaces } from './wood-hall-mesh.ts';
import { WOOD_GALLERY, planNormal, planPoint } from './wood-hall-room.ts';
import { WOOD_STAGE } from './wood-hall-stage.ts';

/**
 * The tiers behind the stage (design 4.5, wood hall): broad curved steps that rise in arcs from the
 * back edge of the stage top, with a gallery floor behind the last one. A plan scale is a factor of
 * the plan (`planPoint()`), and an angle is in degrees from the stage end.
 */
export const WOOD_TIERS = {
  count: WOOD_GALLERY.tiers,
  /** The plan scale of the front of the first tier: the back edge of the stage top. */
  from: WOOD_STAGE.back,
  /** The plan scale that each tier adds. */
  depth: WOOD_GALLERY.depth,
  /** The rise of each tier, in hall units. Thus the tiers keep their fit to the room. */
  rise: WOOD_GALLERY.rise,
  /** The half span of the first tier, and what each next tier takes off each end. */
  halfSpan: 33,
  taper: 2,
  /** The angle between two points of the arc of a tier. */
  step: 2.5,
  /** The count of steps of the flight at each end of a tier, and the angle that one step takes. */
  flight: 5,
  flightStep: 1,
  /** The height of one band of the glow under a tread, and the brightness of each band from the top. */
  glowHeight: 0.04,
  glow: [0.85, 0.36, 0.13, 0.05],
  /** The plan scale of the wall behind the gallery. */
  wall: 1.68,
} as const;

/** Gives the height of the gallery floor above the stage top, in meters, with `unit` in meters. */
export function galleryHeight(unit: number): number {
  return WOOD_TIERS.count * WOOD_TIERS.rise * unit;
}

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
  const tread: FaceLook = { color: look.tread, kind: WOOD_KIND.tread, share: look.share };
  // The place on a tread in meters: along its arc, and across it from the middle of the plan.
  const place = (angle: number, scale: number, middle: number): readonly [number, number] => [
    angle * MathUtils.DEG2RAD * middle * unit,
    scale * unit,
  ];
  const riser: FaceLook = { color: look.riser, kind: WOOD_KIND.deck, share: look.share };
  const lamp: FaceLook = { color: look.tread, kind: WOOD_KIND.lamp, share: 1 };
  // A glow under the edge of a tread: bands that fall off down the riser, down to `limit`.
  const glow = (
    left: (y: number) => Vec3,
    right: (y: number) => Vec3,
    top: number,
    limit: number,
    normal: Vec3,
  ): void => {
    for (const [band, share] of tiers.glow.entries()) {
      const high = top - 0.02 - band * tiers.glowHeight;
      const low = high - tiers.glowHeight;
      if (low < limit) {
        break;
      }
      faces.addQuad([left(low), right(low), right(high), left(high)], { ...lamp, share }, normal);
    }
  };

  for (let k = 0; k < tiers.count; k++) {
    const front = tiers.from + k * tiers.depth;
    const back = front + tiers.depth;
    const top = (k + 1) * tiers.rise * unit;
    const bottom = k === 0 ? ground : k * tiers.rise * unit;
    const half = tiers.halfSpan - k * tiers.taper;
    const parts = Math.ceil((2 * half) / tiers.step);

    for (let i = 0; i < parts; i++) {
      const a0 = -half + (2 * half * i) / parts;
      const a1 = -half + (2 * half * (i + 1)) / parts;
      const mid = (a0 + a1) / 2;
      const middle = front + tiers.depth / 2;
      faces.addQuad(
        [at(a0, front, top), at(a1, front, top), at(a1, back, top), at(a0, back, top)],
        tread,
        [0, 1, 0],
        [
          place(a0, front, middle),
          place(a1, front, middle),
          place(a1, back, middle),
          place(a0, back, middle),
        ],
      );
      faces.addQuad(
        [at(a0, front, bottom), at(a1, front, bottom), at(a1, front, top), at(a0, front, top)],
        riser,
        toward(mid),
      );
      // The strip lights the edge of the tread, a little out from the face of the riser.
      const out = front - 0.0006;
      glow(
        (y) => at(a0, out, y),
        (y) => at(a1, out, y),
        top,
        bottom,
        toward(mid),
      );
    }

    // Each end of a tier is a short flight that goes down to the stage top.
    const stairs = tiers.flight;
    for (const side of [-1, 1]) {
      const end = side * half;
      for (let j = 0; j < stairs; j++) {
        const a0 = end + side * j * tiers.flightStep;
        const a1 = a0 + side * tiers.flightStep;
        const above = top * (1 - j / stairs);
        const below = j === stairs - 1 ? ground : top * (1 - (j + 1) / stairs);
        // The riser at the start of the step, with a lit line under the edge of the tread above it.
        faces.addQuad(
          [at(a0, front, below), at(a0, back, below), at(a0, back, above), at(a0, front, above)],
          riser,
          outward(a0, side),
        );
        glow(
          (y) => at(a0 + side * 0.02, front, y),
          (y) => at(a0 + side * 0.02, back, y),
          above,
          below,
          outward(a0, side),
        );
        if (j < stairs - 1) {
          const lo = Math.min(a0, a1);
          const hi = Math.max(a0, a1);
          faces.addQuad(
            [at(lo, front, below), at(hi, front, below), at(hi, back, below), at(lo, back, below)],
            tread,
            [0, 1, 0],
          );
          // The side of the flight toward the stage.
          faces.addQuad(
            [
              at(lo, front, ground),
              at(hi, front, ground),
              at(hi, front, below),
              at(lo, front, below),
            ],
            riser,
            toward((a0 + a1) / 2),
          );
        }
      }
    }
  }

  // The gallery floor, from the last tier to the wall.
  const floor = galleryHeight(unit);
  const last = tiers.from + tiers.count * tiers.depth;
  const half = tiers.halfSpan - (tiers.count - 1) * tiers.taper;
  const parts = Math.ceil((2 * half) / tiers.step);
  for (let i = 0; i < parts; i++) {
    const a0 = -half + (2 * half * i) / parts;
    const a1 = -half + (2 * half * (i + 1)) / parts;
    const middle = (last + tiers.wall) / 2;
    faces.addQuad(
      [
        at(a0, last, floor),
        at(a1, last, floor),
        at(a1, tiers.wall, floor),
        at(a0, tiers.wall, floor),
      ],
      tread,
      [0, 1, 0],
      [
        place(a0, last, middle),
        place(a1, last, middle),
        place(a1, tiers.wall, middle),
        place(a0, tiers.wall, middle),
      ],
    );
  }
}
