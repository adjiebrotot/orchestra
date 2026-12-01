import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { SURFACES, lightAt, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake, Bulb, Triangles } from './christmas-town-mesh.ts';
import type { Shade } from './christmas-town-shade.ts';

/**
 * The small props of the square of the Christmas town (design 4.5, venues): heaps of snow,
 * bushes under snow, the garland on the stage, the snow on the rim and at the foot of the stage,
 * and the steps to the stage. The values are in meters.
 */

/** The colors of the props, in linear values. */
export const PROP_COLORS = {
  wood: [0.2, 0.1, 0.045],
  darkWood: [0.085, 0.04, 0.02],
  fir: [0.02, 0.07, 0.035],
  bush: [0.035, 0.11, 0.045],
  bow: [0.5, 0.02, 0.02],
} as const satisfies Record<string, Rgb>;

/** The frame of a prop on the ground: its middle, and its turn about the up axis. */
export interface PropFrame {
  /** The middle of the prop on the ground. */
  readonly at: Vec3;
  /** The turn about the up axis, in radians. At 0, the length of the prop goes along z. */
  readonly turn: number;
}

/**
 * Gives a point of a prop.
 *
 * @param frame The frame of the prop.
 * @param u The distance across the prop from its middle.
 * @param y The height above the ground.
 * @param d The distance along the prop from its middle.
 * @returns The point.
 */
export function onProp(frame: PropFrame, u: number, y: number, d: number): Vec3 {
  const cos = Math.cos(frame.turn);
  const sin = Math.sin(frame.turn);
  return [frame.at[0] + u * cos - d * sin, frame.at[1] + y, frame.at[2] + u * sin + d * cos];
}

/** A heap of snow: the number of sides of its dome, and its rings from the top to the ground. */
const MOUND = { sides: 12, rings: 4 } as const;

/**
 * Adds a block with six faces in the frame of a prop.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param frame The frame of the prop.
 * @param across The least and the largest distance across the prop.
 * @param up The foot and the top of the block.
 * @param along The least and the largest distance along the prop.
 * @param color The linear color of the sides.
 * @param top The linear color of the top, such as snow, or the color of the sides.
 */
export function addBlock(
  list: Triangles,
  bake: Bake,
  frame: PropFrame,
  across: readonly [number, number],
  up: readonly [number, number],
  along: readonly [number, number],
  color: Rgb,
  top: Rgb = color,
): void {
  const [u0, u1] = across;
  const [y0, y1] = up;
  const [d0, d1] = along;
  const at = (u: number, y: number, d: number): Vec3 => onProp(frame, u, y, d);
  const face = (a: Vec3, b: Vec3, c: Vec3, e: Vec3, paint: Rgb): void => {
    list.lit(bake, a, b, c, paint);
    list.lit(bake, a, c, e, paint);
  };
  face(at(u0, y0, d1), at(u1, y0, d1), at(u1, y1, d1), at(u0, y1, d1), color);
  face(at(u1, y0, d0), at(u0, y0, d0), at(u0, y1, d0), at(u1, y1, d0), color);
  face(at(u1, y0, d1), at(u1, y0, d0), at(u1, y1, d0), at(u1, y1, d1), color);
  face(at(u0, y0, d0), at(u0, y0, d1), at(u0, y1, d1), at(u0, y1, d0), color);
  face(at(u0, y1, d1), at(u1, y1, d1), at(u1, y1, d0), at(u0, y1, d0), top);
  face(at(u0, y0, d0), at(u1, y0, d0), at(u1, y0, d1), at(u0, y0, d1), color);
}

/**
 * Adds a heap of snow: a round dome with a soft outline. Each corner takes the light of the round
 * dome, so the heap is soft, with no hard faces.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle on the ground.
 * @param radius The radius of the heap.
 * @param height The height of the heap.
 * @param seed The seed of its outline.
 * @param snow The linear color of the snow.
 */
