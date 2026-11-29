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
} from 'three';
import type { Vector3 } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { STAGE_THICKNESS } from '../models/stage.ts';
import {
  BUILDINGS,
  addChurch,
  addStall,
  churchLights,
  stallLights,
} from './christmas-town-buildings.ts';
import type { Church, Stall } from './christmas-town-buildings.ts';
import { facadeOf, onFacade } from './christmas-town-facade.ts';
import type { Facade } from './christmas-town-facade.ts';
import { addHouse, houseLights, planRow } from './christmas-town-houses.ts';
import type { RowPlan } from './christmas-town-houses.ts';
import { Triangles, addBall, addBox, lightAt, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb } from './christmas-town-mesh.ts';
import type { QualityTier } from './quality.ts';

/**
 * The Christmas town (design 4.5, venues): the square of an old Nordic town on a winter evening,
 * with a Christmas market. Cottages of one floor under big roofs with thick snow line the square
 * with their lit windows, as in a winter village of a fairy tale. A church with a copper spire
 * rises behind it, and a great lit Christmas tree stands behind the
 * orchestra. Wooden stalls with warm light stand at the sides, lamp posts with strings of colored
 * bulbs and paper lanterns frame the stage, and snow falls. The values are in meters, unless a
 * comment gives parts of the town unit `u`, the stage side with a minimum ({@link townUnit}).
 */
export const TOWN = {
  /** The smallest town unit, in meters, so that a small stage still stands in a wide square. */
  minUnit: 9,
  /**
   * The great tree: its height and its distance behind the back edge of the stage, as parts of
   * `u`, its width as a part of its height, its number of tiers, and the sides of each tier.
   */
  tree: { height: 1.05, gap: 0.12, radius: 0.33, tiers: 9, sides: 16 },
  /** The radius of the ground, as a part of `u`. */
  groundRadius: 4.4,
  /**
   * The square: the distance from the stage edge to the facades of the two sides, the distance
   * from the back of the great tree to the facades of the back, the length of the side rows past
   * the front edge of the stage, and the width of the lane at each back corner.
   */
  square: { side: 5.2, back: 1.6, front: 9, lane: 3.2 },
  /**
   * The church: its distance behind the back facades, the side of its tower, the height of the
   * walls of its tower, and the top of its spire.
   */
  church: { gap: 13, tower: 4.6, height: 17, spire: 31 },
  /** The market stalls: their number at each side, and the distance of their front from the stage edge. */
  stalls: { count: 3, gap: 2.0, space: 0.7 },
  /** The lamp posts: their height, and their distance from the stage edge. */
  lanterns: { height: 2.7, gap: 1.25 },
  /** The number of bulbs of each string between two lamp posts, and its sag. */
  string: { bulbs: 18, sag: 0.55 },
  /** The paper lanterns on the snow: their distance from the stage edge, and their spacing. */
  luminarias: { gap: 0.7, spacing: 1.15 },
  /**
   * The path in front of the stage toward the audience, with a row of paper lanterns at each
   * side: its width, its length as a part of `u`, the spacing of its lanterns, and the sway of
   * its middle.
   */
  path: { width: 2.3, length: 1.15, spacing: 1.3, sway: 0.5 },
  /** The height of the young lit pines at the corners of the square: the lowest and the highest. */
  young: { height: [2.6, 3.6] },
  /**
   * The cutaway of the square: a camera farther from the stage than a building sees no building
   * within this angle of its own direction from the stage middle, so that no house stands in
   * front of the orchestra. A camera in or near the footprint of a building does not see it.
   */
  cutaway: (38 * Math.PI) / 180,
  /** The falling snow: the radius and the height of its column, as parts of `u`. */
  snow: { radius: 1.25, height: 1.0 },
} as const;

/** The number of snowflakes of each quality tier. */
const SNOW_COUNTS: Readonly<Record<QualityTier, number>> = {
  high: 4000,
  medium: 3000,
  'medium-125': 2600,
  'medium-100': 2200,
  low: 1200,
};

/** The colors of the town, in linear values. A light value above 1 goes into the bloom. */
export const TOWN_COLORS = {
  snow: [0.62, 0.7, 0.86],
  pine: [0.018, 0.05, 0.032],
  pineDark: [0.01, 0.03, 0.022],
  bark: [0.05, 0.03, 0.02],
  heroPine: [0.02, 0.075, 0.04],
  iron: [0.018, 0.018, 0.022],
  lamp: [7, 3.8, 1.3],
  fairy: [5.5, 3.6, 1.6],
  star: [14, 9, 3.2],
} as const;

/** The colors of the glass bulbs of a string, in linear values. */
const BULB_COLORS: readonly Rgb[] = [
  [6, 0.7, 0.35],
  [6.5, 3.4, 0.7],
  [0.7, 4.5, 1.2],
  [0.8, 1.4, 6.5],
  [6, 4.4, 2.4],
];

