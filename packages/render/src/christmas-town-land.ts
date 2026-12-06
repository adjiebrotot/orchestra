import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DataUtils,
  HalfFloatType,
  RedFormat,
  Vector4,
} from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { smoothstepBetween } from '@pawchestra/core/math.ts';
import { mulberry32 } from '@pawchestra/core/pose/random.ts';
import { GLINT_GLSL, GRAIN, GRAIN_GLSL } from './christmas-town-grain.ts';
import { LAMP_GLSL, LAMP_LOOK } from './christmas-town-lamps.ts';
import { SURFACES, lightAt } from './christmas-town-mesh.ts';
import type { Bake, BakeLight, Bulb, Triangles } from './christmas-town-mesh.ts';
import { SNOW, SNOW_GLSL, bankHeight, glslFloat } from './christmas-town-snow.ts';
import type { GroundSnow, Trodden } from './christmas-town-snow.ts';
import { PAVING_GLSL } from './christmas-town-streets.ts';

/**
 * The land of the Christmas town (design 4.5, venues): the ground of the square with the hills
 * around it and its shader, and the plain cottages on the hills and beside the streets.
 */

/** The sizes of the land around the square. The values are in meters, unless a comment says more. */
export const LAND = {
  /** The radius of the ground, as a part of the town unit. */
  radius: 8,
  /**
   * The rings of the ground: the number of fine rings from the stage to `reach` meters past the
   * stage edge, where the pools of the lamps lie, and the number of rings that grow from there to
   * the rim.
   */
  rings: { fine: 32, coarse: 34, reach: 11 },
  /** The number of vertices of each ring. */
  segments: 112,
  /** The flat ground around the buildings, past their walls. */
  margin: 3.5,
  /**
   * The hills around the town: the distance from the flat ground at which a hill has its full
   * height, the lowest and the highest hill, and the largest height for each meter from the stage
   * middle. The lowest camera of Free mode stands 10° above the stage, so a hill below this slope
   * stays below the camera and below its view of the stage. `crest` is the share of the height
   * that comes from crests, which give a hill a ridge line. `relief` makes the slopes steeper for
   * the bake of the light alone, so that each hill has a clear light side toward the moon.
   */
  hills: { rise: 32, height: [1.5, 11.5], slope: 0.13, crest: 0.45, relief: 2.4 },
} as const;

/** A flat part of the land: its least and largest x, and its least and largest z. */
export type Flat = readonly [number, number, number, number];

/**
 * A level place on a hill under a far cottage: its x, its z, its height above the flat ground, and
 * its radius. The land is level in the inner half of the radius.
 */
type Pad = readonly [number, number, number, number];

/** The land of one town: the height of its flat ground, and its flat parts under the buildings. */
export interface Land {
  /** The y of the flat ground. */
  readonly floor: number;
  /** The flat parts. The hills rise outside them. */
  readonly flats: readonly Flat[];
  /** The level places on the hills. */
  readonly pads: readonly Pad[];
}

/**
 * Gives a fixed number from 0 to 1 for a cell of a grid.
 *
 * @param i The first index of the cell.
 * @param j The second index of the cell.
 * @returns The number.
 */
