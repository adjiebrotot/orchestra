import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { mix, normalOf } from './christmas-town-mesh.ts';
import {
  ISLAND_CASTS,
  ISLAND_SURFACES,
  addBand,
  addBoulder,
  islandLightAt,
  ring,
} from './island-mesh.ts';
import type { Caster, IslandFaces, IslandSurface, SurfaceUv } from './island-mesh.ts';

/**
 * The plants of the sunny island (design 4.5, venues): leaning coconut palms with fronds that sway
 * in the wind, bushes with flowers, ferns, banana plants, and tufts of beach grass. A frond and a
 * leaf are strips of a few triangles, and the shader cuts their leaflets and outlines
 * (`ISLAND_SURFACES` of `scene/island-mesh.ts`).
 */

/** The colors of the plants, as base colors in linear values. */
export const PLANT_COLORS = {
  bark: [0.2, 0.14, 0.085],
  barkLight: [0.36, 0.29, 0.2],
  sheath: [0.13, 0.075, 0.03],
  frond: [0.014, 0.1, 0.018],
  frondLight: [0.07, 0.21, 0.03],
  frondYoung: [0.13, 0.29, 0.04],
  frondDry: [0.2, 0.155, 0.085],
  coconut: [0.1, 0.12, 0.02],
  coconutRipe: [0.2, 0.12, 0.035],
  leaf: [0.01, 0.095, 0.028],
  leafLight: [0.06, 0.205, 0.035],
  broad: [0.02, 0.105, 0.022],
  broadLight: [0.07, 0.225, 0.035],
  ti: [0.22, 0.012, 0.05],
  banana: [0.03, 0.14, 0.025],
  fern: [0.03, 0.14, 0.025],
  grass: [0.1, 0.17, 0.035],
  stem: [0.04, 0.12, 0.02],
} as const satisfies Readonly<Record<string, Rgb>>;

/** The colors of the flowers: red, pink, yellow, coral, and white. */
export const FLOWER_COLORS: readonly Rgb[] = [
  [0.75, 0.012, 0.02],
  [0.85, 0.08, 0.32],
  [0.95, 0.6, 0.02],
  [0.95, 0.2, 0.08],
  [0.95, 0.9, 0.8],
];

/** One coconut palm. */
export interface Palm {
  /** The foot of the trunk on the ground. */
  readonly base: Vec3;
  /** The height of the crown above the foot, in meters. */
  readonly height: number;
  /** The direction of the lean on the ground, a unit x and z. */
  readonly lean: readonly [number, number];
  /** The share of the height that the crown moves out in the direction of the lean. */
  readonly bend: number;
  /** The seed of the details. */
  readonly seed: number;
}

/**
 * Gives the point of the trunk of a palm at a share of its height. The trunk leans most near the
 * foot and turns up near the crown, as a coconut palm that grows toward the light over the sea.
 *
 * @param palm The palm.
 * @param t The share of the height, from 0 at the foot to 1 at the crown.
 * @returns The point.
 */
export function trunkAt(palm: Palm, t: number): Vec3 {
  const out = palm.bend * palm.height * (2 * t - t * t);
  return [
    palm.base[0] + palm.lean[0] * out,
    palm.base[1] + palm.height * t,
    palm.base[2] + palm.lean[1] * out,
  ];
}

/**
 * Gives the shadow casters of a palm for the bake of the near parts: its crown, and two thin
 * balls on its trunk.
 *
 * @param palm The palm.
 * @returns The casters.
 */
export function palmCasters(palm: Palm): Caster[] {
  const top = trunkAt(palm, 1);
  const reach = palm.height * 0.33;
  return [
    { at: [top[0], top[1] - 0.3, top[2]], radius: reach, density: 0.7 },
    { at: trunkAt(palm, 0.35), radius: 0.32, density: 0.6 },
    { at: trunkAt(palm, 0.7), radius: 0.3, density: 0.6 },
  ];
}

/** One corner of a leaf: its place, its base color, the weight of its sway, and its `uv`. */
interface LeafCorner {
  /** The place. */
  readonly at: Vec3;
  /** The linear base color. */
  readonly color: Rgb;
  /** The weight of the sway. */
  readonly sway: number;
  /** The place on the pattern of the leaf. */
  readonly uv: SurfaceUv;
  /**
   * The unit normal of the leaf at the corner, toward the sky. With a normal at each corner, the
   * light changes smoothly along the leaf.
   */
  readonly normal?: Vec3;
}