export function addMound(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  radius: number,
  height: number,
  seed: number,
  snow: Rgb,
): void {
  const random = randomOf(seed);
  const { sides, rings } = MOUND;
  const turn = random() * Math.PI * 2;
  const reach = Array.from({ length: sides }, () => 0.92 + 0.16 * random());
  const top: Vec3 = [at[0], at[1] + height, at[2]];
  // The corners of each ring, from the top down: a quarter circle from the top to the ground.
  const ring = (step: number): Vec3[] => {
    const lean = (step / rings) * (Math.PI / 2);
    return reach.map((share, k): Vec3 => {
      const a = turn + ((k + (step % 2) * 0.5) / sides) * Math.PI * 2;
      const r = radius * share * Math.sin(lean);
      const y = step === rings ? -0.04 : height * Math.cos(lean);
      return [at[0] + Math.cos(a) * r, at[1] + y, at[2] + Math.sin(a) * r];
    });
  };
  // The color of a corner: the snow in the light of the round dome at the corner.
  const colorAt = (p: Vec3): Rgb => {
    const dx = (p[0] - at[0]) / radius;
    const dz = (p[2] - at[2]) / radius;
    const up = Math.max(0.35, (p[1] - at[1]) / height);
    const l = Math.hypot(dx, up, dz);
    const light = lightAt(bake, p, [dx / l, up / l, dz / l]);
    return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
  };
  const face = (a: Vec3, b: Vec3, c: Vec3): void => {
    list.addColors(a, b, c, colorAt(a), colorAt(b), colorAt(c));
  };
  let inner = ring(1);
  for (let k = 0; k < sides; k++) {
    face(top, inner[(k + 1) % sides]!, inner[k]!);
  }
  for (let step = 2; step <= rings; step++) {
    const outer = ring(step);
    // The corners of an odd ring stand half a side after the corners of an even ring.
    const shift = step % 2 === 0 ? 1 : 0;
    for (let k = 0; k < sides; k++) {
      const j = (k + 1) % sides;
      const o = (k + shift) % sides;
      const o1 = (o + sides - 1) % sides;
      face(inner[k]!, inner[j]!, outer[o]!);
      face(inner[k]!, outer[o]!, outer[o1]!);
    }
    inner = outer;
  }
}

/**
 * Adds a small bush under snow: a round dome of leaves, with a cap of snow on its top.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of its foot.
 * @param radius The radius of the bush.
 * @param seed The seed of its outline.
 * @param snow The linear color of the snow.
 */
export function addBush(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  radius: number,
  seed: number,
  snow: Rgb,
): void {
  addMound(list, bake, at, radius, radius * 0.95, seed, PROP_COLORS.bush);
  const cap: Vec3 = [at[0], at[1] + radius * 0.5, at[2]];
  list.withSurface(SURFACES.snow, () =>
    addMound(list, bake, cap, radius * 0.74, radius * 0.56, seed + 1, snow),
  );
}

/** The garland on the front of the stage: a rope of fir that hangs in swags, with bows and lights. */
export const GARLAND = {
  /** The largest length of one swag. */
  swag: 1.5,
  /** The sag of the middle of a swag below its pegs. */
  sag: 0.13,
  /** The radius of the rope of fir. */
  radius: 0.055,
  /** The number of parts of the rope of one swag. */
  parts: 5,
  /** The number of lights of one swag. */
  lights: 3,
  /** The linear color of a light: the one warm color of the bulbs of the square. */
  light: [4.4, 2.7, 1.05],
  /** The size of a light. */
  lightSize: 0.16,
} as const;

/**
 * Adds a garland of fir between two points of the skirt of the stage: swags of a rope with three
 * sides, a red bow at each peg, and warm lights along the rope.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param from The first peg.
 * @param to The last peg.
 * @param out The unit direction out of the skirt, on the floor.
 * @param bulbs The list that takes the lights.
 */
