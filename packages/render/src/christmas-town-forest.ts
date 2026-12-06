import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { flatDistance, landHeight } from './christmas-town-land.ts';
import type { Land } from './christmas-town-land.ts';
import { MOON, lightAt, mix, normalOf, roundNormal, softNormal } from './christmas-town-mesh.ts';
import type { Bake, Triangles } from './christmas-town-mesh.ts';

/** The forest of the Christmas town (design 4.5, venues): the pines on the hills around the town. */

/** A kind of pine: a slim tall spruce, a wide fir, or a young pine at the edge of a clump. */
type PineKind = 'spruce' | 'fir' | 'young';

/** The form of one kind of pine. */
interface PineForm {
  /** The number of tiers of branches. */
  readonly tiers: number;
  /**
   * The number of sides of each tier: of a far pine, and of a pine near the town
   * ({@link FOREST}.nearReach).
   */
  readonly sides: readonly [number, number];
  /** The radius of the lowest tier, as a part of the height of the pine. */
  readonly radius: number;
  /** The height of the bare trunk below the lowest tier, as a part of the height of the pine. */
  readonly trunk: number;
}

/** The forest of pines on the hills around the town. The values are in meters. */
export const FOREST = {
  /** The largest number of pines. */
  count: 190,
  /** The forms of the kinds of pine. */
  kinds: {
    spruce: { tiers: 4, sides: [5, 8], radius: 0.2, trunk: 0.11 },
    fir: { tiers: 3, sides: [5, 8], radius: 0.3, trunk: 0.08 },
    young: { tiers: 2, sides: [4, 6], radius: 0.32, trunk: 0 },
  } satisfies Record<PineKind, PineForm>,
  /**
   * The distance from the stage middle to which a pine has the larger number of sides. A near
   * camera of Free mode or of a shot sees only these pines large, so the triangles go there.
   */
  nearReach: 52,
  /**
   * The rim of a tier: how much the radius of a branch tip, its drop below the tier as a part of
   * the height of the tier, and its turn around the tier as a part of the step between two tips
   * change from tip to tip. With an even rim, a tier looked like a perfect cone.
   */
  rim: { radius: 0.2, drop: 0.14, turn: 0.3 },
  /**
   * The share of the normal of the round tier in the normal of each corner of a face
   * (`softNormal()`). At 1, a tier looked like a smooth cone of plastic. At 0, each flat face
   * showed.
   */
  soft: 0.65,
  /** The share of the tall pines that are spruces. The others are firs. */
  spruceShare: 0.55,
  /** The height of a tall pine: at the edge of a clump, and in its middle. */
  height: [4.4, 9],
  /** The lowest and the highest young pine. */
  young: [1.5, 3],
  /**
   * The clumps of the forest: the smallest and the largest radius of a clump, the number of pines
   * for each meter of its radius, and the part of its radius from which the pines are young.
   */
  clump: { radius: [4, 10], pines: 1.25, young: 0.78 },
  /** The share of the clumps that stand behind the town, where most views look. */
  backShare: 0.6,
  /** The number of pines that stand alone between the clumps. */
  singles: 14,
  /** The largest lean of the top of a pine out of the upright, as a part of its height. */
  lean: 0.05,
  /** The least distance of a pine from the flat ground. */
  start: 1.2,
  /** The least distance of a pine from the middle of a far cottage or from a point of the church. */
  clear: 8,
  /** The radius of the footprint of a pine for the cutaway of the square. */
  reach: 3,
  /**
   * The distance from the stage middle to which a pine has a trunk. A trunk of a farther pine is
   * smaller than a pixel in most views.
   */
  trunkReach: 62,
  /** The colors of the needles, in linear values: a deep green, a blue green, and an olive green. */
  greens: [
    [0.045, 0.15, 0.06],
    [0.035, 0.12, 0.085],
    [0.075, 0.14, 0.04],
  ],
  /**
   * The color of the snow on the pines, in linear values: whiter than the snow of the ground, so
   * that a pine shows against the hill behind it.
   */
  snow: [0.84, 0.86, 0.9],
  /** The color of the bark, in linear values. */
  bark: [0.05, 0.032, 0.022],
  /**
   * How much more light of the moon a pine takes than the bake gives, so that each pine has a
   * clear light side and a blue side in shade.
   */
  moon: 2.2,
  /**
   * How much the normal of a face under snow turns up for its light: the snow lies on the top of
   * the branches, which face the sky.
   */
  snowTilt: 0.9,
} as const;

/** One pine of the forest. */
interface ForestPine {
  /** The foot of the pine on the land. */
  readonly at: Vec3;
  /** The height of the pine, in meters. */
  readonly height: number;
  /** The kind of the pine. */
  readonly kind: PineKind;
  /** The seed of the details of the pine. */
  readonly seed: number;
}

