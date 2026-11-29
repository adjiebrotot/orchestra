import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { mix, normalOf, randomOf } from './christmas-town-mesh.ts';
import { addBall, addBand, ring } from './island-mesh.ts';
import type { Caster, IslandFaces } from './island-mesh.ts';

/**
 * The plants of the sunny island (design 4.5, venues): leaning coconut palms with fronds that sway
 * in the wind, bushes with flowers, banana plants, and tufts of beach grass.
 */

/** The colors of the plants, as base colors in linear values. */
export const PLANT_COLORS = {
  bark: [0.2, 0.13, 0.075],
  barkLight: [0.3, 0.21, 0.13],
  sheath: [0.13, 0.075, 0.03],
  frond: [0.02, 0.16, 0.018],
  frondLight: [0.07, 0.25, 0.02],
  frondDry: [0.26, 0.2, 0.05],
  coconut: [0.12, 0.1, 0.02],
  leaf: [0.012, 0.13, 0.03],
  leafLight: [0.05, 0.24, 0.03],
  ti: [0.2, 0.012, 0.05],
  banana: [0.06, 0.25, 0.025],
  grass: [0.1, 0.2, 0.03],
  stem: [0.04, 0.12, 0.02],
} as const satisfies Readonly<Record<string, Rgb>>;

/** The colors of the flowers: red, pink, yellow, coral, and white. */
const FLOWER_COLORS: readonly Rgb[] = [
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
 * Gives the shadow casters of a palm: its crown, and two thin balls on its trunk.
 *
 * @param palm The palm.
 * @returns The casters.
 */
export function palmCasters(palm: Palm): Caster[] {
  const top = trunkAt(palm, 1);
  const reach = palm.height * 0.33;
  return [
    { at: [top[0], top[1] - 0.3, top[2]], radius: reach, density: 0.85 },
    { at: trunkAt(palm, 0.35), radius: 0.32, density: 0.6 },
    { at: trunkAt(palm, 0.7), radius: 0.3, density: 0.6 },
  ];
}

/**
 * Adds one triangle of a leaf with its normal toward the sky, so that the bake lights its upper
 * side, and the shader darkens its back.
 *
 * @param list The triangles.
 * @param a The first corner.
 * @param b The second corner.
 * @param c The third corner.
 * @param color The linear base color.
 * @param sway The weight of the sway of each corner.
 */
function addLeaf(
  list: IslandFaces,
  a: Vec3,
  b: Vec3,
  c: Vec3,
  color: Rgb,
  sway: readonly [number, number, number],
): void {
  if (normalOf(a, b, c)[1] < 0) {
    list.lit(a, c, b, color, [sway[0], sway[2], sway[1]]);
  } else {
    list.lit(a, b, c, color, sway);
  }
}

/**
 * Adds a coconut palm: a ringed trunk that leans and curves up, a crown of arching fronds with
 * leaflets that hang at the sides, and a cluster of coconuts.
 *
 * @param list The triangles.
 * @param palm The palm.
 */
export function addPalm(list: IslandFaces, palm: Palm): void {
  const random = randomOf(palm.seed);
  const h = palm.height;
  const segments = 9;
  const sides = 6;
  const turn = random() * Math.PI;
  const rings: Vec3[][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const c = trunkAt(palm, t);
    // The foot flares, and each ring of the bark stands out a little.
    const flare = 1 + 0.5 * Math.max(0, 1 - t * 6) ** 2;
    const r = (0.2 - 0.075 * t) * (h / 9) ** 0.5 * flare * (i % 2 === 0 ? 1.06 : 0.97);
    rings.push(ring(i === 0 ? [c[0], c[1] - 0.3, c[2]] : c, r, sides, turn));
  }
  list.phase = random();
  for (let i = 0; i < segments; i++) {
    const tone = i % 2 === 0 ? PLANT_COLORS.bark : PLANT_COLORS.barkLight;
    const low = rings[i]!;
    const high = rings[i + 1]!;
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const w0 = (i / segments) ** 3 * 0.25;
      const w1 = ((i + 1) / segments) ** 3 * 0.25;
      list.lit(low[k]!, low[j]!, high[j]!, tone, [w0, w0, w1]);
      list.lit(low[k]!, high[j]!, high[k]!, tone, [w0, w1, w1]);
    }
  }

  // The crown: a dark sheath where the fronds meet the trunk, and the coconuts below it.
  const top = trunkAt(palm, 1);
  const sheathTop: Vec3 = [top[0], top[1] + 0.25, top[2]];
  const sheath = ring(top, 0.2 * (h / 9) ** 0.5, 5, turn);
  addBand(list, sheath, ring(sheathTop, 0.08, 5, turn), PLANT_COLORS.sheath);
  for (let k = 0; k < 4; k++) {
    const a = turn + k * 1.7 + random() * 0.5;
    const r = 0.2 + 0.05 * random();
    addBall(
      list,
      [top[0] + Math.sin(a) * r, top[1] - 0.12 - 0.12 * random(), top[2] + Math.cos(a) * r],
      [0.14, 0.15, 0.14],
      PLANT_COLORS.coconut,
      null,
      0,
      false,
    );
  }

  const fronds = 9 + Math.floor(random() * 3);
  const length = h * (0.36 + 0.06 * random());
  for (let f = 0; f < fronds; f++) {
    list.phase = random();
    const around = turn + (f / fronds) * Math.PI * 2 + (random() - 0.5) * 0.4;
    // The upper fronds rise, the lower ones hang down.
    const rise = 0.75 - (f % 3) * 0.45 + (random() - 0.5) * 0.3;
    const dry = random() < 0.12;
    addFrond(list, sheathTop, around, rise, length * (0.85 + 0.3 * random()), dry, random);
  }
}