function cellNoise(i: number, j: number): number {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * Gives a smooth noise from 0 to 1 at a place: the numbers of the four cells around it, mixed.
 *
 * @param x The first coordinate, in cells.
 * @param z The second coordinate, in cells.
 * @returns The noise.
 */
function landNoise(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = cellNoise(i, j) + (cellNoise(i + 1, j) - cellNoise(i, j)) * u;
  const b = cellNoise(i, j + 1) + (cellNoise(i + 1, j + 1) - cellNoise(i, j + 1)) * u;
  return a + (b - a) * v;
}

/**
 * Gives the distance of a place from the flat parts of the land.
 *
 * @param land The land.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The distance, in meters, or 0 in a flat part.
 */
export function flatDistance(land: Land, x: number, z: number): number {
  let distance = Infinity;
  for (const [x0, x1, z0, z1] of land.flats) {
    const dx = Math.max(x0 - x, 0, x - x1);
    const dz = Math.max(z0 - z, 0, z - z1);
    distance = Math.min(distance, Math.hypot(dx, dz));
  }
  return distance;
}

/**
 * Gives the height of the land above its flat ground: 0 in the flat parts, and soft hills around
 * them, which stay below the lowest camera of Free mode ({@link LAND}.hills).
 *
 * @param land The land.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The height, in meters.
 */
export function landHeight(land: Land, x: number, z: number): number {
  const distance = flatDistance(land, x, z);
  if (distance <= 0) {
    return 0;
  }
  const { rise, height, slope } = LAND.hills;
  const t = Math.min(1, distance / rise);
  const share = t * t * (3 - 2 * t);
  const soft =
    landNoise(x * 0.035, z * 0.035) * 0.65 + landNoise(x * 0.11 + 31, z * 0.11 + 17) * 0.35;
  // A crest: the noise folds at its middle, which gives a ridge line along the fold.
  const crest = (1 - Math.abs(2 * landNoise(x * 0.045 + 7, z * 0.045 + 3) - 1)) ** 1.5;
  const n = soft + (crest - soft) * LAND.hills.crest;
  let y = Math.min(
    share * (height[0] + (height[1] - height[0]) * n),
    slope * Math.hypot(x, z) * share,
  );
  for (const [px, pz, level, radius] of land.pads) {
    const near = Math.min(1, Math.max(0, 2 - (2 * Math.hypot(x - px, z - pz)) / radius));
    y += (level - y) * near * near * (3 - 2 * near);
  }
  return y;
}

/**
 * Gives the unit normal of the land at a place, from the slopes of its height.
 *
 * @param land The land.
 * @param x The x of the place.
 * @param z The z of the place.
 * @param relief The factor of the slopes: above 1 for a normal that leans more.
 * @returns The normal.
 */
function landNormal(land: Land, x: number, z: number, relief = 1): Vec3 {
  if (flatDistance(land, x, z) <= 0) {
    return [0, 1, 0];
  }
  const e = 0.5;
  const dx = ((landHeight(land, x + e, z) - landHeight(land, x - e, z)) / (2 * e)) * relief;
  const dz = ((landHeight(land, x, z + e) - landHeight(land, x, z - e)) / (2 * e)) * relief;
  const l = Math.hypot(dx, 1, dz);
  return [-dx / l, 1 / l, -dz / l];
}

/**
 * Gives the radius of each ring of the ground: the middle, a ring under the stage, fine rings to
 * {@link LAND}.rings.reach past the stage edge, and rings that grow by a constant factor to the
 * rim.
 *
 * @param radius The radius of the ground, in meters.
 * @param half The half of the stage side, in meters.
 * @returns The radii, from the middle out.
 */
function ringRadii(radius: number, half: number): number[] {
  const { fine, coarse, reach } = LAND.rings;
  const first = 0.8 * half;
  const last = half + reach;
  const radii = [0];
  for (let i = 0; i <= fine; i++) {
    radii.push(first + ((last - first) * i) / fine);
  }
  const factor = (radius / last) ** (1 / coarse);
  for (let i = 1; i <= coarse; i++) {
    radii.push(last * factor ** i);
  }
  return radii;
}

/**
 * Gives how far a place lies inside the flat parts of the land.
 *
 * @param land The land.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The distance from the nearest edge, in meters: below 0 outside the flat parts.
 */
function flatDepth(land: Land, x: number, z: number): number {
  let depth = -Infinity;
  for (const [x0, x1, z0, z1] of land.flats) {
    depth = Math.max(depth, Math.min(x - x0, x1 - x, z - z0, z1 - z));
  }
  return depth;
}

/** The arrays of the ground that {@link addBanks} adds to. */
interface GroundArrays {
  /** The corners, x, y, z. */
  readonly positions: number[];
  /** The baked light of each corner. */
  readonly colors: number[];
  /** The height of each corner above the land. */
  readonly lifts: number[];
  /** The corners of each triangle. */
  readonly index: number[];
}

/**
 * Adds the banks of cleared snow along the edge of the paving ({@link bankHeight}): the cells of
 * a fine grid over the flat ground that hold a bank, each corner at the height of the bank. A
 * corner with no height lies a little below the ground, so that the foot of a bank meets the
 * ground in a clean line. The banks have a height only on the flat ground, because the coarse
 * faces of a hill do not follow its height in each cell.
 *
 * @param arrays The arrays of the ground.
 * @param land The land.
 * @param snow The snow, with the paving and the paths that cut the banks.
 * @param bake The lights of the bake.
 */
function addBanks(arrays: GroundArrays, land: Land, snow: GroundSnow, bake: Bake): void {
  const { step, least, sink, fade } = SNOW.mesh;
  const x0 = Math.min(...land.flats.map((flat) => flat[0]));
  const x1 = Math.max(...land.flats.map((flat) => flat[1]));
  const z0 = Math.min(...land.flats.map((flat) => flat[2]));
  const z1 = Math.max(...land.flats.map((flat) => flat[3]));
  const columns = Math.ceil((x1 - x0) / step) + 1;
  const rows = Math.ceil((z1 - z0) / step) + 1;
  const heights = new Float32Array(columns * rows);
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < columns; i++) {
      const x = x0 + i * step;
      const z = z0 + j * step;
      const inside = flatDepth(land, x, z);
      if (inside > 0) {
        heights[j * columns + i] = bankHeight(snow, x, z) * smoothstepBetween(0, fade, inside);
      }
    }
  }

  // The corner of the grid at an index, which gets its vertex at its first use.
  const vertices = new Int32Array(columns * rows).fill(-1);
  const vertexAt = (at: number): number => {
    if (vertices[at]! < 0) {
      const x = x0 + (at % columns) * step;
      const z = z0 + Math.floor(at / columns) * step;
      const height = heights[at]!;
      const lift = height > least / 3 ? height : -sink;
      vertices[at] = arrays.positions.length / 3;
      arrays.positions.push(x, land.floor + lift, z);
      arrays.colors.push(...lightAt(bake, [x, land.floor, z], [0, 1, 0]));
      arrays.lifts.push(lift);
    }
    return vertices[at]!;
  };
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < columns; i++) {
      const at = j * columns + i;
      const top = Math.max(
        heights[at]!,
        heights[at + 1]!,
        heights[at + columns]!,
        heights[at + columns + 1]!,
      );
      if (top < least) {
        continue;
      }
      const a = vertexAt(at);
      const b = vertexAt(at + 1);
      const c = vertexAt(at + columns);
      const d = vertexAt(at + columns + 1);
      if ((i + j) % 2 === 0) {
        arrays.index.push(a, c, b, b, c, d);
      } else {
        arrays.index.push(a, c, d, a, d, b);
      }
    }
  }
}

/**
 * Builds the ground of the town: rings from the stage out, flat in the square and with soft hills
 * around it, and the banks of cleared snow along the edge of the paving. The colors hold the
 * baked light alone, of the sky, the moon, the stage, the great tree, the lamps, the stalls, and
 * the windows, and the shader gives the stones and the snow.
 *
 * @param radius The radius of the ground, in meters.
 * @param half The half of the stage side, in meters.
 * @param land The land.
 * @param snow The snow, with the paving and the trodden paths.
 * @param bake The lights of the bake.
 * @returns The geometry, with an index, smooth colors, and the height of each corner above the
 *   land in the attribute `lift`.
 */
