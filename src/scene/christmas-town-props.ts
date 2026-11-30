import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addBox, lightAt, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake, Bulb, Triangles } from './christmas-town-mesh.ts';
import { roundShade } from './christmas-town-shade.ts';
import type { Shade } from './christmas-town-shade.ts';

/**
 * The small props of the square of the Christmas town (design 4.5, venues): heaps of snow, a sled
 * with gifts, barrels, a pile of logs, a bench, a garland on the curb of the pond, the snow banks
 * and the reeds around the pond, and the footprints in the snow. The values are in meters.
 */

/** The colors of the props, in linear values. */
export const PROP_COLORS = {
  wood: [0.2, 0.1, 0.045],
  darkWood: [0.085, 0.04, 0.02],
  bark: [0.07, 0.045, 0.03],
  cut: [0.42, 0.28, 0.14],
  iron: [0.02, 0.02, 0.025],
  fir: [0.02, 0.07, 0.035],
  bow: [0.5, 0.02, 0.02],
  sledRed: [0.36, 0.03, 0.02],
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
 * Adds a heap of snow: a low dome with an uneven outline, as a heap that a shovel made. Each corner
 * takes the light of the round dome, so the heap is soft, with no hard faces.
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
  const sides = 8;
  const turn = random() * Math.PI * 2;
  const top: Vec3 = [
    at[0] + (random() - 0.5) * radius * 0.3,
    at[1] + height,
    at[2] + (random() - 0.5) * radius * 0.3,
  ];
  const ring = (share: number, y: number): Vec3[] => {
    const points: Vec3[] = [];
    for (let k = 0; k < sides; k++) {
      const a = turn + (k / sides) * Math.PI * 2;
      const r = radius * share * (0.82 + 0.36 * random());
      points.push([at[0] + Math.cos(a) * r, at[1] + y, at[2] + Math.sin(a) * r]);
    }
    return points;
  };
  // The color of a corner: the snow in the light of a dome that is flat at its top.
  const colorAt = (p: Vec3): Rgb => {
    const dx = (p[0] - at[0]) / radius;
    const dz = (p[2] - at[2]) / radius;
    const l = Math.hypot(dx, 1.3, dz);
    const light = lightAt(bake, p, [dx / l, 1.3 / l, dz / l]);
    return [snow[0] * light[0], snow[1] * light[1], snow[2] * light[2]];
  };
  const face = (a: Vec3, b: Vec3, c: Vec3): void => {
    list.addColors(a, b, c, colorAt(a), colorAt(b), colorAt(c));
  };
  const inner = ring(0.55, height * 0.72);
  const outer = ring(1, -0.04);
  for (let k = 0; k < sides; k++) {
    const j = (k + 1) % sides;
    face(top, inner[j]!, inner[k]!);
    face(inner[k]!, inner[j]!, outer[j]!);
    face(inner[k]!, outer[j]!, outer[k]!);
  }
}

/**
 * Adds a barrel of dark staves with a cap of snow.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of its foot.
 * @param radius The radius of its ends.
 * @param height The height of the barrel.
 * @param snow The linear color of the snow.
 * @returns The shade of the barrel on the ground.
 */
export function addBarrel(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  radius: number,
  height: number,
  snow: Rgb,
): Shade {
  const sides = 8;
  const rings: readonly (readonly [number, number])[] = [
    [0, 1],
    [0.5, 1.14],
    [1, 1],
  ];
  const point = (ring: readonly [number, number], k: number): Vec3 => {
    const a = (k / sides) * Math.PI * 2;
    return [
      at[0] + Math.cos(a) * radius * ring[1],
      at[1] + height * ring[0],
      at[2] + Math.sin(a) * radius * ring[1],
    ];
  };
  for (let k = 0; k < sides; k++) {
    const stave = mix(PROP_COLORS.wood, PROP_COLORS.darkWood, k % 2 === 0 ? 0.15 : 0.55);
    for (let i = 0; i + 1 < rings.length; i++) {
      const p0 = point(rings[i]!, k);
      const p1 = point(rings[i]!, k + 1);
      const q0 = point(rings[i + 1]!, k);
      const q1 = point(rings[i + 1]!, k + 1);
      list.lit(bake, p0, q1, p1, stave);
      list.lit(bake, p0, q0, q1, stave);
    }
    const cap: Vec3 = [at[0], at[1] + height + radius * 0.3, at[2]];
    list.lit(bake, point(rings[2]!, k), cap, point(rings[2]!, k + 1), snow);
  }
  return roundShade(at, radius * 1.9, 0.5);
}