/**
 * Adds one frond of a palm: a spine that arches out and down, with a row of leaflets on each side
 * that hang down and point toward the tip.
 *
 * @param list The triangles.
 * @param start The base of the frond on the crown.
 * @param around The direction of the frond on the ground, in radians.
 * @param rise The angle of the frond at its base above the horizontal, in radians.
 * @param length The length of the frond, in meters.
 * @param dry True for an old frond of brown and yellow.
 * @param random The random source.
 */
function addFrond(
  list: IslandFaces,
  start: Vec3,
  around: number,
  rise: number,
  length: number,
  dry: boolean,
  random: () => number,
): void {
  const steps = 7;
  const out: Vec3 = [Math.sin(around), 0, Math.cos(around)];
  const side: Vec3 = [Math.cos(around), 0, -Math.sin(around)];
  const spine: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const flat = length * s * Math.cos(rise);
    const up = length * s * Math.sin(rise) - length * 0.55 * s * s;
    spine.push([start[0] + out[0] * flat, start[1] + up, start[2] + out[2] * flat]);
  }
  const base = dry ? PLANT_COLORS.frondDry : PLANT_COLORS.frond;
  const light = dry ? PLANT_COLORS.frondDry : PLANT_COLORS.frondLight;
  for (let i = 0; i < steps; i++) {
    const s = (i + 0.5) / steps;
    const width = length * 0.2 * Math.sin(Math.PI * Math.min(1, s * 1.15)) ** 0.7 + 0.04;
    const p = spine[i]!;
    const q = spine[i + 1]!;
    const w0 = (i / steps) * 0.9 + 0.1;
    const w1 = ((i + 1) / steps) * 0.9 + 0.1;
    for (const sign of [-1, 1]) {
      // A leaflet: from the spine out to the side, lower than the spine, and toward the tip.
      const hang = width * (0.55 + 0.2 * random());
      const tip: Vec3 = [
        q[0] + side[0] * sign * width + out[0] * width * 0.35,
        q[1] - hang,
        q[2] + side[2] * sign * width + out[2] * width * 0.35,
      ];
      const tone = mix(base, light, sign > 0 ? 0.65 : 0.2 + 0.2 * random());
      const wt = w1 + 0.08;
      addLeaf(list, p, q, tip, tone, [w0, w1, wt]);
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
  const random = randomOf(seed);
  const ti = random() < 0.25;
  const count = 12 + Math.floor(random() * 6);
  list.phase = random();
  for (let k = 0; k < count; k++) {
    const a = (k / count) * Math.PI * 2 + random() * 0.5;
    const rise = 0.5 + random() * 0.9;
    const length = size * (0.7 + 0.4 * random());
    const color = ti
      ? mix(PLANT_COLORS.ti, PLANT_COLORS.leaf, random() * 0.4)
      : mix(PLANT_COLORS.leaf, PLANT_COLORS.leafLight, random());
    addBlade(list, at, a, rise, length, length * 0.18, color, 0.35);
  }
  const flowerRandom = randomOf(seed + 5);
  const tint = FLOWER_COLORS[Math.floor(flowerRandom() * FLOWER_COLORS.length)]!;
  for (let k = 0; k < flowers; k++) {
    const a = flowerRandom() * Math.PI * 2;
    const r = size * (0.25 + 0.45 * flowerRandom());
    const y = at[1] + size * (0.55 + 0.35 * flowerRandom()) * (1 - (r / size) * 0.5);
    addFlower(list, [at[0] + Math.sin(a) * r, y, at[2] + Math.cos(a) * r], size * 0.11, tint);
  }
}

/**
 * Adds a long pointed leaf from a foot: a curve that rises and arches down, folded along its
 * middle, with its widest part near its middle.
 *
 * @param list The triangles.
 * @param foot The foot of the leaf.
 * @param around The direction of the leaf on the ground, in radians.
 * @param rise The angle of the leaf at its foot above the horizontal, in radians.
 * @param length The length, in meters.
 * @param width The largest width, in meters.
 * @param color The linear base color.
 * @param sway The weight of the sway at the tip.
 */
export function addBlade(
  list: IslandFaces,
  foot: Vec3,
  around: number,
  rise: number,
  length: number,
  width: number,
  color: Rgb,
  sway: number,
): void {
  const out: Vec3 = [Math.sin(around), 0, Math.cos(around)];
  const side: Vec3 = [Math.cos(around), 0, -Math.sin(around)];
  const steps = 4;
  const points: Vec3[] = [];
  for (let i = 0; i <= steps; i++) {
    const s = i / steps;
    const flat = length * s * Math.cos(rise);
    const up = length * s * Math.sin(rise) - length * 0.7 * s * s;
    points.push([foot[0] + out[0] * flat, foot[1] + up, foot[2] + out[2] * flat]);
  }
  for (let i = 0; i < steps; i++) {
    const s0 = i / steps;
    const s1 = (i + 1) / steps;
    const w0 = width * Math.sin(Math.PI * s0) ** 0.8;
    const w1 = width * Math.sin(Math.PI * s1) ** 0.8;
    const p = points[i]!;
    const q = points[i + 1]!;
    for (const sign of [-1, 1]) {
      const e0: Vec3 = [p[0] + side[0] * sign * w0, p[1] - w0 * 0.3, p[2] + side[2] * sign * w0];
      const e1: Vec3 = [q[0] + side[0] * sign * w1, q[1] - w1 * 0.3, q[2] + side[2] * sign * w1];
      const tone = sign > 0 ? color : mix(color, [0, 0, 0], 0.15);
      addLeaf(list, p, q, e1, tone, [s0 * sway, s1 * sway, s1 * sway]);
      if (w0 > 1e-4) {
        addLeaf(list, p, e1, e0, tone, [s0 * sway, s1 * sway, s0 * sway]);
      }
    }
  }
}

/**
 * Adds a flower of five petals that faces up and a little out, with a light middle.
 *
 * @param list The triangles.
 * @param at The middle of the flower.
 * @param size The radius, in meters.
 * @param color The linear color of the petals.
 */
export function addFlower(list: IslandFaces, at: Vec3, size: number, color: Rgb): void {
  const petals = 5;
  const middle: Vec3 = [at[0], at[1] - size * 0.15, at[2]];
  for (let k = 0; k < petals; k++) {
    const a0 = (k / petals) * Math.PI * 2;
    const a1 = a0 + (0.5 / petals) * Math.PI * 2;
    const a2 = a0 + (1 / petals) * Math.PI * 2;
    const p0: Vec3 = [
      at[0] + Math.sin(a0) * size * 0.35,
      at[1],
      at[2] + Math.cos(a0) * size * 0.35,
    ];
    const tip: Vec3 = [
      at[0] + Math.sin(a1) * size,
      at[1] + size * 0.25,
      at[2] + Math.cos(a1) * size,
    ];
    const p2: Vec3 = [
      at[0] + Math.sin(a2) * size * 0.35,
      at[1],
      at[2] + Math.cos(a2) * size * 0.35,
    ];
    addLeaf(list, middle, p0, tip, color, [0.1, 0.1, 0.15]);
    addLeaf(list, middle, tip, p2, mix(color, [1, 1, 1], 0.1), [0.1, 0.15, 0.1]);
  }
  const eye: Rgb = [0.95, 0.75, 0.1];
  for (let k = 0; k < 3; k++) {
    const a0 = (k / 3) * Math.PI * 2;
    const a1 = ((k + 1) / 3) * Math.PI * 2;
    addLeaf(
      list,
      [at[0], at[1] + size * 0.35, at[2]],
      [at[0] + Math.sin(a0) * size * 0.12, at[1] + size * 0.05, at[2] + Math.cos(a0) * size * 0.12],
      [at[0] + Math.sin(a1) * size * 0.12, at[1] + size * 0.05, at[2] + Math.cos(a1) * size * 0.12],
      eye,
      [0.1, 0.1, 0.1],
    );
  }
}

/**
 * Adds a banana plant: a short green stem with a few long wide leaves that arch out and down.
 *
 * @param list The triangles.
 * @param at The foot on the ground.
 * @param size The height, in meters.
 * @param seed The seed.
 */
export function addBanana(list: IslandFaces, at: Vec3, size: number, seed: number): void {
  const random = randomOf(seed);
  const stemTop: Vec3 = [at[0], at[1] + size * 0.28, at[2]];
  list.phase = random();
  addBand(list, ring(at, 0.08 * size, 5), ring(stemTop, 0.05 * size, 5), PLANT_COLORS.stem);
  const leaves = 8 + Math.floor(random() * 3);
  for (let k = 0; k < leaves; k++) {
    const a = (k / leaves) * Math.PI * 2 + random() * 0.6;
    // The inner leaves stand up, and the outer leaves arch out and down.
    const rise = k % 2 === 0 ? 1.15 + random() * 0.25 : 0.75 + random() * 0.35;
    const color = mix(PLANT_COLORS.banana, PLANT_COLORS.leafLight, random() * 0.5);
    addBlade(list, stemTop, a, rise, size * (0.7 + 0.35 * random()), size * 0.15, color, 0.6);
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
  const random = randomOf(seed);
  const blades = 7;
  list.phase = random();
  for (let k = 0; k < blades; k++) {
    const a = random() * Math.PI * 2;
    const lean = 0.15 + random() * 0.45;
    const h = size * (0.6 + 0.5 * random());
    const w = 0.03;
    const tip: Vec3 = [at[0] + Math.sin(a) * h * lean, at[1] + h, at[2] + Math.cos(a) * h * lean];
    const color = mix(PLANT_COLORS.grass, PLANT_COLORS.frondDry, random() * 0.6);
    list.lit(
      [at[0] + Math.cos(a) * w, at[1], at[2] - Math.sin(a) * w],
      [at[0] - Math.cos(a) * w, at[1], at[2] + Math.sin(a) * w],
      tip,
      color,
      [0, 0, 0.25],
    );
  }
}
