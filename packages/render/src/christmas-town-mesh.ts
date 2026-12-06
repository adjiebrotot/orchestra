import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/**
 * The mesh helpers of the Christmas town (design 4.5, venues): flat triangles with a baked light
 * in their vertex colors, the bake of the light, and small shared parts.
 */

/**
 * In linear values. It is dim beside the moon ({@link MOON}); with a stronger sky light, all the
 * roofs and the hills behind the square were one flat lavender.
 */
export const SKY_LIGHT: Rgb = [0.024, 0.029, 0.072];

export const MOON = {
  /** The unit direction toward the moon: at the back right, 30° above the horizon. */
  direction: [0.6218, 0.5015, -0.6018],
  /** In linear values. */
  light: [0.058, 0.064, 0.105],
} as const satisfies { direction: Vec3; light: Rgb };

/** Each vertex holds its kind in the attribute `surface`, and the shader draws its pattern in world space. */
export const SURFACES = {
  plain: 0,
  plaster: 1,
  boards: 2,
  stone: 3,
  brick: 4,
  /**
   * The color of the vertex holds the light alone, and the shader gives the tiles, the snow, and
   * a dark underside.
   */
  roof: 5,
  planks: 6,
  /**
   * The color of the vertex holds the light alone, and the shader adds the grain of the snow and
   * the sheen of the sky.
   */
  snow: 7,
} as const;

export type Surface = (typeof SURFACES)[keyof typeof SURFACES];

/** `color` is in linear values, and `reach` is in meters. */
export interface BakeLight {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly reach: number;
}

export interface Bake {
  readonly lights: readonly BakeLight[];
}

/**
 * The reach of a bake light in parts of its own reach. With the squared falloff of
 * {@link lightAt}, a farther light adds less than 1/4000 of its color, so the bake skips it.
 */
const BAKE_CUTOFF = 8;

/** In meters. */
const BAKE_CELL = 3;

const nearCells = new WeakMap<Bake, Map<number, readonly BakeLight[]>>();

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

/** Gives the baked light at `p` with unit normal `n`, as a factor of each channel of the base color. */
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

export class Triangles {
  readonly positions: number[] = [];
  /** In linear values. */
  readonly colors: number[] = [];
  readonly surfaces: number[] = [];
  surface: Surface = SURFACES.plain;

  withSurface(surface: Surface, add: () => void): void {
    const before = this.surface;
    this.surface = surface;
    add();
    this.surface = before;
  }

  /** `a`, `b`, and `c` are counterclockwise from the outside, and `color` is in linear values. */
  add(a: Vec3, b: Vec3, c: Vec3, color: Rgb): void {
    this.positions.push(...a, ...b, ...c);
    for (let k = 0; k < 3; k++) {
      this.colors.push(...color);
    }
    this.surfaces.push(this.surface, this.surface, this.surface);
  }

  /** Adds one triangle with the baked light of its middle and its normal. `base` is in linear values. */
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

  /** Adds one triangle with its own linear color at each corner. */
  addColors(a: Vec3, b: Vec3, c: Vec3, ca: Rgb, cb: Rgb, cc: Rgb): void {
    this.positions.push(...a, ...b, ...c);
    this.colors.push(...ca, ...cb, ...cc);
    this.surfaces.push(this.surface, this.surface, this.surface);
  }

  /** Adds one triangle with the baked light of each corner. `base` is in linear values. */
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
   * Adds one triangle whose corners take the baked light of {@link softNormal} between the face
   * normal and `normals`. `base` is in linear values, and `soft` is from 0 for a flat face to 1.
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

  /** Makes the geometry with no index, and with the attribute `surface` when a triangle is not plain. */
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

/** Gives the unit normal of a triangle whose corners are counterclockwise from the outside. */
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
 * Gives the unit normal of a round part at `turn` (in radians) around its upright axis. `rise` is
 * how much the normal points up for a length of 1 on the floor.
 */
export function roundNormal(turn: number, rise: number): Vec3 {
  const length = Math.hypot(1, rise);
  return [Math.cos(turn) / length, rise / length, Math.sin(turn) / length];
}

/**
 * Gives a unit normal between `flat` and `round`. `soft` is the share of `round`, from 0 for a
 * flat face to 1.
 */
export function softNormal(flat: Vec3, round: Vec3, soft: number): Vec3 {
  const x = flat[0] + (round[0] - flat[0]) * soft;
  const y = flat[1] + (round[1] - flat[1]) * soft;
  const z = flat[2] + (round[2] - flat[2]) * soft;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Reverses `corners` when their normal points away from `hint`. */
export function towardHint(
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  hint: Vec3,
): [Vec3, Vec3, Vec3, Vec3] {
  const [p, q, r, s] = corners;
  const n = normalOf(p, q, r);
  return n[0] * hint[0] + n[1] * hint[1] + n[2] * hint[2] < 0 ? [s, r, q, p] : [p, q, r, s];
}

export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** `color` is in linear values, and `size` is in meters. */
export interface Bulb {
  readonly at: Vec3;
  readonly color: Rgb;
  readonly size: number;
  readonly phase: number;
}

/**
 * Adds a ball at `c` with radius `s`. `color` is in linear values, `gloss` is the share of the
 * glint, and `levels` is the number of times each face of the octahedron splits in four.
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
 * Adds a box with a ribbon, with the middle of its bottom at `c` and width, height, and depth
 * `size`, turned by `turn` radians about the up axis. `colors` holds the linear colors of the box
 * and of the ribbon.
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
