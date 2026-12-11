import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { SURFACES, lightAt } from './christmas-town-mesh.ts';
import { mix } from '../venue-mesh.ts';
import type { Bake, Bulb, Triangles } from './christmas-town-mesh.ts';
import { addCap } from './christmas-town-caps.ts';
import type { Shade } from './christmas-town-shade.ts';

/**
 * The small props of the square of the Christmas town (design 4.5, venues): heaps of snow,
 * bushes under snow, the garland on the stage, the snow at the foot of the stage, and the steps
 * to the stage. The values are in meters.
 */

/** In linear values. */
const PROP_COLORS = {
  wood: [0.2, 0.1, 0.045],
  darkWood: [0.085, 0.04, 0.02],
  fir: [0.02, 0.07, 0.035],
  bush: [0.035, 0.11, 0.045],
  bow: [0.5, 0.02, 0.02],
} as const satisfies Record<string, Rgb>;

interface PropFrame {
  readonly at: Vec3;
  /** The turn about the up axis, in radians. At 0, the length of the prop goes along z. */
  readonly turn: number;
}

function onProp(frame: PropFrame, u: number, y: number, d: number): Vec3 {
  const cos = Math.cos(frame.turn);
  const sin = Math.sin(frame.turn);
  return [frame.at[0] + u * cos - d * sin, frame.at[1] + y, frame.at[2] + u * sin + d * cos];
}

const MOUND = { sides: 12, rings: 4 } as const;

function addBlock(
  list: Triangles,
  bake: Bake,
  frame: PropFrame,
  across: readonly [number, number],
  up: readonly [number, number],
  along: readonly [number, number],
  color: Rgb,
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
  face(at(u0, y1, d1), at(u1, y1, d1), at(u1, y1, d0), at(u0, y1, d0), color);
  face(at(u0, y0, d0), at(u1, y0, d0), at(u1, y0, d1), at(u0, y0, d1), color);
}

