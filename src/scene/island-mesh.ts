import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { normalOf } from './christmas-town-mesh.ts';

/**
 * The mesh helpers of the sunny island (design 4.5, venues): flat triangles with the baked light of
 * the sun and the sky in their vertex colors, the sway of the wind, and the anchor of the cutaway.
 */

/**
 * The sun of the island: its direction and its light. The sun stands high at the front left of
 * the stage, near the key light (`KEY_PLACE` of `models/beam.ts`), so that the baked shadows of
 * the island fall in the direction of the shadows of the players.
 */
export const SUN = {
  /** The turn of the sun from the front of the stage axis toward the right side, in radians. */
  azimuth: (-40 * Math.PI) / 180,
  /** The angle of the sun above the horizon, in radians. */
  elevation: (52 * Math.PI) / 180,
  /** The light of the sun on a face that looks at it, in linear values. */
  light: [2.6, 2.36, 1.96],
  /** The light of the blue sky on a face that looks up, in linear values. */
  sky: [0.4, 0.56, 0.86],
  /** The warm light that the sand throws back on a face that looks down, in linear values. */
  bounce: [0.42, 0.35, 0.24],
  /** The share of the sun light that a full shadow keeps. */
  shade: 0.12,
} as const;

/** The unit direction from a surface toward the sun. */
export const SUN_DIRECTION: Vec3 = [
  Math.sin(SUN.azimuth) * Math.cos(SUN.elevation),
  Math.sin(SUN.elevation),
  Math.cos(SUN.azimuth) * Math.cos(SUN.elevation),
];

/** A ball that casts a soft shadow of the sun in the bake, such as the crown of a palm. */
export interface Caster {
  /** The middle of the ball. */
  readonly at: Vec3;
  /** The radius of the ball, in meters. */
  readonly radius: number;
  /** The share of the sun that the ball stops at its middle, from 0 to 1. */
  readonly density: number;
}

/** The shadow casters of the bake of one island. */
export interface IslandBake {
  /** The balls that cast the shadows: the crowns of the palms, the huts, and the lighthouse. */
  readonly casters: readonly Caster[];
}

/**
 * Gives the share of the sun that reaches a point: each caster on the ray to the sun takes a part
 * of the light, with a soft edge.
 *
 * @param bake The casters of the bake.
 * @param p The point.
 * @returns The share, from 0 (full shadow) to 1.
 */
export function sunShare(bake: IslandBake, p: Vec3): number {
  const [lx, ly, lz] = SUN_DIRECTION;
  let share = 1;
  for (const caster of bake.casters) {
    const wx = caster.at[0] - p[0];
    const wy = caster.at[1] - p[1];
    const wz = caster.at[2] - p[2];
    const t = wx * lx + wy * ly + wz * lz;
    if (t <= 0) {
      continue;
    }
    const d2 = wx * wx + wy * wy + wz * wz - t * t;
    const r = caster.radius;
    if (d2 >= r * r) {
      continue;
    }
    const edge = 1 - Math.sqrt(d2) / r;
    share *= 1 - caster.density * Math.min(1, edge * 2.2);
  }
  return share;
}

/**
 * Gives the baked light of the island at a point of a surface: the sun with the shadows of the
 * casters, the blue sky from above, and the warm bounce of the sand from below.
 *
 * @param bake The casters of the bake, or `null` for no shadow.
 * @param p The point.
 * @param n The unit normal.
 * @returns The light, as a factor of each channel of the base color.
 */
export function islandLightAt(bake: IslandBake | null, p: Vec3, n: Vec3): Rgb {
  const facing = n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2];
  const share = bake && facing > 0 ? sunShare(bake, p) : 1;
  const sun = Math.max(0, facing) * (SUN.shade + (1 - SUN.shade) * share);
  const up = 0.55 + 0.45 * n[1];
  const down = 0.5 - 0.5 * n[1];
  return [
    SUN.light[0] * sun + SUN.sky[0] * up + SUN.bounce[0] * down,
    SUN.light[1] * sun + SUN.sky[1] * up + SUN.bounce[1] * down,
    SUN.light[2] * sun + SUN.sky[2] * up + SUN.bounce[2] * down,
  ];
}

/**
 * The anchor of the cutaway of a part: the middle of its footprint on the ground (x, z) and its
 * radius. A negative radius keeps the part in each view.
 */
export type Anchor = readonly [x: number, z: number, radius: number];

/** The anchor of a part that stays in each view, such as a low plant. */
export const NO_CUT: Anchor = [0, 0, -1];