/**
 * Adds one triangle of a leaf with its normal toward the sky, so that the bake lights its upper
 * side, and the shader lets the light through its back. A corner with a normal takes its own
 * light.
 *
 * @param list The triangles.
 * @param a The first corner.
 * @param b The second corner.
 * @param c The third corner.
 */
function addLeaf(list: IslandFaces, a: LeafCorner, b: LeafCorner, c: LeafCorner): void {
  const [p, q, r] = normalOf(a.at, b.at, c.at)[1] < 0 ? [a, c, b] : [a, b, c];
  if (p.normal && q.normal && r.normal) {
    const lit = (corner: LeafCorner, normal: Vec3): Rgb => {
      const light = islandLightAt(list.bake, corner.at, normal);
      return [corner.color[0] * light[0], corner.color[1] * light[1], corner.color[2] * light[2]];
    };
    list.addColors(
      p.at,
      q.at,
      r.at,
      [lit(p, p.normal), lit(q, q.normal), lit(r, r.normal)],
      [p.sway, q.sway, r.sway],
      [p.uv, q.uv, r.uv],
    );
    return;
  }
  list.litEach(
    p.at,
    q.at,
    r.at,
    [p.color, q.color, r.color],
    [p.sway, q.sway, r.sway],
    [p.uv, q.uv, r.uv],
  );
}

/** The form of a strip that a leaf pattern cuts: a frond, a long leaf, or a banana leaf. */
interface Strip {
  /** The kind of surface that cuts the strip. */
  readonly surface: IslandSurface;
  /** The foot of the strip. */
  readonly foot: Vec3;
  /** The direction of the strip on the ground, in radians. */
  readonly around: number;
  /** The angle of the strip at its foot above the horizontal, in radians. */
  readonly rise: number;
  /** The length, in meters. */
  readonly length: number;
  /** The share of the length that the tip hangs down from a straight strip. */
  readonly droop: number;
  /** The number of parts along the strip. */
  readonly steps: number;
  /** The half width at a share of the length, in meters. */
  readonly halfWidth: (s: number) => number;
  /** The share of the half width that each edge lies below the middle line. */
  readonly hang: number;
  /** The linear base color at the foot and at the tip. */
  readonly colors: readonly [Rgb, Rgb];
  /** The weight of the sway at the foot and at the tip. */
  readonly sway: readonly [number, number];
}

/**
 * Adds a strip of a leaf: a middle line that rises and arches down, with a row of quads at each
 * side that hang below it. The shader cuts the outline of the leaf from the strip.
 *
 * @param list The triangles.
 * @param strip The form of the strip.
 */
function addStrip(list: IslandFaces, strip: Strip): void {
  const { foot, around, rise, length, droop, steps, halfWidth, hang, colors, sway } = strip;
  const out: Vec3 = [Math.sin(around), 0, Math.cos(around)];
  const side: Vec3 = [Math.cos(around), 0, -Math.sin(around)];
  const rows: [LeafCorner, LeafCorner, LeafCorner][] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const flat = length * s * Math.cos(rise) * (1 - 0.25 * droop * s * s);
    const up = length * s * Math.sin(rise) - length * droop * s * s;
    const w = halfWidth(s);
    const color = mix(colors[0], colors[1], s);
    const weight = sway[0] + (sway[1] - sway[0]) * s;
    const middle: Vec3 = [foot[0] + out[0] * flat, foot[1] + up, foot[2] + out[2] * flat];
    // The normal of the strip at this row: across its middle line, and toward the sky. At an
    // edge, the normal leans out, because the edge hangs below the middle line.
    const run = Math.cos(rise) * (1 - 0.75 * droop * s * s);
    const climb = Math.sin(rise) - 2 * droop * s;
    const normalOut = (lean: number): Vec3 => {
      const n: Vec3 = [
        -out[0] * climb + side[0] * lean,
        Math.max(run, 0.05),
        -out[2] * climb + side[2] * lean,
      ];
      const l = Math.hypot(n[0], n[1], n[2]);
      return [n[0] / l, n[1] / l, n[2] / l];
    };
    const edge = (sign: number): LeafCorner => ({
      at: [middle[0] + side[0] * sign * w, middle[1] - w * hang, middle[2] + side[2] * sign * w],
      color: mix(color, [0, 0, 0], sign < 0 ? 0.12 : 0),
      sway: weight * 1.08,
      uv: [sign, s],
      normal: normalOut(sign * hang),
    });
    rows.push([
      edge(-1),
      { at: middle, color, sway: weight, uv: [0, s], normal: normalOut(0) },
      edge(1),
    ]);
  }
  const before = list.surface;
  const cast = list.cast;
  list.surface = strip.surface;
  list.cast = ISLAND_CASTS.sway;
  for (let i = 0; i < steps; i++) {
    const [l0, m0, r0] = rows[i]!;
    const [l1, m1, r1] = rows[i + 1]!;
    addLeaf(list, m0, m1, l1);
    addLeaf(list, m0, l1, l0);
    addLeaf(list, m0, r1, m1);
    addLeaf(list, m0, r0, r1);
  }
  list.surface = before;
  list.cast = cast;
}

