import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';

/**
 * The mesh helpers of the Christmas town (design 4.5, venues): flat triangles with a baked light
 * in their vertex colors, the bake of the light, and small parts that the town and its buildings
 * share, such as balls and boxes.
 */

/** The light of the blue violet dusk sky on each surface that faces up, in linear values. */
export const SKY_LIGHT: Rgb = [0.034, 0.04, 0.09];

/**
 * The moon of the town. Its light gives each roof, wall, and hill a light side and a blue side in
 * shade.
 */
export const MOON = {
  /** The unit direction toward the moon: at the back right, 30° above the horizon. */
  direction: [0.6218, 0.5015, -0.6018],
  /** The light of the moon on a surface that faces it, in linear values. */
  light: [0.044, 0.05, 0.085],
} as const satisfies { direction: Vec3; light: Rgb };

/**
 * The kinds of surface of the buildings. Each vertex holds its kind in the attribute `surface`,
 * and the shader of the buildings draws the pattern of the kind in world space.
 */
export const SURFACES = {
  /** A light, a trim, a beam, or snow: the shader keeps the baked color. */
  plain: 0,
  /** Old lime plaster: a soft mottle, rain streaks, and grime on the lowest meter of a wall. */
  plaster: 1,
  /** Wooden boards that overlap, in horizontal lines. */
  boards: 2,
  /** Dressed stone: courses of blocks with staggered joints and a tone for each block. */
  stone: 3,
  /** Brick in a running bond, with light mortar joints. */
  brick: 4,
  /**
   * Clay tiles in rows under snow. The color of the vertex holds the light alone, and the shader
   * gives the tiles, the snow, and a dark underside.
   */
  roof: 5,
  /** Upright planks, such as the leaves of a door or of a shutter. */
  planks: 6,
  /**
   * Snow on a heap, a bank, the rim of the stage, or a snowman. The color of the vertex holds
   * the light alone, and the shader adds the grain of the snow and the sheen of the sky.
   */
  snow: 7,
} as const;

/** A kind of surface of {@link SURFACES}. */
export type Surface = (typeof SURFACES)[keyof typeof SURFACES];

/**
 * A seeded random source (mulberry32), so that each build gives the same town.
 *
 * @param seed The seed.
 * @returns A function that gives a number from 0 to 1.
 */