/**
 * The kinds of surface of the near parts. Each vertex holds its kind in the attribute `surface`,
 * and the near shader draws the pattern of the kind in world space (`NEAR_FRAGMENT` of
 * `scene/island-shaders.ts`).
 */
export const ISLAND_SURFACES = {
  /** A plain face: the shader keeps the baked color. */
  plain: 0,
  /** Thatch: rows of straw along the slope of a roof, with fine streaks. */
  thatch: 1,
  /** Woven bamboo: upright stalks with nodes, in light and dark tones. */
  bamboo: 2,
} as const;

/** A kind of surface of {@link ISLAND_SURFACES}. */
export type IslandSurface = (typeof ISLAND_SURFACES)[keyof typeof ISLAND_SURFACES];

/**
 * A list of flat triangles of the island, with a color, a sway, and an anchor for each corner.
 */
export class IslandFaces {
  /** The corners, x, y, z. */
  readonly positions: number[] = [];
  /** The linear color of each corner. */
  readonly colors: number[] = [];
  /** The sway of each corner in the wind: its weight and its phase. */
  readonly sways: number[] = [];
  /** The anchor of the cutaway of each corner. */
  readonly anchors: number[] = [];
  /** The kind of surface of each corner ({@link ISLAND_SURFACES}). */
  readonly surfaces: number[] = [];
  /** The kind of surface of the next triangles. */
  surface: IslandSurface = ISLAND_SURFACES.plain;
  /** The anchor of the next triangles. */
  anchor: Anchor = NO_CUT;
  /** The phase of the sway of the next triangles. */
  phase = 0;
  /** The casters of the shadows of the next lit triangles, or `null` for no shadow. */
  bake: IslandBake | null = null;

  /**
   * Adds one triangle with its own color at each corner.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param colors The linear color of each corner.
   * @param sway The weight of the sway of each corner. The default is no sway.
   */
  addColors(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    colors: readonly [Rgb, Rgb, Rgb],
    sway: readonly [number, number, number] = [0, 0, 0],
  ): void {
    this.positions.push(...a, ...b, ...c);
    for (const [k, color] of colors.entries()) {
      this.colors.push(...color);
      this.sways.push(sway[k] ?? 0, this.phase);
      this.anchors.push(...this.anchor);
      this.surfaces.push(this.surface);
    }
  }

  /**
   * Adds triangles with one kind of surface, and then sets the kind back.
   *
   * @param surface The kind of surface.
   * @param add The function that adds the triangles.
   */
  withSurface(surface: IslandSurface, add: () => void): void {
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
   * @param sway The weight of the sway of each corner.
   */
  add(a: Vec3, b: Vec3, c: Vec3, color: Rgb, sway?: readonly [number, number, number]): void {
    this.addColors(a, b, c, [color, color, color], sway);
  }

  /**
   * Adds one triangle with the baked light of its middle and its normal.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param base The linear base color.
   * @param sway The weight of the sway of each corner.
   */
  lit(a: Vec3, b: Vec3, c: Vec3, base: Rgb, sway?: readonly [number, number, number]): void {
    const n = normalOf(a, b, c);
    const mid: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    const light = islandLightAt(this.bake, mid, n);
    this.add(a, b, c, [base[0] * light[0], base[1] * light[1], base[2] * light[2]], sway);
  }

  /**
   * Adds one lit triangle with its front toward the sun, such as a sail, so that its front gets
   * the light of the sun and the shader darkens its back.
   *
   * @param a The first corner.
   * @param b The second corner.
   * @param c The third corner.
   * @param base The linear base color.
   */
  litSunward(a: Vec3, b: Vec3, c: Vec3, base: Rgb): void {
    const n = normalOf(a, b, c);
    const facing = n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2];
    if (facing < 0) {
      this.lit(a, c, b, base);
    } else {
      this.lit(a, b, c, base);
    }
  }

  /**
   * Adds a quad as two lit triangles.
   *
   * @param p The first corner.
   * @param q The second corner, counterclockwise from the outside.
   * @param r The third corner.
   * @param s The fourth corner.
   * @param base The linear base color.
   */
  quad(p: Vec3, q: Vec3, r: Vec3, s: Vec3, base: Rgb): void {
    this.lit(p, q, r, base);
    this.lit(p, r, s, base);
  }

