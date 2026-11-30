import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  NormalBlending,
  Points,
  ShaderMaterial,
  Vector2,
  Vector3,
} from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { STAGE_CORNER_CUT, STAGE_THICKNESS, stageOutline } from '../models/stage.ts';
import {
  BUILDINGS,
  addChurch,
  addStall,
  churchLights,
  stallLights,
} from './christmas-town-buildings.ts';
import type { Church, Stall } from './christmas-town-buildings.ts';
import { facadeOf, onFacade } from './christmas-town-facade.ts';
import type { Box, Facade } from './christmas-town-facade.ts';
import { addHouse, houseLights, planCottage } from './christmas-town-houses.ts';
import type { House, HouseKind } from './christmas-town-houses.ts';
import { LAND_FRAGMENT, farGeometry } from './christmas-town-far.ts';
import { FOREST, addForestPine, plantForest } from './christmas-town-forest.ts';
import {
  FAR_COTTAGES,
  GROUND_FRAGMENT,
  LAND,
  addFarCottage,
  cottagePads,
  farCottageLights,
  groundGeometry,
  landHeight,
  placeFarCottages,
} from './christmas-town-land.ts';
import type { Flat, Land } from './christmas-town-land.ts';
import {
  MOON,
  Triangles,
  addBall,
  addBox,
  mix,
  randomOf,
  roundNormal,
} from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb } from './christmas-town-mesh.ts';
import {
  addBench,
  addGarland,
  addLogPile,
  addMound,
  addSled,
  addSnowBanks,
  addSteps,
  footprints,
} from './christmas-town-props.ts';
import {
  SHADE,
  SHADE_FRAGMENT,
  roundShade,
  shadeGeometry,
  shadeVertex,
} from './christmas-town-shade.ts';
import type { Shade } from './christmas-town-shade.ts';
import { FAR_VERTEX, SKY_FRAGMENT, skyGeometry } from './christmas-town-sky.ts';
import type { QualityTier } from './quality.ts';

export { TOWN_STAGE } from './christmas-town-stage.ts';

/**
 * The Christmas town (design 4.5, venues): the square of an old Nordic town on a winter evening,
 * with a Christmas market. Cottages of one floor under big roofs with thick snow line the square
 * with their lit windows, as in a winter village of a fairy tale. A church with a copper spire
 * rises behind it, and a great lit Christmas tree stands behind the orchestra. Wooden stalls with
 * warm light stand at the sides, lamp posts with strings of warm bulbs frame the stage, a few
 * paper lanterns line the path in front of it, and snow falls. Hills with a forest and far
 * cottages lie around the town, under the moon. The values are in meters, unless a comment gives
 * parts of the town unit `u`, the stage side with a minimum ({@link townUnit}).
 */
export const TOWN = {
  /** The smallest town unit, in meters, so that a small stage still stands in a wide square. */
  minUnit: 9,
  /**
   * The great tree: its height and its distance behind the back edge of the stage, as parts of
   * `u`, its width as a part of its height, its number of tiers, and the sides of each tier.
   * `lights` holds the number of garlands of lights, the turns and the bulbs of each garland, and
   * the size of a bulb. `tips` holds the share of the branch tips of a tier with snow, and the
   * share of the snow in the color of such a tip. `star` holds the outer radius of the star and
   * the height of its middle above the top. The tree is of medium size, as in `town-target.webp`:
   * its star stays below the top of the frame of the default view. It has no ornaments, so its
   * strings of lights show as clear spirals.
   */
  tree: {
    height: 0.5,
    gap: 0.1,
    radius: 0.38,
    tiers: 7,
    sides: 14,
    lights: { garlands: 2, turns: 3, count: 44, size: 0.2 },
    tips: { share: 0.62, snow: 0.8 },
    star: { size: 0.42, lift: 0.3 },
  },
  /**
   * The flat ground of the square: its reach past the stage edge at the two sides, and past the
   * front edge.
   */
  square: { side: 9, front: 12 },
  /**
   * The cottages behind the great tree, as in `town-target.webp`: a cottage of stone at the left
   * and a green cottage of boards at the right. `back` is the distance of their facades behind
   * the middle of the tree. Each cottage holds its kind, the x of its middle as a part of the
   * reach of the tree, the width of its facade, the index of its paint, its turn toward the stage
   * axis in radians, its scale, and its seed. The cottages are smaller than a real cottage, as
   * the cottages of a toy village, so that their roofs stay below the top of the frame of the
   * default view.
   */
  cottages: {
    back: 1.3,
    plans: [
      { kind: 'stone', x: -2.25, width: 4.9, paint: 0, turn: 0.2, scale: 0.72, seed: 4102 },
      { kind: 'log', x: 2.05, width: 4.5, paint: 3, turn: 0.1, scale: 0.86, seed: 4217 },
    ],
  },
  /**
   * The church: the x and the z of the middle of the front of its tower, as parts of `u`, the
   * radius of the level place under it, the side of its tower, the height of the walls of its
   * tower, and the top of its spire. It stands on a hill far behind the town, so that the default
   * view shows the night and the forest behind the tree, as in `town-target.webp`.
   */
  church: { at: [0.75, -3.5], pad: 30, tower: 4.6, height: 17, spire: 31 },
  /** The market stalls: their number at each side, and the distance of their front from the stage edge. */
  stalls: { count: 3, gap: 2.0, space: 0.7 },
  /**
   * The lamp posts: their height, their distance from the stage edge, the half side of a post,
   * and the half side of the glass of a lantern head. The head is large for its post, with a
   * thick cap of snow, so that a lamp is a chunky form.
   */
  lanterns: { height: 2.7, gap: 1.25, post: 0.07, glass: 0.2 },
  /**
   * The strings between two lamp posts: the number of bulbs of each string, its sag, and the size
   * of a bulb. All bulbs of the town have one warm color ({@link TOWN_COLORS}.fairy), because
   * bulbs in four colors made many small points that drew the eye from the players.
   */
  string: { bulbs: 9, sag: 0.55, size: 0.26 },
  /**
   * The path in front of the stage toward the audience, with a row of a few paper lanterns at
   * each side: its width, its length as a part of `u`, the distance of its first lanterns from the
   * stage edge, the spacing of its lanterns, and the sway of its middle. No lantern stands around
   * the stage, because a ring of small lights drew the eye from the players.
   */
  path: { width: 2.6, length: 1.15, start: 3.4, spacing: 2.6, sway: 0.5 },
  /**
   * The young lit pines at the corners of the square: the lowest and the highest pine, the number
   * of sides of each tier, and the share of the normal of the round tier in the light of each
   * corner of a face (`softNormal()`), as for the pines of the forest.
   */
  young: { height: [2.6, 3.6], sides: 10, soft: 0.65 },
  /**
   * The cutaway of the square: a camera farther from the stage than a building sees no building
   * within this angle of its own direction from the stage middle, so that no house stands in
   * front of the orchestra. A camera in or near the footprint of a building does not see it.
   */
  cutaway: (38 * Math.PI) / 180,
  /** The height of the snowman in front of the stage. */
  snowman: 1.5,
  /** The number of gifts at the foot of the great tree. */
  gifts: 6,
  /**
   * The falling snow: the radius and the height of its column, as parts of `u`, and the radius of
   * the space around the players that no flake covers, as a part of the half stage side.
   */
  snow: { radius: 1.25, height: 1.0, clear: 1.25 },
} as const;

/**
 * The number of snowflakes of each quality tier. The flakes are few and large, so that the snow
 * is calm and the lights of the town stay clear.
 */
const SNOW_COUNTS: Readonly<Record<QualityTier, number>> = {
  high: 800,
  medium: 650,
  'medium-125': 600,
  'medium-100': 500,
  low: 350,
};

/** The colors of the town, in linear values. A light value above 1 goes into the bloom. */
export const TOWN_COLORS = {
  snow: [0.7, 0.72, 0.82],
  pine: [0.018, 0.05, 0.032],
  pineDark: [0.01, 0.03, 0.022],
  bark: [0.05, 0.03, 0.02],
  heroPine: [0.02, 0.075, 0.04],
  iron: [0.018, 0.018, 0.022],
  lamp: [7, 3.8, 1.3],
  fairy: [4.4, 2.7, 1.05],
  star: [14, 9, 3.2],
} as const;

/** The colors of the gifts and of their ribbons, in linear values. */
const GIFT_COLORS: readonly (readonly [Rgb, Rgb])[] = [
  [
    [0.42, 0.02, 0.02],
    [0.6, 0.45, 0.12],
  ],
  [
    [0.03, 0.2, 0.07],
    [0.55, 0.04, 0.03],
  ],
  [
    [0.62, 0.62, 0.65],
    [0.45, 0.02, 0.03],
  ],
  [
    [0.6, 0.5, 0.36],
    [0.5, 0.03, 0.03],
  ],
  [
    [0.55, 0.38, 0.1],
    [0.03, 0.18, 0.06],
  ],
];

/** The colors of the pools of warm light that the bake puts on the snow, in linear values. */
const POOLS = {
  /** The bounce of the lit stage. */
  stage: [0.95, 0.55, 0.25],
  /** The glow of all the lights of the square: one wide pool around the stage. */
  square: [0.42, 0.23, 0.09],
  /** The light of a lamp post. */
  lamp: [0.9, 0.48, 0.16],
  /** The light of a paper lantern. */
  paper: [0.42, 0.22, 0.07],
} as const satisfies Record<string, Rgb>;

/**
 * Gives the town unit: the stage side, with {@link TOWN}.minUnit as its minimum.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The unit, in meters.
 */
export function townUnit(stageSide: number): number {
  return Math.max(stageSide, TOWN.minUnit);
}

/**
 * Gives the x of the middle of the path in front of the stage at a depth: a soft sway.
 *
 * @param z The z, in meters.
 * @returns The x, in meters.
 */
function pathX(z: number): number {
  return TOWN.path.sway * Math.sin(z * 0.35);
}

/** The height of the ground of the square: the foot of the stage. */
const FLOOR_Y = -STAGE_THICKNESS;

/** One young pine of the square. */
interface Pine {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly seed: number;
}

