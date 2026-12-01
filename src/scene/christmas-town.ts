import {
  AdditiveBlending,
  BackSide,
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  Group,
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
import { GLINT_GLSL, GRAIN_GLSL, snowGrainTexture } from './christmas-town-grain.ts';
import { LAMP_GLSL, lampUniforms } from './christmas-town-lamps.ts';
import type { Box, Facade } from './christmas-town-facade.ts';
import { HOUSES, addHouse, houseLights, planCottage } from './christmas-town-houses.ts';
import type { House, HouseKind } from './christmas-town-houses.ts';
import { LAND_FRAGMENT, farGeometry } from './christmas-town-far.ts';
import { FOREST, addForestPine, plantForest } from './christmas-town-forest.ts';
import {
  FAR_COTTAGES,
  GROUND_FRAGMENT,
  GROUND_VERTEX,
  LAND,
  addFarCottage,
  cottagePads,
  farCottageLights,
  groundGeometry,
  landHeight,
  troddenMap,
  placeFarCottages,
} from './christmas-town-land.ts';
import type { FarCottage, Flat, Land } from './christmas-town-land.ts';
import {
  MOON,
  SURFACES,
  Triangles,
  addBall,
  mix,
  randomOf,
  roundNormal,
} from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb } from './christmas-town-mesh.ts';
import { addBush, addGarland, addMound, addSnowBanks, addSteps } from './christmas-town-props.ts';
import { addCap } from './christmas-town-caps.ts';
import { addFence } from './christmas-town-clutter.ts';
import { addSnowRim } from './christmas-town-rim.ts';
import {
  SHADE,
  SHADE_FRAGMENT,
  roundShade,
  shadeGeometry,
  shadeVertex,
} from './christmas-town-shade.ts';
import type { Shade } from './christmas-town-shade.ts';
import { FAR_VERTEX, SKY_FRAGMENT, skyGeometry } from './christmas-town-sky.ts';
import { SNOW, walkToPaving } from './christmas-town-snow.ts';
import type { Trodden } from './christmas-town-snow.ts';
import {
  besideStreet,
  pavingDistance,
  pavingUniforms,
  streetPoints,
} from './christmas-town-streets.ts';
import type { Paving, Street } from './christmas-town-streets.ts';
import type { QualityTier } from './quality.ts';

export { TOWN_STAGE } from './christmas-town-stage.ts';

/**
 * The Christmas town (design 4.5, venues): the square of an old Nordic town on a winter evening,
 * with a Christmas market, as in `town-target.webp`. A lit Christmas tree with a star stands
 * behind the orchestra, and two small cottages of one floor under big roofs with thick snow stand
 * behind the tree, as in a winter village of a fairy tale. A cottage stands at each back corner
 * of the square, and a row of cottages closes it at each side, behind the wooden stalls with
 * warm light. A main street of cobbles comes from the side of the camera into the square, and a
 * back street leaves it and winds up the hill to a church with a copper spire. A black lamp post
 * stands at each side of the stage, two snowmen stand in front of it, and snow falls. Hills with
 * a forest and far cottages lie around the town, under the moon. The values are in meters,
 * unless a comment gives parts of the town unit `u`, the stage side with a minimum
 * ({@link townUnit}).
 */