/**
 * Places the pines of the forest on the hills: clumps with tall pines in their middle and young
 * pines at their edge, with open snow between the clumps, and a few pines that stand alone. No
 * pine stands on the flat ground or at a building.
 *
 * @param land The land.
 * @param radius The radius of the ground, in meters.
 * @param buildings The middle of each far cottage, and points along the church.
 * @returns The pines.
 */
export function plantForest(land: Land, radius: number, buildings: readonly Vec3[]): ForestPine[] {
  const random = mulberry32(909);
  const pines: ForestPine[] = [];
  const [edgeHeight, middleHeight] = FOREST.height;
  const [youngLow, youngHigh] = FOREST.young;
  const isFree = (x: number, z: number, height: number): boolean =>
    flatDistance(land, x, z) >= FOREST.start &&
    !buildings.some((at) => Math.hypot(x - at[0], z - at[2]) < FOREST.clear) &&
    // Two pines stand apart by a part of their heights, so that their branches do not cross much.
    !pines.some((p) => Math.hypot(x - p.at[0], z - p.at[2]) < 0.8 + 0.11 * (height + p.height));
  const plant = (x: number, z: number, height: number, kind: PineKind): void => {
    const seed = Math.floor(random() * 1e9);
    if (isFree(x, z, height)) {
      pines.push({ at: [x, land.floor + landHeight(land, x, z), z], height, kind, seed });
    }
  };
  const tallKind = (): PineKind => (random() < FOREST.spruceShare ? 'spruce' : 'fir');

  const { radius: sizes, pines: density, young } = FOREST.clump;
  for (let tries = 0; tries < 400 && pines.length < FOREST.count - FOREST.singles; tries++) {
    const r = radius * (0.2 + 0.74 * random() ** 1.3);
    const back = random() < FOREST.backShare;
    const a = back ? Math.PI + (random() - 0.5) * Math.PI * 1.1 : random() * Math.PI * 2;
    const size = sizes[0] + (sizes[1] - sizes[0]) * random();
    const count = Math.round(size * density * (0.8 + 0.4 * random()));
    const cx = Math.sin(a) * r;
    const cz = Math.cos(a) * r;
    if (flatDistance(land, cx, cz) < FOREST.start) {
      continue;
    }
    for (let k = 0; k < count; k++) {
      const edge = random() ** 0.75;
      const turn = random() * Math.PI * 2;
      const x = cx + Math.sin(turn) * size * edge;
      const z = cz + Math.cos(turn) * size * edge;
      const vary = 0.88 + 0.24 * random();
      if (edge > young) {
        plant(x, z, youngLow + (youngHigh - youngLow) * random(), 'young');
      } else {
        const inner = 1 - edge / young;
        plant(x, z, (edgeHeight + (middleHeight - edgeHeight) * inner) * vary, tallKind());
      }
    }
  }
  for (let tries = 0; tries < 400 && pines.length < FOREST.count; tries++) {
    const r = radius * (0.2 + 0.76 * random());
    const a = random() * Math.PI * 2;
    const height = edgeHeight * (0.7 + 0.6 * random());
    plant(Math.sin(a) * r, Math.cos(a) * r, height, tallKind());
  }
  return pines;
}

/**
 * Gives the light of a point of a pine: the baked light, with more light of the moon
 * ({@link FOREST}.moon).
 *
 * @param bake The lights of the bake.
 * @param p The point.
 * @param n The unit normal at the point.
 * @returns The light, as a factor of each channel of the base color.
 */
function pineLight(bake: Bake, p: Vec3, n: Vec3): Rgb {
  const light = lightAt(bake, p, n);
  const [mx, my, mz] = MOON.direction;
  const moon = FOREST.moon * Math.max(0, n[0] * mx + n[1] * my + n[2] * mz);
  return [
    light[0] + MOON.light[0] * moon,
    light[1] + MOON.light[1] * moon,
    light[2] + MOON.light[2] * moon,
  ];
}

/**
 * Adds one face of a pine with a color at each corner. Each corner takes the light of a normal
 * between the normal of the face and the normal of the round tier ({@link FOREST}.soft), so the
 * light changes softly around the tier, and its flat faces show only a little.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param corners The three corners, counterclockwise from the outside.
 * @param colors The linear base color of each corner.
 * @param normals The unit normal of the round part at each corner, or null for a flat face, which
 *   takes the light of its own normal at each corner.
 */
function pineFace(
  list: Triangles,
  bake: Bake,
  corners: readonly [Vec3, Vec3, Vec3],
  colors: readonly [Rgb, Rgb, Rgb],
  normals: readonly [Vec3, Vec3, Vec3] | null = null,
): void {
  const [a, b, c] = corners;
  const flat = normalOf(a, b, c);
  const lit = (k: 0 | 1 | 2): Rgb => {
    const n = normals ? softNormal(flat, normals[k], FOREST.soft) : flat;
    const light = pineLight(bake, corners[k], n);
    const color = colors[k];
    return [color[0] * light[0], color[1] * light[1], color[2] * light[2]];
  };
  list.addColors(a, b, c, lit(0), lit(1), lit(2));
}