/**
 * Adds a coconut: a round ball that is a little taller than wide, with smooth light
 * (`addBoulder()` with no lumps), and a darker underside.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param color The linear base color.
 * @param splits The splits of each face of the ball: 1 gives 32 faces for a coconut in a crown,
 *   and 2 gives 128 faces for a coconut on the sand near a camera.
 */
export function addCoconut(list: IslandFaces, c: Vec3, color: Rgb, splits = 1): void {
  const size: Vec3 = [0.12, 0.14, 0.12];
  addBoulder(list, c, size, color, mulberry32(7), 0, c[1] - size[1], splits);
}

/**
 * Adds a coconut palm: a ringed trunk that leans and curves up, a crown of arching fronds in
 * three rows, from young upright fronds to old fronds that hang, and a cluster of coconuts.
 *
 * @param list The triangles.
 * @param palm The palm.
 */
export function addPalm(list: IslandFaces, palm: Palm): void {
  const random = mulberry32(palm.seed);
  const h = palm.height;
  const segments = 9;
  const sides = PALM.sides;
  const turn = random() * Math.PI;
  const rings: Vec3[][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const c = trunkAt(palm, t);
    // The foot flares, and the trunk gets a little thicker again under the crown.
    const flare = 1 + 0.5 * Math.max(0, 1 - t * 6) ** 2 + 0.12 * Math.max(0, t - 0.85) * 6;
    // The radius is 2% less than that of a trunk of six sides, so that the mean width stays the same.
    const r = (0.2 - 0.075 * t) * (h / 9) ** 0.5 * flare * 0.98;
    rings.push(ring(i === 0 ? [c[0], c[1] - 0.3, c[2]] : c, r, sides, turn));
  }
  list.phase = random();
  list.withSurface(ISLAND_SURFACES.trunk, () => {
    for (let i = 0; i < segments; i++) {
      const t0 = i / segments;
      const t1 = (i + 1) / segments;
      // The bark is gray and light in the sun, and darker in the shade under the crown.
      const tone = (t: number): Rgb =>
        mix(mix(PLANT_COLORS.bark, PLANT_COLORS.barkLight, t), [0, 0, 0], 0.5 * t ** 6);
      const low = rings[i]!;
      const high = rings[i + 1]!;
      const w0 = t0 ** 3 * 0.25;
      const w1 = t1 ** 3 * 0.25;
      // Each corner takes the light of the normal out of the trunk, so the trunk shades round.
      const c0 = trunkAt(palm, t0);
      const c1 = trunkAt(palm, t1);
      const lit = (p: Vec3, c: Vec3, t: number): Rgb => {
        const n: Vec3 = [p[0] - c[0], 0, p[2] - c[2]];
        const l = Math.hypot(n[0], n[2]) || 1;
        const light = islandLightAt(list.bake, p, [n[0] / l, 0, n[2] / l]);
        const base = tone(t);
        return [base[0] * light[0], base[1] * light[1], base[2] * light[2]];
      };
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const u0 = k / sides;
        const u1 = (k + 1) / sides;
        list.addColors(
          low[k]!,
          low[j]!,
          high[j]!,
          [lit(low[k]!, c0, t0), lit(low[j]!, c0, t0), lit(high[j]!, c1, t1)],
          [w0, w0, w1],
          [
            [u0, t0 * h],
            [u1, t0 * h],
            [u1, t1 * h],
          ],
        );
        list.addColors(
          low[k]!,
          high[j]!,
          high[k]!,
          [lit(low[k]!, c0, t0), lit(high[j]!, c1, t1), lit(high[k]!, c1, t1)],
          [w0, w1, w1],
          [
            [u0, t0 * h],
            [u1, t1 * h],
            [u0, t1 * h],
          ],
        );
      }
    }
  });

  // The crown: a dark sheath where the fronds meet the trunk, and the coconuts below it.
  const top = trunkAt(palm, 1);
  const sheathTop: Vec3 = [top[0], top[1] + 0.25, top[2]];
  const sheath = ring(top, 0.2 * (h / 9) ** 0.5, 5, turn);
  addBand(list, sheath, ring(sheathTop, 0.08, 5, turn), PLANT_COLORS.sheath);
  const nuts = 3 + Math.floor(random() * 3);
  for (let k = 0; k < nuts; k++) {
    const a = turn + k * 1.7 + random() * 0.5;
    const r = 0.2 + 0.05 * random();
    addCoconut(
      list,
      [top[0] + Math.sin(a) * r, top[1] - 0.12 - 0.14 * random(), top[2] + Math.cos(a) * r],
      random() < 0.4 ? PLANT_COLORS.coconutRipe : PLANT_COLORS.coconut,
    );
  }

  // The fronds, in three rows: the young fronds stand up, the middle ones arch out, and the old
  // ones hang. A frond in the shade of the fronds above it is darker.
  const length = h * (0.4 + 0.06 * random());
  const rows: readonly FrondRow[] = [
    [4, 1.0, 0.5, 1],
    [5, 0.5, 0.62, 0.9],
    [4 + Math.floor(random() * 2), 0.05, 0.6, 0.72],
  ];
  addFronds(list, sheathTop, length, rows, random, PALM.dryFronds);
}