/**
 * Adds one low-poly pine: a trunk and tiers of cones with jagged skirts, with snow on the upper
 * part of each tier. Each corner of a tier takes the light of a normal near the normal of the
 * round tier, so the flat faces show only a little. The branch tips of a tier differ in their
 * reach and their height, so the rim of a tier is uneven.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param pine The pine.
 * @param base The y of the ground at the pine.
 * @param green The linear color of the needles.
 */
function addPine(list: Triangles, bake: Bake, pine: Pine, base: number, green: Rgb): void {
  const { sides, soft } = TOWN.young;
  const random = randomOf(pine.seed);
  const h = pine.height;
  const trunkR = 0.045 * h;
  const trunkTop = base + 0.22 * h;
  for (let k = 0; k < 6; k++) {
    const a0 = (k / 6) * Math.PI * 2;
    const a1 = ((k + 1) / 6) * Math.PI * 2;
    const p0: Vec3 = [pine.x + Math.cos(a0) * trunkR, base - 0.2, pine.z + Math.sin(a0) * trunkR];
    const p1: Vec3 = [pine.x + Math.cos(a1) * trunkR, base - 0.2, pine.z + Math.sin(a1) * trunkR];
    const q0: Vec3 = [p0[0], trunkTop, p0[2]];
    const q1: Vec3 = [p1[0], trunkTop, p1[2]];
    list.lit(bake, p0, q1, p1, TOWN_COLORS.bark);
    list.lit(bake, p0, q0, q1, TOWN_COLORS.bark);
  }

  const tiers = 4 + Math.floor(random() * 2);
  for (let i = 0; i < tiers; i++) {
    const share = i / tiers;
    const y0 = base + h * (0.14 + 0.62 * share);
    const radius = 0.4 * h * (1 - share * 0.78) * (0.9 + 0.2 * random());
    const apex = y0 + h * (0.34 - 0.1 * share);
    const top: Vec3 = [pine.x, i === tiers - 1 ? base + h : apex, pine.z];
    const turn = random() * Math.PI * 2;
    const skirt: Vec3[] = [];
    const middle: Vec3[] = [];
    const turns: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = turn + ((k + 0.3 * (random() - 0.5)) / sides) * Math.PI * 2;
      const r = radius * (0.76 + 0.3 * random());
      const droop = (0.02 - 0.09 * random()) * h * 0.3;
      skirt.push([pine.x + Math.cos(a) * r, y0 + droop, pine.z + Math.sin(a) * r]);
      const m = 0.45 + 0.1 * random();
      middle.push([
        top[0] + (skirt[k]![0] - top[0]) * m,
        top[1] + (skirt[k]![1] - top[1]) * m,
        top[2] + (skirt[k]![2] - top[2]) * m,
      ]);
      turns.push(a);
    }
    const tone = mix(green, TOWN_COLORS.pineDark, random() * 0.5);
    // The slope of the cone of the tier. The snow lies on the top of the branches, so its normal
    // points up more.
    const rise = radius / (top[1] - y0);
    const up: Vec3 = [0, 1, 0];
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const s0 = skirt[k]!;
      const s1 = skirt[j]!;
      const m0 = middle[k]!;
      const m1 = middle[j]!;
      const n0 = roundNormal(turns[k]!, rise);
      const n1 = roundNormal(turns[j]!, rise);
      // The snow lies on the upper part of each tier, with a few streaks lower down.
      const cap = mix(TOWN_COLORS.snow, tone, random() * 0.25);
      const snow0 = roundNormal(turns[k]!, rise + 0.7);
      const snow1 = roundNormal(turns[j]!, rise + 0.7);
      list.round(bake, [top, m1, m0], [up, snow1, snow0], cap, soft);
      const streak = random() < 0.3 ? mix(tone, TOWN_COLORS.snow, 0.55) : tone;
      list.round(bake, [m0, m1, s1], [n0, n1, n1], streak, soft);
      list.round(bake, [m0, s1, s0], [n0, n1, n0], tone, soft);
      const under: Vec3 = [pine.x, y0 + 0.04 * h, pine.z];
      list.lit(bake, s0, s1, under, TOWN_COLORS.pineDark);
    }
  }
}

/** The parts of the great tree that other parts need: its place, its tiers, and its lights. */
interface GreatTree {
  readonly unit: number;
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly height: number;
  /** Each tier: the y of its skirt, the y of its apex, and its skirt radius. */
  readonly tiers: readonly (readonly [number, number, number])[];
}

/**
 * Gives the radius of the outside of the great tree at a height: the largest cone of its tiers.
 *
 * @param tree The great tree.
 * @param y The height.
 * @returns The radius, in meters, or 0 above the tree.
 */
function treeRadiusAt(tree: GreatTree, y: number): number {
  let radius = 0;
  for (const [y0, apex, r] of tree.tiers) {
    if (y >= y0 && y <= apex) {
      radius = Math.max(radius, (r * (apex - y)) / (apex - y0));
    }
  }
  return radius;
}

/**
 * Plans the great tree: its place behind the stage and its tiers.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The town unit.
 * @returns The plan.
 */
function planTree(stageSide: number, unit: number): GreatTree {
  const height = TOWN.tree.height * unit;
  const z = -(stageSide / 2 + TOWN.tree.gap * unit + TOWN.tree.radius * height * 0.6);
  const base = FLOOR_Y;
  const tiers: [number, number, number][] = [];
  const n = TOWN.tree.tiers;
  for (let i = 0; i < n; i++) {
    const share = i / n;
    const y0 = base + height * (0.08 + 0.74 * share);
    const apex = i === n - 1 ? base + height : y0 + height * (0.24 - 0.08 * share);
    const r = TOWN.tree.radius * height * (1 - share * 0.86);
    tiers.push([y0, apex, r]);
  }
  return { unit, x: 0, z, base, height, tiers };
}

/**
 * Places the lights of the great tree: garlands of warm fairy lights that wind up the tree in
 * clear spirals.
 *
 * @param tree The great tree.
 * @returns The bulbs.
 */
function treeBulbs(tree: GreatTree): Bulb[] {
  const random = randomOf(2412);
  const bulbs: Bulb[] = [];
  const top = tree.base + tree.height * 0.97;
  const bottom = tree.base + tree.height * 0.1;
  const { garlands, turns, count, size } = TOWN.tree.lights;
  for (let g = 0; g < garlands; g++) {
    for (let k = 0; k < count; k++) {
      const s = k / (count - 1);
      const y = bottom + (top - bottom) * s;
      const a = (g / garlands) * Math.PI * 2 + s * turns * Math.PI * 2;
      const r = treeRadiusAt(tree, y) * 0.97 + 0.06;
      if (r <= 0.1) {
        continue;
      }
      bulbs.push({
        at: [tree.x + Math.sin(a) * r, y, tree.z + Math.cos(a) * r],
        color: TOWN_COLORS.fairy,
        size,
        phase: random() * Math.PI * 2,
      });
    }
  }
  return bulbs;
}

/**
 * Places the bulbs of a lit pine: one spiral of a few warm bulbs from its lowest tier to its top,
 * on the outside of the tiers.
 *
 * @param pine The pine.
 * @param base The y of the ground at the pine.
 * @param random The random source.
 * @returns The bulbs.
 */
function pineBulbs(pine: Pine, base: number, random: () => number): Bulb[] {
  const bulbs: Bulb[] = [];
  const h = pine.height;
  const count = Math.round(6 + h * 2.5);
  const turns = 2 + random();
  const phase = random() * Math.PI * 2;
  for (let k = 0; k < count; k++) {
    const s = k / (count - 1);
    const t = 0.16 + 0.78 * s;
    const r = 0.36 * h * (1 - (t - 0.14) / 0.9) + 0.05;
    const a = phase + s * turns * Math.PI * 2;
    bulbs.push({
      at: [pine.x + Math.sin(a) * r, base + t * h, pine.z + Math.cos(a) * r],
      color: TOWN_COLORS.fairy,
      size: 0.24,
      phase: random() * Math.PI * 2,
    });
  }
  return bulbs;
}

/**
 * Adds the great tree: tiers of jagged cones in a deep green, warmed by its own lights, with snow
 * on the tips of the branches, a trunk, gifts at its foot, and a star on its top.
 *
 * @param list The triangles.
 * @param bake The lights of the bake, with the bulbs of the tree.
 * @param tree The great tree.
 */
function addGreatTree(list: Triangles, bake: Bake, tree: GreatTree): void {
  const random = randomOf(1912);
  const sides = TOWN.tree.sides;
  const trunkR = 0.035 * tree.height;
  for (let k = 0; k < 8; k++) {
    const a0 = (k / 8) * Math.PI * 2;
    const a1 = ((k + 1) / 8) * Math.PI * 2;
    const p0: Vec3 = [
      tree.x + Math.cos(a0) * trunkR,
      tree.base - 0.2,
      tree.z + Math.sin(a0) * trunkR,
    ];
    const p1: Vec3 = [
      tree.x + Math.cos(a1) * trunkR,
      tree.base - 0.2,
      tree.z + Math.sin(a1) * trunkR,
    ];
    const y = tree.base + tree.height * 0.12;
    list.lit(bake, p0, [p1[0], y, p1[2]], p1, TOWN_COLORS.bark);
    list.lit(bake, p0, [p0[0], y, p0[2]], [p1[0], y, p1[2]], TOWN_COLORS.bark);
  }

  for (const [y0, apex, radius] of tree.tiers) {
    const turn = random() * Math.PI * 2;
    const rings = 3;
    // Each tier is a cone in three rings from the apex to the skirt, so that the light of the bulbs
    // and the snow change along the branch.
    const ring = (step: number): Vec3[] => {
      const out: Vec3[] = [];
      for (let k = 0; k < sides; k++) {
        const a = turn + ((k + (step % 2) * 0.5) / sides) * Math.PI * 2;
        const share = step / rings;
        const jag = step === rings ? (k % 2 === 0 ? 1.06 : 0.84) : 1;
        const r = radius * share * jag;
        const droop = step === rings && k % 2 === 0 ? -0.05 * (apex - y0) : 0;
        out.push([
          tree.x + Math.sin(a) * r,
          apex + (y0 - apex) * share + droop,
          tree.z + Math.cos(a) * r,
        ]);
      }
      return out;
    };
    const top: Vec3 = [tree.x, apex, tree.z];
    let previous = ring(1);
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const snow = random() < 0.45 ? 0.32 : 0.1;
      list.lit(
        bake,
        top,
        previous[j]!,
        previous[k]!,
        mix(TOWN_COLORS.heroPine, TOWN_COLORS.snow, snow),
      );
    }
    const { share: tipShare, snow: tipSnow } = TOWN.tree.tips;
    for (let step = 2; step <= rings; step++) {
      const next = ring(step);
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const green = mix(TOWN_COLORS.heroPine, TOWN_COLORS.pineDark, random() * 0.4);
        const dusted = random() < 0.25 ? mix(green, TOWN_COLORS.snow, 0.3) : green;
        // The snow lies on the tips of the branches: the outer ring of the tier.
        const tip =
          step === rings && random() < tipShare ? mix(green, TOWN_COLORS.snow, tipSnow) : null;
        list.lit(bake, previous[k]!, previous[j]!, next[j]!, tip ?? dusted);
        list.lit(bake, previous[k]!, next[j]!, next[k]!, tip ?? green);
      }
      previous = next;
    }
    const under: Vec3 = [tree.x, y0 + (apex - y0) * 0.15, tree.z];
    for (let k = 0; k < sides; k++) {
      list.lit(bake, previous[k]!, previous[(k + 1) % sides]!, under, TOWN_COLORS.pineDark);
    }
  }

  addGifts(list, bake, tree, random);
  const { size, lift } = TOWN.tree.star;
  addStar(list, [tree.x, tree.base + tree.height + lift, tree.z], size);
}