export function randomOf(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A light of the town that the bake adds: its place, its color, and its reach in meters. */
export interface BakeLight {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly reach: number;
}

/** The lights of the bake of one town. */
export interface Bake {
  readonly lights: readonly BakeLight[];
}

/**
 * The reach of a bake light in parts of its own reach. With the squared falloff of
 * {@link lightAt}, a farther light adds less than 1/4000 of its color, so the bake skips it.
 */
const BAKE_CUTOFF = 8;

/** The side of a cell of the cache of the near lights of a bake, in meters. */
const BAKE_CELL = 3;

/** The lights of each bake that reach each cell of a grid ({@link lightsNear}). */
const nearCells = new WeakMap<Bake, Map<number, readonly BakeLight[]>>();

/**
 * Gives the lights of a bake that reach the cell of a point. The first call for a cell filters the
 * lights, and the next calls read the cache, so that the bake of a town with hundreds of lights
 * reads only the few lights near each point.
 *
 * @param bake The lights of the bake.
 * @param p The point.
 * @returns The lights that reach the cell of the point.
 */
function lightsNear(bake: Bake, p: Vec3): readonly BakeLight[] {
  let cells = nearCells.get(bake);
  if (!cells) {
    cells = new Map();
    nearCells.set(bake, cells);
  }
  const i = Math.floor(p[0] / BAKE_CELL);
  const j = Math.floor(p[1] / BAKE_CELL);
  const k = Math.floor(p[2] / BAKE_CELL);
  const key = ((i + 512) * 1024 + (j + 512)) * 1024 + (k + 512);
  let lights = cells.get(key);
  if (!lights) {
    const x = (i + 0.5) * BAKE_CELL;
    const y = (j + 0.5) * BAKE_CELL;
    const z = (k + 0.5) * BAKE_CELL;
    const radius = (BAKE_CELL * Math.sqrt(3)) / 2;
    lights = bake.lights.filter(
      (light) =>
        Math.hypot(light.at[0] - x, light.at[1] - y, light.at[2] - z) - radius <
        light.reach * BAKE_CUTOFF,
    );
    cells.set(key, lights);
  }
  return lights;
}

/**
 * Gives the baked light at a point of a surface: the cool sky on the faces that point up, the
 * moon on the faces that point to it, a dim light everywhere, and each warm light of the bake near
 * the point in its own pool.
 *
 * @param bake The lights of the bake.
 * @param p The point.
 * @param n The unit normal.
 * @returns The light, as a factor of each channel of the base color.
 */
export function lightAt(bake: Bake, p: Vec3, n: Vec3): Rgb {
  const sky = SKY_LIGHT;
  // A wall gets half of the light of the sky, as the open sky lights it from one side.
  const up = 0.5 + 0.5 * Math.max(0, n[1]);
  const [mx, my, mz] = MOON.direction;
  const moon = Math.max(0, n[0] * mx + n[1] * my + n[2] * mz);
  let r = 0.009 + sky[0] * up + MOON.light[0] * moon;
  let g = 0.008 + sky[1] * up + MOON.light[1] * moon;
  let b = 0.016 + sky[2] * up + MOON.light[2] * moon;
  for (const light of lightsNear(bake, p)) {
    const dx = light.at[0] - p[0];
    const dy = light.at[1] - p[1];
    const dz = light.at[2] - p[2];
    // A square root is several times faster here than `Math.hypot()`, and the bake calls this
    // line for each light near each vertex of the town.
    const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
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

/** A list of flat triangles with one color and one kind of surface for each vertex. */
export class Triangles {
  /** The corners, x, y, z. */
  readonly positions: number[] = [];
  /** The linear color of each corner. */
  readonly colors: number[] = [];
  /** The kind of surface of each corner ({@link SURFACES}). */
  readonly surfaces: number[] = [];
  /** The kind of surface of the next triangles. */
  surface: Surface = SURFACES.plain;

  /**
   * Adds triangles with one kind of surface, and then sets the kind back.
   *
   * @param surface The kind of surface.
   * @param add The function that adds the triangles.
   */
  withSurface(surface: Surface, add: () => void): void {
    const before = this.surface;
    this.surface = surface;
    add();
    this.surface = before;
  }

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
    this.surfaces.push(this.surface, this.surface, this.surface);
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
   * Adds one triangle with its own color at each corner, such as the light of a window that is
   * warmer low.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param ca The linear color of the first corner.
   * @param cb The linear color of the second corner.
   * @param cc The linear color of the third corner.
   */
  addColors(a: Vec3, b: Vec3, c: Vec3, ca: Rgb, cb: Rgb, cc: Rgb): void {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(...ca, ...cb, ...cc);
    this.surfaces.push(this.surface, this.surface, this.surface);
  }

  /**
   * Adds one triangle with the baked light of each corner, so that a large wall shows the soft
   * pool of each light near it.
   *
   * @param bake The lights of the bake.
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param base The linear base color.
   */
  smooth(bake: Bake, a: Vec3, b: Vec3, c: Vec3, base: Rgb): void {
    const n = normalOf(a, b, c);
    this.positions.push(...a, ...b, ...c);
    for (const p of [a, b, c]) {
      const light = lightAt(bake, p, n);
      this.colors.push(base[0] * light[0], base[1] * light[1], base[2] * light[2]);
    }
    this.surfaces.push(this.surface, this.surface, this.surface);
  }

  /**
   * Adds one triangle of a round part, such as a tier of a pine. Each corner takes the baked light
   * of a normal between the normal of the triangle and the normal of the round part at the corner
   * ({@link softNormal}).
   *
   * @param bake The lights of the bake.
   * @param corners The three corners, counterclockwise from the outside.
   * @param normals The unit normal of the round part at each corner.
   * @param base The linear base color.
   * @param soft The share of the normal of the round part, from 0 for a flat face to 1.
   */
  round(
    bake: Bake,
    corners: readonly [Vec3, Vec3, Vec3],
    normals: readonly [Vec3, Vec3, Vec3],
    base: Rgb,
    soft: number,
  ): void {
    const [a, b, c] = corners;
    const flat = normalOf(a, b, c);
    this.positions.push(...a, ...b, ...c);
    for (const [k, p] of corners.entries()) {
      const light = lightAt(bake, p, softNormal(flat, normals[k]!, soft));
      this.colors.push(base[0] * light[0], base[1] * light[1], base[2] * light[2]);
    }
    this.surfaces.push(this.surface, this.surface, this.surface);
  }

  /**
   * Makes the geometry of the list, with the attribute `surface` when a triangle has a kind of
   * surface other than plain.
   *
   * @returns The geometry, with no index.
   */
  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    if (this.surfaces.some((surface) => surface !== SURFACES.plain)) {
      geometry.setAttribute('surface', new BufferAttribute(new Float32Array(this.surfaces), 1));
    }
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
export function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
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
 * Gives the unit normal of a round part, such as a tier of a pine, at a turn around its upright
 * axis.
 *
 * @param turn The turn around the axis, in radians.
 * @param rise How much the normal points up, for a normal of the length 1 on the floor.
 * @returns The normal.
 */
export function roundNormal(turn: number, rise: number): Vec3 {
  const length = Math.hypot(1, rise);
  return [Math.cos(turn) / length, rise / length, Math.sin(turn) / length];
}

/**
 * Gives a unit normal between the normal of a flat face and the normal of a round part at a
 * corner of the face. With this normal at each corner, the light changes softly over the round
 * part, and its flat faces show only a little.
 *
 * @param flat The unit normal of the face.
 * @param round The unit normal of the round part at the corner.
 * @param soft The share of the normal of the round part, from 0 for a flat face to 1.
 * @returns The normal.
 */
export function softNormal(flat: Vec3, round: Vec3, soft: number): Vec3 {
  const x = flat[0] + (round[0] - flat[0]) * soft;
  const y = flat[1] + (round[1] - flat[1]) * soft;
  const z = flat[2] + (round[2] - flat[2]) * soft;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/**
 * Gives the corners of a quad in the order that faces a direction, so that the bake lights its
 * outer side.
 *
 * @param corners The four corners, in order around the quad.
 * @param hint A direction out of the outer side.
 * @returns The corners, reversed when their normal points away from the hint.
 */
export function towardHint(
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  hint: Vec3,
): [Vec3, Vec3, Vec3, Vec3] {
  const [p, q, r, s] = corners;
  const n = normalOf(p, q, r);
  return n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0 ? [s, r, q, p] : [p, q, r, s];
}

/**
 * Mixes two colors.
 *
 * @param a The first color.
 * @param b The second color.
 * @param t The share of the second color.
 * @returns The mix.
 */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** A light point of the town: its place, its color, its size in meters, and its phase. */
export interface Bulb {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly size: number;
  readonly phase: number;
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
export function addBall(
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
export function addBox(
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