/**
 * Adds one pine of the forest: a dark trunk, and tiers of branches that get smaller toward the
 * top. Each tier is a cone under snow with a skirt of green branch tips that hang below it, so the
 * snow lies on each tier and the pine has a jagged outline. The top of the pine leans a little.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param pine The pine.
 * @param snow The linear color of the snow.
 */
export function addForestPine(list: Triangles, bake: Bake, pine: ForestPine, snow: Rgb): void {
  const random = mulberry32(pine.seed);
  const [x, base, z] = pine.at;
  const h = pine.height;
  const { tiers, radius, trunk } = FOREST.kinds[pine.kind];
  const near = Math.hypot(x, z) < FOREST.nearReach;
  const sides = FOREST.kinds[pine.kind].sides[near ? 1 : 0];
  const green = mix(
    FOREST.greens[Math.floor(random() * FOREST.greens.length) % FOREST.greens.length]!,
    [0, 0, 0],
    random() * 0.3,
  );
  const leanTurn = random() * Math.PI * 2;
  const lean = FOREST.lean * random();
  // A point of the pine: at a turn around its axis, a radius, and a part of its height. The axis
  // leans more toward the top.
  const at = (turn: number, r: number, share: number): Vec3 => [
    x + Math.cos(turn) * r + Math.cos(leanTurn) * lean * share * h,
    base + share * h,
    z + Math.sin(turn) * r + Math.sin(leanTurn) * lean * share * h,
  ];

  if (trunk > 0 && Math.hypot(x, z) < FOREST.trunkReach) {
    const r = 0.028 * h;
    for (let k = 0; k < 3; k++) {
      const a0 = (k / 3) * Math.PI * 2;
      const a1 = ((k + 1) / 3) * Math.PI * 2;
      const top = trunk + 0.08;
      const low0 = at(a0, r, -0.4 / h);
      const low1 = at(a1, r, -0.4 / h);
      const top0 = at(a0, r * 0.8, top);
      const top1 = at(a1, r * 0.8, top);
      const bark: Rgb = FOREST.bark;
      pineFace(list, bake, [low0, top1, low1], [bark, bark, bark]);
      pineFace(list, bake, [low0, top0, top1], [bark, bark, bark]);
    }
  }

  const span = 1 - trunk;
  for (let i = 0; i < tiers; i++) {
    const part = i / tiers;
    const low = trunk + span * part * 0.86;
    const top = i === tiers - 1 ? 1 : low + ((span * 1.8) / tiers) * (1 - 0.15 * part);
    const reach = radius * h * (1 - 0.7 * part) * (0.9 + 0.2 * random());
    const turn = random() * Math.PI * 2;
    const apex = at(0, 0, top);
    // The slope of the cone of the tier, and the normal of its snow, which lies on the top of the
    // branches and so faces the sky more than the cone does.
    const slope = reach / ((top - low) * h);
    const { radius: rimRadius, drop, turn: rimTurn } = FOREST.rim;
    const step = (Math.PI * 2) / sides;
    const middles: Vec3[] = [];
    const tips: Vec3[] = [];
    const turns: number[] = [];
    const tipTurns: number[] = [];
    const snows: number[] = [];
    for (let k = 0; k < sides; k++) {
      const a = turn + k * step;
      const tipTurn = a + step * (0.5 + rimTurn * (random() - 0.5));
      const middle = low + (top - low) * (0.17 + 0.09 * random());
      middles.push(at(a, reach * (0.64 + 0.16 * random()), middle));
      tips.push(
        at(
          tipTurn,
          reach * (1.03 - rimRadius + 2 * rimRadius * random()),
          low - (top - low) * drop * random(),
        ),
      );
      turns.push(a);
      tipTurns.push(tipTurn);
      snows.push(random());
    }
    const dark = mix(green, [0, 0, 0], 0.2);
    const up: Vec3 = [0, 1, 0];
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      // The snow lies thick on the cone of the tier, to its edge. Below the edge, the branch tips
      // are green, with a little snow that hangs over the edge.
      const white0 = mix(snow, green, 0.25 * snows[k]!);
      const white1 = mix(snow, green, 0.25 * snows[j]!);
      const green0 = mix(green, snow, 0.12 + 0.3 * snows[k]!);
      const green1 = mix(green, snow, 0.12 + 0.3 * snows[j]!);
      const snow0 = roundNormal(turns[k]!, slope + FOREST.snowTilt);
      const snow1 = roundNormal(turns[j]!, slope + FOREST.snowTilt);
      pineFace(
        list,
        bake,
        [apex, middles[j]!, middles[k]!],
        [snow, white1, white0],
        [up, snow1, snow0],
      );
      pineFace(
        list,
        bake,
        [middles[k]!, middles[j]!, tips[k]!],
        [green0, green1, dark],
        [
          roundNormal(turns[k]!, slope),
          roundNormal(turns[j]!, slope),
          roundNormal(tipTurns[k]!, 0.1),
        ],
      );
    }
  }
}