/** `at` is the middle on the ground, and `snow` is in linear values. */
export function addMound(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  radius: number,
  height: number,
  seed: number,
  snow: Rgb,
): void {
  const random = mulberry32(seed);
  const { sides, rings } = MOUND;
  const turn = random() * Math.PI * 2;
  const reach = Array.from({ length: sides }, () => 0.92 + 0.16 * random());
  const top: Vec3 = [at[0], at[1] + height, at[2]];
  const ring = (step: number): Vec3[] => {
    const lean = (step / rings) * (Math.PI / 2);
    return reach.map((share, k): Vec3 => {
      const a = turn + ((k + (step % 2) * 0.5) / sides) * Math.PI * 2;
      const r = radius * share * Math.sin(lean);
      const y = step === rings ? -0.04 : height * Math.cos(lean);
      return [at[0] + Math.cos(a) * r, at[1] + y, at[2] + Math.sin(a) * r];
    });
  };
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

/** `at` is the middle of the foot, and `snow` is in linear values. */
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

const GARLAND = {
  /** The largest length of one swag. */
  swag: 1.5,
  sag: 0.13,
  radius: 0.055,
  /** The number of parts of the rope of one swag. */
  parts: 5,
  /** The number of lights of one swag. */
  lights: 3,
  /** In linear values. */
  light: [4.4, 2.7, 1.05],
  lightSize: 0.16,
} as const;

/** `out` is the unit direction out of the skirt on the floor. */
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
  const random = mulberry32(Math.floor(from[0] * 31 + to[2] * 17 + 977));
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

const BANKS = {
  /** The largest distance between two cuts of the bank along the outline. */
  step: 0.6,
  width: [0.3, 0.58],
  /** The lowest and the highest top of the bank at the skirt, below the stage top at y = 0. */
  top: [-0.36, -0.2],
} as const;

/**
 * Adds the snow banks at the foot of the stage. Only the back sides have a bank, as in
 * `town-target.webp`. `outline` holds the corners (x and z, counterclockwise from above), `snow`
 * is in linear values, and `sides` holds the index of the first corner of each side with a bank.
 */
export function addSnowBanks(
  list: Triangles,
  bake: Bake,
  outline: readonly (readonly [number, number])[],
  floor: number,
  snow: Rgb,
  sides: readonly number[],
): void {
  const random = mulberry32(2512);
  const count = outline.length;
  const outs: [number, number][] = [];
  for (let i = 0; i < count; i++) {
    const a = outline[i]!;
    const b = outline[(i + 1) % count]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    outs.push([-(b[1] - a[1]) / length, (b[0] - a[0]) / length]);
  }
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
 * Each row of `profile` is the distance from the middle as a part of the radius, the height above
 * the snow of the tread, and the shade of the snow. The floor is a little above the tread and the
 * lip is higher, so that the print reads as a dent with a raised, lit rim.
 */
const PRINT = {
  profile: [
    [0, 0.0012, 0.66],
    [0.5, 0.0016, 0.74],
    [0.78, 0.0046, 0.88],
    [1, 0.0068, 1.04],
    [1.3, 0.0008, 1],
  ],
  sides: 12,
  /** How much a slope of the profile tilts the normal of a corner. */
  tilt: 18,
} as const;

interface PrintCorner {
  readonly point: Vec3;
  readonly color: Rgb;
}

function addBootPrint(
  list: Triangles,
  bake: Bake,
  frame: PropFrame,
  at: readonly [number, number],
  radius: readonly [number, number],
  top: number,
  snow: Rgb,
): void {
  const { profile, sides, tilt } = PRINT;
  const corner = (ring: number, k: number): PrintCorner => {
    const [share, height, shade] = profile[ring]!;
    const a = (k / sides) * Math.PI * 2;
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    const point = onProp(
      frame,
      at[0] + cos * share * radius[0],
      top + height,
      at[1] + sin * share * radius[1],
    );
    const before = profile[Math.max(0, ring - 1)]!;
    const after = profile[Math.min(profile.length - 1, ring + 1)]!;
    const slope =
      (after[1] - before[1]) / Math.max(1e-6, (after[0] - before[0]) * Math.min(...radius));
    const lean = -slope * tilt;
    const l = Math.hypot(lean, 1);
    // The normal leans away from the rising side, in the frame of the steps.
    const normal = onProp(
      { at: [0, 0, 0], turn: frame.turn },
      (cos * lean) / l,
      0,
      (sin * lean) / l,
    );
    const light = lightAt(bake, point, [normal[0], 1 / l, normal[2]]);
    return {
      point,
      color: [snow[0] * light[0] * shade, snow[1] * light[1] * shade, snow[2] * light[2] * shade],
    };
  };
  list.withSurface(SURFACES.snow, () => {
    for (let ring = 0; ring + 1 < profile.length; ring++) {
      for (let k = 0; k < sides; k++) {
        const a = corner(ring, k);
        const b = corner(ring, (k + 1) % sides);
        const c = corner(ring + 1, (k + 1) % sides);
        const d = corner(ring + 1, k);
        list.addColors(a.point, c.point, d.point, a.color, c.color, d.color);
        if (ring > 0) {
          list.addColors(a.point, b.point, c.point, a.color, b.color, c.color);
        }
      }
    }
  });
}

const STEPS = { count: 2, width: 1.05, depth: 0.3 } as const;

/**
 * `frame` has its middle on the ground at the edge of the stage, with the steps going down along
 * it. `rise` is the height of the stage top above the ground, and `snow` is in linear values.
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
    const middle = (along[0] + along[1]) / 2;
    list.withSurface(SURFACES.snow, () => {
      addBlock(
        list,
        bake,
        frame,
        [-half - 0.01, half + 0.01],
        [top, top + 0.014],
        [along[0] + 0.015, along[1] - 0.01],
        snow,
      );
      for (const sign of [-1, 1]) {
        addCap(
          list,
          bake,
          onProp(frame, sign * (half - 0.15), top + 0.012, middle),
          [0.16, depth * 0.42],
          0.05 + 0.02 * ((k + (sign > 0 ? 1 : 0)) % 2),
          frame.turn,
          2400 + k * 7 + (sign > 0 ? 3 : 0),
          snow,
          3.2,
        );
      }
    });
    const side = k % 2 === 0 ? -1 : 1;
    addBootPrint(list, bake, frame, [side * 0.07, middle + 0.07], [0.05, 0.05], top + 0.014, snow);
    addBootPrint(
      list,
      bake,
      frame,
      [side * 0.07, middle - 0.04],
      [0.065, 0.085],
      top + 0.014,
      snow,
    );
  }
  return {
    at: onProp(frame, 0, 0, (count * depth) / 2),
    half: [half, (count * depth) / 2],
    turn: frame.turn,
    reach: 0.3,
    strength: 0.5,
  };
}