/**
 * Adds a few large gifts at the foot of the great tree, on the side of the stage.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param tree The great tree.
 * @param random The random source.
 */
function addGifts(list: Triangles, bake: Bake, tree: GreatTree, random: () => number): void {
  const reach = TOWN.tree.radius * tree.height;
  for (let k = 0; k < TOWN.gifts; k++) {
    const a = ((k + 0.5) / TOWN.gifts - 0.5 + (random() - 0.5) * 0.08) * Math.PI * 1.2;
    const r = reach * (0.7 + 0.25 * random());
    const x = tree.x + Math.sin(a) * r;
    const z = tree.z + Math.cos(a) * r;
    const w = 0.6 + 0.3 * random();
    const h = 0.45 + 0.3 * random();
    const colors = GIFT_COLORS[Math.floor(random() * GIFT_COLORS.length)]!;
    addBox(
      list,
      bake,
      [x, FLOOR_Y - 0.03, z],
      [w, h, w * (0.7 + 0.5 * random())],
      random() * Math.PI,
      colors,
    );
  }
}

/**
 * Adds a five-point star with a front and a back face and thick edges, in a light color above 1,
 * so that the bloom makes it shine.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param size The outer radius.
 */
function addStar(list: Triangles, c: Vec3, size: number): void {
  const points: Vec3[] = [];
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    const r = k % 2 === 0 ? size : size * 0.42;
    points.push([c[0] + Math.sin(a) * r, c[1] + Math.cos(a) * r, c[2]]);
  }
  const depth = size * 0.18;
  const front: Vec3 = [c[0], c[1], c[2] + depth];
  const back: Vec3 = [c[0], c[1], c[2] - depth];
  const star = TOWN_COLORS.star;
  for (let k = 0; k < 10; k++) {
    const p = points[k]!;
    const q = points[(k + 1) % 10]!;
    const shade = k % 2 === 0 ? 1 : 0.7;
    list.add(front, p, q, [star[0] * shade, star[1] * shade, star[2] * shade]);
    list.add(back, q, p, [star[0] * shade * 0.8, star[1] * shade * 0.8, star[2] * shade * 0.8]);
  }
}

/** One lantern post of the ring around the clearing. */
interface Lantern {
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly top: number;
}

/**
 * Places the lamp posts around the stage: at the four corners and at the middle of each side,
 * with no post behind the middle of the stage, in front of the great tree. The two lists run
 * from the front to the back, one for each side, so that a string hangs between two neighbors.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The posts of the left side and of the right side.
 */
function placeLanterns(stageSide: number): [Lantern[], Lantern[]] {
  const c = stageSide / 2 + TOWN.lanterns.gap;
  const post = (x: number, z: number): Lantern => ({
    x,
    z,
    base: FLOOR_Y,
    top: FLOOR_Y + TOWN.lanterns.height,
  });
  return [
    [post(-c, c * 0.9), post(-c, 0), post(-c, -c)],
    [post(c, c * 0.9), post(c, 0), post(c, -c)],
  ];
}

/**
 * Adds the lantern posts: a dark iron post and a lantern head with lit glass.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param posts The posts.
 */
function addLanterns(list: Triangles, bake: Bake, posts: readonly Lantern[]): void {
  for (const post of posts) {
    const { post: r, glass } = TOWN.lanterns;
    for (let k = 0; k < 4; k++) {
      const a0 = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const a1 = ((k + 1) / 4) * Math.PI * 2 + Math.PI / 4;
      const p0: Vec3 = [post.x + Math.cos(a0) * r, post.base - 0.2, post.z + Math.sin(a0) * r];
      const p1: Vec3 = [post.x + Math.cos(a1) * r, post.base - 0.2, post.z + Math.sin(a1) * r];
      const low = post.top - glass * 2.4;
      list.lit(bake, p0, [p1[0], low, p1[2]], p1, TOWN_COLORS.iron);
      list.lit(bake, p0, [p0[0], low, p0[2]], [p1[0], low, p1[2]], TOWN_COLORS.iron);
      // The glass of the lantern, and its roof.
      const g0: Vec3 = [post.x + Math.cos(a0) * glass, low, post.z + Math.sin(a0) * glass];
      const g1: Vec3 = [post.x + Math.cos(a1) * glass, low, post.z + Math.sin(a1) * glass];
      const t0: Vec3 = [g0[0], post.top, g0[2]];
      const t1: Vec3 = [g1[0], post.top, g1[2]];
      list.add(g0, t1, g1, TOWN_COLORS.lamp);
      list.add(g0, t0, t1, TOWN_COLORS.lamp);
      const roof: Vec3 = [post.x, post.top + glass * 1.1, post.z];
      const e0: Vec3 = [
        post.x + Math.cos(a0) * glass * 1.35,
        post.top,
        post.z + Math.sin(a0) * glass * 1.35,
      ];
      const e1: Vec3 = [
        post.x + Math.cos(a1) * glass * 1.35,
        post.top,
        post.z + Math.sin(a1) * glass * 1.35,
      ];
      list.lit(bake, e0, roof, e1, TOWN_COLORS.iron);
      list.lit(bake, e0, [post.x, post.top, post.z], e1, TOWN_COLORS.iron);
      // A thick cap of snow lies on the roof of the lantern, and hangs a little past its edge.
      const cap = (a: number, y: number): Vec3 => [
        post.x + Math.cos(a) * glass * 1.5,
        post.top + glass * y,
        post.z + Math.sin(a) * glass * 1.5,
      ];
      const crown: Vec3 = [roof[0], roof[1] + glass * 0.7, roof[2]];
      list.lit(bake, cap(a0, 0.45), crown, cap(a1, 0.45), TOWN_COLORS.snow);
      list.lit(bake, cap(a0, 0.05), cap(a0, 0.45), cap(a1, 0.45), TOWN_COLORS.snow);
      list.lit(bake, cap(a0, 0.05), cap(a1, 0.45), cap(a1, 0.05), TOWN_COLORS.snow);
    }
  }
}

/** The strings of bulbs between the lantern posts. */
interface Strings {
  /** The bulbs. */
  readonly bulbs: Bulb[];
  /** The two ends of each segment of the cables, x, y, z. */
  readonly lines: number[];
}

/**
 * Places the strings of bulbs between two neighbor lantern posts, with a sag in the middle.
 *
 * @param posts The posts.
 * @returns The bulbs, and the line of each string.
 */
function stringLights(posts: readonly Lantern[]): Strings {
  const random = randomOf(77);
  const bulbs: Bulb[] = [];
  const lines: number[] = [];
  const { bulbs: count, sag, size } = TOWN.string;
  for (let k = 0; k + 1 < posts.length; k++) {
    const a = posts[k]!;
    const b = posts[k + 1]!;
    const ya = a.top - 0.42;
    const yb = b.top - 0.42;
    const pointAt = (t: number): Vec3 => [
      a.x + (b.x - a.x) * t,
      ya + (yb - ya) * t - sag * 4 * t * (1 - t),
      a.z + (b.z - a.z) * t,
    ];
    const steps = 16;
    for (let s = 0; s < steps; s++) {
      lines.push(...pointAt(s / steps), ...pointAt((s + 1) / steps));
    }
    for (let i = 1; i < count; i++) {
      const at = pointAt(i / count);
      bulbs.push({
        at: [at[0], at[1] - 0.05, at[2]],
        color: TOWN_COLORS.fairy,
        size,
        phase: random() * Math.PI * 2,
      });
    }
  }
  return { bulbs, lines };
}

// The cutaway of the square: a building between the camera and the stage, or with the camera in
// or near its footprint, leaves the view. Its anchor holds the middle of the building on the
// floor (x, z) and the radius of its footprint.
const CUTAWAY = /* glsl */ `
uniform vec2 uCamera;
uniform float uCutaway;
bool cutAway(vec3 anchor) {
  float reach = length(anchor.xy);
  float distance = length(uCamera);
  bool behind = reach + 1.0 < distance && dot(anchor.xy / max(reach, 1e-3), uCamera / max(distance, 1e-3)) > uCutaway;
  bool inside = length(uCamera - anchor.xy) < anchor.z + 0.8;
  return behind || inside;
}
`;

// The buildings: as the near parts, and with the cutaway. The corners of a cut building leave the
// clip space, so the GPU drops its triangles, as in the hall.
const BUILDING_VERTEX = /* glsl */ `
attribute vec3 anchor;
attribute float surface;
${CUTAWAY}
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
varying vec2 vAnchor;
void main() {
  vColor = color;
  vSurface = surface;
  vAnchor = anchor.xy;
  if (cutAway(anchor)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    return;
  }
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

// The near parts keep their depth, but a point past the far plane stays at the far plane, so a
// far pine or the edge of the ground is not cut. The far pines draw first.
const NEAR_VERTEX = /* glsl */ `
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  vColor = color;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

