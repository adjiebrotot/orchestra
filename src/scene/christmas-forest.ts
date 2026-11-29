import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  NormalBlending,
  Points,
  ShaderMaterial,
} from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { STAGE_THICKNESS } from '../models/stage.ts';
import type { QualityTier } from './quality.ts';

/**
 * The Christmas forest (design 4.5, venues): a snowy clearing in a pine forest at blue hour. A
 * great lit Christmas tree stands behind the orchestra, lantern posts with strings of colored
 * bulbs ring the clearing, snow falls, and the last glow of the sunset lies behind the far
 * mountains. The values are parts of the forest unit `u`, the stage side with a minimum
 * ({@link forestUnit}), unless a comment gives meters.
 */
export const FOREST = {
  /** The smallest forest unit, in meters, so that a small stage still stands in a wide clearing. */
  minUnit: 9,
  /** The great tree: its height, its distance behind the back edge of the stage, and its width. */
  tree: { height: 1.15, gap: 0.08, radius: 0.36, tiers: 9, sides: 16 },
  /** The radius of the snow ground. */
  groundRadius: 4.4,
  /** The near forest: the inner and outer radius of its ring, and its number of pines. */
  forest: { inner: 1.05, outer: 3.6, count: 320 },
  /** No near pine stands within this angle of the audience axis (+z), so no pine hides the stage. */
  frontGap: (62 * Math.PI) / 180,
  /** The lantern posts: their ring radius as a part of `u` past the stage corner, their height in meters. */
  lanterns: { ring: 0.22, height: 2.7, count: 10 },
  /** The number of bulbs of each string between two lantern posts, and its sag in meters. */
  string: { bulbs: 18, sag: 0.55 },
  /**
   * The hill around the clearing: it starts at this radius, rises to this height with the reach of
   * its curve, and keeps this share of its height in front of the stage.
   */
  hill: { start: 0.72, height: 0.75, reach: 1.1, front: 0.12 },
  /**
   * The paper lanterns on the snow: their distance from the stage edge and their spacing, in
   * meters. The wide shots see only a band of a few meters of snow around the stage.
   */
  luminarias: { gap: 0.9, spacing: 1.15 },
  /**
   * The path of trodden snow from the front of the stage toward the audience, with a row of paper
   * lanterns at each side: its width in meters, its length as a part of `u`, the spacing of its
   * lanterns in meters, and the sway of its middle in meters.
   */
  path: { width: 2.3, length: 1.15, spacing: 1.3, sway: 0.5 },
  /**
   * The young lit pines near the stage: their number, their distance from the stage edge, and
   * their height, in meters, and the share that wears colored bulbs.
   */
  young: { count: 16, gap: [2.0, 3.4], height: [2.4, 4.2], colored: 0.3 },
  /** The share of the pines near the clearing that wear lights. */
  litShare: 0.4,
  /** The falling snow: the radius and the height of its column. */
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

/** The colors of the forest, in linear values. A light value above 1 goes into the bloom. */
export const FOREST_COLORS = {
  snow: [0.62, 0.7, 0.86],
  pine: [0.018, 0.05, 0.032],
  pineDark: [0.01, 0.03, 0.022],
  bark: [0.05, 0.03, 0.02],
  heroPine: [0.02, 0.075, 0.04],
  iron: [0.018, 0.018, 0.022],
  lamp: [7, 3.8, 1.3],
  fairy: [5.5, 3.6, 1.6],
  star: [14, 9, 3.2],
  /** The cool light of the blue sky on each surface that faces up. */
  sky: [0.032, 0.046, 0.115],
  /** The warm light of the great tree and of the lanterns. */
  warm: [1.0, 0.55, 0.22],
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
 * Gives the forest unit: the stage side, with {@link FOREST}.minUnit as its minimum.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The unit, in meters.
 */
export function forestUnit(stageSide: number): number {
  return Math.max(stageSide, FOREST.minUnit);
}

/**
 * A seeded random source (mulberry32), so that each build gives the same forest.
 *
 * @param seed The seed.
 * @returns A function that gives a number from 0 to 1.
 */
function randomOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A light near the forest that the bake adds: its place, its color, and its reach in meters. */
interface BakeLight {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly reach: number;
}

/** The lights of the bake of one forest. */
interface Bake {
  readonly lights: readonly BakeLight[];
}

/**
 * Gives the baked light at a point of a surface: the cool sky on the faces that point up, a dim
 * light everywhere, and each warm light of the bake in its own pool.
 *
 * @param bake The lights of the bake.
 * @param p The point.
 * @param n The unit normal.
 * @returns The light, as a factor of each channel of the base color.
 */
function lightAt(bake: Bake, p: Vec3, n: Vec3): Rgb {
  const sky = FOREST_COLORS.sky;
  const up = 0.35 + 0.65 * Math.max(0, n[1]);
  let r = 0.006 + sky[0] * up;
  let g = 0.008 + sky[1] * up;
  let b = 0.018 + sky[2] * up;
  for (const light of bake.lights) {
    const dx = light.at[0] - p[0];
    const dy = light.at[1] - p[1];
    const dz = light.at[2] - p[2];
    const d = Math.hypot(dx, dy, dz);
    const facing = d > 0 ? (dx * n[0] + dy * n[1] + dz * n[2]) / d : 1;
    // A squared falloff keeps each light in its own pool: with 1 / (1 + x²), the long tails of
    // the lanterns, the tree, and the stage added up to a gray light over all of the snow.
    const k = (0.35 + 0.65 * Math.max(0, facing)) / (1 + (d / light.reach) ** 2) ** 2;
    r += light.color[0] * k;
    g += light.color[1] * k;
    b += light.color[2] * k;
  }
  return [r, g, b];
}

/** A list of flat triangles with one color for each vertex. */
class Triangles {
  readonly positions: number[] = [];
  readonly colors: number[] = [];

  /**
   * Adds one triangle with one flat color.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param color The linear color.
   */
  add(a: Vec3, b: Vec3, c: Vec3, color: Rgb): void {
    this.positions.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) {
      this.colors.push(...color);
    }
  }

  /**
   * Adds one triangle with the baked light of its middle and its normal.
   *
   * @param bake The lights of the bake.
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param base The linear base color.
   */
  lit(bake: Bake, a: Vec3, b: Vec3, c: Vec3, base: Rgb): void {
    const n = normalOf(a, b, c);
    const mid: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    const light = lightAt(bake, mid, n);
    this.add(a, b, c, [base[0] * light[0], base[1] * light[1], base[2] * light[2]]);
  }

  /**
   * Makes the geometry of the list.
   *
   * @returns The geometry, with no index.
   */
  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    return geometry;
  }
}

