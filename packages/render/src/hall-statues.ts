import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { balconyRuns, isBoxBay } from './hall-balcony.ts';
import { addWallBox } from './hall-pilaster.ts';
import type { WallSpot } from './hall-pilaster.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import type { TriangleList } from './hall-mesh.ts';

/**
 * The niches on the upper level of the walls (design 4.5, hall), as parts of the hall unit:
 * Symphony Hall in Boston has 16 casts of statues in niches, and the Musikverein has figures above
 * its balconies. A figure of a few boxes looked crude at the distances of the app, so each niche
 * holds a classical urn on a pedestal in the bays that have no window.
 */
export const STATUES = {
  /** The height of the foot of a niche above the floor, at the foot of the windows. */
  base: 0.78,
  niche: { half: 0.05, height: 0.3, depth: 0.012 },
  frame: 0.008,
  /** `depth` is from the niche. */
  pedestal: { half: 0.032, height: 0.055, depth: 0.03 },
  urn: 0.15,
  /**
   * The radius and the height of each ring from the foot up, as parts of the height of the urn,
   * and true for a gilded band.
   */
  profile: [
    [0.15, 0, true],
    [0.15, 0.045, true],
    [0.085, 0.07, true],
    [0.075, 0.12, false],
    [0.15, 0.19, false],
    [0.25, 0.32, false],
    [0.27, 0.42, false],
    [0.24, 0.55, false],
    [0.16, 0.65, false],
    [0.11, 0.7, false],
    [0.11, 0.76, false],
    [0.175, 0.79, true],
    [0.175, 0.825, true],
    [0.12, 0.85, false],
    [0.075, 0.92, false],
    [0.03, 0.95, true],
    [0.05, 0.975, true],
    [0, 1, true],
  ],
  sides: 12,
} as const;

/** The linear color of the marble of an urn: a warm ivory, with no gray. */
const MARBLE: Rgb = [0.92, 0.78, 0.58];

/**
 * Adds an urn by lathing {@link STATUES}.profile. The local value of each ring is high where the
 * face turns up, so that the shader lights the urn from above.
 */
function addUrn(list: TriangleList, foot: Vec3, height: number, palette: HallPalette): void {
  const kind = HALL_KIND.ornament + FIXED_KIND;
  const sides = STATUES.sides;
  const anchor: [number, number] = [foot[0], foot[2]];
  const point = (radius: number, y: number, k: number): Vec3 => {
    const angle = (k / sides) * Math.PI * 2;
    return [foot[0] + radius * Math.cos(angle), foot[1] + y, foot[2] + radius * Math.sin(angle)];
  };
  const rings = STATUES.profile;
  for (let i = 0; i + 1 < rings.length; i++) {
    const low = rings[i];
    const high = rings[i + 1];
    if (!low || !high) {
      continue;
    }
    const [r0, y0, gilt] = low;
    const [r1, y1] = high;
    // The slope of the band: its normal turns up when the band narrows toward its top.
    const rise = (y1 - y0) * height;
    const run = (r0 - r1) * height;
    const up = run / (Math.hypot(rise, run) || 1);
    const local = 0.5 + 0.5 * up;
    const color = gilt ? palette.gold : MARBLE;
    for (let k = 0; k < sides; k++) {
      const a = point(r0 * height, y0 * height, k);
      const b = point(r0 * height, y0 * height, k + 1);
      const c = point(r1 * height, y1 * height, k + 1);
      const d = point(r1 * height, y1 * height, k);
      list.add([a, d, c], color, anchor, kind, [local, local, local]);
      list.add([a, c, b], color, anchor, kind, [local, local, local]);
    }
  }
}

/** Adds one niche and its urn on a wall. The faces are fixed: they never hide a player. */
function addStatue(
  list: TriangleList,
  spot: WallSpot,
  floor: number,
  unit: number,
  palette: HallPalette,
): void {
  const spec = STATUES;
  const block = HALL_KIND.ornament + FIXED_KIND;
  const gilt = HALL_KIND.gilt + FIXED_KIND;
  // The back of the niche is a deep red, so that the pale urn stands out against it.
  const [fr, fg, fb] = palette.fabric;
  const back: Rgb = [fr * 0.8, fg * 0.8, fb * 0.8];
  const low = floor + spec.base * unit;
  const high = low + spec.niche.height * unit;
  const half = spec.niche.half * unit;
  const depth = spec.niche.depth * unit;
  const frame = spec.frame * unit;
  addWallBox(list, spot, [half, depth], [low, high], [back, block, false]);
  const side = (sign: number): WallSpot => ({
    at: [
      spot.at[0] + sign * (half - frame / 2) * Math.abs(spot.inward[1]),
      spot.at[1] + sign * (half - frame / 2) * Math.abs(spot.inward[0]),
    ],
    inward: spot.inward,
  });
  for (const sign of [-1, 1]) {
    addWallBox(
      list,
      side(sign),
      [frame / 2, depth + frame],
      [low, high],
      [palette.gold, gilt, false],
    );
  }
  addWallBox(list, spot, [half, depth + frame], [high - frame, high], [palette.gold, gilt, false]);
  const ped = spec.pedestal;
  const standing = low + ped.height * unit;
  addWallBox(
    list,
    spot,
    [ped.half * unit, ped.depth * unit],
    [low, standing],
    [palette.plaster, block, false],
  );
  const reach = depth + 0.5 * ped.depth * unit;
  const foot: Vec3 = [
    spot.at[0] + spot.inward[0] * reach,
    standing,
    spot.at[1] + spot.inward[1] * reach,
  ];
  addUrn(list, foot, spec.urn * unit, palette);
}

/**
 * Adds the niches with their urns (design 4.5, hall) in the bays that have no window over the
 * upper balcony.
 */
export function addStatues(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const tier = room.tiers.at(-1);
  if (!tier) {
    return;
  }
  for (const run of balconyRuns(room, tier)) {
    const bay = run.bay;
    // The side runs are shorter than their wall by the depth of the balcony, so the count follows
    // the wall: a bay for each width of a bay from the wall behind the stage.
    const wall = run.along[0] === 0 ? run.length + tier.depth : run.length;
    const count = Math.round(wall / bay);
    for (let k = 1; k < count; k += 2) {
      // The bays of the boxes have the canopy of the boxes where a niche would stand.
      if (isBoxBay(run, k)) {
        continue;
      }
      const s = (k + 0.5) * bay;
      const at: [number, number] = [
        run.origin[0] + run.along[0] * s,
        run.origin[1] + run.along[1] * s,
      ];
      addStatue(list, { at, inward: run.inward }, room.floorY, room.unit, palette);
    }
  }
}