export const TOWN = {
  /** The smallest town unit, in meters, so that a small stage still stands in a wide square. */
  minUnit: 9,
  /**
   * The great tree: its height and its distance behind the back edge of the stage, as parts of
   * `u`, its width as a part of its height, its number of tiers, and the sides of each tier.
   * `lights` holds the number of garlands of lights, the turns and the bulbs of each garland, and
   * the size of a bulb. `tips` holds the share of the branch tips of a tier with snow, and the
   * share of the snow in the color of such a tip. The top tier has no snow, because its tips are
   * near the star. `star` holds the outer radius of the star and the height of its middle above
   * the top. The tree is of medium size and wide, as in `town-target.webp`: its star stays below
   * the top of the frame of the default view. It has no ornaments, so its strings of lights show
   * as clear spirals.
   */
  tree: {
    height: 0.45,
    gap: 0.12,
    radius: 0.5,
    tiers: 6,
    sides: 14,
    lights: { garlands: 3, turns: 2.5, count: 46, size: 0.26 },
    tips: { share: 0.7, snow: 0.9 },
    star: { size: 0.42, lift: 0.3 },
  },
  /**
   * The flat ground of the square: its least reach past the stage edge at the two sides, and past
   * the front edge. The cottages of the square and the main street also stand on flat ground, and
   * the hills start behind them.
   */
  square: { side: 6, front: 12 },
  /**
   * The bare cobbles of the square (`Paving`): their reach past the stage edge at the two sides,
   * behind the back edge, and past the front edge, and the radius of their round corners. The
   * snow is whole behind the stage, where the great tree stands, and at the front corners, where
   * the snowmen stand.
   */
  paving: { side: 5.7, back: 0.9, front: 0.6, round: 1.5 },
  /**
   * The streets that lead into the square. `main` comes from the side of the camera to the front
   * of the stage: the half of its width, its length past the front edge of the stage as a part
   * of `u`, and the length of the flat ground under it. `back` leaves the square behind the right
   * stalls, runs between the green cottage and the right corner cottage, and winds up the hill to
   * the door of the church: the half of its width, its gap from the wall of the green cottage,
   * and its bends, each with its x from the first part of the street and its z behind the line of
   * the facades of the cottages behind the tree. `cottages` and `lamps` hold the places of the
   * plain cottages and of the lamp posts beside a street: the distance along the street, from the
   * front edge of the stage for the main street, and the side, -1 for the left and 1 for the
   * right, seen along the street. A lamp post stands only at each second or third cottage, so
   * that the streets add few bright points. `houses` holds the two cottages at the mouth of the
   * main street, which a view from the stage shows near: the distance along the street, the
   * side, the kind, and the index of the paint. They have the scale of the rows.
   */
  streets: {
    main: {
      half: 3.4,
      length: 5,
      flat: 2.6,
      houses: [
        { along: 10.3, side: -1, kind: 'stone', paint: 2, seed: 5410 },
        { along: 10.8, side: 1, kind: 'log', paint: 4, seed: 5460 },
      ],
      cottages: [
        [16.9, -1],
        [17.4, 1],
        [23.4, -1],
        [24, 1],
      ],
      lamps: [
        [7.4, 1],
        [14, -1],
        [21, 1],
      ],
    },
    back: {
      half: 1.4,
      gap: 0.35,
      bends: [
        [0, 5.5],
        [2.6, 13],
        [1, 19.5],
      ],
      cottages: [
        [15.5, 1],
        [16.5, -1],
        [23, 1],
        [24, -1],
      ],
      lamps: [
        [9.5, 1],
        [22, -1],
      ],
    },
    /** The distance of the front of a plain cottage from the edge of the cobbles of its street. */
    front: 1.3,
    /** The distance of a lamp post from the edge of the cobbles of its street. */
    lamp: 0.25,
  },
  /**
   * The plain cottages on the rising ground behind the square, which the default view shows over
   * the roofs of the stalls: the x of each one as a part of the distance of the facades of the
   * rows from the stage axis, and its z behind the line of the facades of the cottages behind the
   * tree. Each one faces the stage, so that its lit windows show.
   */
  hillside: [
    [-1.3, 10.5],
    [-0.62, 12.5],
    [-1.75, 5],
    [1.85, 4.5],
  ],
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
      { kind: 'stone', x: -2.25, width: 4.9, paint: 0, turn: 0.2, scale: 0.7, seed: 4102 },
      { kind: 'log', x: 2.05, width: 4.5, paint: 3, turn: 0.1, scale: 0.78, seed: 4217 },
    ],
  },
  /**
   * The rows of cottages that close the square at its two sides, behind the market stalls: the
   * distance of their facades from the stage edge, how far a row starts in front of the line of
   * the facades of the cottages behind the tree, how far it reaches past the front edge of the
   * stage, the scale of each cottage, and the least space between two cottages. `left` and
   * `right` hold the kind and the index of the paint of the cottages of a row, from the back to
   * the front. A row takes as many of them as fit in its length, so a large stage has longer
   * rows. The cottages have one floor, and a long cottage has a dormer in its roof. No cottage
   * has a string of bulbs, so that the rows stay calm behind the stalls.
   */
  rows: {
    gap: 6,
    back: 1.6,
    front: 5.7,
    scale: 0.8,
    space: 0.9,
    left: [
      { kind: 'eave', paint: 1 },
      { kind: 'stone', paint: 1 },
      { kind: 'eave', paint: 3 },
      { kind: 'log', paint: 2 },
    ],
    right: [
      { kind: 'eave', paint: 0 },
      { kind: 'log', paint: 1 },
      { kind: 'stone', paint: 2 },
      { kind: 'eave', paint: 4 },
    ],
    seed: 5200,
  },
  /**
   * The cottages at the two back corners of the square, between the rows and the cottages behind
   * the tree. Each has its gable to the square, so that the default view shows its gable and its
   * roof over the roofs of the stalls. A corner holds its kind, the distance of the middle of its
   * facade from the outer wall of the cottage behind the tree, with the sign of its side, the
   * distance of that middle behind the line of the facades, the width of its facade, the index
   * of its paint, its turn toward the stage axis in radians, its scale, and its seed. The back
   * street runs between the right corner and the green cottage.
   */
  corners: [
    { kind: 'log', x: -2.9, back: 1.1, width: 4.4, paint: 0, turn: 0.6, scale: 0.78, seed: 5301 },
    { kind: 'log', x: 4.7, back: 1.6, width: 4.4, paint: 2, turn: 0.6, scale: 0.78, seed: 5340 },
  ],
  /**
   * The church: the x and the z of the middle of the front of its tower, as parts of `u`, the
   * radius of the level place under it, the side of its tower, the height of the walls of its
   * tower, and the top of its spire. It stands on a hill far behind the town, so that the default
   * view shows the night and the forest behind the tree, as in `town-target.webp`.
   */
  church: { at: [0.75, -3.5], pad: 30, tower: 4.6, height: 17, spire: 31 },
  /**
   * The market stalls: their number at each side, the distance of their front from the stage
   * edge, and the space between two stalls. The stalls stand beside the back half of the stage,
   * as in `town-target.webp`, so the front corners of the square stay open.
   */
  stalls: { count: 2, gap: 2.3, space: 0.7 },
  /**
   * The lamp posts, one at each side of the stage, as in `town-target.webp`: the height of the top
   * of the glass, the distance of a post from the stage edge, its z as a part of the stage side,
   * the half side of the top of the glass, and the number of sides of the turned post. A post is
   * a black Victorian lamp post: a turned foot, a slim shaft, and a lantern head whose glass is
   * narrow at its foot, under a roof with a finial. `heap` holds the radius and the height of the
   * low heap of snow around the foot of a post.
   */
  lanterns: { height: 3.05, gap: 0.7, z: -0.04, glass: 0.21, sides: 8, heap: [0.34, 0.14] },
  /**
   * The young pines beside the cottages, with no lights: the lowest and the highest pine, the
   * number of sides of each tier, the share of the normal of the round tier in the light of each
   * corner of a face (`softNormal()`), as for the pines of the forest, and the place of each
   * pine: its x past the stage edge, with the sign of its side, and its z behind the back edge.
   */
  young: {
    height: [2.4, 3.2],
    sides: 10,
    soft: 0.65,
    places: [
      [-3.4, -6.2],
      [2.2, -4.6],
    ],
  },
  /**
   * The cutaway of the square: a camera farther from the stage than a building sees no building
   * within this angle of its own direction from the stage middle, so that no house stands in
   * front of the orchestra. A camera in or near the footprint of a building does not see it.
   */
  cutaway: (38 * Math.PI) / 180,
  /**
   * The two snowmen in front of the stage, as in `town-target.webp`: the height of a snowman to
   * the top of its head, and the place of each one: its x past the stage edge, with the sign of
   * its side, and its z in front of the front edge. `trodden` is the radius of the trodden snow
   * around a snowman, where the people who made it walked.
   */
  snowmen: {
    height: 1.25,
    places: [
      [-0.9, 0.5],
      [1.3, 0.9],
    ],
    trodden: 0.65,
  },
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
  heroPine: [0.03, 0.12, 0.05],
  iron: [0.018, 0.018, 0.022],
  lamp: [3.4, 1.7, 0.42],
  fairy: [4.4, 2.7, 1.05],
  star: [14, 9, 3.2],
} as const;