/** One row of the fronds of a palm: the count, the rise, the droop, and the share of light. */
type FrondRow = readonly [count: number, rise: number, droop: number, shade: number];

/** The form of a coconut palm ({@link addPalm}, {@link addPalmDetail}). */
export const PALM = {
  /** The number of sides of the trunk. */
  sides: 8,
  /** The half width of a frond at its widest, as a share of its length. */
  frondWidth: 0.21,
  /**
   * The rows of the fronds of the detail of a crown (the count, the rise, the droop, and the share
   * of light). They stand between the fronds of the rows of {@link addPalm}.
   */
  detailRows: [
    [3, 0.75, 0.55, 0.95],
    [4, 0.28, 0.62, 0.82],
  ] satisfies readonly FrondRow[],
  /** The length of a frond of the detail, as a share of the length of a frond of {@link addPalm}. */
  detailLength: 0.85,
  /** The most dry fronds of a crown. A dry frond is in the lowest row. */
  dryFronds: 1,
  /** The rise that a dry frond loses, in radians. A dry frond also droops by half of it more. */
  dryHang: 0.5,
} as const;

/**
 * Adds the detail of the crown of a coconut palm: more fronds between the fronds of
 * {@link addPalm}, so that the crown is full. The near parts hold the detail at their end, so
 * that a lower quality tier draws the crowns with no detail (`setSunnyIslandTier()` of
 * `scene/island.ts`).
 *
 * @param list The triangles.
 * @param palm The palm.
 */
export function addPalmDetail(list: IslandFaces, palm: Palm): void {
  const random = mulberry32(palm.seed + 7919);
  const top = trunkAt(palm, 1);
  const sheathTop: Vec3 = [top[0], top[1] + 0.25, top[2]];
  const length = palm.height * (0.4 + 0.06 * random()) * PALM.detailLength;
  addFronds(list, sheathTop, length, PALM.detailRows, random, 0);
}

/**
 * Adds rows of fronds of a palm around the top of its sheath. The lowest row holds the old
 * fronds. A dry frond of the lowest row hangs down below the green fronds.
 *
 * @param list The triangles.
 * @param sheathTop The top of the sheath, where the fronds start.
 * @param length The mean length of a frond, in meters.
 * @param rows The rows, from the top row down.
 * @param random The random source.
 * @param dryFronds The most dry fronds.
 */
function addFronds(
  list: IslandFaces,
  sheathTop: Vec3,
  length: number,
  rows: readonly FrondRow[],
  random: () => number,
  dryFronds: number,
): void {
  let dryLeft = dryFronds;
  for (const [r, [count, rise, droop, shade]] of rows.entries()) {
    const start = random() * Math.PI * 2;
    for (let f = 0; f < count; f++) {
      list.phase = random();
      const around = start + (f / count) * Math.PI * 2 + (random() - 0.5) * 0.5;
      const roll = r === rows.length - 1 ? random() : 1;
      const dry = roll < 0.3 && dryLeft > 0;
      dryLeft -= dry ? 1 : 0;
      const green = mix(PLANT_COLORS.frond, PLANT_COLORS.frondLight, 0.25 + 0.6 * random());
      const tone = dry
        ? PLANT_COLORS.frondDry
        : r === 0
          ? mix(green, PLANT_COLORS.frondYoung, 0.5)
          : green;
      const reach = length * (0.82 + 0.3 * random()) * (r === 0 ? 0.85 : 1) * (dry ? 0.9 : 1);
      addStrip(list, {
        surface: ISLAND_SURFACES.frond,
        foot: sheathTop,
        around,
        rise: rise + (random() - 0.5) * 0.3 - (dry ? PALM.dryHang : 0),
        length: reach,
        droop: droop + (random() - 0.5) * 0.12 + (dry ? PALM.dryHang * 0.5 : 0),
        steps: 6,
        halfWidth: (s) => reach * PALM.frondWidth * Math.min(1, 0.3 + 2.4 * s) * (1 - 0.55 * s * s),
        hang: 0.55,
        colors: [
          mix(tone, [0, 0, 0], 1 - 0.55 * shade),
          mix(mix(tone, dry ? tone : PLANT_COLORS.frondLight, 0.3), [0, 0, 0], 1 - shade),
        ],
        sway: [0.1, 1],
      });
    }
  }
}