/**
 * Adds a wooden sled with two gifts on it: two runners with struts, a deck of painted boards, and
 * a curl at the front of each runner.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param frame The frame of the sled. Its front points along the frame.
 * @param gifts The color of each gift and of its ribbon.
 * @returns The shade of the sled on the ground.
 */
export function addSled(
  list: Triangles,
  bake: Bake,
  frame: PropFrame,
  gifts: readonly (readonly [Rgb, Rgb])[],
): Shade {
  const half = 0.26;
  const deck = 0.24;
  for (const sign of [-1, 1]) {
    const u = sign * half;
    addBlock(
      list,
      bake,
      frame,
      [u - 0.02, u + 0.02],
      [0, 0.04],
      [-0.62, 0.55],
      PROP_COLORS.darkWood,
    );
    // The curl of the runner: it rises at the front to the deck.
    const at = (y: number, d: number, w: number): Vec3 => onProp(frame, u + w, y, d);
    for (const w of [-0.02, 0.02]) {
      list.lit(bake, at(0, 0.55, w), at(0.04, 0.55, w), at(deck, 0.82, w), PROP_COLORS.darkWood);
      list.lit(bake, at(0.04, 0.55, w), at(0, 0.55, w), at(deck, 0.82, w), PROP_COLORS.darkWood);
    }
    for (const d of [-0.42, 0.3]) {
      addBlock(
        list,
        bake,
        frame,
        [u - 0.02, u + 0.02],
        [0.04, deck],
        [d - 0.02, d + 0.02],
        PROP_COLORS.darkWood,
      );
    }
  }
  addBlock(
    list,
    bake,
    frame,
    [-half - 0.04, half + 0.04],
    [deck, deck + 0.035],
    [-0.6, 0.5],
    PROP_COLORS.sledRed,
  );
  for (const [k, colors] of gifts.entries()) {
    const size = 0.34 - k * 0.08;
    const middle = onProp(frame, k === 0 ? -0.04 : 0.05, deck + 0.035, k === 0 ? -0.3 : 0.16);
    addBox(list, bake, middle, [size, size * 0.8, size], frame.turn + 0.3 + k * 0.8, colors);
  }
  return {
    at: frame.at,
    half: [half, 0.6],
    turn: frame.turn,
    reach: 0.3,
    strength: 0.5,
    anchor: null,
  };
}

/**
 * Adds a pile of logs for the fires of the town, with snow on its top row.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param frame The frame of the pile. The logs lie along the frame.
 * @param snow The linear color of the snow.
 * @returns The shade of the pile on the ground.
 */
export function addLogPile(list: Triangles, bake: Bake, frame: PropFrame, snow: Rgb): Shade {
  const radius = 0.11;
  const length = 0.95;
  const sides = 5;
  const random = randomOf(4711);
  const rows = [4, 3, 2];
  for (const [row, count] of rows.entries()) {
    for (let k = 0; k < count; k++) {
      const u = (k - (count - 1) / 2) * radius * 2.05;
      const y = radius + row * radius * 1.78;
      const slip = (random() - 0.5) * 0.12;
      const turn = random() * Math.PI;
      const point = (i: number, d: number): Vec3 => {
        const a = turn + (i / sides) * Math.PI * 2;
        return onProp(frame, u + Math.cos(a) * radius, y + Math.sin(a) * radius, d + slip);
      };
      const top = row === rows.length - 1;
      for (let i = 0; i < sides; i++) {
        const up = Math.sin(turn + ((i + 0.5) / sides) * Math.PI * 2) > 0.4;
        const bark = top && up ? snow : mix(PROP_COLORS.bark, PROP_COLORS.darkWood, random() * 0.6);
        list.lit(
          bake,
          point(i, -length / 2),
          point(i + 1, -length / 2),
          point(i + 1, length / 2),
          bark,
        );
        list.lit(bake, point(i, -length / 2), point(i + 1, length / 2), point(i, length / 2), bark);
        for (const end of [-1, 1]) {
          const d = (end * length) / 2;
          const middle = onProp(frame, u, y, d + slip);
          const [p, q] = end > 0 ? [point(i, d), point(i + 1, d)] : [point(i + 1, d), point(i, d)];
          list.lit(bake, middle, p, q, PROP_COLORS.cut);
        }
      }
    }
  }
  return {
    at: frame.at,
    half: [radius * 4.2, length / 2],
    turn: frame.turn,
    reach: 0.35,
    strength: 0.5,
    anchor: null,
  };
}