// The buildings: the pattern of the kind of surface of each vertex (SURFACES of
// christmas-town-mesh.ts) in world space. The face normal comes from the slopes of the world
// place, and a face has the coordinates `p`: along the face on the floor, and up. Far from the
// camera, each pattern fades to its mean, so it does not shimmer.
const BUILDING_FRAGMENT = /* glsl */ `
uniform float uFloor;
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
varying vec2 vAnchor;

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

// A bond of blocks: rows of the height size.y, each row moved by half a block. The result holds
// the distance to the nearest joint in meters, the cell of the block, and the height in the row.
vec4 bond(vec2 p, vec2 size) {
  float row = floor(p.y / size.y);
  float x = p.x / size.x + 0.5 * mod(row, 2.0);
  vec2 f = vec2(fract(x), fract(p.y / size.y));
  vec2 e = min(f, 1.0 - f) * size;
  return vec4(min(e.x, e.y), floor(x), row, f.y);
}

void main() {
  int kind = int(vSurface + 0.5);
  vec3 color = vColor;
  if (kind > 0) {
    // A zero cross at a grazing angle gives no normal: a NaN would spread through the blur.
    vec3 slopes = cross(dFdx(vWorld), dFdy(vWorld));
    float area = length(slopes);
    vec3 normal = area > 1e-12 ? slopes / area : vec3(0.0, 1.0, 0.0);
    vec2 side = vec2(-normal.z, normal.x);
    float across = length(side);
    side = across > 1e-3 ? side / across : vec2(1.0, 0.0);
    vec2 p = vec2(dot(vWorld.xz, side), vWorld.y);
    float upright = 1.0 - smoothstep(0.5, 0.8, abs(normal.y));
    // The size of a pixel on the face, in meters.
    float px = max(fwidth(p.x), fwidth(p.y)) + 1e-5;
    if (kind == 1) {
      // Old lime plaster: a soft mottle, faint rain streaks, and damp grime low on the wall.
      float fine = 1.0 - smoothstep(0.01, 0.03, px);
      float m = noise(p * vec2(0.8, 1.1)) * 0.55 + noise(p * 3.1 + 7.0) * 0.3 + mix(0.5, noise(p * 9.0 + 3.0), fine) * 0.15;
      float tone = 0.86 + 0.28 * m;
      tone *= 1.0 - 0.1 * smoothstep(0.55, 0.85, noise(vec2(p.x * 4.0, p.y * 0.2)));
      float grime = 1.0 - smoothstep(0.1, 1.0 + 0.6 * noise(vec2(p.x * 0.9, 1.7)), vWorld.y - uFloor);
      color *= mix(1.0, tone * mix(1.0, 0.66, grime), upright);
    } else if (kind == 2 || kind == 6) {
      // Boards in horizontal lines, or upright planks. A board is a little lighter at its top
      // edge, as each board overlaps the one below it.
      float y = kind == 2 ? p.y / 0.19 : p.x / 0.15;
      float w = fwidth(y);
      float line = 1.0 - smoothstep(0.0, 0.06 + w, abs(fract(y) - 0.5) * 2.0 - 0.88);
      float fade = (1.0 - smoothstep(0.25, 0.6, w)) * upright;
      float board = 1.0 - 0.24 * line * fade;
      board += 0.05 * smoothstep(0.6, 1.0, fract(y)) * fade;
      board *= 1.0 + (hash2(vec2(floor(y), 5.0)) - 0.5) * 0.16 * fade;
      color *= board;
    } else if (kind == 3 || kind == 4) {
      // Stone or brick: a tone for each block, a light top edge, and dark or light joints.
      vec2 size = kind == 3 ? vec2(0.62, 0.31) : vec2(0.25, 0.085);
      vec4 b = bond(p, size);
      float joint = 1.0 - smoothstep(0.0, px * 1.2 + 0.006, b.x - (kind == 3 ? 0.012 : 0.009));
      float fade = (1.0 - smoothstep(0.12, 0.3, px / size.y)) * upright;
      float tone = 0.8 + 0.4 * hash2(b.yz + vAnchor);
      tone *= 0.94 + 0.12 * b.w;
      if (kind == 3) {
        tone *= 0.9 + 0.2 * noise(p * 7.0);
      }
      vec3 mortar = kind == 3 ? color * 0.42 : vec3(dot(color, vec3(0.3, 0.59, 0.11))) * 1.5;
      color = mix(color, mix(color * tone, mortar, joint), fade);
    } else if (kind == 5) {
      // The roof: clay tiles in rows along the slope, under snow with a few large patches of
      // thin snow. The rows show through the snow as soft steps. The color holds the light
      // alone. The underside of an eave is dark wood.
      float rise = sqrt(max(1.0 - normal.y * normal.y, 0.05));
      vec2 q = vec2(p.x, vWorld.y / rise);
      vec2 size = vec2(0.24, 0.3);
      float row = floor(q.y / size.y);
      float x = q.x / size.x + 0.5 * mod(row, 2.0);
      vec2 f = vec2(fract(x), fract(q.y / size.y));
      float fade = 1.0 - smoothstep(0.1, 0.3, px / rise / size.y);
      float curve = 1.0 - pow(abs(f.x - 0.5) * 2.0, 2.0);
      float lip = 1.0 - smoothstep(0.0, 0.2, f.y);
      float under = smoothstep(0.8, 1.0, f.y);
      float h = hash2(vAnchor * 0.37 + 1.3);
      vec3 clay = h < 0.55 ? vec3(0.3, 0.075, 0.035) : (h < 0.82 ? vec3(0.19, 0.055, 0.032) : vec3(0.07, 0.075, 0.09));
      float tone = (0.66 + 0.3 * curve + 0.35 * lip - 0.45 * under) * (0.84 + 0.32 * hash2(vec2(floor(x), row) + 3.1));
      vec3 tiles = clay * mix(1.0, tone, fade);
      float n = noise(vec2(q.x * 0.4, q.y * 0.28) + vAnchor) * 0.75 + noise(vec2(q.x * 1.3, q.y * 0.8) + 4.0) * 0.25;
      // In a patch, a thin coat of snow lets the tiles show: the snow stays in the troughs between
      // the tiles and on their lower lips, so that a patch reads as tiles under snow.
      float thin = 0.4 + 0.3 * (1.0 - curve) * fade + 0.15 * lip * fade;
      float cover = mix(thin, 1.0, smoothstep(0.17, 0.27, n));
      vec3 snow = vec3(0.7, 0.72, 0.82) * (1.0 - 0.07 * under * fade + 0.03 * lip * fade);
      color = vColor * mix(tiles, snow, cover);
      if (!gl_FrontFacing) {
        color = vColor * vec3(0.05, 0.03, 0.02);
      }
    }
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

// The smoke of the chimneys: each puff rises in a loop of its height, grows, drifts with the wind,
// and fades, as a soft gray disc in the faint light of the town. The gray is near the tone of the
// lit snow, so that a puff in front of a white roof shows no dark stain.
const SMOKE_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uPixels;
varying float vAlpha;
void main() {
  float life = fract(uTime * (0.05 + 0.03 * seed.x) + seed.y);
  vec3 p = position + vec3(life * 2.2 + sin(uTime * 0.4 + seed.z * 6.0) * 0.25 * life, life * 5.0, life * 0.8);
  vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
  float size = 0.35 + life * 1.6;
  gl_PointSize = clamp(2.0 * size * projectionMatrix[1][1] * uPixels * 0.5 / -view.z, 1.0, 180.0);
  vAlpha = smoothstep(0.0, 0.12, life) * (1.0 - smoothstep(0.45, 1.0, life)) * (0.5 + 0.5 * seed.w);
  gl_Position = projectionMatrix * view;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

const SMOKE_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.2, 1.0, d)) * vAlpha * 0.2;
  gl_FragColor = vec4(vec3(0.2, 0.21, 0.27), a);
  #include <colorspace_fragment>
}
`;

const NEAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