/**
 * Adds a tropical bush: a clump of long pointed leaves that arch out from its middle, in green or
 * in the dark red of a ti plant, with flowers on its top.
 *
 * @param list The triangles.
 * @param at The middle of its foot on the ground.
 * @param size The height, in meters.
 * @param seed The seed.
 * @param flowers The number of flowers.
 */
export function addBush(
  list: IslandFaces,
  at: Vec3,
  size: number,
  seed: number,
  flowers: number,
): void {
  const random = mulberry32(seed);
  const ti = random() < 0.25;
  const count = 13 + Math.floor(random() * 6);
  list.phase = random();
  for (let k = 0; k < count; k++) {
    const length = size * (0.75 + 0.45 * random());
    const color = ti
      ? mix(PLANT_COLORS.ti, PLANT_COLORS.leaf, random() * 0.4)
      : mix(PLANT_COLORS.leaf, PLANT_COLORS.leafLight, random());
    addStrip(list, {
      surface: ISLAND_SURFACES.blade,
      foot: at,
      around: (k / count) * Math.PI * 2 + random() * 0.5,
      rise: 0.6 + random() * 0.8,
      length,
      droop: 0.38 + 0.25 * random(),
      steps: 3,
      halfWidth: () => length * 0.13,
      hang: 0.35,
      colors: [mix(color, [0, 0, 0], 0.6), color],
      sway: [0, 0.35],
    });
  }
  const flowerRandom = mulberry32(seed + 5);
  const tint = FLOWER_COLORS[Math.floor(flowerRandom() * FLOWER_COLORS.length)]!;
  for (let k = 0; k < flowers; k++) {
    // A flower stands among the upper leaves: at a point of a leaf that stands up.
    const a = flowerRandom() * Math.PI * 2;
    const s = 0.55 + 0.25 * flowerRandom();
    const r = size * s * 0.42;
    const y = at[1] + size * (s * 0.9 - 0.4 * s * s) + 0.03;
    addFlower(list, [at[0] + Math.sin(a) * r, y, at[2] + Math.cos(a) * r], size * 0.11, tint);
  }
}

/**
 * Adds a fern: a low rosette of small fronds that arch out over the ground.
 *
 * @param list The triangles.
 * @param at The middle of its foot on the ground.
 * @param size The length of a frond, in meters.
 * @param seed The seed.
 */
export function addFern(list: IslandFaces, at: Vec3, size: number, seed: number): void {
  const random = mulberry32(seed);
  const count = 7 + Math.floor(random() * 3);
  list.phase = random();
  for (let k = 0; k < count; k++) {
    const length = size * (0.8 + 0.4 * random());
    const color = mix(PLANT_COLORS.fern, PLANT_COLORS.frondLight, random() * 0.7);
    addStrip(list, {
      surface: ISLAND_SURFACES.frond,
      foot: at,
      around: (k / count) * Math.PI * 2 + random() * 0.4,
      rise: 0.55 + random() * 0.5,
      length,
      droop: 0.7 + 0.2 * random(),
      steps: 3,
      halfWidth: (s) => length * 0.2 * (1 - 0.6 * s * s),
      hang: 0.25,
      colors: [mix(color, [0, 0, 0], 0.55), color],
      sway: [0, 0.3],
    });
  }
}

/**
 * Adds a small flower of five narrow pointed petals with a light middle, which faces up.
 *
 * @param list The triangles.
 * @param at The middle of the flower.
 * @param size The radius, in meters.
 * @param color The linear color of the petals.
 */