/**
 * Adds a wooden bench with a back, with snow on its seat.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param frame The frame of the bench. A person on the bench looks along the frame.
 * @param snow The linear color of the snow.
 * @returns The shade of the bench on the ground.
 */
export function addBench(list: Triangles, bake: Bake, frame: PropFrame, snow: Rgb): Shade {
  const half = 0.8;
  for (const sign of [-1, 1]) {
    const u = sign * (half - 0.12);
    addBlock(list, bake, frame, [u - 0.03, u + 0.03], [0, 0.42], [0.1, 0.16], PROP_COLORS.iron);
    addBlock(list, bake, frame, [u - 0.03, u + 0.03], [0, 0.95], [-0.2, -0.14], PROP_COLORS.iron);
  }
  addBlock(list, bake, frame, [-half, half], [0.42, 0.47], [-0.2, 0.2], PROP_COLORS.wood);
  addBlock(list, bake, frame, [-half + 0.06, half - 0.1], [0.47, 0.55], [-0.13, 0.18], snow);
  addBlock(list, bake, frame, [-half, half], [0.62, 0.74], [-0.2, -0.16], PROP_COLORS.wood);
  addBlock(list, bake, frame, [-half, half], [0.8, 0.92], [-0.2, -0.16], PROP_COLORS.wood, snow);
  return {
    at: frame.at,
    half: [half, 0.2],
    turn: frame.turn,
    reach: 0.3,
    strength: 0.45,
    anchor: null,
  };
}