export function addGarland(
  list: Triangles,
  bake: Bake,
  from: Vec3,
  to: Vec3,
  out: Vec3,
  bulbs: Bulb[],
): void {
  // The faces of the rope point out when the pegs go to the right, seen from outside.
  if ((to[0] - from[0]) * out[2] - (to[2] - from[2]) * out[0] < 0) {
    addGarland(list, bake, to, from, out, bulbs);
    return;
  }
  const random = randomOf(Math.floor(from[0] * 31 + to[2] * 17 + 977));
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const swags = Math.max(1, Math.round(length / GARLAND.swag));
  const { parts, radius, sag } = GARLAND;
  const pointAt = (t: number): Vec3 => {
    const local = t * swags - Math.floor(Math.min(t * swags, swags - 1e-6));
    return [
      from[0] + (to[0] - from[0]) * t + out[0] * radius,
      from[1] - sag * 4 * local * (1 - local),
      from[2] + (to[2] - from[2]) * t + out[2] * radius,
    ];
  };
  // The three corners of the rope around a point: out of the skirt, up, and down.
  const corners = (p: Vec3): [Vec3, Vec3, Vec3] => [
    [p[0] + out[0] * radius, p[1], p[2] + out[2] * radius],
    [p[0], p[1] + radius, p[2]],
    [p[0], p[1] - radius, p[2]],
  ];
  for (let k = 0; k < swags * parts; k++) {
    const [aOut, aUp, aDown] = corners(pointAt(k / (swags * parts)));
    const [bOut, bUp, bDown] = corners(pointAt((k + 1) / (swags * parts)));
    const green = mix(PROP_COLORS.fir, [0, 0, 0], random() * 0.4);
    const light = mix(green, PROP_COLORS.fir, 0.5);
    list.lit(bake, aOut, aDown, bOut, green);
    list.lit(bake, bOut, aDown, bDown, light);
    list.lit(bake, aUp, aOut, bUp, green);
    list.lit(bake, bUp, aOut, bOut, light);
  }
  for (let k = 0; k <= swags; k++) {
    const peg = pointAt(k / swags);
    const bow = radius * 1.9;
    const along: Vec3 = [-out[2], 0, out[0]];
    const knot: Vec3 = [peg[0] + out[0] * radius * 1.2, peg[1], peg[2] + out[2] * radius * 1.2];
    for (const sign of [-1, 1]) {
      const loop = (y: number): Vec3 => [
        knot[0] + along[0] * bow * sign,
        knot[1] + y,
        knot[2] + along[2] * bow * sign,
      ];
      // The side of the loop sets the order of its corners, so that its face points out.
      const [first, second] =
        sign > 0 ? [loop(bow * 0.6), loop(-bow * 0.7)] : [loop(-bow * 0.7), loop(bow * 0.6)];
      list.lit(bake, knot, first, second, PROP_COLORS.bow);
    }
  }
  const count = swags * GARLAND.lights;
  for (let k = 0; k < count; k++) {
    const p = pointAt((k + 0.5) / count);
    bulbs.push({
      at: [p[0] + out[0] * radius * 1.5, p[1], p[2] + out[2] * radius * 1.5],
      color: GARLAND.light,
      size: GARLAND.lightSize,
      phase: random() * Math.PI * 2,
    });
  }
}

/** The snow that lies against the foot of the skirt of the stage. */
export const BANKS = {
  /** The largest distance between two cuts of the bank along the outline. */
  step: 0.6,
  /** The least and the largest width of the bank, from the outline out. */
  width: [0.3, 0.58],
  /** The lowest and the highest top of the bank at the skirt, below the stage top at y = 0. */
  top: [-0.36, -0.2],
} as const;

/**
 * Adds the snow at the foot of the stage: a soft slope of snow from the skirt down to the ground
 * of the square, with an uneven top and an uneven foot, as the wind piles it. Each corner takes
 * the light of a round slope, so the bank is soft, as the heaps of snow are. Only the sides of
 * the back have a bank: the cobbles meet the skirt at the front and at the two sides, as in
 * `town-target.webp`.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param outline The corners of the outline of the stage, x and z, counterclockwise from above.
 * @param floor The y of the ground of the square.
 * @param snow The linear color of the snow.
 * @param sides The sides of the outline with a bank, each by the index of its first corner.
 */