function addFlower(list: IslandFaces, at: Vec3, size: number, color: Rgb): void {
  const petals = 5;
  const foot = 0.35;
  const cast = list.cast;
  list.cast = ISLAND_CASTS.none;
  // A point of the flower is across (x and z) and up (y).
  const point = facePoints(at, [0, 1, 0]);
  const corner = (p: Vec3, tone: Rgb, sway: number): LeafCorner => ({
    at: p,
    color: tone,
    sway,
    uv: [0, 0],
  });
  const middle = point(0, -size * 0.15, 0);
  const light = mix(color, [1, 1, 1], 0.1);
  for (let k = 0; k < petals; k++) {
    const a0 = (k / petals) * Math.PI * 2;
    const a1 = a0 + (0.5 / petals) * Math.PI * 2;
    const a2 = a0 + (1 / petals) * Math.PI * 2;
    const p0 = point(Math.sin(a0) * size * foot, 0, Math.cos(a0) * size * foot);
    const tip = point(Math.sin(a1) * size, size * 0.25, Math.cos(a1) * size);
    const p2 = point(Math.sin(a2) * size * foot, 0, Math.cos(a2) * size * foot);
    addLeaf(list, corner(middle, color, 0.1), corner(p0, color, 0.1), corner(tip, color, 0.15));
    addLeaf(list, corner(middle, light, 0.1), corner(tip, light, 0.15), corner(p2, light, 0.1));
  }
  const eye: Rgb = [0.95, 0.75, 0.1];
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2;
    const a1 = ((k + 1) / 3) * Math.PI * 2;
    addLeaf(
      list,
      corner(point(0, size * 0.35, 0), eye, 0.1),
      corner(point(Math.sin(a0) * size * 0.12, size * 0.05, Math.cos(a0) * size * 0.12), eye, 0.1),
      corner(point(Math.sin(a1) * size * 0.12, size * 0.05, Math.cos(a1) * size * 0.12), eye, 0.1),
    );
  }
  list.cast = cast;
}

/**
 * Gives the points of a frame around a direction: a point is across the direction (x and z) and
 * along it (y), from a middle.
 *
 * @param at The middle.
 * @param face The unit direction.
 * @returns The function that gives a point of the frame.
 */
function facePoints(at: Vec3, face: Vec3): (x: number, y: number, z: number) => Vec3 {
  const flat = Math.hypot(face[0], face[1]);
  const u: Vec3 = flat > 1e-3 ? [face[1] / flat, -face[0] / flat, 0] : [1, 0, 0];
  const v: Vec3 = [
    u[1] * face[2] - u[2] * face[1],
    u[2] * face[0] - u[0] * face[2],
    u[0] * face[1] - u[1] * face[0],
  ];
  return (x, y, z) => [
    at[0] + u[0] * x + face[0] * y + v[0] * z,
    at[1] + u[1] * x + face[1] * y + v[1] * z,
    at[2] + u[2] * x + face[2] * y + v[2] * z,
  ];
}

/**
 * Adds the large flower of a hibiscus: five wide round petals that overlap and curve up to a cup,
 * deep red at the throat, and a long column of stamens with a yellow tip.
 *
 * @param list The triangles.
 * @param at The middle of the flower.
 * @param size The radius, in meters.
 * @param color The linear color of the petals.
 * @param face The unit direction that the flower faces.
 * @param turn The turn of the first petal, in radians.
 */