/** The colors of the ornaments of the great tree, in linear values. */
const ORNAMENT_COLORS: readonly Rgb[] = [
  [0.45, 0.02, 0.025],
  [0.55, 0.36, 0.08],
  [0.05, 0.09, 0.4],
  [0.5, 0.5, 0.55],
  [0.35, 0.02, 0.18],
];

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
    [0.04, 0.07, 0.32],
    [0.62, 0.62, 0.66],
  ],
  [
    [0.55, 0.38, 0.1],
    [0.03, 0.18, 0.06],
  ],
];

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
 * part of each tier.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param pine The pine.
 * @param base The y of the ground at the pine.
 * @param green The linear color of the needles.
 * @param sides The number of sides of each tier.
 */
function addPine(
  list: Triangles,
  bake: Bake,
  pine: Pine,
  base: number,
  green: Rgb,
  sides: number,
): void {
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
    for (let k = 0; k < sides; k++) {
      const a = turn + (k / sides) * Math.PI * 2;
      const r = radius * (k % 2 === 0 ? 1 : 0.8) * (0.9 + 0.2 * random());
      const droop = (k % 2 === 0 ? -0.06 : 0.02) * h * 0.3;
      skirt.push([pine.x + Math.cos(a) * r, y0 + droop, pine.z + Math.sin(a) * r]);
      const m = 0.45 + 0.1 * random();
      middle.push([
        top[0] + (skirt[k]![0] - top[0]) * m,
        top[1] + (skirt[k]![1] - top[1]) * m,
        top[2] + (skirt[k]![2] - top[2]) * m,
      ]);
    }
    const tone = mix(green, TOWN_COLORS.pineDark, random() * 0.5);
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const s0 = skirt[k]!;
      const s1 = skirt[j]!;
      const m0 = middle[k]!;
      const m1 = middle[j]!;
      // The snow lies on the upper part of each tier, with a few streaks lower down.
      const cap = mix(TOWN_COLORS.snow, tone, random() * 0.25);
      list.lit(bake, top, m1, m0, cap);
      const streak = random() < 0.3 ? mix(tone, TOWN_COLORS.snow, 0.55) : tone;
      list.lit(bake, m0, m1, s1, streak);
      list.lit(bake, m0, s1, s0, tone);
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
 * Places the lights of the great tree: three garlands of warm fairy lights that wind up the tree,
 * and a scatter of single lights.
 *
 * @param tree The great tree.
 * @returns The bulbs.
 */
function treeBulbs(tree: GreatTree): Bulb[] {
  const random = randomOf(2412);
  const bulbs: Bulb[] = [];
  const top = tree.base + tree.height * 0.97;
  const bottom = tree.base + tree.height * 0.1;
  const garlands = 3;
  const turns = 5.5;
  const count = 95;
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
        size: 0.22,
        phase: random() * Math.PI * 2,
      });
    }
  }
  for (let k = 0; k < 140; k++) {
    const y = bottom + (top - bottom) * Math.sqrt(random()) * 0.98;
    const a = random() * Math.PI * 2;
    const r = treeRadiusAt(tree, y) * (0.85 + 0.12 * random()) + 0.05;
    const color = random() < 0.65 ? TOWN_COLORS.fairy : BULB_COLORS[Math.floor(random() * 4)]!;
    bulbs.push({
      at: [tree.x + Math.sin(a) * r, y, tree.z + Math.cos(a) * r],
      color,
      size: 0.26,
      phase: random() * Math.PI * 2,
    });
  }
  return bulbs;
}

/**
 * Places the bulbs of a lit pine: one spiral from its lowest tier to its top, on the outside of
 * the tiers, in warm white with a few colored bulbs.
 *
 * @param pine The pine.
 * @param base The y of the ground at the pine.
 * @param random The random source.
 * @returns The bulbs.
 */
function pineBulbs(pine: Pine, base: number, random: () => number): Bulb[] {
  const bulbs: Bulb[] = [];
  const h = pine.height;
  const count = Math.round(16 + h * 5);
  const turns = 3 + random() * 1.5;
  const phase = random() * Math.PI * 2;
  const colored = random() < 0.3;
  for (let k = 0; k < count; k++) {
    const s = k / (count - 1);
    const t = 0.16 + 0.78 * s;
    const r = 0.36 * h * (1 - (t - 0.14) / 0.9) + 0.05;
    const a = phase + s * turns * Math.PI * 2;
    bulbs.push({
      at: [pine.x + Math.sin(a) * r, base + t * h, pine.z + Math.cos(a) * r],
      color: colored ? BULB_COLORS[k % BULB_COLORS.length]! : TOWN_COLORS.fairy,
      size: 0.2,
      phase: random() * Math.PI * 2,
    });
  }
  return bulbs;
}

