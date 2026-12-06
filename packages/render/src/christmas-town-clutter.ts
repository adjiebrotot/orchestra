import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { addCap, addSnowRun } from './christmas-town-caps.ts';
import type { Bake, Triangles } from './christmas-town-mesh.ts';

/**
 * The small clutter of the market of the Christmas town (design 4.5, venues): barrels and crates
 * that stand at the ends of the rows of stalls. Each one carries a cap of snow on its top. The
 * values are in meters.
 */

/** The colors of the clutter, in linear values. */
const CLUTTER_COLORS = {
  stave: [0.17, 0.085, 0.04],
  hoop: [0.03, 0.028, 0.03],
  crate: [0.2, 0.105, 0.05],
  slat: [0.11, 0.055, 0.028],
} as const satisfies Record<string, Rgb>;

/** The number of staves of a barrel. */
const BARREL_SIDES = 10;

/**
 * Adds a barrel with a cap of snow: a bulging faceted body of staves with two iron hoops, and a
 * lid.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of the foot of the barrel.
 * @param radius The radius at the belly.
 * @param height The height of the barrel.
 * @param seed The seed of the cap.
 * @param snow The linear color of the snow.
 */
export function addBarrel(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  radius: number,
  height: number,
  seed: number,
  snow: Rgb,
): void {
  const random = mulberry32(seed);
  const turn = random() * Math.PI;
  // The rings of the body, each a share of the height and a share of the radius.
  const rings: readonly (readonly [number, number])[] = [
    [0, 0.84],
    [0.1, 0.93],
    [0.2, 0.97],
    [0.5, 1],
    [0.8, 0.97],
    [0.9, 0.93],
    [1, 0.84],
  ];
  const ring = (k: number, i: number): Vec3 => {
    const [up, share] = rings[k]!;
    const a = turn + (i / BARREL_SIDES) * Math.PI * 2;
    return [
      at[0] + Math.cos(a) * radius * share,
      at[1] + up * height,
      at[2] + Math.sin(a) * radius * share,
    ];
  };
  for (let k = 0; k + 1 < rings.length; k++) {
    // The hoops are the second and the fifth band.
    const hoop = k === 1 || k === 4;
    for (let i = 0; i < BARREL_SIDES; i++) {
      const p0 = ring(k, i);
      const p1 = ring(k, i + 1);
      const q0 = ring(k + 1, i);
      const q1 = ring(k + 1, i + 1);
      const shade = 0.85 + (0.3 * ((i * 7 + 3) % 5)) / 5;
      const base = hoop ? CLUTTER_COLORS.hoop : CLUTTER_COLORS.stave;
      const tint: Rgb = hoop ? base : [base[0] * shade, base[1] * shade, base[2] * shade];
      list.lit(bake, p0, q1, p1, tint);
      list.lit(bake, p0, q0, q1, tint);
    }
  }
  const top: Vec3 = [at[0], at[1] + height, at[2]];
  for (let i = 0; i < BARREL_SIDES; i++) {
    list.lit(
      bake,
      ring(rings.length - 1, i + 1),
      ring(rings.length - 1, i),
      top,
      CLUTTER_COLORS.stave,
    );
  }
  addCap(list, bake, top, [radius * 0.78, radius * 0.78], height * 0.2, 0, seed + 1, snow, 2.4);
}

/**
 * Adds a crate with a cap of snow: a box of boards with a darker frame at its corners.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of the foot of the crate.
 * @param size The width, the height, and the depth.
 * @param turn The turn about the up axis, in radians.
 * @param seed The seed of the cap.
 * @param snow The linear color of the snow.
 */