function addHibiscusFlower(
  list: IslandFaces,
  at: Vec3,
  size: number,
  color: Rgb,
  face: Vec3,
  turn: number,
): void {
  const cast = list.cast;
  list.cast = ISLAND_CASTS.none;
  const point = facePoints(at, face);
  const corner = (p: Vec3, tone: Rgb): LeafCorner => ({
    at: p,
    color: tone,
    sway: 0.12,
    uv: [0, 0],
  });
  const throat = mix(color, [0.25, 0, 0.06], 0.6);
  const middle = mix(color, throat, 0.4);
  const rim = mix(color, [1, 1, 1], 0.06);
  const sector = (Math.PI * 2) / 5;
  const at2 = (a: number, r: number, lift: number): Vec3 =>
    point(Math.sin(a) * r * size, lift * size, Math.cos(a) * r * size);
  const center = at2(0, 0, -0.08);
  for (let k = 0; k < 5; k++) {
    const a = turn + k * sector;
    const midLeft = at2(a - 0.58 * sector, 0.55, 0.16);
    const midRight = at2(a + 0.58 * sector, 0.55, 0.16);
    const outLeft = at2(a - 0.3 * sector, 1, 0.38);
    const outRight = at2(a + 0.3 * sector, 1, 0.38);
    const tip = at2(a, 1.08, 0.42);
    addLeaf(list, corner(center, throat), corner(midLeft, middle), corner(outLeft, rim));
    addLeaf(list, corner(center, throat), corner(outLeft, rim), corner(tip, rim));
    addLeaf(list, corner(center, throat), corner(tip, rim), corner(outRight, rim));
    addLeaf(list, corner(center, throat), corner(outRight, rim), corner(midRight, middle));
  }
  // The column of stamens: a thin blade that stands out of the throat, with a yellow tip.
  const stem: Rgb = [0.85, 0.55, 0.45];
  const pollen: Rgb = [0.95, 0.65, 0.05];
  const top = at2(0, 0.12, 0.85);
  const end = at2(0, 0.16, 1.0);
  for (const side of [0, Math.PI / 2]) {
    const w = 0.04 * size;
    const a: Vec3 = point(Math.sin(side) * w, 0, Math.cos(side) * w);
    const b: Vec3 = point(-Math.sin(side) * w, 0, -Math.cos(side) * w);
    addLeaf(list, corner(a, stem), corner(b, stem), corner(top, stem));
    const c: Vec3 = point(Math.sin(side) * w * 2, 0.85 * size, Math.cos(side) * w * 2);
    const d: Vec3 = point(-Math.sin(side) * w * 2, 0.85 * size, -Math.cos(side) * w * 2);
    addLeaf(list, corner(c, pollen), corner(d, pollen), corner(end, pollen));
  }
  list.cast = cast;
}

/** The form of a clump of tropical plants ({@link addClump}). */
export const CLUMP = {
  /** The least number of broad leaves of a clump. A clump adds up to 8 more. */
  leaves: 44,
  /** The length of a leaf, as a share of the height of the clump: the least and the most. */
  leafLength: [0.5, 0.78],
  /** The half width of a leaf, as a share of its length. */
  leafWidth: 0.3,
  /** The number of long arching leaves that stand out of the mound. */
  blades: 6,
  /** The radius of a flower, as a share of the height of the clump. */
  flower: 0.16,
} as const;

/**
 * Adds a clump of tropical plants: a dense mound of broad leaves that face out and up from short
 * stalks, a few long arching leaves, and large hibiscus flowers on the outside of the mound. The
 * inner leaves stand higher and are younger and lighter, and the outer leaves lie low over the
 * sand.
 *
 * @param list The triangles.
 * @param at The middle of its foot on the ground.
 * @param size The height of the mound, in meters.
 * @param seed The seed.
 * @param flowers The number of flowers.
 * @param tint The linear color of the petals.
 * @param spread The width of the clump, as a share of the width of a round clump. A clump with a
 *   spread more than 1 has longer leaves that lie lower, and it keeps its height.
 */
export function addClump(
  list: IslandFaces,
  at: Vec3,
  size: number,
  seed: number,
  flowers: number,
  tint: Rgb,
  spread = 1,
): void {
  const random = mulberry32(seed);
  list.phase = random();
  const count = Math.round((CLUMP.leaves + Math.floor(random() * 8)) * Math.sqrt(spread));
  const [shortest, longest] = CLUMP.leafLength;
  for (let k = 0; k < count; k++) {
    // The leaves turn by the golden angle, so that they spread evenly around the mound.
    const around = k * 2.39996 + random() * 0.5;
    const outer = random();
    const reach = size * (0.06 + 0.34 * outer) * spread;
    const foot: Vec3 = [
      at[0] + Math.sin(around) * reach,
      at[1] + size * (0.5 - 0.42 * outer) * (0.8 + 0.4 * random()),
      at[2] + Math.cos(around) * reach,
    ];
    const length = size * (shortest + (longest - shortest) * random()) * Math.sqrt(spread);
    const young = (1 - outer) * random();
    const color = mix(
      mix(PLANT_COLORS.broad, PLANT_COLORS.broadLight, 0.2 + 0.6 * random()),
      PLANT_COLORS.frondYoung,
      0.35 * young,
    );
    addStrip(list, {
      surface: ISLAND_SURFACES.broad,
      foot,
      around: around + (random() - 0.5) * 0.4,
      rise: (1.0 - 0.75 * outer + (random() - 0.5) * 0.3) / Math.sqrt(spread),
      length,
      droop: 0.35 + 0.25 * random(),
      steps: 4,
      halfWidth: () => length * CLUMP.leafWidth,
      hang: 0.32,
      colors: [mix(color, [0, 0, 0], 0.6), mix(color, [0, 0, 0], 0.25 * random())],
      sway: [0.05, 0.3],
    });
  }
  for (let k = 0; k < CLUMP.blades; k++) {
    const length = size * (0.8 + 0.4 * random());
    const color = mix(PLANT_COLORS.leaf, PLANT_COLORS.leafLight, 0.4 + 0.5 * random());
    addStrip(list, {
      surface: ISLAND_SURFACES.blade,
      foot: [at[0], at[1] + size * 0.2, at[2]],
      around: random() * Math.PI * 2,
      rise: 0.9 + random() * 0.5,
      length,
      droop: 0.45 + 0.2 * random(),
      steps: 3,
      halfWidth: () => length * 0.11,
      hang: 0.3,
      colors: [mix(color, [0, 0, 0], 0.5), color],
      sway: [0, 0.35],
    });
  }
  for (let k = 0; k < flowers; k++) {
    // A flower stands on the outside of the mound and faces out of it.
    const a = (k / Math.max(flowers, 1)) * Math.PI * 2 + random() * 1.2;
    const lift = 0.6 + 0.5 * random();
    const out: Vec3 = [Math.sin(a) * Math.cos(lift), Math.sin(lift), Math.cos(a) * Math.cos(lift)];
    const r = size * (0.42 + 0.1 * random());
    addHibiscusFlower(
      list,
      [
        at[0] + out[0] * r * spread,
        at[1] + size * 0.15 + out[1] * r * 0.8,
        at[2] + out[2] * r * spread,
      ],
      size * Math.sqrt(spread) * CLUMP.flower * (0.85 + 0.3 * random()),
      tint,
      out,
      random() * Math.PI,
    );
  }
}

