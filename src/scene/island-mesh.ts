import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { normalOf } from './christmas-town-mesh.ts';
import { NO_SEE } from './see-through.ts';

/**
 * The mesh helpers of the sunny island (design 4.5, venues): flat triangles with the baked light of
 * the sun and the sky in their vertex colors, the sway of the wind, the id of the see-through object, the
 * kinds of surface with the outlines of the leaves, and the shadow kinds of the shadow map.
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
  light: [2.85, 2.4, 1.78],
  /** The light of the blue sky on a face that looks up, in linear values. */
  sky: [0.3, 0.47, 0.84],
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
 * The anchor of a part that can be see-through: the middle of its footprint on the ground (x, z)
 * and its radius. Each anchor is one object (`SeeThrough`): all the triangles that share it
 * fade together. A negative radius keeps the part solid in each view.
 */
export type Anchor = readonly [x: number, z: number, radius: number];

/** The anchor of a part that stays solid in each view, such as a low plant. */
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
  /**
   * The frond of a palm: a strip along its spine, which the shader cuts into pointed leaflets
   * ({@link frondCover}). Its `uv` holds the place across the strip, from -1 to 1, and along it,
   * from 0 to 1.
   */
  frond: 3,
  /** A long pointed leaf with a light midrib ({@link bladeCover}), with the `uv` of a frond. */
  blade: 4,
  /** The wide leaf of a banana plant, with side veins and tears ({@link bananaCover}). */
  banana: 5,
  /**
   * The trunk of a palm: the scars of old fronds in rings, and fibers. Its `uv` holds the place
   * around the trunk, in turns, and the height above the foot, in meters.
   */
  trunk: 6,
  /**
   * The top of one plank or of a floor of planks of weathered wood, which takes the shadows of the
   * shadow map. Its `uv` holds the place along the planks from their middle, in meters, and the
   * place across them, in planks, from a start of its own (`addPlankTop()` of
   * `scene/island-buildings.ts`).
   */
  planks: 7,
  /** Rock: speckles, cracks, and a dark wet band near the water. */
  rock: 8,
  /** Old paint on a wall: faint streaks of rain and grime near the ground. */
  paint: 9,
  /** Weathered timber that stands, such as a post or a rail: the grain along the height. */
  wood: 10,
  /** The top of a plank on the sand: as `planks`, and it takes the shadows of the low parts too. */
  walk: 11,
  /** Weathered timber that lies, such as a beam or the side of a plank: the grain along the face. */
  timber: 12,
  /**
   * A broad leaf with a pointed tip, such as the leaf of a hibiscus or of a taro, with a light
   * midrib and side veins ({@link broadCover}). Its `uv` is the `uv` of a frond.
   */
  broad: 13,
} as const;

/** A kind of surface of {@link ISLAND_SURFACES}. */
export type IslandSurface = (typeof ISLAND_SURFACES)[keyof typeof ISLAND_SURFACES];

/**
 * The ways in which a triangle casts a shadow in the shadow map of the island
 * (`scene/island-shadow.ts`).
 */
export const ISLAND_CASTS = {
  /** No shadow, such as a flower or the top of a plank on the sand. */
  none: 0,
  /** A still part that can reach below the deck of the pier, such as a rock, a post, or a trunk. */
  low: 1,
  /** A part that sways in the wind, such as a frond. Its shadow sways too. */
  sway: 2,
  /** A still part above the deck of the pier, such as the walls and the roof of a hut. */
  tall: 3,
} as const;

/** A way of {@link ISLAND_CASTS}. */
type IslandCast = (typeof ISLAND_CASTS)[keyof typeof ISLAND_CASTS];

/** The place of a corner on a patterned surface: across and along, as its kind defines them. */
export type SurfaceUv = readonly [u: number, v: number];

/** The places of the three corners of a triangle with no pattern. */
const NO_UVS: readonly [SurfaceUv, SurfaceUv, SurfaceUv] = [
  [0, 0],
  [0, 0],
  [0, 0],
];

/**
 * Gives a triangle wave of a number: 0 at each whole number and 1 in the middle between two. The
 * leaf patterns use it in place of a hash, so that the shader and the shadow map give the same
 * value.
 *
 * @param x The number.
 * @returns A value from 0 to 1.
 */