/**
 * Gives the unit normal of a triangle.
 *
 * @param a The first corner.
 * @param b The second corner.
 * @param c The third corner.
 * @returns The normal, counterclockwise from the outside.
 */
function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * Mixes two colors.
 *
 * @param a The first color.
 * @param b The second color.
 * @param t The share of the second color.
 * @returns The mix.
 */
function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Gives the x of the middle of the path in front of the stage at a depth: a soft sway.
 *
 * @param z The z, in meters.
 * @returns The x, in meters.
 */
function pathX(z: number): number {
  return FOREST.path.sway * Math.sin(z * 0.35);
}

/**
 * Gives the share of the trodden path at a point of the snow: 1 on the path in front of the
 * stage, 0 off it, with soft edges.
 *
 * @param x The x, in meters.
 * @param z The z, in meters.
 * @param stageSide The stage side `S`, in meters.
 * @param unit The forest unit.
 * @returns The share.
 */
function pathShare(x: number, z: number, stageSide: number, unit: number): number {
  const half = FOREST.path.width / 2;
  const off = Math.abs(x - pathX(z));
  const across = Math.min(1, Math.max(0, (half + 0.3 - off) / 0.7));
  const start = Math.min(1, Math.max(0, z - stageSide / 2));
  const end = Math.min(1, Math.max(0, stageSide / 2 + FOREST.path.length * unit + 1 - z));
  return across * start * end;
}

/**
 * Gives the height of the snow ground at a point: flat at the stage, with soft drifts that grow
 * with the distance, and a rise toward the forest edge so that the ground meets the trees.
 *
 * @param x The x of the point, in meters.
 * @param z The z of the point, in meters.
 * @param unit The forest unit.
 * @returns The y of the ground, in meters.
 */