// A light point: a bright core and a soft halo that face the camera, with a slow twinkle. The
// size is in meters, so a near bulb is a large soft disc. A bulb of a building, such as a candle
// in a window, leaves the view with its building (CUTAWAY).
const BULB_VERTEX = /* glsl */ `
attribute vec3 tint;
attribute float size;
attribute float phase;
#ifdef CUTAWAY
attribute vec3 anchor;
${CUTAWAY}
#endif
uniform float uPixels;
uniform float uTime;
uniform float uTwinkle;
varying vec3 vTint;
varying float vCore;
void main() {
  #ifdef CUTAWAY
  if (cutAway(anchor)) {
    gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
    gl_PointSize = 0.0;
    vTint = vec3(0.0);
    vCore = 0.0;
    return;
  }
  #endif
  vec4 view = viewMatrix * modelMatrix * vec4(position, 1.0);
  float pixels = 2.0 * size * projectionMatrix[1][1] * uPixels * 0.5 / -view.z;
  gl_PointSize = clamp(pixels, 2.0, 220.0);
  // A small bulb keeps its light: the core grows to one pixel and the light falls with it.
  vCore = clamp(pixels / gl_PointSize, 0.15, 1.0);
  float twinkle = 1.0 - uTwinkle + uTwinkle * (0.55 + 0.45 * sin(uTime * 1.7 + phase * 3.0));
  vTint = tint * twinkle;
  float distance = length(view.xyz);
  view.xyz *= 1.0 - min(size, distance - 0.2) / distance;
  gl_Position = projectionMatrix * view;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

const BULB_FRAGMENT = /* glsl */ `
varying vec3 vTint;
varying float vCore;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float core = exp(-d * d * 60.0 / (vCore * vCore + 0.02));
  float halo = exp(-d * d * 5.0) * (1.0 - smoothstep(0.75, 1.0, d));
  gl_FragColor = vec4(vTint * (core * 0.9 + halo * 0.07) * vCore, 1.0);
  #include <colorspace_fragment>
}
`;

// The rays of the star: a soft glow with four long thin rays, in light above 1.
const FLARE_FRAGMENT = /* glsl */ `
varying vec3 vTint;
varying float vCore;
void main() {
  vec2 p = (gl_PointCoord - 0.5) * 2.0;
  float d = length(p);
  float glow = exp(-d * d * 7.0) * 0.6;
  float rays = exp(-abs(p.x) * 70.0) * exp(-abs(p.y) * 2.2) + exp(-abs(p.y) * 70.0) * exp(-abs(p.x) * 2.2);
  float diagonal = exp(-abs(p.x - p.y) * 90.0) + exp(-abs(p.x + p.y) * 90.0);
  float light = glow + rays * 0.8 + diagonal * exp(-d * 4.0) * 0.25;
  gl_FragColor = vec4(vTint * light * (1.0 - smoothstep(0.85, 1.0, d)), 1.0);
  #include <colorspace_fragment>
}
`;

// The falling snow: each flake falls slowly at its own speed in a loop of the column height, and
// sways. A flake is a large soft disc, and a flake near the camera is out of focus: larger and
// faint. A flake leaves the view when the line of sight through it goes near the players, so that
// no flake covers a player from a camera at any place.
const SNOW_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uHeight;
uniform float uFloor;
uniform float uPixels;
uniform float uClear;
varying float vAlpha;
void main() {
  vec3 p = position;
  float fall = uTime * (0.2 + 0.25 * seed.x);
  p.y = uFloor + mod(position.y - fall, uHeight);
  p.x += sin(uTime * (0.15 + 0.25 * seed.w) + seed.y * 6.2832) * 0.5;
  p.z += cos(uTime * (0.12 + 0.2 * seed.w) + seed.y * 4.0) * 0.5;
  vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
  float size = 0.03 + 0.03 * seed.z;
  float pixels = 2.0 * size * projectionMatrix[1][1] * uPixels * 0.5 / -view.z;
  float blur = smoothstep(7.0, 2.0, -view.z);
  gl_PointSize = clamp(pixels * (1.0 + blur), 2.0, 24.0);
  float edge = smoothstep(0.0, 0.08, (p.y - uFloor) / uHeight) * smoothstep(1.0, 0.85, (p.y - uFloor) / uHeight);
  // The space of the players: a low ball around the middle of the stage, twice as wide as high.
  vec3 low = vec3(1.0, 2.0, 1.0);
  vec3 from = (cameraPosition - vec3(0.0, 1.0, 0.0)) * low;
  vec3 ray = (p - vec3(0.0, 1.0, 0.0)) * low - from;
  float reach = length(from + ray * max(-dot(from, ray) / dot(ray, ray), 0.0));
  float clear = smoothstep(uClear, uClear * 1.35, reach);
  // A far flake of less than a pixel fades out, so that the far snow is no field of fine points.
  vAlpha = edge * clear * clamp(pixels - 0.5, 0.0, 1.0) * (1.0 - blur * 0.85);
  gl_Position = projectionMatrix * view;
}
`;