export function groundGeometry(
  radius: number,
  half: number,
  land: Land,
  snow: GroundSnow,
  bake: Bake,
): BufferGeometry {
  const radii = ringRadii(radius, half);
  const rings = radii.length - 1;
  const segments = LAND.segments;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const random = mulberry32(31);
  for (let i = 0; i <= rings; i++) {
    const r = radii[i]!;
    const step = i > 0 && i < rings ? (radii[i + 1]! - radii[i - 1]!) / 2 : 0;
    for (let k = 0; k < segments; k++) {
      const a = ((k + (i % 2) * 0.5) / segments) * Math.PI * 2;
      const jitter = (random() - 0.5) * step * 0.5;
      const x = Math.sin(a) * (r + jitter);
      const z = Math.cos(a) * (r + jitter);
      const y = land.floor + landHeight(land, x, z);
      const light = lightAt(bake, [x, y, z], landNormal(land, x, z, LAND.hills.relief));
      positions.push(x, y, z);
      colors.push(...light);
    }
  }
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < segments; k++) {
      const a = i * segments + k;
      const b = i * segments + ((k + 1) % segments);
      const c = (i + 1) * segments + k;
      const d = (i + 1) * segments + ((k + 1) % segments);
      if (i % 2 === 0) {
        index.push(a, c, b, b, c, d);
      } else {
        index.push(a, c, d, a, d, b);
      }
    }
  }
  const lifts = Array.from({ length: positions.length / 3 }, () => 0);
  addBanks({ positions, colors, lifts, index }, land, snow, bake);
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setAttribute('lift', new BufferAttribute(new Float32Array(lifts), 1));
  geometry.setIndex(index);
  return geometry;
}

/** The trodden paths of a town as a texture for the shader of the ground. */
interface TroddenMap {
  /**
   * The texture: the distance of each texel from the side of the nearest path, in meters, as a
   * half float with no filter. The shader mixes the four texels around a place itself, because
   * the steps of the filter of a GPU, and of a distance in 8 bits, were rings in the light of
   * the snow.
   */
  readonly texture: DataTexture;
  /** The box of the texture on the floor: its least x and z, and 1 / its width and its depth. */
  readonly box: Vector4;
}

/**
 * Makes the texture of the trodden paths. The shader of the ground reads one texel in place of
 * the distance from each part of each path. A distance changes evenly between two texels, so a
 * coarse texture gives a clean side of a path.
 *
 * @param paths The paths.
 * @returns The texture and its box.
 */
export function troddenMap(paths: readonly Trodden[]): TroddenMap {
  const { texel, margin, far } = SNOW.texture;
  const points = paths.flatMap((path) => path.points);
  if (points.length === 0) {
    const none = new Uint16Array([DataUtils.toHalfFloat(far)]);
    const texture = new DataTexture(none, 1, 1, RedFormat, HalfFloatType);
    texture.needsUpdate = true;
    return { texture, box: new Vector4(0, 0, 0, 0) };
  }
  const reach = margin + Math.max(...paths.map((path) => path.half));
  const x0 = Math.min(...points.map((p) => p[0])) - reach;
  const z0 = Math.min(...points.map((p) => p[1])) - reach;
  const columns = Math.ceil((Math.max(...points.map((p) => p[0])) + reach - x0) / texel);
  const rows = Math.ceil((Math.max(...points.map((p) => p[1])) + reach - z0) / texel);
  const distances = new Float32Array(columns * rows).fill(far);
  // Each part of a path writes only the texels within its reach.
  for (const path of paths) {
    const reachOf = path.half + far;
    const last = Math.max(1, path.points.length - 1);
    for (let k = 0; k < last; k++) {
      const a = path.points[k]!;
      const b = path.points[Math.min(k + 1, path.points.length - 1)]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const i0 = Math.max(0, Math.floor((Math.min(a[0], b[0]) - reachOf - x0) / texel));
      const i1 = Math.min(columns - 1, Math.ceil((Math.max(a[0], b[0]) + reachOf - x0) / texel));
      const j0 = Math.max(0, Math.floor((Math.min(a[1], b[1]) - reachOf - z0) / texel));
      const j1 = Math.min(rows - 1, Math.ceil((Math.max(a[1], b[1]) + reachOf - z0) / texel));
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const x = x0 + (i + 0.5) * texel - a[0];
          const z = z0 + (j + 0.5) * texel - a[1];
          const t = Math.min(1, Math.max(0, (x * dx + z * dz) / Math.max(dx * dx + dz * dz, 1e-9)));
          const d = Math.sqrt((x - dx * t) ** 2 + (z - dz * t) ** 2) - path.half;
          const at = j * columns + i;
          distances[at] = Math.min(distances[at]!, d);
        }
      }
    }
  }
  const data = Uint16Array.from(distances, (d) => DataUtils.toHalfFloat(d));
  const texture = new DataTexture(data, columns, rows, RedFormat, HalfFloatType);
  // A row of half floats has no padding to 4 bytes.
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return { texture, box: new Vector4(x0, z0, 1 / (columns * texel), 1 / (rows * texel)) };
}

/**
 * The plain cottages of the town: the far cottages on the hills around it, and the cottages
 * beside its streets and on the rising ground behind its square, which the town places. The
 * values are in meters.
 */
export const FAR_COTTAGES = {
  /**
   * The place of each far cottage, x and z, as parts of the town unit. The town drops a far
   * cottage that stands on a street or at a plain cottage of the town.
   */
  places: [
    [-1.3, -2.55],
    [1.1, -2.8],
    [-2.25, -3.5],
    [1.9, -4.1],
    [-3.5, -2.1],
    [3.35, -2.6],
    [-4.1, -0.5],
    [3.95, 0.1],
    [-2.7, -5.3],
    [3.0, -5.6],
    [-4.6, -3.6],
  ],
  /** The least distance of a far cottage from the flat ground. */
  start: 5,
  /** The width, the depth, and the height of the walls of a far cottage, and the rise of its roof. */
  size: [5.2, 4.2, 2.3, 2.6],
  /** The paints of the walls, in linear values: Falu red, ochre, and dark brown. */
  paints: [
    [0.25, 0.035, 0.02],
    [0.45, 0.28, 0.06],
    [0.11, 0.055, 0.03],
  ],
  /** The light of a lit window, in linear values. */
  window: [1.7, 0.9, 0.32],
  /** The radius of the footprint of a far cottage for the cutaway of the square. */
  reach: 4,
  /** The radius of the level place under a far cottage. */
  pad: 8,
  /** The dark wood of the boards along the eaves and the verges, in linear values. */
  boards: [0.05, 0.028, 0.016],
} as const;