export function groundHeight(x: number, z: number, unit: number): number {
  const r = Math.hypot(x, z) / unit;
  const drift =
    Math.sin(x * 0.31 + Math.sin(z * 0.17) * 2.1) * 0.5 +
    Math.sin(z * 0.27 - x * 0.12 + 1.3) * 0.35 +
    Math.sin((x + z) * 0.53) * 0.15;
  const grow = Math.min(1, Math.max(0, (r - 0.62) / 0.6));
  // The hill: the wide shots look down, so the ground behind the stage fills their backdrop. The
  // ground rises most behind the stage, less at the sides, and little in front.
  // A rounding error can put the share a hair below 0, and a power of it then gives NaN.
  const back = r > 0 ? Math.min(1, Math.max(0, 0.5 - (0.5 * z) / (r * unit))) : 0;
  const share = FOREST.hill.front + (1 - FOREST.hill.front) * back ** 1.5;
  const out = Math.max(0, r - FOREST.hill.start);
  const hill = share * FOREST.hill.height * unit * (1 - Math.exp(-out / FOREST.hill.reach));
  return -STAGE_THICKNESS + drift * 0.32 * grow + hill;
}

/** One pine of the near forest. */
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
    list.lit(bake, p0, q1, p1, FOREST_COLORS.bark);
    list.lit(bake, p0, q0, q1, FOREST_COLORS.bark);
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
    const tone = mix(green, FOREST_COLORS.pineDark, random() * 0.5);
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const s0 = skirt[k]!;
      const s1 = skirt[j]!;
      const m0 = middle[k]!;
      const m1 = middle[j]!;
      // The snow lies on the upper part of each tier, with a few streaks lower down.
      const cap = mix(FOREST_COLORS.snow, tone, random() * 0.25);
      list.lit(bake, top, m1, m0, cap);
      const streak = random() < 0.3 ? mix(tone, FOREST_COLORS.snow, 0.55) : tone;
      list.lit(bake, m0, m1, s1, streak);
      list.lit(bake, m0, s1, s0, tone);
      const under: Vec3 = [pine.x, y0 + 0.04 * h, pine.z];
      list.lit(bake, s0, s1, under, FOREST_COLORS.pineDark);
    }
  }
}

/**
 * Places the pines of the near forest: a ring around the clearing, with no pine in the front
 * sector, and fewer pines near the inner edge. The list goes from the far pines to the near ones,
 * so that the far pines, which the far plane squeezes to one depth, draw first.
 *
 * @param unit The forest unit.
 * @returns The pines.
 */