export function addSnowBanks(
  list: Triangles,
  bake: Bake,
  outline: readonly (readonly [number, number])[],
  floor: number,
  snow: Rgb,
  sides: readonly number[],
): void {
  const random = randomOf(2512);
  const count = outline.length;
  // The unit direction out of each side of the outline.
  const outs: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % count]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    outs.push([-(b[1] - a[1]) / length, (b[0] - a[0]) / length]);
  }
  // The cuts of the bank along the outline: at each corner, with the direction between its two
  // sides, and at even steps along each side.
  const cuts: { at: readonly [number, number]; out: readonly [number, number]; side: number }[] =
    [];
  for (let i = 0; i < count; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % count]!;
    const before = outs[(i + count - 1) % count]!;
    const out = outs[i]!;
    const mx = before[0] + out[0];
    const mz = before[1] + out[1];
    const scale = 2 / (mx * mx + mz * mz);
    cuts.push({ at: a, out: [mx * scale, mz * scale], side: i });
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(length / BANKS.step);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      cuts.push({ at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out, side: i });
    }
  }
  // Each cut has a point at the skirt, a point on the shoulder, a point on the slope, and a point at
  // the foot.
  const rings = cuts.map(({ at, out }) => {
    const width = BANKS.width[0] + (BANKS.width[1] - BANKS.width[0]) * random();
    const top = BANKS.top[0] + (BANKS.top[1] - BANKS.top[0]) * random();
    const shoulder = 0.2 + 0.12 * random();
    const middle = 0.55 + 0.15 * random();
    const point = (d: number, y: number): Vec3 => [at[0] + out[0] * d, y, at[1] + out[1] * d];
    const length = Math.hypot(out[0], out[1]);
    return {
      points: [
        point(-0.02, top),
        point(width * shoulder, top - 0.02 - 0.04 * random()),
        point(width * middle, floor + (top - floor) * (0.35 + 0.2 * random())),
        point(width, floor - 0.03),
      ] as const,
      out: [out[0] / length, out[1] / length] as const,
    };
  });
  // The normal of the round slope at each point: up at the skirt, and more out toward the foot.
  const leans = [0.1, 0.45, 0.9, 0.4];
  const colorAt = (ring: (typeof rings)[number], k: number): Rgb => {
    const lean = leans[k]!;
    const length = Math.hypot(lean, 1);
    const light = lightAt(bake, ring.points[k]!, [
      (ring.out[0] * lean) / length,
      1 / length,
      (ring.out[1] * lean) / length,
    ]);
    return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
  };
  for (let i = 0; i < rings.length; i++) {
    if (!sides.includes(cuts[i]!.side)) {
      continue;
    }
    const a = rings[i]!;
    const b = rings[(i + 1) % rings.length]!;
    for (let k = 0; k < 3; k++) {
      const a0 = a.points[k]!;
      const a1 = a.points[k + 1]!;
      const b0 = b.points[k]!;
      const b1 = b.points[k + 1]!;
      list.addColors(a0, a1, b1, colorAt(a, k), colorAt(a, k + 1), colorAt(b, k + 1));
      list.addColors(a0, b1, b0, colorAt(a, k), colorAt(b, k + 1), colorAt(b, k));
    }
  }
}

/**
 * The rim of snow on the edge of the top of the stage, as in `town-target.webp`: a thick round
 * bank along the outline.
 */
export const RIM = {
  /** The largest distance between two cuts of the rim along the outline. */
  step: 0.7,
  /**
   * The profile of the rim, from its outer foot over its round top to its inner foot: the
   * distance in from the outline, and the height above the top of the stage.
   */
  profile: [
    [-0.05, -0.04],
    [-0.075, 0.035],
    [-0.03, 0.095],
    [0.07, 0.125],
    [0.17, 0.105],
    [0.25, 0.05],
    [0.31, 0],
  ],
  /** The least and the largest factor of the height and of the width of the rim at a cut. */
  size: [0.82, 1.12],
} as const;

/**
 * Adds the rim of snow on the edge of the top of the stage: a round bank that follows the
 * outline, with a size of its own at each cut, as the wind piles it. Each corner takes the light
 * of the round bank, so the rim is soft.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param outline The corners of the outline of the stage, x and z, counterclockwise from above.
 * @param snow The linear color of the snow.
 * @param sides The sides of the outline with a rim, each by the index of its first corner.
 */