/**
 * Adds a banana plant: a short stem with a few long wide leaves. The inner leaves stand up, and
 * the outer leaves arch out and down, with tears along their side veins.
 *
 * @param list The triangles.
 * @param at The foot on the ground.
 * @param size The height, in meters.
 * @param seed The seed.
 */
export function addBanana(list: IslandFaces, at: Vec3, size: number, seed: number): void {
  const random = mulberry32(seed);
  const stemTop: Vec3 = [at[0], at[1] + size * 0.3, at[2]];
  list.phase = random();
  addBand(list, ring(at, 0.075 * size, 5), ring(stemTop, 0.045 * size, 5), PLANT_COLORS.stem);
  const leaves = 6 + Math.floor(random() * 3);
  for (let k = 0; k < leaves; k++) {
    const inner = k % 2 === 0;
    const length = size * (inner ? 0.62 : 0.8) * (0.85 + 0.3 * random());
    const color = mix(PLANT_COLORS.banana, PLANT_COLORS.leafLight, random() * 0.5);
    addStrip(list, {
      surface: ISLAND_SURFACES.banana,
      foot: stemTop,
      around: (k / leaves) * Math.PI * 2 + random() * 0.6,
      rise: inner ? 1.2 + random() * 0.2 : 0.7 + random() * 0.35,
      length,
      droop: inner ? 0.28 : 0.6 + 0.2 * random(),
      steps: 4,
      halfWidth: () => length * 0.17,
      hang: 0.3,
      colors: [mix(color, [0, 0, 0], 0.5), mix(color, PLANT_COLORS.frondYoung, inner ? 0.4 : 0.1)],
      sway: [0.05, 0.6],
    });
  }
}

/**
 * Adds a tuft of beach grass: thin blades that lean out from one point.
 *
 * @param list The triangles.
 * @param at The foot on the ground.
 * @param size The height, in meters.
 * @param seed The seed.
 */
export function addGrass(list: IslandFaces, at: Vec3, size: number, seed: number): void {
  const random = mulberry32(seed);
  const blades = 7;
  const cast = list.cast;
  list.cast = ISLAND_CASTS.none;
  list.phase = random();
  for (let k = 0; k < blades; k++) {
    const a = random() * Math.PI * 2;
    const lean = 0.15 + random() * 0.45;
    const h = size * (0.6 + 0.5 * random());
    const w = 0.03;
    const tip: Vec3 = [at[0] + Math.sin(a) * h * lean, at[1] + h, at[2] + Math.cos(a) * h * lean];
    const color = mix(PLANT_COLORS.grass, PLANT_COLORS.frondDry, random() * 0.6);
    list.litEach(
      [at[0] + Math.cos(a) * w, at[1], at[2] - Math.sin(a) * w],
      [at[0] - Math.cos(a) * w, at[1], at[2] + Math.sin(a) * w],
      tip,
      [mix(color, [0, 0, 0], 0.5), mix(color, [0, 0, 0], 0.5), color],
      [0, 0, 0.25],
    );
  }
  list.cast = cast;
}
