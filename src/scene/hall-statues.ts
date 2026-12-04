import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { balconyRuns, isBoxBay } from './hall-balcony.ts';
import { addLamp } from './hall-lamps.ts';
import { addWallBox } from './hall-pilaster.ts';
import type { WallSpot } from './hall-pilaster.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import type { TriangleList } from './hall-mesh.ts';

/**
 * The statues in niches on the upper level of the walls (design 4.5, hall), as parts of the hall
 * unit: Symphony Hall in Boston has 16 casts of statues in niches on three walls, and the
 * Musikverein has figures above its balconies. A statue stands in the bays that have no window.
 */
export const STATUES = {
  /** The height of the foot of a niche above the floor, at the foot of the windows. */
  base: 0.78,
  /** The niche: its half width, its height, and how far it stands out from the wall. */
  niche: { half: 0.05, height: 0.3, depth: 0.012 },
  /** The width of the gilded frame of the niche. */
  frame: 0.008,
  /** The pedestal: its half width, its height, and its depth from the niche. */
  pedestal: { half: 0.032, height: 0.055, depth: 0.03 },
  /** The figure: the half width of its robe and of its chest, its height, and the radius of its head. */
  figure: { robe: 0.024, chest: 0.017, height: 0.145, head: 0.013 },
} as const;

/** The linear color of the marble of a statue. */
const MARBLE: Rgb = [0.88, 0.84, 0.74];

/**
 * Adds one statue in a niche on a wall: a dark niche with a gilded frame, a pedestal, and a figure
 * of a robe, a chest, and a head. The faces are fixed: they stand on the wall, so they never hide
 * a player.
 *
 * @param list The triangles of the shell.
 * @param spot The place of the middle of the niche on the wall.
 * @param floor The height of the floor.
 * @param unit The hall unit.
 * @param palette The colors.
 */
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
  const [sr, sg, sb] = palette.shell;
  const back: Rgb = [sr * 0.45, sg * 0.45, sb * 0.45];
  const low = floor + spec.base * unit;
  const high = low + spec.niche.height * unit;
  const half = spec.niche.half * unit;
  const depth = spec.niche.depth * unit;
  const frame = spec.frame * unit;
  addWallBox(list, spot, [half, depth], [low, high], [back, block, false]);
  // The frame: a bar at each side and one over the top, a little deeper than the niche.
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
  // The pedestal, and the statue on it.
  const ped = spec.pedestal;
  const standing = low + ped.height * unit;
  addWallBox(
    list,
    spot,
    [ped.half * unit, ped.depth * unit],
    [low, standing],
    [palette.plaster, block, false],
  );
  const figure = spec.figure;
  const robeTop = standing + figure.height * unit * 0.62;
  const chestTop = standing + figure.height * unit;
  const reach = depth + 0.012 * unit;
  addWallBox(list, spot, [figure.robe * unit, reach], [standing, robeTop], [MARBLE, block, true]);
  addWallBox(
    list,
    spot,
    [figure.chest * unit, reach * 0.9],
    [robeTop, chestTop],
    [MARBLE, block, true],
  );
  const head: Vec3 = [
    spot.at[0] + spot.inward[0] * reach * 0.5,
    chestTop + figure.head * unit,
    spot.at[1] + spot.inward[1] * reach * 0.5,
  ];
  addLamp(list, head, figure.head * unit, MARBLE, block);
}

/**
 * Adds the statues (design 4.5, hall): one in the middle of each bay that has no window, on the two
 * long walls and on the wall at the audience end, over the upper balcony. The wall behind the
 * stage has the frame and the organ, and the bays of the boxes have their canopy, so they have
 * none.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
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