/** The colors of the pools of warm light that the bake puts on the snow, in linear values. */
const POOLS = {
  /** The bounce of the lit stage: amber, as the snow near the stage of `town-target.webp`. */
  stage: [1.25, 0.62, 0.22],
  /** The glow of all the lights of the square: one wide pool around the stage. */
  square: [0.55, 0.27, 0.095],
  /** The light of a lamp post. */
  lamp: [0.9, 0.48, 0.16],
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
  const lumps = randomOf(pine.seed + 5);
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
      list.withSurface(SURFACES.snow, () =>
        list.round(bake, [top, m1, m0], [up, snow1, snow0], cap, soft),
      );
      // A few clumps of snow sit on the branch tips of the lower tiers.
      if (i < tiers - 1 && lumps() < 0.45) {
        const at: Vec3 = [
          s0[0] + (m0[0] - s0[0]) * 0.3,
          s0[1] + (m0[1] - s0[1]) * 0.3,
          s0[2] + (m0[2] - s0[2]) * 0.3,
        ];
        addCap(
          list,
          bake,
          at,
          [0.05 * h, 0.04 * h],
          0.025 * h,
          -turns[k]!,
          pine.seed + i * 31 + k,
          TOWN_COLORS.snow,
          2.6,
        );
      }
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
 * Adds the great tree: tiers of jagged cones in a deep green, warmed by its own lights, with snow
 * on the tips of the branches, a trunk, and a star on its top.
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
          step === rings && apex < tree.base + tree.height * 0.9 && random() < tipShare
            ? mix(green, TOWN_COLORS.snow, tipSnow)
            : null;
        // The snow of a tip takes the grain, the glints, and the sheen of the snow.
        const addTier = (): void => {
          list.lit(bake, previous[k]!, previous[j]!, next[j]!, tip ?? dusted);
          list.lit(bake, previous[k]!, next[j]!, next[k]!, tip ?? green);
        };
        if (tip) {
          list.withSurface(SURFACES.snow, addTier);
        } else {
          addTier();
        }
      }
      previous = next;
    }
    const under: Vec3 = [tree.x, y0 + (apex - y0) * 0.15, tree.z];
    for (let k = 0; k < sides; k++) {
      list.lit(bake, previous[k]!, previous[(k + 1) % sides]!, under, TOWN_COLORS.pineDark);
    }
  }

  const { size, lift } = TOWN.tree.star;
  addStar(list, [tree.x, tree.base + tree.height + lift, tree.z], size);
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

/** One lamp post: its place on the floor, the y of its foot, and the y of the top of its glass. */
interface Lantern {
  readonly x: number;
  readonly z: number;
  readonly base: number;
  readonly top: number;
}

/**
 * Places the two lamp posts: one at each side of the stage, at the middle of its depth.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The posts.
 */
function placeLanterns(stageSide: number): Lantern[] {
  const { gap, z, height } = TOWN.lanterns;
  return [-1, 1].map((sign) => ({
    x: sign * (stageSide / 2 + gap),
    z: z * stageSide,
    base: FLOOR_Y,
    top: FLOOR_Y + height,
  }));
}

/**
 * Adds the lamp posts: a black post with a turned foot and a collar, and a lantern head with lit
 * glass that is narrow at its foot, under a roof with a finial.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param posts The posts.
 */