function placePines(unit: number): Pine[] {
  const random = randomOf(1225);
  const pines: Pine[] = [];
  const { inner, outer, count } = FOREST.forest;
  let tries = 0;
  while (pines.length < count && tries < count * 20) {
    tries++;
    const t = random();
    const r = unit * (inner + (outer - inner) * Math.sqrt(t));
    const a = random() * Math.PI * 2;
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    // The angle from the audience axis: the front sector stays open, wider near the stage.
    const fromFront = Math.abs(Math.atan2(x, z));
    const gap = FOREST.frontGap * (1.15 - 0.35 * Math.min(1, (r / unit - inner) / 1.2));
    if (fromFront < gap) {
      continue;
    }
    if (pines.some((p) => Math.hypot(p.x - x, p.z - z) < 1.6 + 0.04 * r)) {
      continue;
    }
    const height = (4 + random() * 5) * (0.85 + 0.25 * (r / unit - inner));
    pines.push({ x, z, height, seed: Math.floor(random() * 1e9) });
  }
  return pines.toSorted((p, q) => Math.hypot(q.x, q.z) - Math.hypot(p.x, p.z));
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
 * @param unit The forest unit.
 * @returns The plan.
 */
function planTree(stageSide: number, unit: number): GreatTree {
  const height = FOREST.tree.height * unit;
  const z = -(stageSide / 2 + FOREST.tree.gap * unit + FOREST.tree.radius * height * 0.6);
  const base = groundHeight(0, z, unit);
  const tiers: [number, number, number][] = [];
  const n = FOREST.tree.tiers;
  for (let i = 0; i < n; i++) {
    const share = i / n;
    const y0 = base + height * (0.08 + 0.74 * share);
    const apex = i === n - 1 ? base + height : y0 + height * (0.24 - 0.08 * share);
    const r = FOREST.tree.radius * height * (1 - share * 0.86);
    tiers.push([y0, apex, r]);
  }
  return { unit, x: 0, z, base, height, tiers };
}

/** A light point of the forest: its place, its color, its size in meters, and its phase. */
interface Bulb {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly size: number;
  readonly phase: number;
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
        color: FOREST_COLORS.fairy,
        size: 0.22,
        phase: random() * Math.PI * 2,
      });
    }
  }
  for (let k = 0; k < 140; k++) {
    const y = bottom + (top - bottom) * Math.sqrt(random()) * 0.98;
    const a = random() * Math.PI * 2;
    const r = treeRadiusAt(tree, y) * (0.85 + 0.12 * random()) + 0.05;
    const color = random() < 0.65 ? FOREST_COLORS.fairy : BULB_COLORS[Math.floor(random() * 4)]!;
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
      color: colored ? BULB_COLORS[k % BULB_COLORS.length]! : FOREST_COLORS.fairy,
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
  const sides = FOREST.tree.sides;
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
    list.lit(bake, p0, [p1[0], y, p1[2]], p1, FOREST_COLORS.bark);
    list.lit(bake, p0, [p0[0], y, p0[2]], [p1[0], y, p1[2]], FOREST_COLORS.bark);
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
        mix(FOREST_COLORS.heroPine, FOREST_COLORS.snow, snow),
      );
    }
    for (let step = 2; step <= rings; step++) {
      const next = ring(step);
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const green = mix(FOREST_COLORS.heroPine, FOREST_COLORS.pineDark, random() * 0.4);
        const dusted = random() < 0.2 ? mix(green, FOREST_COLORS.snow, 0.25) : green;
        list.lit(bake, previous[k]!, previous[j]!, next[j]!, dusted);
        list.lit(bake, previous[k]!, next[j]!, next[k]!, green);
      }
      previous = next;
    }
    const under: Vec3 = [tree.x, y0 + (apex - y0) * 0.15, tree.z];
    for (let k = 0; k < sides; k++) {
      list.lit(bake, previous[k]!, previous[(k + 1) % sides]!, under, FOREST_COLORS.pineDark);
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
 * Adds a small low-poly ball (an octahedron with its faces split), with a bright glint on the
 * faces that point up and to the front.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param c The middle.
 * @param s The radius.
 * @param color The linear color.
 * @param gloss The share of the light glint on the faces that point up and to the front.
 * @param levels The number of times that each face of the octahedron splits in four.
 */
function addBall(
  list: Triangles,
  bake: Bake,
  c: Vec3,
  s: number,
  color: Rgb,
  gloss = 0.55,
  levels = 1,
): void {
  const axes: Vec3[] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [-1, 0, 0],
    [0, -1, 0],
    [0, 0, -1],
  ];
  const faces: [number, number, number][] = [
    [0, 1, 2],
    [2, 1, 3],
    [3, 1, 5],
    [5, 1, 0],
    [2, 4, 0],
    [3, 4, 2],
    [5, 4, 3],
    [0, 4, 5],
  ];
  const at = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [c[0] + (v[0] / l) * s, c[1] + (v[1] / l) * s, c[2] + (v[2] / l) * s];
  };
  const half = (a: Vec3, b: Vec3): Vec3 => {
    const m: Vec3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const l = Math.hypot(m[0], m[1], m[2]);
    return [m[0] / l, m[1] / l, m[2] / l];
  };
  const split = (a: Vec3, b: Vec3, d: Vec3, level: number): void => {
    if (level === 0) {
      const n = normalOf(at(a), at(b), at(d));
      const glint = Math.max(0, n[1] * 0.6 + n[2] * 0.8) ** 6;
      list.lit(bake, at(a), at(b), at(d), mix(color, [2.4, 2.2, 2], glint * gloss));
      return;
    }
    const ab = half(a, b);
    const bd = half(b, d);
    const da = half(d, a);
    split(a, ab, da, level - 1);
    split(ab, b, bd, level - 1);
    split(da, bd, d, level - 1);
    split(ab, bd, da, level - 1);
  };
  for (const [i, j, k] of faces) {
    split(axes[i]!, axes[j]!, axes[k]!, levels);
  }
}

/**
 * Adds a box with its sides, its top, and a ribbon across the top and down two sides.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param c The middle of the bottom.
 * @param size The width, the height, and the depth.
 * @param turn The turn about the up axis.
 * @param colors The color of the box and of the ribbon.
 */