  /**
   * Makes the geometry of the list.
   *
   * @returns The geometry, with no index, and the attributes `color`, `sway`, `anchor`, and
   *   `surface`.
   */
  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('sway', new BufferAttribute(new Float32Array(this.sways), 2));
    geometry.setAttribute('anchor', new BufferAttribute(new Float32Array(this.anchors), 3));
    geometry.setAttribute('surface', new BufferAttribute(new Float32Array(this.surfaces), 1));
    return geometry;
  }
}

/**
 * Adds a prism or a frustum between two rings of the same number of corners, with its sides lit.
 *
 * @param list The triangles.
 * @param low The corners of the lower ring.
 * @param high The corners of the upper ring.
 * @param base The linear base color, or one color for each side.
 */
export function addBand(
  list: IslandFaces,
  low: readonly Vec3[],
  high: readonly Vec3[],
  base: Rgb | readonly Rgb[],
): void {
  const n = low.length;
  for (let k = 0; k < n; k++) {
    const j = (k + 1) % n;
    const color = isColorList(base) ? (base[k % base.length] ?? [1, 1, 1]) : base;
    list.quad(low[k]!, low[j]!, high[j]!, high[k]!, color);
  }
}

/**
 * Tells if a base color is a list of colors.
 *
 * @param base The base color or the list.
 * @returns True for a list of colors.
 */
function isColorList(base: Rgb | readonly Rgb[]): base is readonly Rgb[] {
  return Array.isArray(base[0]);
}

/**
 * Gives a ring of corners around an axis that stands up.
 *
 * @param c The middle of the ring.
 * @param radius The radius.
 * @param sides The number of corners.
 * @param turn The turn of the first corner, in radians.
 * @returns The corners, counterclockwise seen from above.
 */
export function ring(c: Vec3, radius: number, sides: number, turn = 0): Vec3[] {
  const out: Vec3[] = [];
  for (let k = 0; k < sides; k++) {
    const a = turn + (k / sides) * Math.PI * 2;
    out.push([c[0] + Math.sin(a) * radius, c[1], c[2] + Math.cos(a) * radius]);
  }
  return out;
}

/**
 * Adds a cap over a ring: a fan from its corners to a point.
 *
 * @param list The triangles.
 * @param corners The corners of the ring, counterclockwise seen from above.
 * @param tip The point of the fan.
 * @param base The linear base color.
 * @param down True for a cap that faces down.
 */
export function addCap(
  list: IslandFaces,
  corners: readonly Vec3[],
  tip: Vec3,
  base: Rgb,
  down = false,
): void {
  const n = corners.length;
  for (let k = 0; k < n; k++) {
    const a = corners[k]!;
    const b = corners[(k + 1) % n]!;
    if (down) {
      list.lit(a, tip, b, base);
    } else {
      list.lit(a, b, tip, base);
    }
  }
}

/**
 * Adds a low-poly ball: an octahedron with its faces split and its corners moved by a seeded
 * noise, as a rock or a coconut.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param size The radius in x, y, and z.
 * @param base The linear base color.
 * @param random The random source of the noise, or `null` for a round ball.
 * @param bumps The share of the radius that the noise moves a corner.
 * @param split True to split each face of the octahedron in four (32 faces), else 8 faces.
 */
export function addBall(
  list: IslandFaces,
  c: Vec3,
  size: Vec3,
  base: Rgb,
  random: (() => number) | null = null,
  bumps = 0.18,
  split = true,
): void {
  const corners = new Map<string, Vec3>();
  const at = (v: Vec3): Vec3 => {
    const l = Math.hypot(v[0], v[1], v[2]);
    const u: Vec3 = [v[0] / l, v[1] / l, v[2] / l];
    const key = u.map((x) => x.toFixed(4)).join(',');
    let p = corners.get(key);
    if (!p) {
      const k = 1 + (random ? (random() - 0.5) * 2 * bumps : 0);
      p = [c[0] + u[0] * size[0] * k, c[1] + u[1] * size[1] * k, c[2] + u[2] * size[2] * k];
      corners.set(key, p);
    }
    return p;
  };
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
  const half = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  for (const [i, j, k] of faces) {
    const a = axes[i]!;
    const b = axes[j]!;
    const d = axes[k]!;
    const ab = half(a, b);
    const bd = half(b, d);
    const da = half(d, a);
    const parts: readonly (readonly [Vec3, Vec3, Vec3])[] = split
      ? [
          [a, ab, da],
          [ab, b, bd],
          [da, bd, d],
          [ab, bd, da],
        ]
      : [[a, b, d]];
    for (const [p, q, r] of parts) {
      list.lit(at(p), at(q), at(r), base);
    }
  }
}
