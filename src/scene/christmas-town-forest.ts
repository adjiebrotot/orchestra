import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { flatDistance, landHeight, landNoise } from './christmas-town-land.ts';
import type { FarCottage, Land } from './christmas-town-land.ts';
import { lightAt, mix, normalOf, randomOf } from './christmas-town-mesh.ts';
import type { Bake, Triangles } from './christmas-town-mesh.ts';

/** The forest of the Christmas town (design 4.5, venues): the pines on the hills around the town. */

/** The forest of pines on the hills around the town. The values are in meters. */
export const FOREST = {
  /** The number of pines. */
  count: 240,
  /** The lowest and the highest pine. */
  height: [3.4, 7.6],
  /** The number of tiers of a pine. */
  tiers: 3,
  /** The number of sides of each tier. */
  sides: 5,
  /** The least distance of a pine from the flat ground. */
  start: 1.2,
  /** The least distance of a pine from the middle of a far cottage. */
  clear: 8,
  /** The radius of the footprint of a pine for the cutaway of the square. */
  reach: 3,
} as const;

/** One pine of the forest. */
export interface ForestPine {
  /** The foot of the pine on the land. */
  readonly at: Vec3;
  /** The height of the pine, in meters. */
  readonly height: number;
  /** The seed of the details of the pine. */
  readonly seed: number;
}

/**
 * Places the pines of the forest on the hills, in groves, more of them near the town. No pine
 * stands on the flat ground or at a far cottage.
 *
 * @param land The land.
 * @param radius The radius of the ground, in meters.
 * @param cottages The far cottages.
 * @returns The pines.
 */
export function plantForest(
  land: Land,
  radius: number,
  cottages: readonly FarCottage[],
): ForestPine[] {
  const random = randomOf(909);
  const pines: ForestPine[] = [];
  const [low, high] = FOREST.height;
  for (let tries = 0; tries < 20000 && pines.length < FOREST.count; tries++) {
    const r = radius * (0.2 + 0.76 * random());
    const a = random() * Math.PI * 2;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    const height = low + (high - low) * random() ** 1.5;
    const seed = Math.floor(random() * 1e9);
    if (flatDistance(land, x, z) < FOREST.start) {
      continue;
    }
    if (landNoise(x * 0.06 + 11, z * 0.06 + 5) < 0.4) {
      continue;
    }
    if (cottages.some((c) => Math.hypot(x - c.at[0], z - c.at[2]) < FOREST.clear)) {
      continue;
    }
    pines.push({ at: [x, land.floor + landHeight(land, x, z), z], height, seed });
  }
  return pines;
}

/**
 * Adds one pine of the forest: tiers of cones with no trunk, as the lowest branches reach the
 * snow. Each face is one triangle, white with snow at its top and green at its skirt.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param pine The pine.
 * @param snow The linear color of the snow.
 * @param green The linear color of the needles.
 */
export function addForestPine(
  list: Triangles,
  bake: Bake,
  pine: ForestPine,
  snow: Rgb,
  green: Rgb,
): void {
  const random = randomOf(pine.seed);
  const [x, base, z] = pine.at;
  const h = pine.height;
  const { tiers, sides } = FOREST;
  for (let i = 0; i < tiers; i++) {
    const share = i / tiers;
    const y0 = base + h * (0.04 + 0.6 * share);
    const radius = 0.3 * h * (1 - share * 0.7) * (0.9 + 0.2 * random());
    const top: Vec3 = [x, i === tiers - 1 ? base + h : y0 + h * (0.46 - 0.08 * share), z];
    const turn = random() * Math.PI * 2;
    const skirt: Vec3[] = [];
    for (let k = 0; k < sides; k++) {
      const a = turn + (k / sides) * Math.PI * 2;
      const r = radius * (0.85 + 0.3 * random());
      skirt.push([x + Math.cos(a) * r, y0 - 0.04 * h * random(), z + Math.sin(a) * r]);
    }
    for (let k = 0; k < sides; k++) {
      const s0 = skirt[k]!;
      const s1 = skirt[(k + 1) % sides]!;
      const middle: Vec3 = [
        (top[0] + s0[0] + s1[0]) / 3,
        (top[1] + s0[1] + s1[1]) / 3,
        (top[2] + s0[2] + s1[2]) / 3,
      ];
      const n = normalOf(top, s1, s0);
      const light = lightAt(bake, middle, n);
      // The snow lies on the top of the branches, so it takes the light of a face that points
      // more to the sky.
      const tilt = Math.hypot(n[0], n[1] + 1.2, n[2]);
      const skyward = lightAt(bake, middle, [n[0] / tilt, (n[1] + 1.2) / tilt, n[2] / tilt]);
      const tone = mix(green, [0, 0, 0], random() * 0.35);
      const lit = (color: Rgb, snowy: number): Rgb => {
        const mixed = mix(color, snow, snowy);
        const l = mix(light, skyward, snowy);
        return [mixed[0] * l[0], mixed[1] * l[1], mixed[2] * l[2]];
      };
      // The snow lies thick on the top of each tier, and in streaks down to its skirt.
      list.addColors(
        top,
        s1,
        s0,
        lit(tone, 0.8 + 0.2 * random()),
        lit(tone, random() * 0.35),
        lit(tone, 0.3 + 0.65 * random()),
      );
    }
  }
}