function addBox(
  list: Triangles,
  bake: Bake,
  c: Vec3,
  size: Vec3,
  turn: number,
  colors: readonly [Rgb, Rgb],
): void {
  const [w, h, d] = size;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const at = (x: number, y: number, z: number): Vec3 => [
    c[0] + x * cos - z * sin,
    c[1] + y,
    c[2] + x * sin + z * cos,
  ];
  const quad = (p: Vec3, q: Vec3, r: Vec3, s: Vec3, color: Rgb): void => {
    list.lit(bake, p, q, r, color);
    list.lit(bake, p, r, s, color);
  };
  const [box, ribbon] = colors;
  const hw = w / 2;
  const hd = d / 2;
  const band = Math.min(w, d) * 0.14;
  // The sides, each in three strips: the box, the ribbon, and the box.
  for (const [ax, az, bx, bz] of [
    [-hw, hd, hw, hd],
    [hw, hd, hw, -hd],
    [hw, -hd, -hw, -hd],
    [-hw, -hd, -hw, hd],
  ] as const) {
    const length = Math.hypot(bx - ax, bz - az);
    const t0 = 0.5 - band / 2 / length;
    const t1 = 0.5 + band / 2 / length;
    const along = (t: number, y: number): Vec3 => at(ax + (bx - ax) * t, y, az + (bz - az) * t);
    quad(along(0, 0), along(t0, 0), along(t0, h), along(0, h), box);
    quad(along(t0, 0), along(t1, 0), along(t1, h), along(t0, h), ribbon);
    quad(along(t1, 0), along(1, 0), along(1, h), along(t1, h), box);
  }
  quad(at(-hw, h, hd), at(hw, h, hd), at(hw, h, -hd), at(-hw, h, -hd), box);
  const lift = 0.004;
  quad(
    at(-band / 2, h + lift, hd),
    at(band / 2, h + lift, hd),
    at(band / 2, h + lift, -hd),
    at(-band / 2, h + lift, -hd),
    ribbon,
  );
  quad(
    at(-hw, h + lift, band / 2),
    at(hw, h + lift, band / 2),
    at(hw, h + lift, -band / 2),
    at(-hw, h + lift, -band / 2),
    ribbon,
  );
  // The bow: two small upright triangles.
  const bow = band * 1.6;
  list.lit(
    bake,
    at(0, h + lift, 0),
    at(bow, h + bow, bow * 0.3),
    at(bow, h + bow * 0.2, -bow * 0.3),
    ribbon,
  );
  list.lit(
    bake,
    at(0, h + lift, 0),
    at(-bow, h + bow * 0.2, bow * 0.3),
    at(-bow, h + bow, -bow * 0.3),
    ribbon,
  );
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
  const reach = FOREST.tree.radius * tree.height;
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
      [x, groundHeight(x, z, tree.unit) - 0.03, z],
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
  const star = FOREST_COLORS.star;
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
 * Places the lantern posts around the clearing: at the sides and at the back, with no post in
 * front of the stage and none in front of the great tree.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The forest unit.
 * @returns The posts, from the front left around the back to the front right.
 */
function placeLanterns(stageSide: number, unit: number): Lantern[] {
  const radius = (stageSide / 2) * Math.SQRT2 + FOREST.lanterns.ring * unit;
  const posts: Lantern[] = [];
  const n = FOREST.lanterns.count;
  const from = (58 * Math.PI) / 180;
  for (let k = 0; k < n; k++) {
    const a = from + ((Math.PI * 2 - 2 * from) * k) / (n - 1);
    if (Math.abs(a - Math.PI) < 0.15) {
      continue;
    }
    const x = Math.sin(a) * radius;
    const z = Math.cos(a) * radius;
    const base = groundHeight(x, z, unit);
    posts.push({ x, z, base, top: base + FOREST.lanterns.height });
  }
  return posts;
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
      list.lit(bake, p0, [p1[0], low, p1[2]], p1, FOREST_COLORS.iron);
      list.lit(bake, p0, [p0[0], low, p0[2]], [p1[0], low, p1[2]], FOREST_COLORS.iron);
      // The glass of the lantern, and its roof.
      const g0: Vec3 = [post.x + Math.cos(a0) * glass, low, post.z + Math.sin(a0) * glass];
      const g1: Vec3 = [post.x + Math.cos(a1) * glass, low, post.z + Math.sin(a1) * glass];
      const t0: Vec3 = [g0[0], post.top, g0[2]];
      const t1: Vec3 = [g1[0], post.top, g1[2]];
      list.add(g0, t1, g1, FOREST_COLORS.lamp);
      list.add(g0, t0, t1, FOREST_COLORS.lamp);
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
      list.lit(bake, e0, roof, e1, FOREST_COLORS.iron);
      list.lit(bake, e0, [post.x, post.top, post.z], e1, FOREST_COLORS.iron);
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
  const { bulbs: count, sag } = FOREST.string;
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
 * Builds the snow ground: rings from the stage out to the forest edge, with the drifts of
 * {@link groundHeight}, and a baked light of the sky, the stage, the great tree, and the
 * lanterns.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The forest unit.
 * @param bake The lights of the bake.
 * @returns The geometry, with an index and smooth colors.
 */
function groundGeometry(stageSide: number, unit: number, bake: Bake): BufferGeometry {
  const rings = 56;
  const segments = 128;
  const radius = FOREST.groundRadius * unit;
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
      const y = groundHeight(x, z, unit);
      const e = 0.3;
      const nx = groundHeight(x - e, z, unit) - groundHeight(x + e, z, unit);
      const nz = groundHeight(x, z - e, unit) - groundHeight(x, z + e, unit);
      const l = Math.hypot(nx, 2 * e, nz);
      const light = lightAt(bake, [x, y, z], [nx / l, (2 * e) / l, nz / l]);
      const snow = FOREST_COLORS.snow;
      // A little blue in the hollows, as the sky light in deep snow.
      const hollow = Math.max(0, -nx * 0.3 - nz * 0.2);
      // The trodden snow of the path is a little darker and bluer.
      const trodden = 1 - 0.3 * pathShare(x, z, stageSide, unit);
      positions.push(x, y, z);
      colors.push(
        snow[0] * light[0] * (1 - hollow * 0.3) * trodden * trodden,
        snow[1] * light[1] * trodden,
        snow[2] * light[2] * (1 + hollow * 0.2),
      );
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

const NEAR_FRAGMENT = /* glsl */ `
varying vec3 vColor;
varying vec3 vWorld;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

// The snow ground glitters: a few cells of a fine grid hold a crystal, which flashes when the
// view meets its facet. A move of the camera moves the flashes, as on real snow.
const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime;
varying vec3 vColor;
varying vec3 vWorld;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

void main() {
  vec3 color = vColor;
  vec3 grid = vWorld * vec3(14.0, 4.0, 14.0);
  vec3 cell = floor(grid);
  float seed = hash(cell);
  float near = 1.0 - smoothstep(10.0, 34.0, length(cameraPosition - vWorld));
  if (seed > 0.93 && near > 0.0) {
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
// size is in meters, so a near bulb is a large soft disc.
const BULB_VERTEX = /* glsl */ `
attribute vec3 tint;
attribute float size;
attribute float phase;
uniform float uPixels;
uniform float uTime;
uniform float uTwinkle;
varying vec3 vTint;
varying float vCore;
void main() {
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
 * @returns The points, with additive light and no depth write.
 */
function bulbPoints(bulbs: readonly Bulb[], fragment: string, twinkle: number): Points {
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
  return new Points(geometry, material);
}

/**
 * Makes the falling snow: flakes at random places in a column around the stage.
 *
 * @param unit The forest unit.
 * @returns The points, named `snowfall`, so that the capture of the environment hides them.
 */
function snowPoints(unit: number): Points {
  const count = SNOW_COUNTS.high;
  const random = randomOf(1224);
  const positions = new Float32Array(count * 3);
  const seeds = new Float32Array(count * 4);
  const radius = FOREST.snow.radius * unit;
  const height = FOREST.snow.height * unit;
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
  return material;
}

/**
 * Gives the distance from the stage middle to the stage edge in a direction on the floor.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param angle The direction, from +z toward +x.
 * @returns The distance, in meters.
 */
function stageEdge(stageSide: number, angle: number): number {
  return stageSide / 2 / Math.max(Math.abs(Math.sin(angle)), Math.abs(Math.cos(angle)));
}

/**
 * Places the paper lanterns on the snow: a ring around the stage at a fixed gap from its edge,
 * with round corners, and the two rows of the path in front of the stage.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param unit The forest unit.
 * @returns The place of each lantern on the snow.
 */
function placeLuminarias(stageSide: number, unit: number): Vec3[] {
  const { gap, spacing } = FOREST.luminarias;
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
    out.push([x, groundHeight(x, z, unit), z]);
  }
  // The two rows of the path in front of the stage.
  const { width, length: reach, spacing: step } = FOREST.path;
  for (let z = half + gap + step; z < half + reach * unit; z += step) {
    for (const side of [-1, 1]) {
      const x = pathX(z) + (side * width) / 2;
      out.push([x, groundHeight(x, z, unit), z]);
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
 * Places the young lit pines near the stage, at the sides and at the back, clear of the lantern
 * posts, the great tree, and each other.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param posts The lantern posts.
 * @param tree The great tree.
 * @returns The pines.
 */
function placeYoungPines(stageSide: number, posts: readonly Lantern[], tree: GreatTree): Pine[] {
  const random = randomOf(2025);
  const { count, gap, height } = FOREST.young;
  const pines: Pine[] = [];
  const treeReach = FOREST.tree.radius * tree.height * 0.9;
  let tries = 0;
  while (pines.length < count && tries < count * 40) {
    tries++;
    const a = (50 + random() * 260) * (Math.PI / 180);
    const r = stageEdge(stageSide, a) + gap[0] + (gap[1] - gap[0]) * random();
    const x = Math.sin(a) * r;
    const z = Math.cos(a) * r;
    if (Math.hypot(x - tree.x, z - tree.z) < treeReach + 1) {
      continue;
    }
    if (posts.some((post) => Math.hypot(post.x - x, post.z - z) < 1.3)) {
      continue;
    }
    if (pines.some((pine) => Math.hypot(pine.x - x, pine.z - z) < 2.2)) {
      continue;
    }
    const h = height[0] + (height[1] - height[0]) * random();
    pines.push({ x, z, height: h, seed: Math.floor(random() * 1e9) });
  }
  return pines;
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
  const snow = FOREST_COLORS.snow;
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
 * Creates the Christmas forest around the stage (design 4.5, venues).
 *
 * @param stageSide The stage side `S`, in meters.
 * @param tier The quality tier, which sets the number of snowflakes.
 * @returns The group of the forest.
 */
export function createChristmasForest(stageSide: number, tier: QualityTier): Group {
  const unit = forestUnit(stageSide);
  const tree = planTree(stageSide, unit);
  const posts = placeLanterns(stageSide, unit);
  const fairy = treeBulbs(tree);
  const strings = stringLights(posts);
  const luminarias = placeLuminarias(stageSide, unit);
  const young = placeYoungPines(stageSide, posts, tree);
  const youngRandom = randomOf(1207);
  const youngLit = young.map(() => youngRandom() < 0.8);

  // The warm lights of the bake: the middle of the great tree, a few of its bulbs, each lantern,
  // and the pool of the stage light.
  const treeGlow: BakeLight = {
    at: [tree.x, tree.base + tree.height * 0.35, tree.z + 1.5],
    color: [0.9, 0.48, 0.17],
    reach: tree.height * 0.6,
  };
  const lanternLights = posts.map((post): BakeLight => ({
    at: [post.x, post.top, post.z],
    color: [0.6, 0.32, 0.1],
    reach: 3.2,
  }));
  const stagePool: BakeLight = { at: [0, 3, 0], color: [0.3, 0.2, 0.12], reach: stageSide * 0.5 };
  const paperLights = luminarias.map((at): BakeLight => ({
    at: [at[0], at[1] + 0.15, at[2]],
    color: [0.22, 0.12, 0.04],
    reach: 0.9,
  }));
  const youngLights = young.flatMap((pine, i): BakeLight[] =>
    youngLit[i]
      ? [
          {
            at: [pine.x, groundHeight(pine.x, pine.z, unit) + pine.height * 0.4, pine.z],
            color: [0.85, 0.5, 0.16],
            reach: pine.height * 0.45,
          },
        ]
      : [],
  );
  const world: Bake = {
    lights: [treeGlow, stagePool, ...lanternLights, ...paperLights, ...youngLights],
  };
  const selfLights = fairy
    .filter((_, i) => i % 6 === 0)
    .map((bulb): BakeLight => ({ at: bulb.at, color: [0.28, 0.17, 0.07], reach: 0.9 }));
  const treeBake: Bake = { lights: [...world.lights, ...selfLights] };

  const sky = new Mesh(skyGeometry(), bakedMaterial(FAR_VERTEX, SKY_FRAGMENT, true, false));
  sky.renderOrder = -30;
  sky.frustumCulled = false;
  sky.name = 'sky';
  const far = new Mesh(farGeometry(), bakedMaterial(FAR_VERTEX, LAND_FRAGMENT, true));
  far.renderOrder = -20;
  far.frustumCulled = false;

  const pines = new Triangles();
  const lit = randomOf(808);
  const pineLights: Bulb[] = [];
  for (const pine of placePines(unit)) {
    const ground = groundHeight(pine.x, pine.z, unit);
    const tone = mix(FOREST_COLORS.pine, FOREST_COLORS.pineDark, (pine.seed % 1000) / 1000);
    const near = Math.hypot(pine.x, pine.z) < 2.7 * unit;
    if (near && lit() < FOREST.litShare) {
      // A lit pine: a spiral of warm bulbs, and their glow on its own needles.
      pineLights.push(...pineBulbs(pine, ground, lit));
      const glow: BakeLight = {
        at: [pine.x, ground + pine.height * 0.4, pine.z],
        color: [0.5, 0.3, 0.1],
        reach: pine.height * 0.35,
      };
      addPine(pines, { lights: [...world.lights, glow] }, pine, ground, tone, 7);
    } else {
      addPine(pines, world, pine, ground, tone, 7);
    }
  }
  for (const [i, pine] of young.entries()) {
    const ground = groundHeight(pine.x, pine.z, unit);
    if (youngLit[i]) {
      pineLights.push(...pineBulbs(pine, ground, youngRandom));
    }
    addPine(pines, world, pine, ground, FOREST_COLORS.pine, 7);
  }
  const forest = new Mesh(pines.geometry(), bakedMaterial(NEAR_VERTEX, NEAR_FRAGMENT, false));
  forest.renderOrder = -10;

  const ground = new Mesh(
    groundGeometry(stageSide, unit, world),
    bakedMaterial(NEAR_VERTEX, GROUND_FRAGMENT, false),
  );
  ground.name = 'ground';
  // The ground draws before the pines: past the far plane both have one depth, and a pine then
  // draws over the ground behind it.
  ground.renderOrder = -15;

  const heroList = new Triangles();
  addGreatTree(heroList, treeBake, tree);
  addLanterns(heroList, world, posts);
  addLuminarias(heroList, luminarias);
  // Two snowmen at the front corners of the stage, a large one at the left and a small one at the
  // right.
  const half = stageSide / 2;
  for (const [side, size] of [
    [-1, 1.55],
    [1, 1.05],
  ] as const) {
    const x = side * (half + 1.5);
    const z = half * 0.5;
    addSnowman(heroList, world, [x, groundHeight(x, z, unit) - 0.05, z], size);
  }
  const hero = new Mesh(heroList.geometry(), bakedMaterial(NEAR_VERTEX, NEAR_FRAGMENT, false));

  const lights = bulbPoints(
    [
      ...fairy,
      ...strings.bulbs,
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
  lights.name = 'forest-lights';
  lights.userData['captureHidden'] = true;
  const top: Vec3 = [tree.x, tree.base + tree.height + 0.5, tree.z + 0.2];
  const flare = bulbPoints(
    [{ at: top, color: [3.2, 2.2, 0.9], size: 2.4, phase: 0 }],
    FLARE_FRAGMENT,
    0.08,
  );
  flare.name = 'star-flare';
  flare.userData['captureHidden'] = true;

  const cable = new LineSegments(
    lineGeometry(strings.lines),
    new LineBasicMaterial({ color: 0x050506 }),
  );

  const group = new Group().add(
    sky,
    far,
    ground,
    forest,
    hero,
    cable,
    lights,
    flare,
    snowPoints(unit),
  );
  setChristmasForestTier(group, tier);
  return group;
}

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
 * Sets the time and the camera of a frame of the forest: the falling snow, the twinkle of the
 * bulbs and of the stars, and the glitter of the snow.
 *
 * @param forest The group of {@link createChristmasForest}.
 * @param pixels The height of the drawing buffer, in pixels.
 * @param timeSec The effect time, in seconds.
 */
export function setChristmasForestFrame(forest: Group, pixels: number, timeSec: number): void {
  for (const child of forest.children) {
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
  }
}

/**
 * Sets the number of snowflakes of a quality tier.
 *
 * @param forest The group of {@link createChristmasForest}.
 * @param tier The quality tier.
 */
export function setChristmasForestTier(forest: Group, tier: QualityTier): void {
  for (const child of forest.children) {
    if (child instanceof Points && child.name === 'snowfall') {
      child.geometry.setDrawRange(0, SNOW_COUNTS[tier]);
    }
  }
}