/**
 * Adds the great tree: tiers of jagged cones in a deep green, warmed by its own lights, with snow
 * on the tops of the branches, ornaments, a trunk, gifts at its foot, and a star on its top.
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
    for (let step = 2; step <= rings; step++) {
      const next = ring(step);
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const green = mix(TOWN_COLORS.heroPine, TOWN_COLORS.pineDark, random() * 0.4);
        const dusted = random() < 0.2 ? mix(green, TOWN_COLORS.snow, 0.25) : green;
        list.lit(bake, previous[k]!, previous[j]!, next[j]!, dusted);
        list.lit(bake, previous[k]!, next[j]!, next[k]!, green);
      }
      previous = next;
    }
    const under: Vec3 = [tree.x, y0 + (apex - y0) * 0.15, tree.z];
    for (let k = 0; k < sides; k++) {
      list.lit(bake, previous[k]!, previous[(k + 1) % sides]!, under, TOWN_COLORS.pineDark);
    }
  }

  // The ornaments: small glass balls on the outside of the tiers, each with a light top.
  for (let k = 0; k < 150; k++) {
    const y = tree.base + tree.height * (0.12 + 0.8 * Math.sqrt(random()));
    const a = random() * Math.PI * 2;
    const size = 0.12 + 0.1 * random();
    const r = treeRadiusAt(tree, y) * 0.9 + size * 0.4;
    if (r < 0.3) {
      continue;
    }
    const center: Vec3 = [tree.x + Math.sin(a) * r, y - size, tree.z + Math.cos(a) * r];
    const color = ORNAMENT_COLORS[Math.floor(random() * ORNAMENT_COLORS.length)]!;
    addBall(list, bake, center, size, color);
  }

  addGifts(list, bake, tree, random);
  addStar(list, [tree.x, tree.base + tree.height + 0.5, tree.z], 0.75);
}

/**
 * Adds the gifts at the foot of the great tree, on the side of the stage.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param tree The great tree.
 * @param random The random source.
 */
function addGifts(list: Triangles, bake: Bake, tree: GreatTree, random: () => number): void {
  const reach = TOWN.tree.radius * tree.height;
  for (let k = 0; k < 16; k++) {
    const a = (random() - 0.5) * Math.PI * 1.3;
    const r = reach * (0.55 + 0.45 * random());
    const x = tree.x + Math.sin(a) * r;
    const z = tree.z + Math.cos(a) * r;
    const w = 0.45 + 0.55 * random();
    const h = 0.35 + 0.5 * random();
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
    const r = 0.06;
    const glass = 0.16;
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
  const { bulbs: count, sag } = TOWN.string;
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
        color: BULB_COLORS[(i + k) % BULB_COLORS.length]!,
        size: 0.32,
        phase: random() * Math.PI * 2,
      });
    }
  }
  return { bulbs, lines };
}

/**
 * Builds the ground of the square: rings from the stage out, flat, with the baked light of the
 * sky, the stage, the great tree, the lamps, the stalls, and the windows. The colors hold the
 * light alone, and the shader gives the stones and the snow.
 *
 * @param unit The town unit.
 * @param bake The lights of the bake.
 * @returns The geometry, with an index and smooth colors.
 */