function wave(x: number): number {
  return 1 - Math.abs((x - Math.floor(x)) * 2 - 1);
}

/** The number of leaflets on each side of the frond of a palm. */
export const FROND_LEAFLETS = 22;

/**
 * Tells how much of a point of the frond of a palm is leaf: pointed leaflets that slant toward
 * the tip, each with its own length, on a thin spine. `FROND_GLSL` of `scene/island-shaders.ts`
 * is the same rule for the shader.
 *
 * @param u The place across the strip, from -1 to 1.
 * @param v The place along the strip, from 0 at the crown to 1 at the tip.
 * @returns A positive value inside a leaflet, and a negative value in a gap.
 */
export function frondCover(u: number, v: number): number {
  const a = Math.abs(u);
  const s = v * FROND_LEAFLETS - a * 2.6;
  const id = Math.floor(s);
  const w = Math.abs(s - id - 0.5) * 2;
  const length = 0.7 + 0.3 * wave(id * 0.37);
  const taper = 1 - a / length;
  return Math.max(0.06 - a, 0.92 * Math.sqrt(Math.max(taper, 0)) - w - (taper < 0 ? 1 : 0));
}

/**
 * Tells how much of a point of a long leaf is leaf: an outline that is narrow at the foot, widest
 * before the middle, and pointed at the tip.
 *
 * @param u The place across the strip, from -1 to 1.
 * @param v The place along the strip, from 0 at the foot to 1 at the tip.
 * @returns A positive value inside the leaf, and a negative value outside it.
 */
export function bladeCover(u: number, v: number): number {
  const outline = Math.sin(Math.PI * Math.min(1, Math.max(0, v)) ** 0.7) ** 0.75;
  return outline - Math.abs(u);
}

/**
 * Tells how much of a point of a banana leaf is leaf: a wide paddle with a round tip, and tears
 * from its edge toward the midrib along a few of its side veins.
 *
 * @param u The place across the strip, from -1 to 1.
 * @param v The place along the strip, from 0 at the foot to 1 at the tip.
 * @returns A positive value inside the leaf, and a negative value outside it or in a tear.
 */
export function bananaCover(u: number, v: number): number {
  const a = Math.abs(u);
  const t = Math.min(1, Math.max(0, v));
  const outline = Math.sin(Math.PI * (0.05 + 0.93 * t) ** 0.85) ** 0.4;
  const s = t * 13 + a * 1.4 + (u > 0 ? 0.37 : 0);
  const id = Math.floor(s);
  const w = Math.abs(s - id - 0.5) * 2;
  const depth = 0.25 + 0.75 * wave(id * 0.41 + (u > 0 ? 0.3 : 0));
  const tear = Math.min(a - depth * outline, w - 0.86);
  return Math.min(outline - a, -tear);
}

/**
 * Tells how much of a point of a broad leaf is leaf: an outline that is widest at a third of its
 * length, round at the foot, and pointed at the tip. `LEAF_GLSL` of `scene/island-shaders.ts` is
 * the same rule for the shader.
 *
 * @param u The place across the strip, from -1 to 1.
 * @param v The place along the strip, from 0 at the foot to 1 at the tip.
 * @returns A positive value inside the leaf, and a negative value outside it.
 */
export function broadCover(u: number, v: number): number {
  const outline = Math.sin(Math.PI * Math.min(1, Math.max(0, v)) ** 0.55) ** 0.6;
  return outline - Math.abs(u);
}

/**
 * Tells if the shader cuts a kind of surface into leaves, so that a part of each triangle is
 * open.
 *
 * @param surface The kind of surface.
 * @returns True for a frond, a long leaf, a banana leaf, and a broad leaf.
 */
export function isLeafSurface(surface: number): boolean {
  return (
    surface === ISLAND_SURFACES.frond ||
    surface === ISLAND_SURFACES.blade ||
    surface === ISLAND_SURFACES.banana ||
    surface === ISLAND_SURFACES.broad
  );
}

/**
 * Tells how much of a point of a patterned surface is solid, for the shadow map.
 *
 * @param surface The kind of surface.
 * @param u The place across the surface.
 * @param v The place along the surface.
 * @returns A positive value where the surface is solid.
 */