const SNOW_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = exp(-d * d * 3.0) * (1.0 - smoothstep(0.8, 1.0, d)) * vAlpha;
  gl_FragColor = vec4(vec3(0.74, 0.72, 0.7), a * 0.6);
  #include <colorspace_fragment>
}
`;

/**
 * Makes the points of a list of bulbs.
 *
 * @param bulbs The bulbs.
 * @param fragment The fragment shader.
 * @param twinkle The share of the light that twinkles.
 * @param anchors The anchor of the building of each bulb, x, z, and radius, for the cutaway of
 *   the bulbs of the buildings, or null for bulbs that stay in the view.
 * @returns The points, with additive light and no depth write.
 */
function bulbPoints(
  bulbs: readonly Bulb[],
  fragment: string,
  twinkle: number,
  anchors: readonly number[] | null = null,
): Points {
  const positions = new Float32Array(bulbs.length * 3);
  const tints = new Float32Array(bulbs.length * 3);
  const sizes = new Float32Array(bulbs.length);
  const phases = new Float32Array(bulbs.length);
  for (const [i, bulb] of bulbs.entries()) {
    positions.set(bulb.at, i * 3);
    tints.set(bulb.color, i * 3);
    sizes[i] = bulb.size;
    phases[i] = bulb.phase;
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('tint', new BufferAttribute(tints, 3));
  geometry.setAttribute('size', new BufferAttribute(sizes, 1));
  geometry.setAttribute('phase', new BufferAttribute(phases, 1));
  const material = new ShaderMaterial({
    vertexShader: BULB_VERTEX,
    fragmentShader: fragment,
    uniforms: {
      uPixels: { value: 900 },
      uTime: { value: 0 },
      uTwinkle: { value: twinkle },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
  });
  if (anchors) {
    geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 3));
    material.defines = { CUTAWAY: '' };
    material.uniforms['uCamera'] = { value: new Vector2(0, 100) };
    material.uniforms['uCutaway'] = { value: Math.cos(TOWN.cutaway) };
  }
  return new Points(geometry, material);
}

/**
 * Makes the smoke of the chimneys: a few puffs at each chimney, each at its own place in the loop
 * of its rise.
 *
 * @param chimneys The tops of the chimneys.
 * @returns The points, with no depth write.
 */
function smokePoints(chimneys: readonly Vec3[]): Points {
  const puffs = 18;
  const random = randomOf(555);
  const positions = new Float32Array(chimneys.length * puffs * 3);
  const seeds = new Float32Array(chimneys.length * puffs * 4);
  for (const [i, top] of chimneys.entries()) {
    for (let k = 0; k < puffs; k++) {
      const n = i * puffs + k;
      positions.set(top, n * 3);
      seeds.set([random(), k / puffs, random(), random()], n * 4);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new BufferAttribute(seeds, 4));
  const material = new ShaderMaterial({
    vertexShader: SMOKE_VERTEX,
    fragmentShader: SMOKE_FRAGMENT,
    uniforms: { uTime: { value: 0 }, uPixels: { value: 900 } },
    transparent: true,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = 'chimney-smoke';
  points.frustumCulled = false;
  points.userData['captureHidden'] = true;
  return points;
}

/**
 * Makes the falling snow: flakes at random places in a column around the stage.
 *
 * @param unit The town unit.
 * @param half The half of the stage side, in meters, which sets the space with no flakes.
 * @returns The points, named `snowfall`, so that the capture of the environment hides them.
 */
function snowPoints(unit: number, half: number): Points {
  const count = SNOW_COUNTS.high;
  const random = randomOf(1224);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  const radius = TOWN.snow.radius * unit;
  const height = TOWN.snow.height * unit;
  for (let i = 0; i < count; i++) {
    const r = radius * Math.sqrt(random());
    const a = random() * Math.PI * 2;
    positions.set([Math.sin(a) * r, random() * height, Math.cos(a) * r], i * 3);
    seeds.set([random(), random(), random(), random()], i * 4);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(positions, 3));
  geometry.setAttribute('seed', new BufferAttribute(seeds, 4));
  const material = new ShaderMaterial({
    vertexShader: SNOW_VERTEX,
    fragmentShader: SNOW_FRAGMENT,
    uniforms: {
      uTime: { value: 0 },
      uHeight: { value: height },
      uFloor: { value: -STAGE_THICKNESS },
      uPixels: { value: 900 },
      uClear: { value: half * TOWN.snow.clear },
    },
    transparent: true,
    blending: NormalBlending,
    depthWrite: false,
  });
  const points = new Points(geometry, material);
  points.name = 'snowfall';
  points.frustumCulled = false;
  return points;
}

/**
 * Makes a material of baked colors.
 *
 * @param vertex The vertex shader.
 * @param fragment The fragment shader.
 * @param far True for a part at the far plane, with no depth test and no depth write.
 * @param colors True for a geometry with a color for each vertex.
 * @returns The material.
 */
function bakedMaterial(
  vertex: string,
  fragment: string,
  far: boolean,
  colors = true,
): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: colors,
    uniforms: { uTime: { value: 0 } },
  });
  if (far) {
    material.depthTest = false;
    material.depthWrite = false;
  }
  // A depth pass keeps this material, so that it also drops the cut buildings, as in the hall.
  material.allowOverride = false;
  return material;
}

/**
 * Places the paper lanterns on the snow: the two rows of the path in front of the stage.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The town unit.
 * @returns The place of each lantern on the snow.
 */
function placeLuminarias(stageSide: number, unit: number): Vec3[] {
  const half = stageSide / 2;
  const out: Vec3[] = [];
  const { width, length, start, spacing } = TOWN.path;
  for (let z = half + start; z < half + length * unit; z += spacing) {
    for (const row of [-1, 1]) {
      out.push([pathX(z) + (row * width) / 2, FLOOR_Y, z]);
    }
  }
  return out;
}

/**
 * Adds the paper lanterns: a small bag of warm lit paper on the snow, with a dark top.
 *
 * @param list The triangles.
 * @param places The places on the snow.
 */
function addLuminarias(list: Triangles, places: readonly Vec3[]): void {
  const w = 0.085;
  const h = 0.24;
  for (const [i, [x, y, z]] of places.entries()) {
    const turn = i * 0.7;
    const corners: Vec3[] = [];
    for (let k = 0; k < 4; k++) {
      const a = turn + (k * Math.PI) / 2;
      corners.push([x + Math.cos(a) * w * Math.SQRT2, y, z + Math.sin(a) * w * Math.SQRT2]);
    }
    for (let k = 0; k < 4; k++) {
      const p = corners[k]!;
      const q = corners[(k + 1) % 4]!;
      const glow: Rgb = k % 2 === 0 ? [1.05, 0.42, 0.09] : [0.75, 0.28, 0.06];
      list.add(p, [q[0], y + h, q[2]], q, glow);
      list.add(p, [p[0], y + h, p[2]], [q[0], y + h, q[2]], glow);
    }
    // The open top: the light of the candle inside, seen from above.
    const [c0, c1, c2, c3] = corners.map((c): Vec3 => [c[0], y + h * 0.85, c[2]]);
    if (c0 && c1 && c2 && c3) {
      list.add(c0, c2, c1, [1.8, 0.8, 0.2]);
      list.add(c0, c3, c2, [1.8, 0.8, 0.2]);
    }
  }
}

/**
 * Places the young lit pines: two at the back corners of the stage beside the great tree, and
 * two at the front corners beyond the stalls.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tree The great tree.
 * @returns The pines.
 */
function placeYoungPines(stageSide: number, tree: GreatTree): Pine[] {
  const random = randomOf(2025);
  const half = stageSide / 2;
  const reach = TOWN.tree.radius * tree.height;
  const [low, high] = TOWN.young.height;
  const places: [number, number][] = [
    [-(reach + 2.4), tree.z + 1.2],
    [reach + 2.4, tree.z + 1.2],
    [-(half + 2.6), half + 2.6],
    [half + 2.6, half + 2.6],
  ];
  return places.map(([x, z]) => ({
    x,
    z,
    height: low + (high - low) * random(),
    seed: Math.floor(random() * 1e9),
  }));
}

/**
 * Adds a snowman: three balls of snow, coal eyes and buttons, a carrot nose, a red scarf, and a
 * black hat, turned toward the stage.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The place on the snow.
 * @param size The height, in meters.
 */
function addSnowman(list: Triangles, bake: Bake, at: Vec3, size: number): void {
  const snow = TOWN_COLORS.snow;
  const coal: Rgb = [0.01, 0.01, 0.012];
  const k = size / 1.6;
  const [x, y, z] = at;
  // The snowman faces the stage middle.
  const facing = Math.atan2(-x, -z);
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  // The balls are wide and the head is large, so that the snowman is chunky.
  addBall(list, bake, [x, y + 0.45 * k, z], 0.55 * k, snow, 0, 3);
  addBall(list, bake, [x, y + 1.0 * k, z], 0.4 * k, snow, 0, 3);
  const head: Vec3 = [x, y + 1.42 * k, z];
  addBall(list, bake, head, 0.31 * k, snow, 0, 3);
  for (const side of [-1, 1]) {
    const ex = head[0] + fx * 0.27 * k + fz * side * 0.11 * k;
    const ez = head[2] + fz * 0.27 * k - fx * side * 0.11 * k;
    addBall(list, bake, [ex, head[1] + 0.07 * k, ez], 0.04 * k, coal, 0.3);
  }
  for (const [i, h] of [0.9, 1.03, 1.16].entries()) {
    const r = 0.4 * k - i * 0.02;
    addBall(list, bake, [x + fx * r * 0.97, y + h * k, z + fz * r * 0.97], 0.04 * k, coal, 0.3);
  }
  // The carrot: a short cone from the face out.
  const tip: Vec3 = [head[0] + fx * 0.5 * k, head[1] - 0.03 * k, head[2] + fz * 0.5 * k];
  const root: Vec3 = [head[0] + fx * 0.28 * k, head[1] - 0.03 * k, head[2] + fz * 0.28 * k];
  const carrot: Rgb = [0.55, 0.13, 0.01];
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2;
    const a1 = ((s + 1) / 5) * Math.PI * 2;
    const ring = (a: number): Vec3 => [
      root[0] + fz * Math.cos(a) * 0.055 * k,
      root[1] + Math.sin(a) * 0.055 * k,
      root[2] - fx * Math.cos(a) * 0.055 * k,
    ];
    list.lit(bake, tip, ring(a1), ring(a0), carrot);
  }
  // The scarf: a band between the head and the middle ball, and the hat: a brim and a crown.
  const red: Rgb = [0.45, 0.02, 0.02];
  const band = (yLow: number, yHigh: number, r: number, color: Rgb, top: boolean): void => {
    for (let s = 0; s < 10; s++) {
      const a0 = (s / 10) * Math.PI * 2;
      const a1 = ((s + 1) / 10) * Math.PI * 2;
      const p0: Vec3 = [x + Math.sin(a0) * r, yLow, z + Math.cos(a0) * r];
      const p1: Vec3 = [x + Math.sin(a1) * r, yLow, z + Math.cos(a1) * r];
      const q0: Vec3 = [p0[0], yHigh, p0[2]];
      const q1: Vec3 = [p1[0], yHigh, p1[2]];
      list.lit(bake, p0, p1, q1, color);
      list.lit(bake, p0, q1, q0, color);
      if (top) {
        list.lit(bake, q0, q1, [x, yHigh, z], color);
      }
    }
  };
  band(y + 1.16 * k, y + 1.29 * k, 0.31 * k, red, false);
  band(y + 1.66 * k, y + 1.69 * k, 0.33 * k, coal, true);
  band(y + 1.68 * k, y + 1.92 * k, 0.21 * k, coal, true);
}

/**
 * Creates the Christmas town around the stage (design 4.5, venues).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier, which sets the number of snowflakes.
 * @returns The group of the town.
 */
export function createChristmasTown(stageSide: number, tier: QualityTier): Group {
  const unit = townUnit(stageSide);
  const half = stageSide / 2;
  const tree = planTree(stageSide, unit);
  const treeReach = TOWN.tree.radius * tree.height;
  const [leftPosts, rightPosts] = placeLanterns(stageSide);
  const posts = [...leftPosts, ...rightPosts];
  const fairy = treeBulbs(tree);
  const leftStrings = stringLights(leftPosts);
  const rightStrings = stringLights(rightPosts);
  const luminarias = placeLuminarias(stageSide, unit);
  const young = placeYoungPines(stageSide, tree);

  // The square: the two cottages behind the great tree, and the stalls of the market at the
  // sides of the stage.
  const { side, front } = TOWN.square;
  const xs = half + side;
  const zb = tree.z - TOWN.cottages.back;
  const zf = half + front;
  const cottages = TOWN.cottages.plans.map((plan) => planBackCottage(plan, treeReach, zb));
  const houses = cottages.map((cottage) => cottage.house);
  const stalls: Stall[] = [];
  const { width: stallWidth } = BUILDINGS.stall;
  for (const sign of [-1, 1]) {
    for (let k = 0; k < TOWN.stalls.count; k++) {
      const middle = -half + 1.6 + k * (stallWidth + TOWN.stalls.space);
      const x = sign * (half + TOWN.stalls.gap);
      // The left stalls face +x, and their left end, seen from the square, is at the front.
      const z = middle - (sign * stallWidth) / 2;
      stalls.push({
        facade: facadeOf([x, FLOOR_Y, z], [-sign, 0, 0]),
        paint: STALL_PAINTS[(k + (sign > 0 ? 1 : 0)) % STALL_PAINTS.length]!,
        seed: 900 + k * 7 + (sign > 0 ? 3 : 0),
      });
    }
  }

  // The land is flat under the square with its cottages.
  const flatLand: Land = {
    floor: FLOOR_Y,
    pads: [],
    flats: [
      flatAround(
        [
          ...houses.flatMap((house) => footprint(house.facade, house.width, house.depth)),
          [-xs, FLOOR_Y, zf],
          [xs, FLOOR_Y, zf],
        ],
        LAND.margin,
      ),
    ],
  };

  // The church stands on a level place of a hill behind the town, with no pine at its walls.
  const { tower, height, spire } = TOWN.church;
  const churchLength = tower * (1 + BUILDINGS.church.nave.length);
  const churchAt: Vec3 = [TOWN.church.at[0] * unit, 0, TOWN.church.at[1] * unit];
  const churchMiddle: Vec3 = [churchAt[0], 0, churchAt[2] - churchLength / 2];
  const churchFloor = FLOOR_Y + landHeight(flatLand, churchMiddle[0], churchMiddle[2]);
  const church: Church = {
    facade: facadeOf([churchAt[0] - tower / 2, churchFloor, churchAt[2]], [0, 0, 1]),
    tower,
    height,
    spire,
  };
  const farCottages = placeFarCottages(flatLand, unit);
  const land: Land = {
    ...flatLand,
    pads: [
      ...cottagePads(flatLand, farCottages),
      [churchMiddle[0], churchMiddle[2], churchFloor - FLOOR_Y, TOWN.church.pad],
    ],
  };
  const forest = plantForest(land, LAND.radius * unit, [
    ...farCottages.map((cottage) => cottage.at),
    ...[0, 0.5, 1].map((share): Vec3 => [churchAt[0], 0, churchAt[2] - churchLength * share]),
  ]);

  // The warm lights of the bake: the great tree, the stage, each lamp, each paper lantern, each
  // young pine, each stall, each lit window and door lamp, the church, and each far cottage.
  const treeGlow: BakeLight = {
    at: [tree.x, tree.base + tree.height * 0.35, tree.z + 1.5],
    color: [0.9, 0.48, 0.17],
    reach: tree.height * 0.6,
  };
  const stagePool: BakeLight = { at: [0, 3, 0], color: POOLS.stage, reach: stageSide * 0.75 };
  const squarePool: BakeLight = { at: [0, 5, 1], color: POOLS.square, reach: unit * 1.5 };
  const lanternLights = posts.map((post): BakeLight => ({
    at: [post.x, post.top, post.z],
    color: POOLS.lamp,
    reach: 4.6,
  }));
  const paperLights = luminarias.map((at): BakeLight => ({
    at: [at[0], at[1] + 0.2, at[2]],
    color: POOLS.paper,
    reach: 1.3,
  }));
  const youngLights = young.map((pine): BakeLight => ({
    at: [pine.x, FLOOR_Y + pine.height * 0.4, pine.z],
    color: [0.85, 0.5, 0.16],
    reach: pine.height * 0.4,
  }));
  const world: Bake = {
    lights: [
      treeGlow,
      stagePool,
      squarePool,
      ...lanternLights,
      ...paperLights,
      ...youngLights,
      ...stalls.flatMap(stallLights),
      ...cottages.flatMap(({ house, middle, scale }) =>
        houseLights([house]).map(({ at, color, reach }): BakeLight => ({
          at: scaledAbout(at, middle, scale),
          color,
          reach,
        })),
      ),
      ...churchLights(church),
      ...farCottageLights(farCottages),
    ],
  };
  const selfLights = fairy
    .filter((_, i) => i % 2 === 0)
    .map((bulb): BakeLight => ({ at: bulb.at, color: [0.2, 0.12, 0.045], reach: 1.2 }));
  const treeBake: Bake = { lights: [...world.lights, ...selfLights] };

  const skyMaterial = bakedMaterial(FAR_VERTEX, SKY_FRAGMENT, true, false);
  // The faces of the dome point out, and the camera is inside it.
  skyMaterial.side = BackSide;
  skyMaterial.uniforms['uMoon'] = { value: new Vector3(...MOON.direction) };
  const sky = new Mesh(skyGeometry(), skyMaterial);
  sky.renderOrder = -30;
  sky.frustumCulled = false;
  sky.name = 'sky';
  const far = new Mesh(farGeometry(), bakedMaterial(FAR_VERTEX, LAND_FRAGMENT, true));
  far.renderOrder = -20;
  far.frustumCulled = false;

  const groundMaterial = bakedMaterial(NEAR_VERTEX, GROUND_FRAGMENT, false);
  groundMaterial.uniforms['uHalf'] = { value: half };
  groundMaterial.uniforms['uFloor'] = { value: FLOOR_Y };
  groundMaterial.uniforms['uMoon'] = { value: new Vector3(...MOON.direction) };
  const ground = new Mesh(groundGeometry(LAND.radius * unit, half, land, world), groundMaterial);
  ground.name = 'ground';
  // The ground draws first of the near parts: past the far plane, all have one depth.
  ground.renderOrder = -15;

  // Each vertex of a building holds the middle of its building on the floor, for the cutaway.
  const bulbs: Bulb[] = [];
  const buildingList = new Triangles();
  const anchors: number[] = [];
  // Each bulb of a building, such as a candle in a window, holds the same anchor.
  const bulbAnchors: number[] = [];
  const anchorAt = (x: number, z: number, radius: number, add: () => void): void => {
    const before = buildingList.positions.length / 3;
    const bulbsBefore = bulbs.length;
    add();
    for (let k = before; k < buildingList.positions.length / 3; k++) {
      anchors.push(x, z, radius);
    }
    for (let k = bulbsBefore; k < bulbs.length; k++) {
      bulbAnchors.push(x, z, radius);
    }
  };
  const anchor = (facade: Facade, width: number, depth: number, add: () => void): void => {
    const middle = onFacade(facade, width / 2, 0, -depth / 2);
    anchorAt(middle[0], middle[2], Math.hypot(width, depth) / 2, add);
  };
  // The contact shade of each part on the ground. The shade of a building leaves the view with it.
  const shades: Shade[] = [
    { at: [0, FLOOR_Y, 0], half: [half, half], turn: 0, reach: 0.75, strength: 0.5, anchor: null },
    roundShade([tree.x, FLOOR_Y, tree.z], treeReach * 1.05, 0.6),
    ...posts.map((post) => roundShade([post.x, FLOOR_Y, post.z], 0.45, 0.45)),
    ...young.map((pine) => roundShade([pine.x, FLOOR_Y, pine.z], pine.height * 0.42, 0.5)),
  ];
  const boxShade = (facade: Facade, box: Box, radius: number, reach: number): void => {
    const [left, rear, right, near] = box;
    const middle = onFacade(facade, (left + right) / 2, 0, (rear + near) / 2);
    const main = onFacade(facade, radius, 0, -radius);
    shades.push({
      at: middle,
      half: [(right - left) / 2, (near - rear) / 2],
      turn: Math.atan2(facade.along[2], facade.along[0]),
      reach,
      strength: 0.5,
      anchor: [main[0], main[2], radius * Math.SQRT2],
    });
  };
  const chimneys: Vec3[] = [];
  for (const { house, middle: about, scale } of cottages) {
    const middle = scaledAbout(
      onFacade(house.facade, house.width / 2, 0, -house.depth / 2),
      about,
      scale,
    );
    const radius = (Math.hypot(house.width, house.depth) / 2) * scale;
    shades.push({
      at: middle,
      half: [(house.width / 2) * scale, (house.depth / 2) * scale],
      turn: Math.atan2(house.facade.along[2], house.facade.along[0]),
      reach: 1.1,
      strength: 0.5,
      anchor: [middle[0], middle[2], radius],
    });
    anchorAt(middle[0], middle[2], radius, () => {
      const first = buildingList.positions.length;
      const firstBulb = bulbs.length;
      // Smoke rises from the chimney of each cottage: a fire burns in it.
      chimneys.push(scaledAbout(addHouse(buildingList, world, house, bulbs), about, scale));
      // The cottage is built at its full size, and then its points move toward its foot.
      const points = buildingList.positions;
      for (let k = first; k < points.length; k += 3) {
        const p = scaledAbout([points[k]!, points[k + 1]!, points[k + 2]!], about, scale);
        [points[k], points[k + 1], points[k + 2]] = p;
      }
      for (let k = firstBulb; k < bulbs.length; k++) {
        const { at, color, size, phase } = bulbs[k]!;
        bulbs[k] = { at: scaledAbout(at, about, scale), color, size: size * scale, phase };
      }
    });
  }
  anchor(church.facade, church.tower, church.tower, () =>
    addChurch(buildingList, world, church, bulbs),
  );
  const nave = BUILDINGS.church.nave;
  boxShade(church.facade, [0, -tower, tower, 0], tower / 2, 1.3);
  boxShade(
    church.facade,
    [
      (tower * (1 - nave.width)) / 2,
      -tower * (1 + nave.length),
      (tower * (1 + nave.width)) / 2,
      -tower,
    ],
    tower / 2,
    1.3,
  );
  for (const stall of stalls) {
    const { width: w, depth: d } = BUILDINGS.stall;
    const middle = onFacade(stall.facade, w / 2, 0, -d / 2);
    shades.push({
      at: middle,
      half: [w / 2, d / 2],
      turn: Math.atan2(stall.facade.along[2], stall.facade.along[0]),
      reach: 0.7,
      strength: 0.5,
      anchor: [middle[0], middle[2], Math.hypot(w, d) / 2],
    });
    anchor(stall.facade, w, d, () => addStall(buildingList, world, stall, bulbs));
  }
  // The far cottages and the forest leave the view as the buildings do, so that no pine stands
  // between a far camera and the stage. Smoke rises from each second far cottage.
  for (const cottage of farCottages) {
    anchorAt(cottage.at[0], cottage.at[2], FAR_COTTAGES.reach, () => {
      const top = addFarCottage(buildingList, world, cottage, TOWN_COLORS.snow, bulbs);
      if (cottage.index % 2 === 0) {
        chimneys.push(top);
      }
    });
  }
  for (const pine of forest) {
    anchorAt(pine.at[0], pine.at[2], FOREST.reach, () =>
      addForestPine(buildingList, world, pine, FOREST.snow),
    );
  }
  const buildingMaterial = bakedMaterial(BUILDING_VERTEX, BUILDING_FRAGMENT, false);
  buildingMaterial.side = DoubleSide;
  buildingMaterial.uniforms['uCamera'] = { value: new Vector2(0, 100) };
  buildingMaterial.uniforms['uCutaway'] = { value: Math.cos(TOWN.cutaway) };
  buildingMaterial.uniforms['uFloor'] = { value: FLOOR_Y };
  const buildingGeometry = buildingList.geometry();
  buildingGeometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 3));
  const buildings = new Mesh(buildingGeometry, buildingMaterial);
  buildings.name = 'buildings';
  buildings.renderOrder = -10;

  const heroList = new Triangles();
  addGreatTree(heroList, treeBake, tree);
  addLanterns(heroList, world, posts);
  addLuminarias(heroList, luminarias);
  const pineLights: Bulb[] = [];
  const pineRandom = randomOf(1207);
  for (const pine of young) {
    pineLights.push(...pineBulbs(pine, FLOOR_Y, pineRandom));
    addPine(heroList, world, pine, FLOOR_Y, TOWN_COLORS.pine);
  }
  // One snowman stands in front of the left corner of the stage, beside the sled.
  const snowman: Vec3 = [-(half - 0.4), FLOOR_Y - 0.05, half + 1.7];
  addSnowman(heroList, world, snowman, TOWN.snowman);
  shades.push(roundShade([snowman[0], FLOOR_Y, snowman[2]], TOWN.snowman * 0.55, 0.5));
  const garlandLights: Bulb[] = [];
  shades.push(...addProps(heroList, world, stageSide, tree, garlandLights));
  const hero = new Mesh(heroList.geometry(), bakedMaterial(NEAR_VERTEX, NEAR_FRAGMENT, false));

  const lights = bulbPoints(
    [
      ...fairy,
      ...leftStrings.bulbs,
      ...rightStrings.bulbs,
      ...lanternGlows(posts),
      ...pineLights,
      ...garlandLights,
      ...luminarias.map((at, i): Bulb => ({
        at: [at[0], at[1] + 0.2, at[2]],
        color: [1.2, 0.5, 0.11],
        size: 0.3,
        phase: i * 2.4,
      })),
    ],
    BULB_FRAGMENT,
    0.35,
  );
  lights.name = 'town-lights';
  lights.userData['captureHidden'] = true;
  const buildingLights = bulbPoints(bulbs, BULB_FRAGMENT, 0.35, bulbAnchors);
  buildingLights.name = 'building-lights';
  buildingLights.userData['captureHidden'] = true;
  const top: Vec3 = [tree.x, tree.base + tree.height + TOWN.tree.star.lift, tree.z + 0.2];
  const flare = bulbPoints(
    [{ at: top, color: [3.2, 2.2, 0.9], size: 4 * TOWN.tree.star.size, phase: 0 }],
    FLARE_FRAGMENT,
    0.08,
  );
  flare.name = 'star-flare';
  flare.userData['captureHidden'] = true;

  const cable = new LineSegments(
    lineGeometry([...leftStrings.lines, ...rightStrings.lines]),
    new LineBasicMaterial({ color: 0x050506 }),
  );

  const shadeMaterial = new ShaderMaterial({
    vertexShader: shadeVertex(CUTAWAY),
    fragmentShader: SHADE_FRAGMENT,
    uniforms: {
      uShade: { value: new Vector3(...SHADE.color) },
      uCamera: { value: new Vector2(0, 100) },
      uCutaway: { value: Math.cos(TOWN.cutaway) },
    },
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -2,
  });
  shadeMaterial.allowOverride = false;
  const shade = new Mesh(shadeGeometry(shades), shadeMaterial);
  shade.name = 'ground-shade';
  shade.renderOrder = -14;

  const group = new Group().add(
    sky,
    far,
    ground,
    shade,
    buildings,
    hero,
    cable,
    lights,
    buildingLights,
    flare,
    smokePoints(chimneys),
    snowPoints(unit, half),
  );
  setChristmasTownTier(group, tier);
  return group;
}

/**
 * Adds the few props of the square: the garland on the front and the sides of the stage, round
 * heaps of snow, a sled with gifts, a pile of logs at the stalls, two benches in front of the back
 * row, and the footprints of two walks through the snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param stageSide The stage side `S`, in meters.
 * @param tree The great tree.
 * @param bulbs The list that takes the lights of the garland.
 * @returns The contact shade of each prop, and each footprint.
 */
function addProps(
  list: Triangles,
  bake: Bake,
  stageSide: number,
  tree: GreatTree,
  bulbs: Bulb[],
): Shade[] {
  const half = stageSide / 2;
  const snow = TOWN_COLORS.snow;
  const shades: Shade[] = [];

  // Snow lies against the foot of the skirt of the stage. The steps stand at the cut of the front
  // right corner, which has no snow and no garland.
  const outline = stageOutline(stageSide);
  const inner = half - STAGE_CORNER_CUT * stageSide;
  const stepsSide = outline.findIndex(
    ([x, z]) => Math.abs(x - inner) < 1e-6 && Math.abs(z - half) < 1e-6,
  );
  addSnowBanks(list, bake, outline, FLOOR_Y, snow, stepsSide);
  const cut = (half + inner) / 2;
  shades.push(
    addSteps(list, bake, { at: [cut, FLOOR_Y, cut], turn: -Math.PI / 4 }, -FLOOR_Y, snow),
  );

  // The garland hangs on the fascia board of the stage, on its front, its front left corner, and
  // its sides.
  const y = -0.05;
  const diagonal = Math.SQRT1_2;
  addGarland(list, bake, [-inner, y, half], [inner, y, half], [0, 0, 1], bulbs);
  addGarland(list, bake, [-inner, y, half], [-half, y, inner], [-diagonal, 0, diagonal], bulbs);
  for (const sign of [-1, 1]) {
    addGarland(list, bake, [sign * half, y, inner], [sign * half, y, -inner], [sign, 0, 0], bulbs);
  }

  // A few large round heaps of snow: at the front right corner of the stage, at the ends of the
  // rows of stalls, at the back young pines, and along the path in front of the stage.
  const stallEnd = half + TOWN.stalls.gap;
  const back = tree.z - TOWN.tree.radius * tree.height;
  const heaps: readonly (readonly [number, number, number, number])[] = [
    [half + 0.9, half + 2.4, 1.15, 0.55],
    [-stallEnd - 0.2, half - 0.05, 1.0, 0.5],
    [stallEnd + 0.1, half + 0.05, 0.95, 0.48],
    [-stallEnd + 0.3, -half - 0.5, 1.0, 0.5],
    [stallEnd - 0.2, -half - 0.7, 1.1, 0.55],
    [-half - 2.2, back + 1.5, 1.05, 0.5],
    [half + 2.6, back + 1.2, 1.15, 0.55],
    [-3.1, half + 6.4, 1.2, 0.5],
    [3.2, half + 7.6, 1.1, 0.48],
  ];
  for (const [k, [x, z, radius, height]] of heaps.entries()) {
    addMound(list, bake, [x, FLOOR_Y, z], radius, height, 300 + k * 13, snow);
    shades.push(roundShade([x, FLOOR_Y, z], radius * 1.25, 0.3));
  }

  // The sled with two gifts stands in front of the left corner of the stage, and its two tracks
  // lead to it through the snow.
  const sled = { at: [-half * 0.62, FLOOR_Y, half + 1.4] as const, turn: -1.05 };
  shades.push(addSled(list, bake, sled, [GIFT_COLORS[0]!, GIFT_COLORS[4]!]));
  for (const side of [-0.26, 0.26]) {
    const middle: Vec3 = [
      sled.at[0] + side * Math.cos(sled.turn) + 1.9 * Math.sin(sled.turn),
      FLOOR_Y,
      sled.at[2] + side * Math.sin(sled.turn) - 1.9 * Math.cos(sled.turn),
    ];
    shades.push({
      at: middle,
      half: [0.012, 1.25],
      turn: sled.turn,
      reach: 0.05,
      strength: 0.5,
      anchor: null,
    });
  }

  // A pile of logs stands at the back end of the right row of stalls.
  shades.push(
    addLogPile(list, bake, { at: [stallEnd - 0.35, FLOOR_Y, -half - 1.75], turn: 0.5 }, snow),
  );

  // Two benches stand in front of the back row and face the stage.
  for (const [x, turn] of [
    [-half - 0.9, 0.12],
    [half + 0.5, -0.1],
  ] as const) {
    shades.push(addBench(list, bake, { at: [x, FLOOR_Y, back - 1.5], turn }, snow));
  }

  // The footprints: a walk up the path to the stage, and a walk to the snowman.
  shades.push(
    ...footprints(
      [pathX(half + 9.5) + 0.3, FLOOR_Y, half + 9.5],
      [pathX(half + 3.2) - 0.2, FLOOR_Y, half + 3.2],
      71,
    ),
    ...footprints([-half - 2.6, FLOOR_Y, half + 4.4], [-half - 0.2, FLOOR_Y, half + 2.6], 72),
  );
  return shades;
}

/** One cottage behind the great tree: its plan at full size, and its scale about its foot. */
interface BackCottage {
  /** The plan of the cottage at its full size. */
  readonly house: House;
  /** The middle of the foot of its facade, which keeps its place. */
  readonly middle: Vec3;
  /** The scale of the cottage about {@link BackCottage.middle}. */
  readonly scale: number;
}

/**
 * Plans one cottage behind the great tree ({@link TOWN}.cottages).
 *
 * @param plan The plan of the cottage.
 * @param reach The radius of the lowest tier of the tree.
 * @param z The z of the line of the facades.
 * @returns The cottage.
 */
function planBackCottage(
  plan: {
    readonly kind: HouseKind;
    readonly x: number;
    readonly width: number;
    readonly paint: number;
    readonly turn: number;
    readonly scale: number;
    readonly seed: number;
  },
  reach: number,
  z: number,
): BackCottage {
  // The facade turns toward the stage axis.
  const turn = -Math.sign(plan.x) * plan.turn;
  const out: Vec3 = [Math.sin(turn), 0, Math.cos(turn)];
  const middle: Vec3 = [plan.x * reach, FLOOR_Y, z];
  const origin = onFacade(facadeOf(middle, out), -plan.width / 2, 0, 0);
  return {
    house: planCottage(facadeOf(origin, out), plan.kind, plan.width, plan.paint, plan.seed),
    middle,
    scale: plan.scale,
  };
}

/**
 * Gives a point after a scale about a point.
 *
 * @param p The point.
 * @param about The point that keeps its place.
 * @param scale The scale.
 * @returns The point.
 */
function scaledAbout(p: Vec3, about: Vec3, scale: number): Vec3 {
  return [
    about[0] + (p[0] - about[0]) * scale,
    about[1] + (p[1] - about[1]) * scale,
    about[2] + (p[2] - about[2]) * scale,
  ];
}

/**
 * Gives the corners of the footprint of a building on the floor.
 *
 * @param facade The frame of the front of the building.
 * @param width The width of the front.
 * @param depth The depth of the building behind its front.
 * @param side How far the building reaches past each end of its front.
 * @returns The four corners.
 */
function footprint(facade: Facade, width: number, depth: number, side = 0): Vec3[] {
  return [
    onFacade(facade, -side, 0, 0),
    onFacade(facade, width + side, 0, 0),
    onFacade(facade, -side, 0, -depth),
    onFacade(facade, width + side, 0, -depth),
  ];
}

/**
 * Gives the flat part of the land around a list of points.
 *
 * @param points The points.
 * @param margin The flat ground past the points, in meters.
 * @returns The flat part.
 */
function flatAround(points: readonly Vec3[], margin: number): Flat {
  const xs = points.map((p) => p[0]);
  const zs = points.map((p) => p[2]);
  return [
    Math.min(...xs) - margin,
    Math.max(...xs) + margin,
    Math.min(...zs) - margin,
    Math.max(...zs) + margin,
  ];
}

/**
 * The paints of the market stalls, in linear values: red, green, and ochre. A blue stall was a
 * cold spot beside the warm stage.
 */
const STALL_PAINTS: readonly Rgb[] = [
  [0.32, 0.03, 0.02],
  [0.04, 0.16, 0.06],
  [0.36, 0.2, 0.05],
];

/**
 * Gives the glows of the lanterns: one large soft light at each lantern head.
 *
 * @param posts The posts.
 * @returns The glows.
 */
function lanternGlows(posts: readonly Lantern[]): Bulb[] {
  return posts.map((post) => ({
    at: [post.x, post.top - 0.18, post.z],
    color: [5, 2.8, 1],
    size: 0.9,
    phase: 0,
  }));
}

/**
 * Makes the geometry of a list of line segments.
 *
 * @param lines The two ends of each segment, x, y, z.
 * @returns The geometry.
 */
function lineGeometry(lines: readonly number[]): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(lines), 3));
  return geometry;
}

/**
 * Sets the time and the camera of a frame of the town: the falling snow, the twinkle of the bulbs
 * and of the stars, the glitter of the snow, and the cutaway of the buildings.
 *
 * @param town The group of {@link createChristmasTown}.
 * @param camera The camera position.
 * @param pixels The height of the drawing buffer, in pixels.
 * @param timeSec The effect time, in seconds.
 */
export function setChristmasTownFrame(
  town: Group,
  camera: Vector3,
  pixels: number,
  timeSec: number,
): void {
  for (const child of town.children) {
    if (!(child instanceof Mesh || child instanceof Points)) {
      continue;
    }
    const material = child.material;
    if (!(material instanceof ShaderMaterial)) {
      continue;
    }
    const uniforms = material.uniforms;
    if (uniforms['uTime']) {
      uniforms['uTime'].value = timeSec;
    }
    if (uniforms['uPixels']) {
      uniforms['uPixels'].value = pixels;
    }
    const place = uniforms['uCamera']?.value;
    if (place instanceof Vector2) {
      place.set(camera.x, camera.z);
    }
  }
}

/**
 * Sets the number of snowflakes of a quality tier.
 *
 * @param town The group of {@link createChristmasTown}.
 * @param tier The quality tier.
 */
export function setChristmasTownTier(town: Group, tier: QualityTier): void {
  for (const child of town.children) {
    if (child instanceof Points && child.name === 'snowfall') {
      child.geometry.setDrawRange(0, SNOW_COUNTS[tier]);
    }
  }
}