export function addSnowRim(
  list: Triangles,
  bake: Bake,
  outline: readonly (readonly [number, number])[],
  snow: Rgb,
  sides: readonly number[],
): void {
  const random = randomOf(1224);
  const count = outline.length;
  const outOf = (i: number): [number, number] => {
    const a = outline[(i + count) % count]!;
    const b = outline[(i + 1) % count]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    return [-(b[1] - a[1]) / length, (b[0] - a[0]) / length];
  };
  const { profile, step, size } = RIM;
  // A cut of the rim: the points of its profile, and the normal of the round bank at each point.
  const cutAt = (at: readonly [number, number], out: readonly [number, number]) => {
    const factor = size[0] + (size[1] - size[0]) * random();
    const length = Math.hypot(out[0], out[1]);
    const points = profile.map(([d, y]): Vec3 => {
      const reach = d < 0 ? d : d * factor;
      return [at[0] - out[0] * reach, y > 0 ? y * factor : y, at[1] - out[1] * reach];
    });
    const colors = profile.map((_, k): Rgb => {
      const [d0, y0] = profile[Math.max(0, k - 1)]!;
      const [d1, y1] = profile[Math.min(profile.length - 1, k + 1)]!;
      // The profile goes up and in, so its normal is its direction turned out and up.
      const [nOut, nUp] = [y1 - y0, d1 - d0];
      const l = Math.hypot(nOut, nUp) * length;
      const light = lightAt(bake, points[k]!, [
        (out[0] * nOut) / l,
        Math.max(0.2, (nUp * length) / l),
        (out[1] * nOut) / l,
      ]);
      return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
    });
    return { points, colors };
  };
  for (const side of sides) {
    const a = outline[side]!;
    const b = outline[(side + 1) % count]!;
    const out = outOf(side);
    // The cut at each end of the side takes the direction between its two sides, so that the rims
    // of two sides meet.
    const miter = (other: readonly [number, number]): [number, number] => {
      const scale = 1 / (1 + other[0] * out[0] + other[1] * out[1]);
      return [(other[0] + out[0]) * scale, (other[1] + out[1]) * scale];
    };
    const steps = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step);
    const cuts = [cutAt(a, miter(outOf(side - 1)))];
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      cuts.push(cutAt([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out));
    }
    cuts.push(cutAt(b, miter(outOf(side + 1))));
    for (let i = 0; i + 1 < cuts.length; i++) {
      const p = cuts[i]!;
      const q = cuts[i + 1]!;
      for (let k = 0; k + 1 < profile.length; k++) {
        list.addColors(
          p.points[k]!,
          q.points[k]!,
          q.points[k + 1]!,
          p.colors[k]!,
          q.colors[k]!,
          q.colors[k + 1]!,
        );
        list.addColors(
          p.points[k]!,
          q.points[k + 1]!,
          p.points[k + 1]!,
          p.colors[k]!,
          q.colors[k + 1]!,
          p.colors[k + 1]!,
        );
      }
    }
  }
}

/** The steps to the stage of the market: the number of steps, and the width and the depth of a step. */
export const STEPS = { count: 2, width: 1.05, depth: 0.3 } as const;

/**
 * Adds the wooden steps to the stage: blocks of boards that rise from the ground toward the top
 * of the stage, with snow on the ends of each tread.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param frame The frame of the steps: its middle is on the ground at the edge of the stage, and
 *   the steps go down along the frame.
 * @param rise The height of the top of the stage above the ground.
 * @param snow The linear color of the snow.
 * @returns The shade of the steps on the ground.
 */
export function addSteps(
  list: Triangles,
  bake: Bake,
  frame: PropFrame,
  rise: number,
  snow: Rgb,
): Shade {
  const { count, width, depth } = STEPS;
  const half = width / 2;
  for (let k = 0; k < count; k++) {
    const top = (rise * (count - k)) / (count + 1);
    const along: [number, number] = [k * depth, (k + 1) * depth];
    addBlock(list, bake, frame, [-half, half], [0, top - 0.035], along, PROP_COLORS.darkWood);
    addBlock(
      list,
      bake,
      frame,
      [-half - 0.02, half + 0.02],
      [top - 0.035, top],
      along,
      PROP_COLORS.wood,
    );
    // The snow stays on the two ends of the tread, where no foot steps.
    for (const sign of [-1, 1]) {
      const end: [number, number] =
        sign < 0 ? [-half - 0.02, -half + 0.2] : [half - 0.24, half + 0.02];
      addBlock(list, bake, frame, end, [top, top + 0.03], [along[0] + 0.02, along[1] - 0.01], snow);
    }
  }
  return {
    at: onProp(frame, 0, 0, (count * depth) / 2),
    half: [half, (count * depth) / 2],
    turn: frame.turn,
    reach: 0.3,
    strength: 0.5,
    anchor: null,
  };
}
