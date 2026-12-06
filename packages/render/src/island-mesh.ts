import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { normalOf } from './christmas-town-mesh.ts';
import { NO_SEE } from './see-through.ts';

/**
 * The mesh helpers of the sunny island (design 4.5, venues): flat triangles with the baked light of
 * the sun and the sky in their vertex colors, surface kinds, and shadow kinds.
 */

/**
 * The sun stands high at the front left of the stage, near the key light (`KEY_PLACE` of
 * `models/beam.ts`), so that the baked shadows of the island fall in the direction of the shadows
 * of the players.
 */
export const SUN = {
  /** From the front of the stage axis toward the right side, in radians. */
  azimuth: (-40 * Math.PI) / 180,
  /** Above the horizon, in radians. */
  elevation: (52 * Math.PI) / 180,
  /** In linear values. */
  light: [2.85, 2.4, 1.78],
  /** In linear values. */
  sky: [0.3, 0.47, 0.84],
  /** In linear values. */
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

/** A ball that casts a soft shadow of the sun in the bake. */
export interface Caster {
  readonly at: Vec3;
  /** In meters. */
  readonly radius: number;
  /** The share of the sun that the ball stops at its middle, from 0 to 1. */
  readonly density: number;
}

export interface IslandBake {
  readonly casters: readonly Caster[];
}

/** From 0 (full shadow) to 1. */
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

/** `bake` is `null` for no shadow, and `n` is a unit normal. Returns a factor for each channel of the base color. */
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
 * All triangles that share an anchor fade together (`SeeThrough`). A negative radius keeps the
 * part solid in each view.
 */
export type Anchor = readonly [x: number, z: number, radius: number];

export const NO_CUT: Anchor = [0, 0, -1];

/** The attribute `surface` holds these kinds for `NEAR_FRAGMENT` of `scene/island-shaders.ts`. */
export const ISLAND_SURFACES = {
  plain: 0,
  thatch: 1,
  bamboo: 2,
  /** Its `uv` holds the place across the strip, from -1 to 1, and along it, from 0 to 1 ({@link frondCover}). */
  frond: 3,
  /** Uses the `uv` of a frond ({@link bladeCover}). */
  blade: 4,
  /** Uses the `uv` of a frond ({@link bananaCover}). */
  banana: 5,
  /** Its `uv` holds the place around the trunk, in turns, and the height above the foot, in meters. */
  trunk: 6,
  /**
   * Its `uv` holds the place along the planks from their middle, in meters, and the place across
   * them, in planks (`addPlankTop()` of `scene/island-buildings.ts`).
   */
  planks: 7,
  rock: 8,
  paint: 9,
  /** Weathered timber that stands: the grain runs along the height. */
  wood: 10,
  /** As `planks`, and it takes the shadows of the low parts too. */
  walk: 11,
  /** Weathered timber that lies: the grain runs along the face. */
  timber: 12,
  /** Uses the `uv` of a frond ({@link broadCover}). */
  broad: 13,
} as const;

export type IslandSurface = (typeof ISLAND_SURFACES)[keyof typeof ISLAND_SURFACES];

/** The shadow channels of `scene/island-shadow.ts`. */
export const ISLAND_CASTS = {
  none: 0,
  /** A still part that can reach below the deck of the pier. */
  low: 1,
  /** A part whose shadow sways in the wind. */
  sway: 2,
  /** A still part above the deck of the pier. */
  tall: 3,
} as const;

type IslandCast = (typeof ISLAND_CASTS)[keyof typeof ISLAND_CASTS];

export type SurfaceUv = readonly [u: number, v: number];

const NO_UVS: readonly [SurfaceUv, SurfaceUv, SurfaceUv] = [
  [0, 0],
  [0, 0],
  [0, 0],
];

/**
 * A triangle wave from 0 to 1, used in place of a hash so that the shader and the shadow map give
 * the same value.
 */
function wave(x: number): number {
  return 1 - Math.abs((x - Math.floor(x)) * 2 - 1);
}

/** On each side of the frond. */
export const FROND_LEAFLETS = 22;

/**
 * Returns a positive value inside a leaflet and a negative value in a gap, with `u` from -1 to 1
 * and `v` from 0 to 1. `scene/island-shaders.ts` holds the same rule.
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
 * Returns a positive value inside the leaf and a negative value outside, with `u` from -1 to 1 and
 * `v` from 0 to 1.
 */
export function bladeCover(u: number, v: number): number {
  const outline = Math.sin(Math.PI * Math.min(1, Math.max(0, v)) ** 0.7) ** 0.75;
  return outline - Math.abs(u);
}

/**
 * Returns a positive value inside the leaf and a negative value outside or in a tear, with `u`
 * from -1 to 1 and `v` from 0 to 1.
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
 * Returns a positive value inside the leaf and a negative value outside, with `u` from -1 to 1 and
 * `v` from 0 to 1. `LEAF_GLSL` of `scene/island-shaders.ts` holds the same rule.
 */
export function broadCover(u: number, v: number): number {
  const outline = Math.sin(Math.PI * Math.min(1, Math.max(0, v)) ** 0.55) ** 0.6;
  return outline - Math.abs(u);
}

export function isLeafSurface(surface: number): boolean {
  return (
    surface === ISLAND_SURFACES.frond ||
    surface === ISLAND_SURFACES.blade ||
    surface === ISLAND_SURFACES.banana ||
    surface === ISLAND_SURFACES.broad
  );
}

/** Returns a positive value where the surface is solid, for the shadow map. */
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

export class IslandFaces {
  readonly positions: number[] = [];
  /** In linear values. */
  readonly colors: number[] = [];
  /** The weight and the phase of each corner. */
  readonly sways: number[] = [];
  readonly sees: number[] = [];
  readonly surfaces: number[] = [];
  readonly uvs: number[] = [];
  /** One entry for each triangle. */
  readonly casts: number[] = [];
  cast: IslandCast = ISLAND_CASTS.low;
  surface: IslandSurface = ISLAND_SURFACES.plain;
  anchor: Anchor = NO_CUT;
  seeCount = 0;
  readonly #seeIds = new Map<string, number>();
  #seeAnchor: Anchor | null = null;
  #seeId: number = NO_SEE;
  phase = 0;
  bake: IslandBake | null = null;

  /** `a`, `b`, `c` are counterclockwise from the outside. `colors` are in linear values. */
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

  withSurface(surface: IslandSurface, add: () => void): void {
    const before = this.surface;
    this.surface = surface;
    add();
    this.surface = before;
  }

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

  /** Lights the triangle at its middle using its face normal. `base` is in linear values. */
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

  /** As `lit`, with a linear base color for each corner. */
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

  /** Flips the winding so the front faces the sun, so the shader darkens the back. */
  litSunward(a: Vec3, b: Vec3, c: Vec3, base: Rgb): void {
    const n = normalOf(a, b, c);
    const facing = n[0] * SUN_DIRECTION[0] + n[1] * SUN_DIRECTION[1] + n[2] * SUN_DIRECTION[2];
    if (facing < 0) {
      this.lit(a, c, b, base);
    } else {
      this.lit(a, b, c, base);
    }
  }

  /** `p`, `q`, `r`, `s` are counterclockwise from the outside. */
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

function isColorList(base: Rgb | readonly Rgb[]): base is readonly Rgb[] {
  return Array.isArray(base[0]);
}

/** Returns the corners counterclockwise seen from above, with `turn` in radians. */
export function ring(c: Vec3, radius: number, sides: number, turn = 0): Vec3[] {
  const out: Vec3[] = [];
  for (let k = 0; k < sides; k++) {
    const a = turn + (k / sides) * Math.PI * 2;
    out.push([c[0] + Math.sin(a) * radius, c[1], c[2] + Math.cos(a) * radius]);
  }
  return out;
}

/** `corners` are counterclockwise seen from above. `down` flips the cap to face down. */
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

export const OCTAHEDRON_AXES: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
];

/** Counterclockwise from the outside. */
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

export const BOULDER = {
  /** 2 gives 128 faces. */
  splits: 2,
  /** 3 gives 512 faces for a boulder near the camera. */
  nearSplits: 3,
  lumps: 4,
  /** As a share of the radius. */
  grain: 0.035,
  /** The share of the light that stays at the ground. */
  foot: 0.55,
  /** As a share of the height of the boulder. */
  footHeight: 0.3,
} as const;

/**
 * `size` is the radius in x, y, and z. `bumps` is the share of the radius that the lumps move a
 * corner. `foot` is the height of the ground under the rock.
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
 * `size` is the radius in x, y, and z. `random` is `null` for a round ball. `split` splits each
 * octahedron face in four (32 faces instead of 8).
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