/** The garland on the front of the stage: a rope of fir that hangs in swags, with bows and lights. */
export const GARLAND = {
  /** The largest length of one swag. */
  swag: 1.5,
  /** The sag of the middle of a swag below its pegs. */
  sag: 0.11,
  /** The radius of the rope of fir. */
  radius: 0.055,
  /** The number of parts of the rope of one swag. */
  parts: 5,
  /** The number of lights of one swag. */
  lights: 5,
  /** The linear color of a light. */
  light: [4.6, 3, 1.3],
  /** The size of a light. */
  lightSize: 0.14,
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

/**
 * Gives the footprints of a walk through the snow: a small dark hollow for each step, left and
 * right of the line of the walk in turn.
 *
 * @param from The start of the walk on the ground.
 * @param to The end of the walk.
 * @param seed The seed of the small errors of the steps.
 * @returns The shade of each footprint.
 */
export function footprints(from: Vec3, to: Vec3, seed: number): Shade[] {
  const random = randomOf(seed);
  const length = Math.hypot(to[0] - from[0], to[2] - from[2]);
  const steps = Math.floor(length / 0.62);
  const turn = Math.atan2(-(to[0] - from[0]), to[2] - from[2]);
  const shades: Shade[] = [];
  for (let k = 0; k < steps; k++) {
    const t = (k + 0.5) / steps;
    const side = (k % 2 === 0 ? 1 : -1) * 0.13;
    const at: Vec3 = [
      from[0] + (to[0] - from[0]) * t + Math.cos(turn) * side + (random() - 0.5) * 0.08,
      from[1],
      from[2] + (to[2] - from[2]) * t + Math.sin(turn) * side + (random() - 0.5) * 0.08,
    ];
    shades.push({
      at,
      half: [0.035, 0.09],
      turn: turn + (random() - 0.5) * 0.3,
      reach: 0.06,
      strength: 0.55,
      anchor: null,
    });
  }
  return shades;
}

/** The snow banks against the outside of the curb of the pond. */
export const BANKS = {
  /** The largest distance between two cuts of the bank along the outline. */
  step: 0.6,
  /** The least and the largest width of the bank, from the outline out. */
  width: [0.55, 0.9],
  /** The lowest and the highest top of the bank at the curb, below the ice at y = 0. */
  top: [-0.17, -0.05],
} as const;

/**
 * Adds the snow banks around the pond: a slope of snow from the curb down to the ground of the
 * square, with an uneven top and an uneven foot. Each corner takes the light of a round slope, so
 * the bank is soft, as the heaps of snow are.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param outline The corners of the outline of the stage, x and z, counterclockwise from above.
 * @param floor The y of the ground of the square.
 * @param snow The linear color of the snow.
 */
export function addSnowBanks(
  list: Triangles,
  bake: Bake,
  outline: readonly (readonly [number, number])[],
  floor: number,
  snow: Rgb,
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
  const cuts: { at: readonly [number, number]; out: readonly [number, number] }[] = [];
  for (let i = 0; i < count; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % count]!;
    const before = outs[(i + count - 1) % count]!;
    const out = outs[i]!;
    const mx = before[0] + out[0];
    const mz = before[1] + out[1];
    const scale = 2 / (mx * mx + mz * mz);
    cuts.push({ at: a, out: [mx * scale, mz * scale] });
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.ceil(length / BANKS.step);
    for (let k = 1; k < steps; k++) {
      const t = k / steps;
      cuts.push({ at: [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], out });
    }
  }
  // Each cut has a point at the curb, a point on the shoulder, a point on the slope, and a point at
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
  // The normal of the round slope at each point: up at the curb, and more out toward the foot.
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
 * Adds a clump of dry reeds, as at the shore of a pond: thin leaning stalks, some with a dark
 * seed head. Each stalk is two crossed blades, so that it shows from each side.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of the clump on the ground.
 * @param count The number of stalks.
 * @param seed The seed of the clump.
 */
export function addReeds(list: Triangles, bake: Bake, at: Vec3, count: number, seed: number): void {
  const random = randomOf(seed);
  const straw: Rgb = [0.34, 0.25, 0.11];
  const head: Rgb = [0.09, 0.05, 0.025];
  for (let k = 0; k < count; k++) {
    const turn = random() * Math.PI * 2;
    const spread = 0.22 * Math.sqrt(random());
    const x = at[0] + Math.cos(turn) * spread;
    const z = at[2] + Math.sin(turn) * spread;
    const height = 0.55 + 0.6 * random();
    const lean = 0.22 * random();
    const leanTurn = random() * Math.PI * 2;
    const top: Vec3 = [
      x + Math.cos(leanTurn) * lean * height,
      at[1] + height,
      z + Math.sin(leanTurn) * lean * height,
    ];
    const hasHead = random() < 0.6;
    const width = 0.012;
    for (const side of [0, Math.PI / 2]) {
      const dx = Math.cos(leanTurn + side) * width;
      const dz = Math.sin(leanTurn + side) * width;
      const low0: Vec3 = [x - dx, at[1], z - dz];
      const low1: Vec3 = [x + dx, at[1], z + dz];
      list.lit(bake, low0, low1, top, straw);
      list.lit(bake, low1, low0, top, straw);
      if (hasHead) {
        // The seed head: a thicker dark part below the tip.
        const part = (t: number, w: number): Vec3 => [
          x + (top[0] - x) * t + (dx / width) * w,
          at[1] + height * t,
          z + (top[2] - z) * t + (dz / width) * w,
        ];
        list.lit(bake, part(0.72, -0.028), part(0.72, 0.028), part(0.95, 0), head);
        list.lit(bake, part(0.72, 0.028), part(0.72, -0.028), part(0.95, 0), head);
      }
    }
  }
}