/** One plain cottage: a far cottage on a hill, or a cottage beside a street of the town. */
export interface FarCottage {
  /** The middle of the foot of the cottage on the land. */
  readonly at: Vec3;
  /** The unit direction out of its front on the floor, x and z: toward the stage or a street. */
  readonly out: readonly [number, number];
  /** The number of the cottage, which sets its paint. */
  readonly index: number;
}

/**
 * Gives the level place under each far cottage, so that the hill does not cut its walls.
 *
 * @param land The land of the cottages.
 * @param cottages The far cottages.
 * @returns The level places.
 */
export function cottagePads(land: Land, cottages: readonly FarCottage[]): Pad[] {
  return cottages.map((c) => [c.at[0], c.at[2], c.at[1] - land.floor, FAR_COTTAGES.pad]);
}

/**
 * Places the far cottages on the hills, each with its front toward the stage.
 *
 * @param land The land, with no level places.
 * @param unit The town unit.
 * @returns The cottages that stand clear of the flat ground.
 */
export function placeFarCottages(land: Land, unit: number): FarCottage[] {
  const cottages: FarCottage[] = [];
  for (const [index, [px, pz]] of FAR_COTTAGES.places.entries()) {
    const x = px * unit;
    const z = pz * unit;
    if (flatDistance(land, x, z) < FAR_COTTAGES.start) {
      continue;
    }
    const reach = Math.hypot(x, z);
    cottages.push({
      at: [x, land.floor + landHeight(land, x, z), z],
      out: [-x / reach, -z / reach],
      index,
    });
  }
  return cottages;
}

/**
 * Gives a point of a far cottage.
 *
 * @param cottage The cottage.
 * @param u The distance along the front from its middle.
 * @param y The height above its foot.
 * @param d The distance out of its middle toward the stage.
 * @returns The point.
 */
function onCottage(cottage: FarCottage, u: number, y: number, d: number): Vec3 {
  const [ox, oz] = cottage.out;
  return [cottage.at[0] + oz * u + ox * d, cottage.at[1] + y, cottage.at[2] - ox * u + oz * d];
}

/**
 * Gives the lights that the far cottages add to the bake: the glow of the windows of each cottage
 * on the snow in front of it.
 *
 * @param cottages The cottages.
 * @returns The lights.
 */
export function farCottageLights(cottages: readonly FarCottage[]): BakeLight[] {
  const depth = FAR_COTTAGES.size[1];
  return cottages.map((cottage) => ({
    at: onCottage(cottage, 0, 1.1, depth / 2 + 1.3),
    color: [0.55, 0.3, 0.1],
    reach: 2.6,
  }));
}

/**
 * Adds one far cottage: four walls of painted boards, a roof of tiles under snow with its eave
 * toward the stage and dark boards along its edges, a chimney, and lit windows in its front and
 * in its gables.
 *
 * @param list The triangles.
 * @param bake The lights of the bake.
 * @param cottage The cottage.
 * @param snow The linear color of the snow.
 * @param bulbs The list that takes the glow of each window.
 * @returns The top of the chimney, where its smoke starts.
 */
export function addFarCottage(
  list: Triangles,
  bake: Bake,
  cottage: FarCottage,
  snow: Rgb,
  bulbs: Bulb[],
): Vec3 {
  const [width, depth, wall, rise] = FAR_COTTAGES.size;
  const paint = FAR_COTTAGES.paints[cottage.index % FAR_COTTAGES.paints.length]!;
  const hw = width / 2;
  const hd = depth / 2;
  const at = (u: number, y: number, d: number): Vec3 => onCottage(cottage, u, y, d);
  const face = (a: Vec3, b: Vec3, c: Vec3, d: Vec3, color: Rgb): void => {
    list.lit(bake, a, b, c, color);
    list.lit(bake, a, c, d, color);
  };
  // The walls reach below the foot, because the cottage stands on a slope.
  const foot = -1.2;
  face(at(-hw, foot, hd), at(hw, foot, hd), at(hw, wall, hd), at(-hw, wall, hd), paint);
  face(at(hw, foot, -hd), at(-hw, foot, -hd), at(-hw, wall, -hd), at(hw, wall, -hd), paint);
  for (const sign of [-1, 1]) {
    const u = sign * hw;
    const front = at(u, foot, sign * hd);
    const back = at(u, foot, -sign * hd);
    face(front, back, at(u, wall, -sign * hd), at(u, wall, sign * hd), paint);
    list.lit(bake, at(u, wall, sign * hd), at(u, wall, -sign * hd), at(u, wall + rise, 0), paint);
  }
  // The roof: two slopes of tiles under snow, which reach past the walls. A dark board runs along
  // each eave and each verge, so that the white roof shows against the white hill.
  const over = 0.45;
  const low = wall - (over * rise) / hd;
  const ridge = wall + rise;
  const boards = FAR_COTTAGES.boards;
  for (const sign of [-1, 1]) {
    const eave = sign * (hd + over);
    const left = -sign * (hw + over);
    list.withSurface(SURFACES.roof, () =>
      face(
        at(left, low, eave),
        at(-left, low, eave),
        at(-left, ridge, 0),
        at(left, ridge, 0),
        [1, 1, 1],
      ),
    );
    face(
      at(left, low - 0.2, eave),
      at(-left, low - 0.2, eave),
      at(-left, low, eave),
      at(left, low, eave),
      boards,
    );
    for (const end of [left, -left]) {
      const out = end === left ? 1 : -1;
      const [a, b] =
        out > 0 ? [at(end, ridge, 0), at(end, low, eave)] : [at(end, low, eave), at(end, ridge, 0)];
      face([a[0], a[1] - 0.2, a[2]], [b[0], b[1] - 0.2, b[2]], b, a, boards);
    }
  }
  // The chimney: a stack of stone with snow on its top.
  const stone: Rgb = [0.3, 0.27, 0.23];
  const cu = hw * 0.45;
  const cr = 0.28;
  const top = wall + rise + 0.75;
  for (let k = 0; k < 4; k++) {
    const a0 = (k / 4) * Math.PI * 2 + Math.PI / 4;
    const a1 = ((k + 1) / 4) * Math.PI * 2 + Math.PI / 4;
    const corner = (a: number, y: number): Vec3 => at(cu + Math.cos(a) * cr, y, Math.sin(a) * cr);
    face(
      corner(a1, wall + rise * 0.6),
      corner(a0, wall + rise * 0.6),
      corner(a0, top),
      corner(a1, top),
      stone,
    );
    list.lit(bake, corner(a1, top), corner(a0, top), at(cu, top + 0.12, 0), snow);
  }
  // The lit windows, each with a soft glow: two in the front, and one in each gable.
  const [r, g, b] = FAR_COTTAGES.window;
  const pane = (p: Vec3, q: Vec3, height: number, glow: Vec3): void => {
    const p1: Vec3 = [p[0], p[1] + height, p[2]];
    const q1: Vec3 = [q[0], q[1] + height, q[2]];
    list.add(p, q, q1, [r, g, b]);
    list.add(p, q1, p1, [r * 0.8, g * 0.8, b * 0.8]);
    // The glazing bars: an upright bar and a level bar a little in front of the pane, so that
    // the pane reads as a window from a camera near the cottage.
    const lift = [(glow[0] - (p[0] + q[0]) / 2) * 0.2, (glow[2] - (p[2] + q[2]) / 2) * 0.2];
    const on = (u: number, v: number): Vec3 => [
      p[0] + (q[0] - p[0]) * u + lift[0]!,
      p[1] + height * v,
      p[2] + (q[2] - p[2]) * u + lift[1]!,
    ];
    for (const [u0, v0, u1, v1] of [
      [0.46, 0, 0.54, 1],
      [0, 0.52, 1, 0.6],
    ] as const) {
      list.add(on(u0, v0), on(u1, v0), on(u1, v1), boards);
      list.add(on(u0, v0), on(u1, v1), on(u0, v1), boards);
    }
    bulbs.push({ at: glow, color: [0.9, 0.5, 0.17], size: 1.5, phase: cottage.index });
  };
  for (const u of [-hw * 0.5, hw * 0.45]) {
    const d = hd + 0.03;
    pane(at(u - 0.38, 0.85, d), at(u + 0.38, 0.85, d), 0.9, at(u, 1.3, d + 0.1));
  }
  for (const sign of [-1, 1]) {
    const u = sign * (hw + 0.03);
    pane(
      at(u, wall + 0.25, sign * 0.3),
      at(u, wall + 0.25, -sign * 0.3),
      0.8,
      at(u + sign * 0.1, wall + 0.65, 0),
    );
  }
  return at(cu, top, 0);
}