function addLanterns(list: Triangles, bake: Bake, posts: readonly Lantern[]): void {
  const { glass, sides } = TOWN.lanterns;
  const iron = TOWN_COLORS.iron;
  for (const post of posts) {
    const low = post.top - glass * 2.1;
    const h = low - post.base;
    // The post: rings from the foot up to the plate under the glass, each a radius and a height.
    const profile: readonly (readonly [number, number])[] = [
      [0.17, -0.2],
      [0.17, 0.12],
      [0.125, 0.18],
      [0.125, 0.4],
      [0.085, 0.5],
      [0.085, 0.58],
      [0.05, 0.66],
      [0.042, h - 0.34],
      [0.085, h - 0.28],
      [0.085, h - 0.22],
      [0.045, h - 0.14],
      [glass * 0.62, h - 0.02],
      [glass * 0.62, h],
    ];
    const ring = ([r, y]: readonly [number, number], k: number): Vec3 => {
      const a = (k / sides) * Math.PI * 2;
      return [post.x + Math.cos(a) * r, post.base + y, post.z + Math.sin(a) * r];
    };
    for (let i = 0; i + 1 < profile.length; i++) {
      for (let k = 0; k < sides; k++) {
        const p0 = ring(profile[i]!, k);
        const p1 = ring(profile[i]!, k + 1);
        const q0 = ring(profile[i + 1]!, k);
        const q1 = ring(profile[i + 1]!, k + 1);
        list.lit(bake, p0, q1, p1, iron);
        list.lit(bake, p0, q0, q1, iron);
      }
    }
    // The head: four panes of glass, narrow at the foot, and a roof with a finial.
    const apex: Vec3 = [post.x, post.top + glass * 0.95, post.z];
    for (let k = 0; k < 4; k++) {
      const a0 = (k / 4) * Math.PI * 2 + Math.PI / 4;
      const a1 = ((k + 1) / 4) * Math.PI * 2 + Math.PI / 4;
      const corner = (a: number, r: number, y: number): Vec3 => [
        post.x + Math.cos(a) * r * Math.SQRT2,
        y,
        post.z + Math.sin(a) * r * Math.SQRT2,
      ];
      const g0 = corner(a0, glass * 0.58, low);
      const g1 = corner(a1, glass * 0.58, low);
      const t0 = corner(a0, glass, post.top);
      const t1 = corner(a1, glass, post.top);
      list.add(g0, t1, g1, TOWN_COLORS.lamp);
      list.add(g0, t0, t1, TOWN_COLORS.lamp);
      const e0 = corner(a0, glass * 1.28, post.top);
      const e1 = corner(a1, glass * 1.28, post.top);
      list.lit(bake, e0, apex, e1, iron);
      list.lit(bake, e0, [post.x, post.top, post.z], e1, iron);
    }
    addBall(list, bake, [apex[0], apex[1] + 0.04, apex[2]], 0.055, iron, 0);
    // A cap of snow lies on the roof of the lantern, and the finial stands out of it.
    addCap(
      list,
      bake,
      [post.x, post.top + 0.012, post.z],
      [glass * 1.32, glass * 1.32],
      glass * 0.7,
      0,
      Math.round(post.x * 31 + post.z * 17),
      TOWN_COLORS.snow,
      3,
    );
  }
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
attribute float surface;
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
void main() {
  vColor = color;
  vSurface = surface;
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
${LAMP_GLSL}
${GRAIN_GLSL}
${GLINT_GLSL}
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

// The glints of the snow of a roof, a ledge, or a heap: only a face that points up shows them.
vec3 roofGlints(vec3 normal, vec3 view, float cover) {
  float up = smoothstep(0.55, 0.85, normal.y);
  float near = 1.0 - smoothstep(8.0, 24.0, length(cameraPosition - vWorld));
  if (up * cover * near <= 0.0) {
    return vec3(0.0);
  }
  float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
  return snowGlints(vWorld.xz, view, lit, lampLight(vWorld).w, near) * up * cover;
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
      // The grain of the snow, and a pale sheen of the sky at a flat view angle.
      vec3 view = normalize(cameraPosition - vWorld);
      vec3 facing = dot(normal, view) < 0.0 ? -normal : normal;
      color *= mix(vec3(1.0), grainShade(vWorld, facing, reliefLight(vWorld)), cover);
      color += uSheen * skySheen(facing, view) * cover;
      color += roofGlints(facing, view, cover);
      if (!gl_FrontFacing) {
        color = vColor * vec3(0.05, 0.03, 0.02);
      }
    } else if (kind == ${SURFACES.snow}) {
      vec3 view = normalize(cameraPosition - vWorld);
      color *= grainShade(vWorld, normal, reliefLight(vWorld));
      color += uSheen * skySheen(normalize(mix(normal, vec3(0.0, 1.0, 0.0), 0.6)), view);
      color += roofGlints(normal, view, 1.0);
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

// The snow of the near parts (SURFACES.snow of christmas-town-mesh.ts) gets the grain and a sheen of
// the sky. The heaps have round normals in their colors, so the sheen takes a normal that turns
// toward the sky from the flat face.
const NEAR_FRAGMENT = /* glsl */ `
${LAMP_GLSL}
${GRAIN_GLSL}
${GLINT_GLSL}
varying vec3 vColor;
varying vec3 vWorld;
varying float vSurface;
void main() {
  vec3 color = vColor;
  if (int(vSurface + 0.5) == ${SURFACES.snow}) {
    vec3 slopes = cross(dFdx(vWorld), dFdy(vWorld));
    float area = length(slopes);
    vec3 normal = area > 1e-12 ? slopes / area : vec3(0.0, 1.0, 0.0);
    vec3 view = normalize(cameraPosition - vWorld);
    color *= grainShade(vWorld, normal, reliefLight(vWorld));
    color += uSheen * skySheen(normalize(mix(normal, vec3(0.0, 1.0, 0.0), 0.6)), view);
    float up = smoothstep(0.55, 0.85, normal.y);
    float near = 1.0 - smoothstep(8.0, 24.0, length(cameraPosition - vWorld));
    float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
    color += snowGlints(vWorld.xz, view, lit, lampLight(vWorld).w, near) * up;
  }
  gl_FragColor = vec4(color, 1.0);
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
varying float vBlur;
varying vec3 vTint;
void main() {
  vec3 p = position;
  float fall = uTime * (0.2 + 0.25 * seed.x);
  p.y = uFloor + mod(position.y - fall, uHeight);
  p.x += sin(uTime * (0.15 + 0.25 * seed.w) + seed.y * 6.2832) * 0.5;
  p.z += cos(uTime * (0.12 + 0.2 * seed.w) + seed.y * 4.0) * 0.5;
  vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
  // A few flakes are large, so that the fall has depth: a large flake in front, and many small
  // flakes behind.
  float size = 0.026 + 0.03 * seed.z + 0.06 * step(0.94, seed.w) * seed.z;
  float pixels = 2.0 * size * projectionMatrix[1][1] * uPixels * 0.5 / -view.z;
  float blur = smoothstep(7.0, 1.5, -view.z);
  vBlur = blur;
  gl_PointSize = clamp(pixels * (1.0 + 1.6 * blur), 2.0, 44.0);
  // The flakes in the light of the lamps of the square are warm, and the flakes far out are cold.
  float warm = exp(-length(p.xz) / 11.0) * smoothstep(7.0, 1.0, abs(p.y - 2.0));
  vTint = mix(vec3(0.6, 0.67, 0.84), vec3(0.95, 0.8, 0.62), warm);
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
varying float vBlur;
varying vec3 vTint;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  // A flake in focus is a soft dot. A flake out of focus is a soft disc with a brighter rim, as
  // the lens blurs a point of light.
  float dot1 = exp(-d * d * 3.0);
  float disc = (0.55 + 0.45 * smoothstep(0.3, 0.9, d)) * (1.0 - smoothstep(0.78, 1.0, d));
  float a = mix(dot1, disc, vBlur) * (1.0 - smoothstep(0.8, 1.0, d)) * vAlpha;
  gl_FragColor = vec4(vTint * 0.78, a * 0.6);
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
 * Places the young pines beside the cottages ({@link TOWN}.young).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The pines.
 */
function placeYoungPines(stageSide: number): Pine[] {
  const random = randomOf(2025);
  const half = stageSide / 2;
  const [low, high] = TOWN.young.height;
  return TOWN.young.places.map(([x, z]) => ({
    x: x + Math.sign(x) * half,
    z: z - half,
    height: low + (high - low) * random(),
    seed: Math.floor(random() * 1e9),
  }));
}

/**
 * Adds a snowman: three balls of snow, coal eyes and buttons, a carrot nose, a red scarf with a
 * tail, and a black top hat, turned toward the stage.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The place on the snow.
 * @param size The height to the top of the head, in meters.
 */
function addSnowman(list: Triangles, bake: Bake, at: Vec3, size: number): void {
  const snow = TOWN_COLORS.snow;
  const coal: Rgb = [0.01, 0.01, 0.012];
  const k = size / 1.73;
  const [x, y, z] = at;
  // The snowman faces the stage middle.
  const facing = Math.atan2(-x, -z);
  const fx = Math.sin(facing);
  const fz = Math.cos(facing);
  // The balls are wide and the head is large, so that the snowman is chunky.
  const head: Vec3 = [x, y + 1.42 * k, z];
  list.withSurface(SURFACES.snow, () => {
    addBall(list, bake, [x, y + 0.45 * k, z], 0.55 * k, snow, 0, 3);
    addBall(list, bake, [x, y + 1.0 * k, z], 0.4 * k, snow, 0, 3);
    addBall(list, bake, head, 0.31 * k, snow, 0, 3);
  });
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
  const red: Rgb = [0.6, 0.03, 0.025];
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
  band(y + 1.13 * k, y + 1.3 * k, 0.345 * k, red, true);
  // The tail of the scarf hangs at one side of the front.
  const tail = (u: number, v: number): Vec3 => [
    x + fx * 0.36 * k + fz * (0.14 + u) * k,
    y + v * k,
    z + fz * 0.36 * k - fx * (0.14 + u) * k,
  ];
  list.lit(bake, tail(0, 1.24), tail(0.02, 0.88), tail(0.13, 0.9), red);
  list.lit(bake, tail(0, 1.24), tail(0.13, 0.9), tail(0.11, 1.24), red);
  // The top hat: a wide brim and a tall crown.
  band(y + 1.65 * k, y + 1.69 * k, 0.37 * k, coal, true);
  band(y + 1.68 * k, y + 2.04 * k, 0.24 * k, coal, true);
  // Snow lies on the top of the crown and in lumps on the brim.
  addCap(list, bake, [x, y + 2.04 * k, z], [0.23 * k, 0.23 * k], 0.11 * k, 0, 61, snow, 2.4);
  const lumpRandom = randomOf(Math.round(x * 13 + z * 7 + 3));
  for (let n = 0; n < 7; n++) {
    if (lumpRandom() < 0.35) {
      continue;
    }
    const a = ((n + 0.3 * lumpRandom()) / 7) * Math.PI * 2;
    const r = (0.285 + 0.02 * lumpRandom()) * k;
    addCap(
      list,
      bake,
      [x + Math.sin(a) * r, y + 1.69 * k, z + Math.cos(a) * r],
      [(0.035 + 0.025 * lumpRandom()) * k, (0.08 + 0.04 * lumpRandom()) * k],
      (0.035 + 0.03 * lumpRandom()) * k,
      -a,
      70 + n,
      snow,
    );
  }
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
  const posts = placeLanterns(stageSide);
  const fairy = treeBulbs(tree);
  const young = placeYoungPines(stageSide);

  // The square: the two cottages behind the great tree, a cottage at each back corner, a row of
  // cottages at each side, and the stalls of the market at the sides of the stage. The main
  // street comes from the side of the camera, with a cottage at each side of its mouth, and the
  // back street leaves the square toward the church.
  const { side, front } = TOWN.square;
  const xs = half + side;
  const zb = tree.z - TOWN.cottages.back;
  const zf = half + front;
  const heroes = TOWN.cottages.plans.map((plan) => planBackCottage(plan, treeReach, zb));
  const corners = TOWN.corners.map((plan) => planCornerCottage(plan, heroes, zb));
  const rows = [-1, 1].flatMap((sign) => planRow(sign, stageSide, zb + TOWN.rows.back));
  const churchAt: Vec3 = [TOWN.church.at[0] * unit, 0, TOWN.church.at[1] * unit];
  const streets = planStreets(stageSide, unit, outerWall(heroes, 1), zb, churchAt);
  const paving = planPaving(stageSide, streets);
  const mouth = planMouthCottages(streets.main, half);
  const cottages = [...heroes, ...corners, ...rows, ...mouth];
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
        // The back stall has a barrel at its front end, in the gap between the two stalls, and the
        // front stall has crates in front of its back end.
        barrel: k === 0 ? sign : 0,
        crates: k === TOWN.stalls.count - 1 ? -sign : 0,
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
      // The main street runs on flat ground between the hills.
      [-xs, xs, 0, half + TOWN.streets.main.flat * unit],
    ],
  };

  // The church stands on a level place of a hill behind the town, with no pine at its walls.
  const { tower, height, spire } = TOWN.church;
  const churchLength = tower * (1 + BUILDINGS.church.nave.length);
  const churchMiddle: Vec3 = [churchAt[0], 0, churchAt[2] - churchLength / 2];
  const churchFloor = FLOOR_Y + landHeight(flatLand, churchMiddle[0], churchMiddle[2]);
  const church: Church = {
    facade: facadeOf([churchAt[0] - tower / 2, churchFloor, churchAt[2]], [0, 0, 1]),
    tower,
    height,
    spire,
  };
  // The plain cottages of the streets and of the rising ground behind the square. No far cottage
  // stands on a street or at a plain cottage.
  const plain = placePlainCottages(flatLand, streets, half + TOWN.rows.gap, zb, half);
  const farCottages = [
    ...plain,
    ...placeFarCottages(flatLand, unit)
      .filter(
        ({ at }) =>
          pavingDistance(paving, at[0], at[2]) > FAR_COTTAGES.reach + 1 &&
          !plain.some((c) => Math.hypot(c.at[0] - at[0], c.at[2] - at[2]) < FAR_COTTAGES.pad),
      )
      .map(({ at, out, index }) => ({ at, out, index: index + plain.length })),
  ];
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
    ...streetPoints(paving, FOREST.clear),
  ]);

  // The warm lights of the bake: the great tree, the stage, each lamp, each stall, each lit
  // window and door lamp, the church, and each far cottage.
  const treeGlow: BakeLight = {
    at: [tree.x, tree.base + tree.height * 0.4, tree.z],
    color: [1.0, 0.55, 0.2],
    reach: tree.height * 0.95,
  };
  const stagePool: BakeLight = { at: [0, 3, 0], color: POOLS.stage, reach: stageSide * 0.9 };
  const squarePool: BakeLight = { at: [0, 5, 1], color: POOLS.square, reach: unit * 1.5 };
  const streetPosts = placeStreetLamps(land, streets, half);
  const lanternLights = [...posts, ...streetPosts].map((post): BakeLight => ({
    at: [post.x, post.top, post.z],
    color: POOLS.lamp,
    reach: 4.6,
  }));
  // The lamp layer reads the strongest lights of the square: the stage, the tree, and each lamp.
  const lamps = lampUniforms([stagePool, treeGlow, ...lanternLights]);
  const world: Bake = {
    lights: [
      treeGlow,
      stagePool,
      squarePool,
      ...lanternLights,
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

  const groundMaterial = bakedMaterial(GROUND_VERTEX, GROUND_FRAGMENT, false);
  groundMaterial.uniforms['uHalf'] = { value: half };
  groundMaterial.uniforms['uFloor'] = { value: FLOOR_Y };
  groundMaterial.uniforms['uMoon'] = { value: new Vector3(...MOON.direction) };
  const pavingValues = pavingUniforms(paving);
  Object.assign(groundMaterial.uniforms, pavingValues);
  groundMaterial.defines = { STREET_PARTS: pavingValues.uStreets.value.length, LAMPS: lamps.count };
  Object.assign(groundMaterial.uniforms, lamps.uniforms);
  groundMaterial.uniforms['uGrain'] = { value: snowGrainTexture() };
  const snowmen = TOWN.snowmen.places.map(([x, z]): Vec3 => [
    x + Math.sign(x) * half,
    FLOOR_Y - 0.05,
    z + half,
  ]);
  const paths = planPaths(paving, cottages, snowmen);
  const trodden = troddenMap(paths);
  groundMaterial.uniforms['uPaths'] = { value: trodden.texture };
  groundMaterial.uniforms['uPathBox'] = { value: trodden.box };
  const ground = new Mesh(
    groundGeometry(LAND.radius * unit, half, land, { paving, paths }, world),
    groundMaterial,
  );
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
  for (const [index, { house, middle: about, scale }] of cottages.entries()) {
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
      // Smoke rises from the chimney of each cottage behind the tree, and of each second cottage
      // of a row: a fire burns in it.
      const top = scaledAbout(addHouse(buildingList, world, house, bulbs), about, scale);
      if (index < heroes.length || index % 2 === 0) {
        chimneys.push(top);
      }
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
  // A lamp post of a street leaves the view as a building does, because it can stand between the
  // camera and the stage.
  for (const post of streetPosts) {
    shades.push({
      ...roundShade([post.x, post.base, post.z], 0.45, 0.45),
      anchor: [post.x, post.z, 0.5],
    });
    anchorAt(post.x, post.z, 0.5, () => {
      addLanterns(buildingList, world, [post]);
      bulbs.push(...lanternGlows([post]));
      // A low heap of snow lies around the foot of the post, as at the lamps of the square.
      const [radius, top] = TOWN.lanterns.heap;
      buildingList.withSurface(SURFACES.snow, () =>
        addMound(
          buildingList,
          world,
          [post.x, post.base, post.z],
          radius,
          top,
          760 + Math.round(post.x * 7 + post.z * 3),
          TOWN_COLORS.snow,
        ),
      );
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
  buildingMaterial.defines = { LAMPS: lamps.count };
  Object.assign(buildingMaterial.uniforms, lamps.uniforms);
  buildingMaterial.uniforms['uGrain'] = { value: snowGrainTexture() };
  const buildingGeometry = buildingList.geometry();
  buildingGeometry.setAttribute('anchor', new BufferAttribute(new Float32Array(anchors), 3));
  const buildings = new Mesh(buildingGeometry, buildingMaterial);
  buildings.name = 'buildings';
  buildings.renderOrder = -10;

  const heroList = new Triangles();
  addGreatTree(heroList, treeBake, tree);
  addLanterns(heroList, world, posts);
  // A low heap of snow lies around the foot of each lamp post of the square.
  for (const [k, post] of posts.entries()) {
    const [radius, top] = TOWN.lanterns.heap;
    heroList.withSurface(SURFACES.snow, () =>
      addMound(heroList, world, [post.x, FLOOR_Y, post.z], radius, top, 700 + k, TOWN_COLORS.snow),
    );
  }
  for (const pine of young) {
    addPine(heroList, world, pine, FLOOR_Y, TOWN_COLORS.pine);
  }
  // A snowman stands in front of each front corner of the stage.
  for (const snowman of snowmen) {
    addSnowman(heroList, world, snowman, TOWN.snowmen.height);
    shades.push(roundShade([snowman[0], FLOOR_Y, snowman[2]], TOWN.snowmen.height * 0.55, 0.5));
  }
  const garlandLights: Bulb[] = [];
  shades.push(...addProps(heroList, world, stageSide, garlandLights));
  const heroMaterial = bakedMaterial(NEAR_VERTEX, NEAR_FRAGMENT, false);
  heroMaterial.defines = { LAMPS: lamps.count };
  Object.assign(heroMaterial.uniforms, lamps.uniforms);
  heroMaterial.uniforms['uGrain'] = { value: snowGrainTexture() };
  const hero = new Mesh(heroList.geometry(), heroMaterial);

  const lights = bulbPoints(
    [...fairy, ...lanternGlows(posts), ...garlandLights],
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
    [{ at: top, color: [3.2, 2.2, 0.9], size: 3 * TOWN.tree.star.size, phase: 0 }],
    FLARE_FRAGMENT,
    0.08,
  );
  flare.name = 'star-flare';
  flare.userData['captureHidden'] = true;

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
 * Adds the few props of the square: the snow on the rim and at the foot of the stage, its steps,
 * the garland on its front and its sides, round heaps of snow, and small bushes under snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param stageSide The stage side `S`, in meters.
 * @param bulbs The list that takes the lights of the garland.
 * @returns The contact shade of each prop, and each footprint.
 */
function addProps(list: Triangles, bake: Bake, stageSide: number, bulbs: Bulb[]): Shade[] {
  const half = stageSide / 2;
  const snow = TOWN_COLORS.snow;
  const shades: Shade[] = [];

  // A thick rim of snow lies on the edge of the top of the stage, and snow lies against the foot
  // of the skirt at the back. The steps stand at the cut of the front right corner, which has no
  // snow and no garland.
  const outline = stageOutline(stageSide);
  const inner = half - STAGE_CORNER_CUT * stageSide;
  const stepsSide = outline.findIndex(
    ([x, z]) => Math.abs(x - inner) < 1e-6 && Math.abs(z - half) < 1e-6,
  );
  const sides = outline.map((_, side) => side);
  list.withSurface(SURFACES.snow, () => {
    addSnowRim(
      list,
      bake,
      outline,
      snow,
      sides.filter((side) => side !== stepsSide),
    );
    addSnowBanks(
      list,
      bake,
      outline,
      FLOOR_Y,
      snow,
      sides.filter((side) => {
        const a = outline[side]!;
        const b = outline[(side + 1) % outline.length]!;
        return a[1] + b[1] < -half;
      }),
    );
  });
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

  // A low fence stands behind each snowman, with snow on its top and its posts.
  for (const [k, sign] of [-1, 1].entries()) {
    const fenceX = sign * (half + 3.0);
    addFence(
      list,
      bake,
      [fenceX, FLOOR_Y, half + 0.9],
      [fenceX, FLOOR_Y, half + 3.5],
      3100 + k * 17,
      snow,
    );
  }

  // A few large round heaps of snow: at the two ends of each row of stalls, and behind the back
  // corners of the stage.
  const stallEnd = half + TOWN.stalls.gap;
  const heaps: readonly (readonly [number, number, number, number])[] = [
    [-stallEnd - 0.5, half * 0.36, 1.25, 0.5],
    [stallEnd + 0.4, half * 0.38, 1.2, 0.48],
    [-stallEnd + 0.3, -half - 0.9, 1.0, 0.5],
    [stallEnd - 0.2, -half - 1.1, 1.1, 0.55],
    [half * 0.55, -half - 1.7, 1.45, 0.42],
    [-half * 0.62, -half - 1.6, 1.2, 0.36],
  ];
  for (const [k, [x, z, radius, height]] of heaps.entries()) {
    list.withSurface(SURFACES.snow, () =>
      addMound(list, bake, [x, FLOOR_Y, z], radius, height, 300 + k * 13, snow),
    );
    shades.push(roundShade([x, FLOOR_Y, z], radius * 1.25, 0.3));
  }

  // Small bushes under snow, as in `town-target.webp`: at the front end of each row of stalls,
  // and on the heaps behind the back corners of the stage. Each holds its x, its z, its height
  // above the ground, and its radius.
  const bushes: readonly (readonly [number, number, number, number])[] = [
    [-stallEnd - 0.75, half * 0.36 + 0.3, 0.3, 0.5],
    [-stallEnd + 0.1, half * 0.36 + 0.75, 0.12, 0.4],
    [-stallEnd - 1.4, half * 0.36 + 0.9, 0.1, 0.44],
    [stallEnd + 0.6, half * 0.38 + 0.35, 0.3, 0.48],
    [stallEnd - 0.2, half * 0.38 + 0.85, 0.1, 0.4],
    [half * 0.55 - 0.45, -half - 1.6, 0.26, 0.52],
    [half * 0.55 + 0.6, -half - 1.45, 0.16, 0.42],
    [-half * 0.62 + 0.2, -half - 1.5, 0.2, 0.42],
  ];
  for (const [k, [x, z, lift, radius]] of bushes.entries()) {
    addBush(list, bake, [x, FLOOR_Y + lift, z], radius, 500 + k * 7, snow);
  }

  return shades;
}

/** The streets of the town ({@link TOWN}.streets). */
interface TownStreets {
  /** The main street, from the stage middle toward the side of the camera. */
  readonly main: Street;
  /** The back street, from the square up the hill to the door of the church. */
  readonly back: Street;
}

/**
 * Gives the x of the outer wall of the cottages behind the tree at one side.
 *
 * @param heroes The cottages behind the tree.
 * @param sign The side: -1 for the left and 1 for the right.
 * @returns The x of the wall.
 */
function outerWall(heroes: readonly TownCottage[], sign: number): number {
  const walls = heroes.map(
    ({ house, middle, scale }) => middle[0] + (sign * house.width * scale) / 2,
  );
  return sign < 0 ? Math.min(...walls) : Math.max(...walls);
}

/**
 * Plans the streets of the town ({@link TOWN}.streets).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The town unit.
 * @param wall The x of the outer wall of the green cottage behind the tree.
 * @param z The z of the line of the facades of the cottages behind the tree.
 * @param church The middle of the foot of the front of the church tower.
 * @returns The streets.
 */
function planStreets(
  stageSide: number,
  unit: number,
  wall: number,
  z: number,
  church: Vec3,
): TownStreets {
  const half = stageSide / 2;
  const { main, back } = TOWN.streets;
  const lane = wall + back.gap + back.half;
  return {
    main: {
      points: [
        [0, 0],
        [0, half + main.length * unit],
      ],
      half: main.half,
    },
    back: {
      points: [
        [lane, -half],
        ...back.bends.map(([x, behind]): [number, number] => [lane + x, z - behind]),
        [church[0], church[2] + 1],
      ],
      half: back.half,
    },
  };
}

/**
 * Plans the paving of the town: the bare cobbles of the square around the stage, and the streets
 * that lead into it ({@link TOWN}.paving).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param streets The streets.
 * @returns The paving.
 */
function planPaving(stageSide: number, streets: TownStreets): Paving {
  const half = stageSide / 2;
  const { side, back, front, round } = TOWN.paving;
  return {
    square: [-(half + side), half + side, -(half + back), half + front],
    round,
    streets: [streets.main, streets.back],
  };
}

/**
 * Plans the trodden paths in the snow of the town: a path from the door of each cottage to the
 * paving, and a round place around each snowman with its path to the paving.
 *
 * @param paving The paving.
 * @param cottages The cottages with a door.
 * @param snowmen The foot of each snowman.
 * @returns The paths.
 */
function planPaths(
  paving: Paving,
  cottages: readonly TownCottage[],
  snowmen: readonly Vec3[],
): Trodden[] {
  const paths: Trodden[] = [];
  const { half } = SNOW.path;
  for (const [index, { house, middle, scale }] of cottages.entries()) {
    const door = scaledAbout(onFacade(house.facade, house.door.u, 0, 0.3), middle, scale);
    const points = walkToPaving(paving, [door[0], door[2]], index);
    if (points.length > 1) {
      paths.push({ points, half });
    }
  }
  for (const [index, snowman] of snowmen.entries()) {
    const at = [snowman[0], snowman[2]] as const;
    paths.push({ points: [at], half: TOWN.snowmen.trodden });
    paths.push({ points: walkToPaving(paving, at, 40 + index), half });
  }
  return paths;
}

/**
 * Places the plain cottages of the town: beside the streets, each with its front to its street,
 * and on the rising ground behind the square, each with its front to the stage
 * ({@link TOWN}.streets, {@link TOWN}.hillside).
 *
 * @param land The land, with no level places.
 * @param streets The streets.
 * @param rows The distance of the facades of the rows from the stage axis.
 * @param z The z of the line of the facades of the cottages behind the tree.
 * @param half The half of the stage side, in meters.
 * @returns The cottages.
 */
function placePlainCottages(
  land: Land,
  streets: TownStreets,
  rows: number,
  z: number,
  half: number,
): FarCottage[] {
  const places: {
    readonly at: readonly [number, number];
    readonly out: readonly [number, number];
  }[] = [];
  const off = TOWN.streets.front + FAR_COTTAGES.size[1] / 2;
  for (const [along, side] of TOWN.streets.main.cottages) {
    const { at, toStreet } = besideStreet(
      streets.main,
      half + along,
      side,
      streets.main.half + off,
    );
    places.push({ at, out: toStreet });
  }
  for (const [along, side] of TOWN.streets.back.cottages) {
    const { at, toStreet } = besideStreet(streets.back, along, side, streets.back.half + off);
    places.push({ at, out: toStreet });
  }
  for (const [x, behind] of TOWN.hillside) {
    const at = [x * rows, z - behind] as const;
    const reach = Math.hypot(at[0], at[1]);
    places.push({ at, out: [-at[0] / reach, -at[1] / reach] });
  }
  return places.map(({ at, out }, index) => ({
    at: [at[0], land.floor + landHeight(land, at[0], at[1]), at[1]],
    out,
    index,
  }));
}

/**
 * Places the lamp posts of the streets ({@link TOWN}.streets), each on the land beside the
 * cobbles of its street.
 *
 * @param land The land.
 * @param streets The streets.
 * @param half The half of the stage side, in meters.
 * @returns The posts.
 */
function placeStreetLamps(land: Land, streets: TownStreets, half: number): Lantern[] {
  const posts: Lantern[] = [];
  const add = (street: Street, along: number, side: number): void => {
    const { at } = besideStreet(street, along, side, street.half + TOWN.streets.lamp);
    const base = land.floor + landHeight(land, at[0], at[1]);
    posts.push({ x: at[0], z: at[1], base, top: base + TOWN.lanterns.height });
  };
  for (const [along, side] of TOWN.streets.main.lamps) {
    add(streets.main, half + along, side);
  }
  for (const [along, side] of TOWN.streets.back.lamps) {
    add(streets.back, along, side);
  }
  return posts;
}

/** The plan of one cottage of the square: its kind, its size, its paint, and its seed. */
interface CottagePlan {
  /** The kind of the cottage. */
  readonly kind: HouseKind;
  /** The width of its facade at its full size. */
  readonly width: number;
  /** The index of the paint of its walls. */
  readonly paint: number;
  /** The scale of the cottage about the middle of the foot of its facade. */
  readonly scale: number;
  /** The seed of its details. */
  readonly seed: number;
}

/** One cottage of the square: its plan at full size, and its scale about its foot. */
interface TownCottage {
  /** The plan of the cottage at its full size. */
  readonly house: House;
  /** The middle of the foot of its facade, which keeps its place. */
  readonly middle: Vec3;
  /** The scale of the cottage about {@link TownCottage.middle}. */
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
  plan: CottagePlan & { readonly x: number; readonly turn: number },
  reach: number,
  z: number,
): TownCottage {
  // The facade turns toward the stage axis.
  const turn = -Math.sign(plan.x) * plan.turn;
  return planScaledCottage(plan, [plan.x * reach, FLOOR_Y, z], [Math.sin(turn), 0, Math.cos(turn)]);
}

/**
 * Plans one cottage at a back corner of the square ({@link TOWN}.corners), beside the outer wall
 * of the cottage behind the tree at its side. It has no string of bulbs.
 *
 * @param plan The plan of the cottage.
 * @param heroes The cottages behind the tree.
 * @param z The z of the line of the facades of the cottages behind the tree.
 * @returns The cottage.
 */
function planCornerCottage(
  plan: CottagePlan & { readonly x: number; readonly back: number; readonly turn: number },
  heroes: readonly TownCottage[],
  z: number,
): TownCottage {
  const sign = Math.sign(plan.x);
  const turn = -sign * plan.turn;
  const middle: Vec3 = [outerWall(heroes, sign) + plan.x, FLOOR_Y, z - plan.back];
  const { house } = planScaledCottage(plan, middle, [Math.sin(turn), 0, Math.cos(turn)]);
  return { house: { ...house, look: { ...house.look, bulbs: false } }, middle, scale: plan.scale };
}

/**
 * Plans the two cottages at the mouth of the main street ({@link TOWN}.streets), each with its
 * front to the street. They have no string of bulbs.
 *
 * @param main The main street.
 * @param half The half of the stage side, in meters.
 * @returns The cottages.
 */
function planMouthCottages(main: Street, half: number): TownCottage[] {
  const scale = TOWN.rows.scale;
  return TOWN.streets.main.houses.map(({ along, side, kind, paint, seed }) => {
    const [low, high] = HOUSES.kinds[kind].width;
    const off = main.half + TOWN.streets.front;
    const { at, toStreet } = besideStreet(main, half + along, side, off);
    const middle: Vec3 = [at[0], FLOOR_Y, at[1]];
    const plan: CottagePlan = { kind, width: (low + high) / 2, paint, scale, seed };
    const { house } = planScaledCottage(plan, middle, [toStreet[0], 0, toStreet[1]]);
    return { house: { ...house, look: { ...house.look, bulbs: false } }, middle, scale };
  });
}

/**
 * Plans one cottage at the middle of the foot of its facade.
 *
 * @param plan The plan of the cottage.
 * @param middle The middle of the foot of its facade.
 * @param out The unit direction out of its facade.
 * @returns The cottage.
 */
function planScaledCottage(plan: CottagePlan, middle: Vec3, out: Vec3): TownCottage {
  const origin = onFacade(facadeOf(middle, out), -plan.width / 2, 0, 0);
  return {
    house: planCottage(facadeOf(origin, out), plan.kind, plan.width, plan.paint, plan.seed),
    middle,
    scale: plan.scale,
  };
}

/**
 * Plans the row of cottages at one side of the square ({@link TOWN}.rows): as many cottages as
 * fit between the back of the row and its front, with even spaces between them. Each cottage
 * faces the stage axis.
 *
 * @param sign The side of the row: -1 for the left and 1 for the right.
 * @param stageSide The stage side `S`, in meters.
 * @param back The z of the back end of the row.
 * @returns The cottages, from the back to the front.
 */
function planRow(sign: number, stageSide: number, back: number): TownCottage[] {
  const { gap, front, scale, space, seed } = TOWN.rows;
  const plans = sign < 0 ? TOWN.rows.left : TOWN.rows.right;
  const half = stageSide / 2;
  const length = half + front - back;
  const random = randomOf(seed + (sign > 0 ? 1 : 0));
  const widths: number[] = [];
  let used = 0;
  for (let k = 0; k < 12; k++) {
    const [low, high] = HOUSES.kinds[plans[k % plans.length]!.kind].width;
    const width = low + (high - low) * random();
    const next = used + width * scale + (k > 0 ? space : 0);
    if (next > length) {
      break;
    }
    widths.push(width);
    used = next;
  }

  // The space that the cottages leave goes between them in equal parts.
  const spare = widths.length > 1 ? (length - used) / (widths.length - 1) : 0;
  const cottages: TownCottage[] = [];
  let z = back;
  for (const [k, width] of widths.entries()) {
    const { kind, paint } = plans[k % plans.length]!;
    const plan: CottagePlan = {
      kind,
      width,
      paint,
      scale,
      seed: seed + k * 31 + (sign > 0 ? 500 : 0),
    };
    const middle: Vec3 = [sign * (half + gap), FLOOR_Y, z + (width * scale) / 2];
    const { house } = planScaledCottage(plan, middle, [-sign, 0, 0]);
    cottages.push({ house: { ...house, look: { ...house.look, bulbs: false } }, middle, scale });
    z += width * scale + space + spare;
  }
  return cottages;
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
    at: [post.x, post.top - TOWN.lanterns.glass, post.z],
    color: [5, 2.8, 1],
    size: 1.7,
    phase: 0,
  }));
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
 * Sets the number of snowflakes of a quality tier, and turns the lamp layer of the shaders off on
 * the low tier.
 *
 * @param town The group of {@link createChristmasTown}.
 * @param tier The quality tier.
 */
export function setChristmasTownTier(town: Group, tier: QualityTier): void {
  for (const child of town.children) {
    if (child instanceof Points && child.name === 'snowfall') {
      child.geometry.setDrawRange(0, SNOW_COUNTS[tier]);
    }
    if (child instanceof Mesh && child.material instanceof ShaderMaterial) {
      const lampOn = child.material.uniforms['uLampOn'];
      if (lampOn) {
        lampOn.value = tier === 'low' ? 0 : 1;
      }
    }
  }
}