export function addCrate(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  size: Vec3,
  turn: number,
  seed: number,
  snow: Rgb,
): void {
  const [w, h, d] = size;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const on = (x: number, y: number, z: number): Vec3 => [
    at[0] + x * cos - z * sin,
    at[1] + y,
    at[2] + x * sin + z * cos,
  ];
  const quad = (p: Vec3, q: Vec3, r: Vec3, s: Vec3, color: Rgb): void => {
    list.lit(bake, p, q, r, color);
    list.lit(bake, p, r, s, color);
  };
  const hw = w / 2;
  const hd = d / 2;
  for (const [ax, az, bx, bz] of [
    [-hw, hd, hw, hd],
    [hw, hd, hw, -hd],
    [hw, -hd, -hw, -hd],
    [-hw, -hd, -hw, hd],
  ] as const) {
    quad(on(ax, 0, az), on(bx, 0, bz), on(bx, h, bz), on(ax, h, az), CLUTTER_COLORS.crate);
    // A slat across the middle of each side, and a rim at its top.
    const mid = (t: number, y: number): Vec3 => on(ax + (bx - ax) * t, y, az + (bz - az) * t);
    quad(
      mid(0.04, h * 0.42),
      mid(0.96, h * 0.42),
      mid(0.96, h * 0.52),
      mid(0.04, h * 0.52),
      CLUTTER_COLORS.slat,
    );
    quad(mid(0, h - 0.04), mid(1, h - 0.04), mid(1, h), mid(0, h), CLUTTER_COLORS.slat);
  }
  quad(on(-hw, h, hd), on(hw, h, hd), on(hw, h, -hd), on(-hw, h, -hd), CLUTTER_COLORS.crate);
  addCap(list, bake, on(0, h, 0), [hw * 0.9, hd * 0.9], h * 0.26, turn, seed, snow, 3.4);
}

/**
 * Adds a plain box of one color, from its foot.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param at The middle of the foot of the box.
 * @param size The width, the height, and the depth.
 * @param turn The turn about the up axis, in radians.
 * @param color The linear color.
 */
function addSlab(
  list: Triangles,
  bake: Bake,
  at: Vec3,
  size: Vec3,
  turn: number,
  color: Rgb,
): void {
  const [w, h, d] = size;
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const on = (x: number, y: number, z: number): Vec3 => [
    at[0] + x * cos - z * sin,
    at[1] + y,
    at[2] + x * sin + z * cos,
  ];
  const quad = (p: Vec3, q: Vec3, r: Vec3, s: Vec3): void => {
    list.lit(bake, p, q, r, color);
    list.lit(bake, p, r, s, color);
  };
  const hw = w / 2;
  const hd = d / 2;
  quad(on(-hw, 0, hd), on(hw, 0, hd), on(hw, h, hd), on(-hw, h, hd));
  quad(on(hw, 0, hd), on(hw, 0, -hd), on(hw, h, -hd), on(hw, h, hd));
  quad(on(hw, 0, -hd), on(-hw, 0, -hd), on(-hw, h, -hd), on(hw, h, -hd));
  quad(on(-hw, 0, -hd), on(-hw, 0, hd), on(-hw, h, hd), on(-hw, h, -hd));
  quad(on(-hw, h, hd), on(hw, h, hd), on(hw, h, -hd), on(-hw, h, -hd));
}

/**
 * Adds a low fence of posts and two rails, with a run of snow on its top rail and a cap of snow on
 * each post.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param from The foot of the first post.
 * @param to The foot of the last post.
 * @param seed The seed of the snow.
 * @param snow The linear color of the snow.
 */
export function addFence(
  list: Triangles,
  bake: Bake,
  from: Vec3,
  to: Vec3,
  seed: number,
  snow: Rgb,
): void {
  const random = mulberry32(seed);
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const length = Math.hypot(dx, dz);
  const turn = Math.atan2(dz, dx);
  const count = Math.max(2, Math.ceil(length / 0.7));
  const post = 0.075;
  const at = (t: number, y: number): Vec3 => [from[0] + dx * t, from[1] + y, from[2] + dz * t];
  for (let i = 0; i <= count; i++) {
    const height = 0.74 + 0.05 * random();
    addSlab(
      list,
      bake,
      at(i / count, 0),
      [post, height, post],
      turn + 0.05 * (random() - 0.5),
      CLUTTER_COLORS.stave,
    );
    addCap(
      list,
      bake,
      at(i / count, height),
      [post * 0.8, post * 0.8],
      0.04 + 0.02 * random(),
      0,
      seed + i,
      snow,
      2.6,
    );
  }
  for (const y of [0.26, 0.55]) {
    addSlab(list, bake, at(0.5, y), [length, 0.055, 0.035], turn, CLUTTER_COLORS.crate);
  }
  addSnowRun(list, bake, at(0.02, 0.61), at(0.98, 0.61), 0.05, 0.045, seed + 99, snow, 0.2);
}