// The ground: as the near parts of the town, which keep their depth to the far plane. A corner
// of a bank of snow also gives the height of the land under it.
export const GROUND_VERTEX = /* glsl */ `
attribute float lift;
varying vec3 vColor;
varying vec3 vWorld;
varying float vLand;
void main() {
  vColor = color;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vWorld = world.xyz;
  vLand = world.y - lift;
  gl_Position = projectionMatrix * viewMatrix * world;
  gl_Position.z = min(gl_Position.z, gl_Position.w * 0.999999);
}
`;

/**
 * The sizes of the surface of the ground, which {@link GROUND_FRAGMENT} draws. The values are in
 * meters, unless a comment says more.
 */
export const GROUND = {
  /** The width and the depth of a cobblestone with its joint. */
  cobble: [0.27, 0.18],
  /** The height of the round top of a cobblestone above its joint. */
  crown: 0.014,
  /** The depth of the sheet of snow past the paving. */
  sheet: 0.11,
  /** The height of the wide drifts and of the small drifts of the sheet. */
  drift: [0.11, 0.035],
  /** The largest depth of the dust of snow on the paving near its edge. */
  dust: 0.045,
  /** The largest depth of the snow in the joints of the bare paving. */
  joints: 0.007,
  /** The depth of the trodden snow on a street on a hill. */
  packed: 0.05,
  /** How much a slope of the height changes the light, as a factor of the slope. */
  form: 2.6,
  /**
   * The old snow on the paving: the least depth of its layer and the depth that its noise adds,
   * the depth of a heap, how much the ruts lower the layer, the half of the width of the trodden
   * strip with its soft side, the distance of a rut from the middle of the street with its half
   * width, the noise below which the layer is gone in a quiet place and in a busy place, how much
   * a rut darkens the snow, the depth of a footprint, the distance between two steps, and the
   * distances from the middle of the street between which the street ends.
   */
  street: {
    layer: [0.02, 0.018],
    heap: 0.05,
    rutCut: 0.45,
    strip: [0.3, 1.2],
    rut: [0.75, 0.3],
    keep: [0.3, 0.52],
    rutTone: 0.2,
    dent: 0.012,
    stride: 0.55,
    reach: [2.4, 3.6],
  },
} as const;