function groundGeometry(unit: number, bake: Bake): BufferGeometry {
  const rings = 64;
  const segments = 144;
  const radius = TOWN.groundRadius * unit;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const random = randomOf(31);
  for (let i = 0; i <= rings; i++) {
    const t = i / rings;
    const r = radius * t * t * 0.92 + radius * 0.08 * t;
    for (let k = 0; k < segments; k++) {
      const a = ((k + (i % 2) * 0.5) / segments) * Math.PI * 2;
      const jitter = i > 0 && i < rings ? (random() - 0.5) * (radius / rings) * 0.6 : 0;
      const x = Math.sin(a) * (r + jitter);
      const z = Math.cos(a) * (r + jitter);
      const light = lightAt(bake, [x, FLOOR_Y, z], [0, 1, 0]);
      positions.push(x, FLOOR_Y, z);
      colors.push(...light);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < segments; k++) {
      const a = i * segments + k;
      const b = i * segments + ((k + 1) % segments);
      const c = (i + 1) * segments + k;
      const d = (i + 1) * segments + ((k + 1) % segments);
      if (i % 2 === 0) {
        index.push(a, c, b, b, c, d);
      } else {
        index.push(a, c, d, a, d, b);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(index);
  return geometry;
}

/** One range of far mountains: its lowest and highest ridge, its seed, and its colors. */
interface FarRange {
  readonly base: number;
  readonly peak: number;
  readonly seed: number;
  readonly color: Rgb;
  readonly snow: Rgb;
}

/**
 * Builds the far land in directions from the camera: two ranges of mountains with snow on their
 * upper faces, and a dark band of far pines on the horizon. The shader puts each point at the far
 * plane, so the land has no parallax and the far plane does not cut it.
 *
 * @returns The geometry, with no index.
 */
function farGeometry(): BufferGeometry {
  const list = new Triangles();
  const random = randomOf(4242);
  const ranges: readonly FarRange[] = [
    { base: 0.03, peak: 0.13, seed: 3.1, color: [0.03, 0.034, 0.075], snow: [0.11, 0.12, 0.2] },
    { base: 0.012, peak: 0.07, seed: 7.7, color: [0.014, 0.017, 0.04], snow: [0.06, 0.068, 0.12] },
  ];
  const n = 144;
  for (const range of ranges) {
    const heights: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ridge =
        Math.abs(Math.sin(a * 3 + range.seed)) * 0.5 +
        Math.abs(Math.sin(a * 7.3 + range.seed * 2.1)) * 0.3 +
        Math.abs(Math.sin(a * 17.1 + range.seed * 0.7)) * 0.2;
      heights.push(range.base + (range.peak - range.base) * ridge ** 1.6 * (0.85 + 0.3 * random()));
    }
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      const h0 = heights[k]!;
      const h1 = heights[k + 1]!;
      const top0: Vec3 = [Math.sin(a0), h0, -Math.cos(a0)];
      const top1: Vec3 = [Math.sin(a1), h1, -Math.cos(a1)];
      const low0: Vec3 = [Math.sin(a0), -0.2, -Math.cos(a0)];
      const low1: Vec3 = [Math.sin(a1), -0.2, -Math.cos(a1)];
      const mid0: Vec3 = [top0[0], h0 - 0.025 - 0.02 * random(), top0[2]];
      const mid1: Vec3 = [top1[0], h1 - 0.025 - 0.02 * random(), top1[2]];
      const snowy = h0 + h1 > range.base * 2 + (range.peak - range.base) * 0.7;
      const cap = snowy ? range.snow : mix(range.color, range.snow, 0.3);
      // The left half of each face takes the light of the sunset glow, the right half the shade.
      const lit = mix(cap, range.color, k % 2 === 0 ? 0.15 : 0.55);
      list.add(mid0, top1, top0, lit);
      list.add(mid0, mid1, top1, mix(lit, range.color, 0.3));
      list.add(low0, mid1, mid0, range.color);
      list.add(low0, low1, mid1, range.color);
    }
  }
  // The far pines: a dense band of thin dark triangles on the horizon.
  for (let k = 0; k < 900; k++) {
    const a = random() * Math.PI * 2;
    const w = 0.004 + 0.004 * random();
    const h = 0.012 + 0.03 * random() ** 2;
    const x = Math.sin(a);
    const z = -Math.cos(a);
    const tx = Math.cos(a) * w;
    const tz = Math.sin(a) * w;
    const base = -0.01 + 0.006 * random();
    const tone = mix([0.006, 0.009, 0.018], [0.02, 0.026, 0.05], random() * 0.5);
    list.add([x - tx, base, z - tz], [x + tx, base, z + tz], [x, base + h, z], tone);
    list.add(
      [x - tx, base - 0.2, z - tz],
      [x + tx, base - 0.2, z + tz],
      [x + tx, base, z + tz],
      tone,
    );
    list.add([x - tx, base - 0.2, z - tz], [x + tx, base, z + tz], [x - tx, base, z - tz], tone);
  }
  return list.geometry();
}

// The sky and the far land stand at the far plane: the view turns the direction, with no move,
// and the depth of each point is 1. They draw first, with no depth test and no depth write.
const FAR_VERTEX = /* glsl */ `
varying vec3 vDirection;
varying vec3 vColor;
void main() {
  vDirection = position;
  #ifdef USE_COLOR
  vColor = color;
  #else
  vColor = vec3(0.0);
  #endif
  vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position * 100.0, 1.0);
  gl_Position = clip.xyww;
}
`;

const SKY_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vDirection;
varying vec3 vColor;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 d = normalize(vDirection);
  float h = d.y;
  vec3 zenith = vec3(0.003, 0.0045, 0.016);
  vec3 upper = vec3(0.008, 0.012, 0.045);
  vec3 horizon = vec3(0.04, 0.042, 0.11);
  vec3 color = mix(horizon, upper, smoothstep(0.0, 0.3, h));
  color = mix(color, zenith, smoothstep(0.3, 0.95, h));
  // The last glow of the sunset, low behind the great tree and to its left.
  vec2 across = normalize(d.xz + vec2(1e-5));
  float toward = max(0.0, dot(across, normalize(vec2(-0.5, -1.0))));
  float low = exp(-max(h, 0.0) * 7.0);
  color += vec3(0.16, 0.055, 0.04) * pow(toward, 4.0) * low;
  color += vec3(0.05, 0.03, 0.06) * pow(toward, 1.5) * exp(-max(h, 0.0) * 3.0);
  if (h < 0.0) {
    color = mix(horizon, vec3(0.01, 0.012, 0.03), smoothstep(0.0, -0.25, h));
  }
  // The stars: one in some cells of a grid of directions, each with its own slow twinkle.
  vec3 grid = d * 140.0;
  vec3 cell = floor(grid);
  float seed = hash(cell);
  if (seed > 0.993) {
    vec3 spot = cell + 0.5 + (vec3(hash(cell + 1.7), hash(cell + 3.1), hash(cell + 5.3)) - 0.5) * 0.5;
    float dist = length(grid - spot);
    float twinkle = 0.6 + 0.4 * sin(uTime * (0.7 + seed * 3.0) + seed * 917.0);
    float bright = (seed - 0.993) / 0.007;
    float star = smoothstep(0.16, 0.0, dist) * (0.25 + 2.6 * bright * bright) * twinkle;
    color += vec3(0.9, 0.95, 1.1) * star * smoothstep(0.05, 0.35, h);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;

const LAND_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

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
      float cover = mix(thin, 1.0, smoothstep(0.26, 0.36, n));
      vec3 snow = vec3(0.62, 0.7, 0.86) * (1.0 - 0.16 * under * fade + 0.05 * lip * fade);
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
  float a = (1.0 - smoothstep(0.2, 1.0, d)) * vAlpha * 0.12;
  gl_FragColor = vec4(vec3(0.17, 0.17, 0.21), a);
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

// The ground of the square: cobblestones in rows with a half offset and snow in their gaps, and
// patches of snow, more toward the edges of the square and less on its trodden middle. Far from
// the camera, the stones fade to their mean, so they do not shimmer. The snow glitters: a few
// cells of a fine grid hold a crystal, which flashes when the view meets its facet.
const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uHalf;
varying vec3 vColor;
varying vec3 vWorld;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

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

void main() {
  vec2 p = vWorld.xz;
  vec2 size = vec2(0.24, 0.17);
  float row = floor(p.y / size.y);
  vec2 q = vec2(p.x / size.x + 0.5 * mod(row, 2.0), p.y / size.y);
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec2 e = abs(f) - vec2(0.33, 0.29);
  float dist = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.1;
  float aa = fwidth(dist) * 1.5 + 1e-4;
  float stone = 1.0 - smoothstep(-aa, aa, dist);
  float fine = clamp(1.6 - fwidth(q.x) * 3.0, 0.0, 1.0);
  float tone = hash2(id + vec2(row * 7.0, 3.0));
  vec3 rock = mix(vec3(0.16, 0.15, 0.145), vec3(0.3, 0.26, 0.22), tone) * (0.85 + 0.3 * hash2(id * 1.7 + 11.0));
  // A stone is lighter in its middle, as its round top catches the light.
  rock *= 0.8 + 0.35 * (1.0 - smoothstep(0.0, 0.45, length(f)));
  vec3 gap = vec3(0.05, 0.05, 0.06);
  vec3 stones = mix(vec3(0.17, 0.155, 0.14), mix(gap, rock, stone), fine);
  vec3 snow = vec3(0.62, 0.7, 0.86);
  float rim = max(abs(p.x), abs(p.y)) - uHalf;
  float bias = clamp(rim * 0.035, -0.16, 0.3);
  float n = noise(p * 0.35) * 0.55 + noise(p * 1.3) * 0.3 + noise(p * 5.0) * 0.15;
  float cover = smoothstep(0.44, 0.62, n + bias);
  // A dust of snow stays in the joints, and on the stones near a patch.
  stones = mix(stones, snow * 0.8, (1.0 - stone) * 0.35 * fine + cover * 0.25);
  vec3 color = vColor * mix(stones, snow, cover * cover * (3.0 - 2.0 * cover));
  vec3 grid = vWorld * vec3(14.0, 4.0, 14.0);
  vec3 cell = floor(grid);
  float seed = hash(cell);
  float near = 1.0 - smoothstep(10.0, 34.0, length(cameraPosition - vWorld));
  if (seed > 0.93 && near > 0.0 && cover > 0.5) {
    vec3 spot = cell + 0.5 + (vec3(hash(cell + 2.3), 0.0, hash(cell + 4.1)) - 0.5) * 0.7;
    vec2 off = (grid - spot).xz;
    float dot1 = smoothstep(0.12, 0.0, length(off));
    vec3 view = normalize(cameraPosition - vWorld);
    vec3 facet = normalize(vec3(hash(cell + 7.0) - 0.5, 0.9, hash(cell + 9.0) - 0.5));
    float flash = pow(max(0.0, sin(dot(view, facet) * 60.0 + seed * 400.0 + uTime * 0.6)), 24.0);
    float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
    color += vec3(2.6, 2.7, 3.0) * dot1 * flash * near * (0.25 + 0.75 * lit);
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

// The falling snow: each flake falls at its own speed in a loop of the column height, and sways.
// A near flake is a large soft disc, as a flake out of focus.
const SNOW_VERTEX = /* glsl */ `
attribute vec4 seed;
uniform float uTime;
uniform float uHeight;
uniform float uFloor;
uniform float uPixels;
varying float vAlpha;
void main() {
  vec3 p = position;
  float fall = uTime * (0.45 + 0.55 * seed.x);
  p.y = uFloor + mod(position.y - fall, uHeight);
  p.x += sin(uTime * (0.3 + 0.5 * seed.w) + seed.y * 6.2832) * 0.4;
  p.z += cos(uTime * (0.25 + 0.4 * seed.w) + seed.y * 4.0) * 0.4;
  vec4 view = viewMatrix * modelMatrix * vec4(p, 1.0);
  float size = 0.018 + 0.022 * seed.z;
  float pixels = 2.0 * size * projectionMatrix[1][1] * uPixels * 0.5 / -view.z;
  // A flake near the camera is out of focus: larger and fainter.
  float blur = smoothstep(6.0, 1.5, -view.z);
  gl_PointSize = clamp(pixels * (1.0 + blur * 1.2), 1.5, 28.0);
  float edge = smoothstep(0.0, 0.08, (p.y - uFloor) / uHeight) * smoothstep(1.0, 0.85, (p.y - uFloor) / uHeight);
  vAlpha = edge * clamp(pixels / 1.5, 0.25, 1.0) * (1.0 - blur * 0.75);
  gl_Position = projectionMatrix * view;
}
`;

const SNOW_FRAGMENT = /* glsl */ `
varying float vAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5) * 2.0;
  float a = (1.0 - smoothstep(0.35, 1.0, d)) * vAlpha;
  gl_FragColor = vec4(vec3(0.8, 0.86, 1.0) * 0.75, a * 0.6);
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
 * @returns The points, named `snowfall`, so that the capture of the environment hides them.
 */
function snowPoints(unit: number): Points {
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
 * Places the paper lanterns on the snow: a ring around the stage at a fixed gap from its edge,
 * with round corners, and the two rows of the path in front of the stage.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The town unit.
 * @returns The place of each lantern on the snow.
 */
function placeLuminarias(stageSide: number, unit: number): Vec3[] {
  const { gap, spacing } = TOWN.luminarias;
  const half = stageSide / 2;
  const out: Vec3[] = [];
  // The path: the four sides at the gap, joined by quarter circles of the gap at the corners.
  const side = 2 * half;
  const arc = (Math.PI / 2) * gap;
  const length = 4 * (side + arc);
  const count = Math.round(length / spacing);
  for (let k = 0; k < count; k++) {
    let t = (k / count) * length;
    let x = 0;
    let z = 0;
    for (let q = 0; q < 4; q++) {
      const turn = (q * Math.PI) / 2;
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      if (t <= side + arc) {
        let lx: number;
        let lz: number;
        if (t <= side) {
          lx = -half + t;
          lz = half + gap;
        } else {
          const a = (t - side) / gap;
          lx = half + Math.sin(a) * gap;
          lz = half + Math.cos(a) * gap;
        }
        x = lx * cos + lz * sin;
        z = -lx * sin + lz * cos;
        break;
      }
      t -= side + arc;
    }
    out.push([x, FLOOR_Y, z]);
  }
  // The two rows of the path in front of the stage.
  const { width, length: reach, spacing: step } = TOWN.path;
  for (let z = half + gap + step; z < half + reach * unit; z += step) {
    for (const row of [-1, 1]) {
      const x = pathX(z) + (row * width) / 2;
      out.push([x, FLOOR_Y, z]);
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
  const w = 0.065;
  const h = 0.19;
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
  addBall(list, bake, [x, y + 0.45 * k, z], 0.5 * k, snow, 0, 2);
  addBall(list, bake, [x, y + 1.02 * k, z], 0.36 * k, snow, 0, 2);
  const head: Vec3 = [x, y + 1.42 * k, z];
  addBall(list, bake, head, 0.25 * k, snow, 0, 2);
  for (const side of [-1, 1]) {
    const ex = head[0] + fx * 0.21 * k + fz * side * 0.09 * k;
    const ez = head[2] + fz * 0.21 * k - fx * side * 0.09 * k;
    addBall(list, bake, [ex, head[1] + 0.06 * k, ez], 0.03 * k, coal, 0.3);
  }
  for (const [i, h] of [0.92, 1.05, 1.18].entries()) {
    const r = 0.36 * k - i * 0.015;
    addBall(list, bake, [x + fx * r * 0.97, y + h * k, z + fz * r * 0.97], 0.035 * k, coal, 0.3);
  }
  // The carrot: a cone from the face out.
  const tip: Vec3 = [head[0] + fx * 0.48 * k, head[1] - 0.02 * k, head[2] + fz * 0.48 * k];
  const root: Vec3 = [head[0] + fx * 0.22 * k, head[1] - 0.02 * k, head[2] + fz * 0.22 * k];
  const carrot: Rgb = [0.55, 0.13, 0.01];
  for (let s = 0; s < 5; s++) {
    const a0 = (s / 5) * Math.PI * 2;
    const a1 = ((s + 1) / 5) * Math.PI * 2;
    const ring = (a: number): Vec3 => [
      root[0] + fz * Math.cos(a) * 0.04 * k,
      root[1] + Math.sin(a) * 0.04 * k,
      root[2] - fx * Math.cos(a) * 0.04 * k,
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
  band(y + 1.2 * k, y + 1.3 * k, 0.27 * k, red, false);
  band(y + 1.6 * k, y + 1.63 * k, 0.3 * k, coal, true);
  band(y + 1.62 * k, y + 1.92 * k, 0.18 * k, coal, true);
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

  // The square: a row of houses at each side and one at the back, with a lane at each back
  // corner, the church behind it, and the stalls of the market at the sides of the stage.
  const { side, back, front, lane } = TOWN.square;
  const xs = half + side;
  const zb = tree.z - treeReach - back;
  const zf = half + front;
  const random = randomOf(1712);
  const rows: RowPlan = { paint: 0, kinds: [], stones: 0 };
  const houses = [
    ...planRow([-xs, FLOOR_Y, zf], [1, 0, 0], zf - (zb + lane), random, rows),
    ...planRow([-(xs - lane), FLOOR_Y, zb], [0, 0, 1], 2 * (xs - lane), random, rows),
    ...planRow([xs, FLOOR_Y, zb + lane], [-1, 0, 0], zf - (zb + lane), random, rows),
  ];
  const { tower, height, spire, gap } = TOWN.church;
  const church: Church = {
    facade: facadeOf([-tower / 2, FLOOR_Y, zb - gap], [0, 0, 1]),
    tower,
    height,
    spire,
  };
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
        colored: (k + (sign > 0 ? 1 : 0)) % 2 === 0,
        seed: 900 + k * 7 + (sign > 0 ? 3 : 0),
      });
    }
  }

  // The warm lights of the bake: the great tree, the stage, each lamp, each paper lantern, each
  // young pine, each stall, each lit window and door lamp, and the church.
  const treeGlow: BakeLight = {
    at: [tree.x, tree.base + tree.height * 0.35, tree.z + 1.5],
    color: [0.9, 0.48, 0.17],
    reach: tree.height * 0.6,
  };
  const stagePool: BakeLight = { at: [0, 3, 0], color: [0.3, 0.2, 0.12], reach: stageSide * 0.5 };
  const lanternLights = posts.map((post): BakeLight => ({
    at: [post.x, post.top, post.z],
    color: [0.6, 0.32, 0.1],
    reach: 3.2,
  }));
  const paperLights = luminarias.map((at): BakeLight => ({
    at: [at[0], at[1] + 0.15, at[2]],
    color: [0.22, 0.12, 0.04],
    reach: 0.9,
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
      ...lanternLights,
      ...paperLights,
      ...youngLights,
      ...stalls.flatMap(stallLights),
      ...houseLights(houses),
      ...churchLights(church),
    ],
  };
  const selfLights = fairy
    .filter((_, i) => i % 6 === 0)
    .map((bulb): BakeLight => ({ at: bulb.at, color: [0.28, 0.17, 0.07], reach: 0.9 }));
  const treeBake: Bake = { lights: [...world.lights, ...selfLights] };

  const skyMaterial = bakedMaterial(FAR_VERTEX, SKY_FRAGMENT, true, false);
  // The faces of the dome point out, and the camera is inside it.
  skyMaterial.side = BackSide;
  const sky = new Mesh(skyGeometry(), skyMaterial);
  sky.renderOrder = -30;
  sky.frustumCulled = false;
  sky.name = 'sky';
  const far = new Mesh(farGeometry(), bakedMaterial(FAR_VERTEX, LAND_FRAGMENT, true));
  far.renderOrder = -20;
  far.frustumCulled = false;

  const groundMaterial = bakedMaterial(NEAR_VERTEX, GROUND_FRAGMENT, false);
  groundMaterial.uniforms['uHalf'] = { value: half };
  const ground = new Mesh(groundGeometry(unit, world), groundMaterial);
  ground.name = 'ground';
  // The ground draws first of the near parts: past the far plane, all have one depth.
  ground.renderOrder = -15;

  // Each vertex of a building holds the middle of its building on the floor, for the cutaway.
  const bulbs: Bulb[] = [];
  const buildingList = new Triangles();
  const anchors: number[] = [];
  // Each bulb of a building, such as a candle in a window, holds the same anchor.
  const bulbAnchors: number[] = [];
  const anchor = (facade: Facade, width: number, depth: number, add: () => void): void => {
    const before = buildingList.positions.length / 3;
    const bulbsBefore = bulbs.length;
    add();
    const middle = onFacade(facade, width / 2, 0, -depth / 2);
    const radius = Math.hypot(width, depth) / 2;
    for (let k = before; k < buildingList.positions.length / 3; k++) {
      anchors.push(middle[0], middle[2], radius);
    }
    for (let k = bulbsBefore; k < bulbs.length; k++) {
      bulbAnchors.push(middle[0], middle[2], radius);
    }
  };
  const chimneys: Vec3[] = [];
  for (const house of houses) {
    anchor(house.facade, house.width, house.depth, () => {
      const top = addHouse(buildingList, world, house, bulbs);
      // Smoke rises from some of the chimneys: a fire burns in those houses.
      if (house.seed % 5 < 2) {
        chimneys.push(top);
      }
    });
  }
  anchor(church.facade, church.tower, church.tower, () =>
    addChurch(buildingList, world, church, bulbs),
  );
  for (const stall of stalls) {
    anchor(stall.facade, BUILDINGS.stall.width, BUILDINGS.stall.depth, () =>
      addStall(buildingList, world, stall, bulbs),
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
    addPine(heroList, world, pine, FLOOR_Y, TOWN_COLORS.pine, 7);
  }
  // Two snowmen in front of the stage, a large one at the left and a small one at the right.
  for (const [sign, size] of [
    [-1, 1.55],
    [1, 1.05],
  ] as const) {
    addSnowman(heroList, world, [sign * (half - 0.4), FLOOR_Y - 0.05, half + 1.7], size);
  }
  const hero = new Mesh(heroList.geometry(), bakedMaterial(NEAR_VERTEX, NEAR_FRAGMENT, false));

  const lights = bulbPoints(
    [
      ...fairy,
      ...leftStrings.bulbs,
      ...rightStrings.bulbs,
      ...lanternGlows(posts),
      ...pineLights,
      ...luminarias.map((at, i): Bulb => ({
        at: [at[0], at[1] + 0.16, at[2]],
        color: [1.2, 0.5, 0.11],
        size: 0.22,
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
  const top: Vec3 = [tree.x, tree.base + tree.height + 0.5, tree.z + 0.2];
  const flare = bulbPoints(
    [{ at: top, color: [3.2, 2.2, 0.9], size: 2.4, phase: 0 }],
    FLARE_FRAGMENT,
    0.08,
  );
  flare.name = 'star-flare';
  flare.userData['captureHidden'] = true;

  const cable = new LineSegments(
    lineGeometry([...leftStrings.lines, ...rightStrings.lines]),
    new LineBasicMaterial({ color: 0x050506 }),
  );

  const group = new Group().add(
    sky,
    far,
    ground,
    buildings,
    hero,
    cable,
    lights,
    buildingLights,
    flare,
    smokePoints(chimneys),
    snowPoints(unit),
  );
  setChristmasTownTier(group, tier);
  return group;
}

/** The paints of the market stalls, in linear values: red, green, and blue. */
const STALL_PAINTS: readonly Rgb[] = [
  [0.32, 0.03, 0.02],
  [0.04, 0.16, 0.06],
  [0.05, 0.08, 0.25],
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
 * Makes the sky dome: a sphere of directions, finer near the horizon.
 *
 * @returns The geometry, with an index.
 */
function skyGeometry(): BufferGeometry {
  const rows = 24;
  const columns = 48;
  const positions: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const v = i / rows;
    const elevation = Math.sign(v - 0.5) * Math.abs(v * 2 - 1) ** 1.6 * (Math.PI / 2);
    for (let k = 0; k <= columns; k++) {
      const a = (k / columns) * Math.PI * 2;
      positions.push(
        Math.cos(elevation) * Math.sin(a),
        Math.sin(elevation),
        Math.cos(elevation) * Math.cos(a),
      );
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let k = 0; k < columns; k++) {
      const a = i * (columns + 1) + k;
      const b = a + columns + 1;
      index.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(index);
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