export function surfaceCover(surface: number, u: number, v: number): number {
  if (surface === ISLAND_SURFACES.frond) {
    return frondCover(u, v);
  }
  if (surface === ISLAND_SURFACES.blade) {
    return bladeCover(u, v);
  }
  if (surface === ISLAND_SURFACES.banana) {
    return bananaCover(u, v);
  }
  if (surface === ISLAND_SURFACES.broad) {
    return broadCover(u, v);
  }
  return 1;
}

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
  /** The id of the see-through object of each corner, or {@link NO_SEE}. */
  readonly sees: number[] = [];
  /** The kind of surface of each corner ({@link ISLAND_SURFACES}). */
  readonly surfaces: number[] = [];
  /** The place of each corner on its patterned surface. */
  readonly uvs: number[] = [];
  /** The way in which each triangle casts a shadow ({@link ISLAND_CASTS}). */
  readonly casts: number[] = [];
  /** The way in which the next triangles cast a shadow. */
  cast: IslandCast = ISLAND_CASTS.low;
  /** The kind of surface of the next triangles. */
  surface: IslandSurface = ISLAND_SURFACES.plain;
  /** The anchor of the next triangles. */
  anchor: Anchor = NO_CUT;
  /** The number of see-through objects: one for each anchor with a radius. */
  seeCount = 0;
  readonly #seeIds = new Map<string, number>();
  #seeAnchor: Anchor | null = null;
  #seeId: number = NO_SEE;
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
   * @param uvs The place of each corner on a patterned surface.
   */
  addColors(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    colors: readonly [Rgb, Rgb, Rgb],
    sway: readonly [number, number, number] = [0, 0, 0],
    uvs: readonly [SurfaceUv, SurfaceUv, SurfaceUv] = NO_UVS,
  ): void {
    this.positions.push(...a, ...b, ...c);
    this.casts.push(this.cast);
    for (const [k, color] of colors.entries()) {
      this.colors.push(...color);
      this.sways.push(sway[k] ?? 0, this.phase);
      this.sees.push(this.#seeIdOf());
      this.surfaces.push(this.surface);
      this.uvs.push(...(uvs[k] ?? NO_UVS[0]));
    }
  }

  /**
   * Gives the id of the see-through object of the next triangles: a new id for each anchor.
   *
   * @returns The id, or {@link NO_SEE} for a part that stays solid.
   */
  #seeIdOf(): number {
    if (this.anchor === this.#seeAnchor) {
      return this.#seeId;
    }
    this.#seeAnchor = this.anchor;
    const [x, z, radius] = this.anchor;
    if (radius < 0) {
      this.#seeId = NO_SEE;
      return NO_SEE;
    }

    const key = `${x},${z},${radius}`;
    let id = this.#seeIds.get(key);
    if (id === undefined) {
      id = this.seeCount++;
      this.#seeIds.set(key, id);
    }
    this.#seeId = id;
    return id;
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
   * @param uvs The place of each corner on a patterned surface.
   */
  add(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    color: Rgb,
    sway?: readonly [number, number, number],
    uvs?: readonly [SurfaceUv, SurfaceUv, SurfaceUv],
  ): void {
    this.addColors(a, b, c, [color, color, color], sway, uvs);
  }

  /**
   * Adds one triangle with the baked light of its middle and its normal.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param base The linear base color.
   * @param sway The weight of the sway of each corner.
   * @param uvs The place of each corner on a patterned surface.
   */
  lit(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    base: Rgb,
    sway?: readonly [number, number, number],
    uvs?: readonly [SurfaceUv, SurfaceUv, SurfaceUv],
  ): void {
    const n = normalOf(a, b, c);
    const mid: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    const light = islandLightAt(this.bake, mid, n);
    this.add(a, b, c, [base[0] * light[0], base[1] * light[1], base[2] * light[2]], sway, uvs);
  }

  /**
   * Adds one triangle with the baked light of its middle and its normal, and a base color for
   * each corner, such as a leaf that is darker at its foot.
   *
   * @param a The first corner.
   * @param b The second corner, counterclockwise from the outside.
   * @param c The third corner.
   * @param bases The linear base color of each corner.
   * @param sway The weight of the sway of each corner.
   * @param uvs The place of each corner on a patterned surface.
   */
  litEach(
    a: Vec3,
    b: Vec3,
    c: Vec3,
    bases: readonly [Rgb, Rgb, Rgb],
    sway?: readonly [number, number, number],
    uvs?: readonly [SurfaceUv, SurfaceUv, SurfaceUv],
  ): void {
    const n = normalOf(a, b, c);
    const mid: Vec3 = [
      (a[0] + b[0] + c[0]) / 3,
      (a[1] + b[1] + c[1]) / 3,
      (a[2] + b[2] + c[2]) / 3,
    ];
    const light = islandLightAt(this.bake, mid, n);
    const colors = bases.map((base): Rgb => [
      base[0] * light[0],
      base[1] * light[1],
      base[2] * light[2],
    ]);
    this.addColors(a, b, c, [colors[0]!, colors[1]!, colors[2]!], sway, uvs);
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
   * @param uvs The place of each corner on a patterned surface.
   */
  quad(
    p: Vec3,
    q: Vec3,
    r: Vec3,
    s: Vec3,
    base: Rgb,
    uvs?: readonly [SurfaceUv, SurfaceUv, SurfaceUv, SurfaceUv],
  ): void {
    if (uvs) {
      this.lit(p, q, r, base, undefined, [uvs[0], uvs[1], uvs[2]]);
      this.lit(p, r, s, base, undefined, [uvs[0], uvs[2], uvs[3]]);
    } else {
      this.lit(p, q, r, base);
      this.lit(p, r, s, base);
    }
  }

  /**
   * Makes the geometry of the list.
   *
   * @returns The geometry, with no index, and the attributes `color`, `sway`, `see`,
   *   `surface`, and `uv`.
   */
  geometry(): BufferGeometry {
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(new Float32Array(this.positions), 3));
    geometry.setAttribute('color', new BufferAttribute(new Float32Array(this.colors), 3));
    geometry.setAttribute('sway', new BufferAttribute(new Float32Array(this.sways), 2));
    geometry.setAttribute('see', new BufferAttribute(new Float32Array(this.sees), 1));
    geometry.setAttribute('surface', new BufferAttribute(new Float32Array(this.surfaces), 1));
    geometry.setAttribute('uv', new BufferAttribute(new Float32Array(this.uvs), 2));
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

/** The six corners of an octahedron: the unit vectors along the axes, in both directions. */
export const OCTAHEDRON_AXES: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
];

/**
 * The eight faces of an octahedron, as indices of {@link OCTAHEDRON_AXES}, counterclockwise from
 * the outside.
 */
export const OCTAHEDRON_FACES: readonly (readonly [number, number, number])[] = [
  [0, 1, 2],
  [2, 1, 3],
  [3, 1, 5],
  [5, 1, 0],
  [2, 4, 0],
  [3, 4, 2],
  [5, 4, 3],
  [0, 4, 5],
];

/**
 * The form of a round boulder ({@link addBoulder}): the number of splits of the faces of the
 * octahedron, and the lumps on the ball.
 */
export const BOULDER = {
  /** The splits of each face: 2 gives 128 faces. */
  splits: 2,
  /**
   * The splits of each face of a boulder that frames the default view near the camera: 3 gives 512
   * faces, so that its outline is round.
   */
  nearSplits: 3,
  /** The number of broad lumps on the ball. */
  lumps: 4,
  /** The share of the radius that the small noise of each corner moves it. */
  grain: 0.035,
  /**
   * The light of the foot of a boulder: the share of the light that stays at the ground. The
   * corner gets the full light at {@link BOULDER.footHeight} of the height of the boulder.
   */
  foot: 0.55,
  /** The height of the dark foot, as a share of the height of the boulder. */
  footHeight: 0.3,
} as const;

/**
 * Adds a round boulder: an octahedron with its faces split two times, with broad lumps and a small
 * noise on its corners. Each corner takes the light of the mean normal of its faces, so the rock
 * shades smoothly, as a stone that the sea and the weather made round. The foot of the rock near
 * the ground is darker.
 *
 * @param list The triangles.
 * @param c The middle.
 * @param size The radius in x, y, and z.
 * @param base The linear base color.
 * @param random The random source of the lumps and the noise.
 * @param bumps The share of the radius that the lumps move a corner.
 * @param foot The height of the ground under the rock.
 * @param splits The splits of each face of the octahedron: 1 gives 32 faces, 2 gives 128, and 3
 *   gives 512.
 */
export function addBoulder(
  list: IslandFaces,
  c: Vec3,
  size: Vec3,
  base: Rgb,
  random: () => number,
  bumps: number,
  foot: number,
  splits: number = BOULDER.splits,
): void {
  const lumps: [Vec3, number][] = [];
  for (let k = 0; k < BOULDER.lumps; k++) {
    const a = random() * Math.PI * 2;
    const y = random() * 1.4 - 0.4;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    lumps.push([[Math.sin(a) * r, y, Math.cos(a) * r], 0.5 + random()]);
  }
  const keys = new Map<string, number>();
  const points: Vec3[] = [];
  const corner = (v: Vec3): number => {
    const l = Math.hypot(v[0], v[1], v[2]);
    const u: Vec3 = [v[0] / l, v[1] / l, v[2] / l];
    const key = u.map((x) => x.toFixed(4)).join(',');
    const known = keys.get(key);
    if (known !== undefined) {
      return known;
    }
    let lift = 0;
    for (const [d, w] of lumps) {
      lift += w * Math.max(0, u[0] * d[0] + u[1] * d[1] + u[2] * d[2]) ** 3;
    }
    const k = 1 + bumps * (lift - 0.4) + (random() - 0.5) * 2 * BOULDER.grain;
    points.push([c[0] + u[0] * size[0] * k, c[1] + u[1] * size[1] * k, c[2] + u[2] * size[2] * k]);
    keys.set(key, points.length - 1);
    return points.length - 1;
  };
  let faces: (readonly [Vec3, Vec3, Vec3])[] = OCTAHEDRON_FACES.map(([i, j, k]) => [
    OCTAHEDRON_AXES[i]!,
    OCTAHEDRON_AXES[j]!,
    OCTAHEDRON_AXES[k]!,
  ]);
  const half = (a: Vec3, b: Vec3): Vec3 => {
    const m: Vec3 = [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
    const l = Math.hypot(m[0], m[1], m[2]);
    return [m[0] / l, m[1] / l, m[2] / l];
  };
  for (let s = 0; s < splits; s++) {
    faces = faces.flatMap(([a, b, d]) => {
      const ab = half(a, b);
      const bd = half(b, d);
      const da = half(d, a);
      return [
        [a, ab, da],
        [ab, b, bd],
        [da, bd, d],
        [ab, bd, da],
      ] as const;
    });
  }
  const triangles = faces.map(([a, b, d]) => [corner(a), corner(b), corner(d)] as const);
  // The normal of each corner: the sum of the normals of its faces, weighted by their areas.
  const normals = points.map((): [number, number, number] => [0, 0, 0]);
  for (const [i, j, k] of triangles) {
    const p = points[i]!;
    const q = points[j]!;
    const r = points[k]!;
    const e: Vec3 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
    const f: Vec3 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const n: Vec3 = [
      e[1] * f[2] - e[2] * f[1],
      e[2] * f[0] - e[0] * f[2],
      e[0] * f[1] - e[1] * f[0],
    ];
    for (const index of [i, j, k]) {
      const sum = normals[index]!;
      sum[0] += n[0];
      sum[1] += n[1];
      sum[2] += n[2];
    }
  }
  const top = c[1] + size[1];
  const colors = points.map((p, index): Rgb => {
    const sum = normals[index]!;
    const l = Math.hypot(sum[0], sum[1], sum[2]) || 1;
    const light = islandLightAt(list.bake, p, [sum[0] / l, sum[1] / l, sum[2] / l]);
    const rise = (p[1] - foot) / Math.max(top - foot, 1e-3) / BOULDER.footHeight;
    const shade = BOULDER.foot + (1 - BOULDER.foot) * Math.min(1, Math.max(0, rise)) ** 0.7;
    return [base[0] * light[0] * shade, base[1] * light[1] * shade, base[2] * light[2] * shade];
  });
  for (const [i, j, k] of triangles) {
    list.addColors(points[i]!, points[j]!, points[k]!, [colors[i]!, colors[j]!, colors[k]!]);
  }
}

/**
 * Adds a ball with few faces: an octahedron with its faces split and its corners moved by a seeded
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
  const half = (a: Vec3, b: Vec3): Vec3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  for (const [i, j, k] of OCTAHEDRON_FACES) {
    const a = OCTAHEDRON_AXES[i]!;
    const b = OCTAHEDRON_AXES[j]!;
    const d = OCTAHEDRON_AXES[k]!;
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