// The ground of the town, as in `town-target.webp`: warm brown cobblestones in rows with a half
// offset on the paving (`paved()` of christmas-town-streets.ts), and snow past its edge. One
// height gives both: the round top of each stone, and the depth of the snow over the stones. The
// snow covers a place where it is deeper than the stone is high, so thin snow fills the joints
// first and the tops of the stones show through it. The snow is thin and gray on the paving near
// its edge, it rises to a bank of cleared snow along the edge, and it lies in soft drifts past
// the bank. The middle of a street, where people walk, is bare, dark, and damp. The slope of the
// height sets the light of each place: a slope toward the stage or the moon is light, and the
// other slope is in blue shade. Far from the camera, the stones fade to their mean, so they do
// not shimmer. The snow glitters: a few cells of a fine grid hold a crystal, which flashes when
// the view meets its facet.
export const GROUND_FRAGMENT = /* glsl */ `
uniform float uHalf;
uniform float uFloor;
uniform vec3 uMoon;
uniform sampler2D uPaths;
uniform vec4 uPathBox;
varying vec3 vColor;
varying vec3 vWorld;
varying float vLand;
${PAVING_GLSL}
${SNOW_GLSL}
${LAMP_GLSL}
${GRAIN_GLSL}
${GLINT_GLSL}
// The distance from the side of the nearest trodden path: the four texels around the place, mixed.
float pathDistance(vec2 p) {
  ivec2 last = textureSize(uPaths, 0) - 1;
  vec2 t = (p - uPathBox.xy) * uPathBox.zw * vec2(last + 1) - 0.5;
  ivec2 a = clamp(ivec2(floor(t)), ivec2(0), last);
  ivec2 b = min(a + 1, last);
  vec2 f = clamp(t - vec2(a), 0.0, 1.0);
  float near = mix(texelFetch(uPaths, a, 0).r, texelFetch(uPaths, ivec2(b.x, a.y), 0).r, f.x);
  float far = mix(texelFetch(uPaths, ivec2(a.x, b.y), 0).r, texelFetch(uPaths, b, 0).r, f.x);
  return mix(near, far, f.y);
}

void main() {
  vec2 p = vWorld.xz;
  float hill = vLand - uFloor;
  float reach = length(cameraPosition - vWorld);
  float near = 1.0 - smoothstep(10.0, 34.0, reach);

  vec2 size = vec2(${glslFloat(GROUND.cobble[0])}, ${glslFloat(GROUND.cobble[1])});
  float fine = clamp(1.6 - (fwidth(p.x) / size.x + fwidth(p.y) / size.y) * 1.5, 0.0, 1.0);

  // The distance from the edge of the snow. Where the snow is whole (the sheet is 1), the shader
  // skips each term that the sheet or the depth of the snow turns to zero. Each skip gives the
  // same value as the full term.
  float d = paved(p) + snowWander(p);
  float sheet = smoothstep(-0.2, 0.45, d);

  // The trodden paths: the distance from the side of the nearest path, with an uneven side. The
  // noise moves the side by at most 0.1 m, so a place 0.6 m from the path is off the path.
  float trail = pathDistance(p);
  if (trail < 0.6) {
    trail += (snowNoise(p * 2.3 + 5.0) - 0.5) * 0.2;
  }
  float trod = 1.0 - smoothstep(0.0, ${glslFloat(SNOW.path.soft)}, trail);

  // The depth of the snow. Past the edge: a sheet with drifts, and the bank of cleared snow.
  float drift = 0.0;
  if (d > 0.4) {
    drift = (${glslFloat(GROUND.drift[0])} * (snowNoise(p * 0.22 + 3.0) - 0.5) + ${glslFloat(GROUND.drift[1])} * (snowNoise(p * 0.9 + 7.0) - 0.5)) * smoothstep(0.4, 2.6, d);
  }
  float bank = 0.0;
  if (d > ${glslFloat(SNOW.bank.rise[0])} && d < ${glslFloat(SNOW.bank.fall[1])}) {
    bank = snowBank(p, d);
  }
  float depth = sheet * (${glslFloat(GROUND.sheet)} + drift) + bank * (1.0 - trod);
  // The snow of a path is packed, with footprints: an oval dent in each cell of a grid, each
  // with its own place and turn.
  depth = mix(depth, min(depth, ${glslFloat(SNOW.path.packed)}), trod);
  // A pixel far from the camera, or with no snow, or off the paths, has no footprint, so it skips
  // the work.
  float print = 0.0;
  float printReach = sheet * near * (1.0 - smoothstep(0.0, 0.5, trail));
  if (printReach > 0.0) {
    vec2 fq = p * 2.6 + 17.0;
    vec2 fi = floor(fq);
    vec2 turn = normalize(vec2(snowHash(fi + 1.0), snowHash(fi + 2.0)) - 0.5 + 1e-3);
    vec2 ff = fract(fq) - 0.5 - (vec2(snowHash(fi + 3.0), snowHash(fi + 4.0)) - 0.5) * 0.3;
    print = 1.0 - smoothstep(0.15, 1.0, length(vec2(dot(ff, turn) / 0.3, dot(ff, vec2(-turn.y, turn.x)) / 0.16)));
    print *= step(0.35, snowHash(fi + 6.0));
    print *= printReach;
  }
  depth -= ${glslFloat(SNOW.path.print)} * print;

  // The street: its trodden strip in the middle, with a rut of a sled or a cart on each side.
  // Both are zero off the street, which also skips the wander of the strip.
  float stageOut = max(abs(p.x) - uHalf, abs(p.y) - uHalf);
  float inStreet = smoothstep(uHalf - 0.3, uHalf + 1.4, p.y);
  float streetWide = 1.0 - smoothstep(${glslFloat(GROUND.street.reach[0])}, ${glslFloat(GROUND.street.reach[1])}, abs(p.x));
  float strip = 0.0;
  float rut = 0.0;
  if (inStreet > 0.0) {
    float wander = (snowNoise(vec2(p.y * 0.2 + 5.0, 3.0)) - 0.5) * 1.5 + (snowNoise(vec2(p.y * 0.9, 8.0)) - 0.5) * 0.3;
    float across = p.x - wander;
    strip = (1.0 - smoothstep(${glslFloat(GROUND.street.strip[0])}, ${glslFloat(GROUND.street.strip[1])}, abs(across))) * inStreet;
    if (streetWide > 0.0) {
      float railGap = abs(abs(across) - ${glslFloat(GROUND.street.rut[0])});
      float railBreak = smoothstep(0.15, 0.45, snowNoise(vec2(p.y * 0.3 + 14.0, step(0.0, across) * 7.0)));
      rut = (1.0 - smoothstep(0.0, ${glslFloat(GROUND.street.rut[1])}, railGap)) * railBreak * inStreet * streetWide;
    }
  }

  // On the paving: the middle of a street, where people walk, is bare, dark, and damp. A dust of
  // snow grows toward the edge and behind the stage, where few people walk, with a little snow in
  // the joints. Where the sheet is 1, the walked share is 0 and the dust is 1, and the layer of
  // old snow below adds no depth.
  float walked = 0.0;
  float dust = 1.0;
  float wet = 0.0;
  if (sheet < 1.0) {
    walked = 1.0 - smoothstep(-2.6, -0.8, d + (snowNoise(p * 0.5 + 31.0) - 0.5) * 1.6);
    dust = smoothstep(-1.5, -0.15, d + (snowNoise(p * 0.8 + 40.0) - 0.5) * 1.0);
    dust = max(dust, 0.75 * smoothstep(uHalf - 0.5, uHalf + 2.5, -p.y));
    float thin = ${glslFloat(GROUND.dust)} * dust * (0.25 + 0.95 * snowNoise(p * 1.9 + 11.0));
    thin += ${glslFloat(GROUND.joints)} * smoothstep(0.45, 0.85, snowNoise(p * 0.9 + 60.0)) * (1.0 - 0.85 * walked);
    // A layer of old, packed snow over most of the paving, and the stones show only where people
    // wore it away. The main street has a trodden strip in its middle with a rut of a sled or a
    // cart on each side. The square around the stage has a thinner layer, and its worn ring
    // around the stage keeps the cobbles in view. The layer is whole at the edge of the paving, so
    // that it joins the snow past it with no line.
    float lane = 1.0 - smoothstep(0.0, 1.2, abs(stageOut - 1.5) - 0.7);
    float traffic = clamp(0.95 * strip + 0.5 * (1.0 - smoothstep(0.2, 2.6, stageOut)) + 0.22 * lane + 0.1 * walked, 0.0, 1.0);
    float edgeShare = smoothstep(-3.6, -0.4, d);
    float flecks = snowNoise(p * 0.55 + 80.0) * 0.4 + snowNoise(p * 1.5 + 90.0) * 0.3 + snowNoise(p * 4.3 + 95.0) * 0.15 + snowNoise(p * 9.0 + 97.0) * 0.15;
    float margin = flecks - mix(${glslFloat(GROUND.street.keep[0])}, ${glslFloat(GROUND.street.keep[1])}, traffic) + 0.2 * edgeShare;
    float sprinkle = smoothstep(-0.09, 0.09, margin);
    // Wet stones lie around a worn place, where the snow turned to slush.
    wet = smoothstep(-0.26, -0.04, margin) * (1.0 - smoothstep(0.0, 0.1, margin));
    float layer = ${glslFloat(GROUND.street.layer[0])} + ${glslFloat(GROUND.street.layer[1])} * snowNoise(p * 2.1 + 99.0);
    layer *= mix(1.0, 0.6, smoothstep(0.0, 1.5, 1.8 - abs(stageOut - 0.8)) * (1.0 - inStreet));
    float heap = smoothstep(0.78, 0.94, snowNoise(p * 0.8 + 120.0)) * (1.0 - strip);
    float street = layer * (1.0 - ${glslFloat(GROUND.street.rutCut)} * rut) + ${glslFloat(GROUND.street.heap)} * heap;
    // Footprints in the snow beside the trodden strip: a dent with a soft rim, a step at a time.
    // The footprints show only near the camera and on the street.
    float stride = ${glslFloat(GROUND.street.stride)};
    float dent = 0.0;
    float lip = 0.0;
    if (inStreet * near > 0.0) {
      float stepAt = floor(p.y / stride);
      float sideStep = mod(stepAt, 2.0) - 0.5;
      float walkBy = -1.55 + (snowNoise(vec2(p.y * 0.2 + 40.0, 1.0)) - 0.5) * 0.8 + sideStep * 0.2;
      vec2 foot = vec2((p.x - walkBy) / 0.075, (p.y - (stepAt + 0.5) * stride) / 0.16);
      float footLength = length(foot);
      float walkOn = step(0.3, snowHash(vec2(stepAt, 12.0))) * smoothstep(0.35, 0.6, snowNoise(vec2(p.y * 0.18 + 70.0, 2.0))) * inStreet * near;
      dent = (1.0 - smoothstep(0.5, 0.95, footLength)) * walkOn;
      lip = smoothstep(0.7, 1.0, footLength) * (1.0 - smoothstep(1.0, 1.5, footLength)) * walkOn;
    }
    thin += (street * sprinkle + ${glslFloat(GROUND.street.dent)} * (lip * 0.45 - dent)) * smoothstep(0.012, 0.03, street * sprinkle + 0.012 * dent);
    depth += thin * (1.0 - sheet);
  }
  // Trodden snow lies on a street on a hill, where few people walk: bare stones there were a
  // dark streak on the hill.
  float packed = smoothstep(0.15, 1.2, hill) * (1.0 - sheet);
  depth = max(depth, ${glslFloat(GROUND.packed)} * packed);

  // The cobbles: the round top of a stone is 1 on its flat middle and 0 in the joint. Snow that
  // is 0.05 m deep hides the stones: the cover and the thickness of the snow are both 1 there. So
  // a place with such snow skips the stones. The share of the stones in a pixel falls to 0 with
  // a zero slope at this depth, so a quad with two sides of the limit shows no seam.
  float top = 0.0;
  float crown = 0.0;
  vec3 stones = vec3(0.0);
  if (depth < 0.05) {
    // Each row has its own stone width and its own shift, and each stone has its own size and
    // place in its cell, so that the paving is laid by hand and no lattice shows.
    float row = floor(p.y / size.y);
    float rowWide = size.x * (0.82 + 0.4 * snowHash(vec2(row, 3.0)));
    vec2 q = vec2(p.x / rowWide + 0.5 * mod(row, 2.0) + snowHash(vec2(row, 8.0)), p.y / size.y);
    vec2 id = floor(q);
    float h1 = snowHash(id);
    float h2 = snowHash(id + 23.0);
    float h3 = snowHash(id + 41.0);
    vec2 f = fract(q) - 0.5 - (vec2(h2, h3) - 0.5) * 0.08;
    vec2 e = abs(f) - (vec2(0.3, 0.27) + (vec2(h3, h1) - 0.5) * vec2(0.08, 0.06) - 0.03);
    float dist = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - (0.1 + 0.08 * h2);
    top = mix(0.55, 1.0 - smoothstep(-0.2, 0.07, dist), fine);
    crown = ${glslFloat(GROUND.crown)} * top * (1.0 - smoothstep(0.3, 0.9, d));


    // The stones: a warm brown with a tone for each stone, a few gray stones, and dark joints.
    float tone = h1;
    vec3 rock = mix(vec3(0.225, 0.14, 0.09), vec3(0.35, 0.225, 0.14), tone);
    rock = mix(rock, vec3(0.27, 0.22, 0.19), 0.6 * step(0.82, snowHash(id + 57.0)));
    rock *= mix(vec3(1.0), vec3(0.88, 0.95, 1.12), step(0.9, h3) * 0.8);
    rock *= 0.9 + 0.2 * h2;
    rock *= (0.9 + 0.2 * snowNoise(p * 0.35 + 70.0)) * (0.86 + 0.2 * top);
    float aa = fwidth(dist) * 1.5 + 1e-4;
    float stone = 1.0 - smoothstep(-aa, aa, dist);
    stones = mix(vec3(0.26, 0.165, 0.105), mix(vec3(0.15, 0.1, 0.072), rock, stone), fine);
    // Damp stones are darker, with a little sheen on their tops.
    float damp = max(max(walked, dust * 0.6), wet);
    stones *= 1.0 - 0.2 * damp;
    stones += 0.035 * damp * top * fine;
  }

  // The snow covers a place where it is deeper than the stone is high. Thin snow is gray slush,
  // and the stones show through it.
  // Deep snow fills the joints and hides the round tops, so that the stones leave no lattice in it.
  float over = depth - crown * (1.0 - smoothstep(0.012, 0.034, depth));
  float cover = smoothstep(-0.002 - 0.02 * (1.0 - fine), 0.008 + 0.02 * (1.0 - fine), over);
  float thick = smoothstep(0.0, 0.05, over);
  vec3 snow = mix(vec3(0.5, 0.49, 0.54), vec3(0.67, 0.72, 0.85), thick);
  // Thin snow at a worn place is slush: gray with a warm brown tint from the stones under it.
  snow = mix(snow, vec3(0.44, 0.38, 0.38), 0.55 * wet * (1.0 - thick) * (1.0 - sheet));
  snow *= 1.0 - 0.1 * max(packed, trod * sheet) - 0.1 * print - ${glslFloat(GROUND.street.rutTone)} * rut;
  vec3 base = mix(stones, snow, cover * (0.5 + 0.5 * thick));

  // The slope of the height, from its change over the pixels around this place.
  float height = max(depth, crown * fine);
  vec2 px = dFdx(p);
  vec2 py = dFdy(p);
  float hx = dFdx(height);
  float hy = dFdy(height);
  float det = px.x * py.y - px.y * py.x;
  vec2 slope = vec2(hx * py.y - hy * px.y, hy * px.x - hx * py.x) / (abs(det) > 1e-9 ? det : 1e-9);
  // The grain of the snow: small soft lumps, with less on the packed snow of a path.
  float snowShare = cover * (0.5 + 0.5 * thick);
  float grainFade = 1.0 - smoothstep(${glslFloat(GRAIN.fade[0])}, ${glslFloat(GRAIN.fade[1])}, reach);
  if (snowShare * grainFade > 0.0) {
    vec3 grain = grainAtGradient(p, px, py);
    slope += grain.xy * snowShare * (1.0 - 0.6 * trod) * grainFade;
    base *= 1.0 + ${glslFloat(GRAIN.tone)} * grain.z * snowShare * grainFade;
  }
  slope *= min(1.0, 1.2 / max(length(slope), 1e-4)) * (1.0 - smoothstep(45.0, 90.0, reach));
  // The warm light comes from the stage, and the cool light from the moon.
  float warmth = clamp(2.2 * (vColor.r - vColor.b) / max(vColor.r + vColor.b, 1e-4), 0.0, 1.0);
  vec2 toLight = normalize(mix(normalize(uMoon.xz), -p / max(length(p), 1e-3), warmth) + 1e-4);
  // In a pool of lamp light, the relief takes its light from the lamps: the direction turns
  // toward them, and it shortens near a lamp, where the light comes from above.
  vec4 lamps = lampLight(vWorld);
  toLight = mix(toLight, lamps.xz, lamps.w);
  float form = clamp(1.0 - ${glslFloat(GROUND.form)} * dot(slope, toLight), 0.62, 1.45);
  vec3 light = vColor * form;
  light *= mix(vec3(1.0), vec3(0.8, 0.9, 1.3), clamp(1.6 * (1.0 - form), 0.0, 1.0));
  light *= mix(vec3(1.0), vec3(1.08, 1.0, 0.9), clamp(2.0 * (form - 1.0), 0.0, 1.0));
  vec3 color = light * base;
  // The snow scatters light inside: thin and shaded snow glows a soft cyan blue, and snow in the
  // light of a lamp glows warm at its lit side.
  float shaded = clamp((1.0 - form) * 2.5, 0.0, 1.0);
  float scatter = snowShare * (0.3 + 0.7 * shaded + 0.5 * (1.0 - thick)) * (1.0 - lamps.w);
  color += scatter * vec3(0.005, 0.024, 0.04) * grainFade;
  color += snowShare * lamps.w * (1.0 - shaded) * vec3(0.03, 0.014, 0.004);

  // The normal of the stones and of the snow, from the slope of the height.
  vec3 view = normalize(cameraPosition - vWorld);
  vec3 tilt = normalize(vec3(-slope.x * ${glslFloat(LAMP_LOOK.tilt)}, 1.0, -slope.y * ${glslFloat(LAMP_LOOK.tilt)}));
  // Damp stones show the lamps as soft warm streaks. The streaks fade with the size of the stones
  // on the screen, so that they do not sparkle.
  float gloss = clamp(walked + 0.3 * dust, 0.0, 1.0) * top * (1.0 - cover) * fine * fine;
  if (gloss > 0.0) {
    color += lampGloss(vWorld, tilt, view) * gloss;
  }
  // The snow takes a pale sheen of the sky at a flat view angle.
  color += uSheen * skySheen(tilt, view) * cover * (0.5 + 0.5 * thick) * (1.0 - smoothstep(60.0, 160.0, reach));

  float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
  if (cover * thick >= 0.5) {
    color += snowGlints(p, view, lit, lamps.w, near);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;
