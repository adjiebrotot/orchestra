import { BufferAttribute, BufferGeometry } from 'three';

import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { Triangles, lightAt, mix, randomOf } from './christmas-town-mesh.ts';
import type { Bake } from './christmas-town-mesh.ts';

/**
 * The land of the Christmas town (design 4.5, venues): the ground of the square with the hills
 * around it, and the far land at the far plane, with their shaders.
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
  rings: { fine: 34, coarse: 38, reach: 11 },
  /** The number of vertices of each ring. */
  segments: 160,
  /** The flat ground around the buildings, past their walls. */
  margin: 3.5,
  /**
   * The hills around the town: the distance from the flat ground at which a hill has its full
   * height, the lowest and the highest hill, and the largest height for each meter from the stage
   * middle. The lowest camera of Free mode stands 10° above the stage, so a hill below this slope
   * stays below the camera.
   */
  hills: { rise: 32, height: [1.2, 8.5], slope: 0.1 },
} as const;

/** A flat part of the land: its least and largest x, and its least and largest z. */
export type Flat = readonly [number, number, number, number];

/** The land of one town: the height of its flat ground, and its flat parts under the buildings. */
export interface Land {
  /** The y of the flat ground. */
  readonly floor: number;
  /** The flat parts. The hills rise outside them. */
  readonly flats: readonly Flat[];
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
export function landNoise(x: number, z: number): number {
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
  const n = landNoise(x * 0.035, z * 0.035) * 0.65 + landNoise(x * 0.11 + 31, z * 0.11 + 17) * 0.35;
  const hill = share * (height[0] + (height[1] - height[0]) * n);
  return Math.min(hill, slope * Math.hypot(x, z) * share);
}

/**
 * Gives the unit normal of the land at a place, from the slopes of its height.
 *
 * @param land The land.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The normal.
 */
export function landNormal(land: Land, x: number, z: number): Vec3 {
  if (flatDistance(land, x, z) <= 0) {
    return [0, 1, 0];
  }
  const e = 0.5;
  const dx = (landHeight(land, x + e, z) - landHeight(land, x - e, z)) / (2 * e);
  const dz = (landHeight(land, x, z + e) - landHeight(land, x, z - e)) / (2 * e);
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
 * Builds the ground of the town: rings from the stage out, flat in the square and with soft hills
 * around it, with the baked light of the sky, the moon, the stage, the great tree, the lamps, the
 * stalls, and the windows. The colors hold the light alone, and the shader gives the stones and
 * the snow.
 *
 * @param radius The radius of the ground, in meters.
 * @param half The half of the stage side, in meters.
 * @param land The land.
 * @param bake The lights of the bake.
 * @returns The geometry, with an index and smooth colors.
 */
export function groundGeometry(
  radius: number,
  half: number,
  land: Land,
  bake: Bake,
): BufferGeometry {
  const radii = ringRadii(radius, half);
  const rings = radii.length - 1;
  const segments = LAND.segments;
  const positions: number[] = [];
  const colors: number[] = [];
  const index: number[] = [];
  const random = randomOf(31);
  for (let i = 0; i <= rings; i++) {
    const r = radii[i]!;
    const step = i > 0 && i < rings ? (radii[i + 1]! - radii[i - 1]!) / 2 : 0;
    for (let k = 0; k < segments; k++) {
      const a = ((k + (i % 2) * 0.5) / segments) * Math.PI * 2;
      const jitter = (random() - 0.5) * step * 0.5;
      const x = Math.sin(a) * (r + jitter);
      const z = Math.cos(a) * (r + jitter);
      const y = land.floor + landHeight(land, x, z);
      const light = lightAt(bake, [x, y, z], landNormal(land, x, z));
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
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('color', new BufferAttribute(new Float32Array(colors), 3));
  geometry.setIndex(index);
  return geometry;
}

/** One range of far mountains: its lowest and highest ridge, its seed, and its colors. */
interface FarRange {
  readonly base: number;
  readonly peak: number;
  readonly seed: number;
  readonly color: Rgb;
  readonly snow: Rgb;
}

/**
 * Builds the far land in directions from the camera: two ranges of mountains with snow on their
 * upper faces, a dark line of far pines on the horizon, and far snow fields below it. The shader
 * puts each point at the far plane, so the land has no parallax and the far plane does not cut it.
 *
 * @returns The geometry, with no index.
 */
export function farGeometry(): BufferGeometry {
  const list = new Triangles();
  const random = randomOf(4242);
  const ranges: readonly FarRange[] = [
    { base: 0.03, peak: 0.13, seed: 3.1, color: [0.03, 0.034, 0.075], snow: [0.11, 0.12, 0.2] },
    { base: 0.012, peak: 0.07, seed: 7.7, color: [0.014, 0.017, 0.04], snow: [0.06, 0.068, 0.12] },
  ];
  const n = 144;
  for (const range of ranges) {
    const heights: number[] = [];
    for (let k = 0; k <= n; k++) {
      const a = (k / n) * Math.PI * 2;
      const ridge =
        Math.abs(Math.sin(a * 3 + range.seed)) * 0.5 +
        Math.abs(Math.sin(a * 7.3 + range.seed * 2.1)) * 0.3 +
        Math.abs(Math.sin(a * 17.1 + range.seed * 0.7)) * 0.2;
      heights.push(range.base + (range.peak - range.base) * ridge ** 1.6 * (0.85 + 0.3 * random()));
    }
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * Math.PI * 2;
      const a1 = ((k + 1) / n) * Math.PI * 2;
      const h0 = heights[k]!;
      const h1 = heights[k + 1]!;
      const top0: Vec3 = [Math.sin(a0), h0, -Math.cos(a0)];
      const top1: Vec3 = [Math.sin(a1), h1, -Math.cos(a1)];
      const low0: Vec3 = [Math.sin(a0), -0.2, -Math.cos(a0)];
      const low1: Vec3 = [Math.sin(a1), -0.2, -Math.cos(a1)];
      const mid0: Vec3 = [top0[0], h0 - 0.025 - 0.02 * random(), top0[2]];
      const mid1: Vec3 = [top1[0], h1 - 0.025 - 0.02 * random(), top1[2]];
      const snowy = h0 + h1 > range.base * 2 + (range.peak - range.base) * 0.7;
      const cap = snowy ? range.snow : mix(range.color, range.snow, 0.3);
      // The left half of each face takes the light of the sunset glow, the right half the shade.
      const lit = mix(cap, range.color, k % 2 === 0 ? 0.15 : 0.55);
      list.add(mid0, top1, top0, lit);
      list.add(mid0, mid1, top1, mix(lit, range.color, 0.3));
      list.add(low0, mid1, mid0, range.color);
      list.add(low0, low1, mid1, range.color);
    }
  }
  // The far snow fields below the horizon, darker toward the far forest, and the forest: a dense
  // line of thin dark pines on the horizon. One tone for all pines gives no stripes.
  const field: Rgb = [0.024, 0.032, 0.075];
  const forest: Rgb = [0.008, 0.011, 0.024];
  for (let k = 0; k < n; k++) {
    const a0 = (k / n) * Math.PI * 2;
    const a1 = ((k + 1) / n) * Math.PI * 2;
    const top0: Vec3 = [Math.sin(a0), 0.006, -Math.cos(a0)];
    const top1: Vec3 = [Math.sin(a1), 0.006, -Math.cos(a1)];
    const low0: Vec3 = [top0[0], -0.3, top0[2]];
    const low1: Vec3 = [top1[0], -0.3, top1[2]];
    list.addColors(low0, top1, top0, field, forest, forest);
    list.addColors(low0, low1, top1, field, field, forest);
  }
  for (let k = 0; k < 520; k++) {
    const a = random() * Math.PI * 2;
    const w = 0.004 + 0.004 * random();
    const h = 0.01 + 0.028 * random() ** 2;
    const x = Math.sin(a);
    const z = -Math.cos(a);
    const tx = Math.cos(a) * w;
    const tz = Math.sin(a) * w;
    list.add([x - tx, 0.004, z - tz], [x + tx, 0.004, z + tz], [x, 0.004 + h, z], forest);
  }
  return list.geometry();
}

export const LAND_FRAGMENT = /* glsl */ `
varying vec3 vColor;
void main() {
  gl_FragColor = vec4(vColor, 1.0);
  #include <colorspace_fragment>
}
`;

// The ground of the town: cobblestones in rows with a half offset and snow in their gaps, and
// patches of snow, more toward the edges of the square and less on its trodden middle. Past the
// square, and on the hills, the snow is whole. A patch of snow has a thickness: its edge toward the
// moon is light, and its other edge puts the stones in shade. The snow lies in soft drifts, which
// are lighter on the side of the moon. Far from the camera, the stones fade to their mean, so they
// do not shimmer. The snow glitters: a few cells of a fine grid hold a crystal, which flashes when
// the view meets its facet.
export const GROUND_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uHalf;
uniform float uFloor;
uniform vec3 uMoon;
varying vec3 vColor;
varying vec3 vWorld;

float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}

float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}

// The share of the snow at a place, from 0 on bare stones to 1 in a patch.
float snowCover(vec2 p, float bias) {
  float n = noise(p * 0.35) * 0.55 + noise(p * 1.3) * 0.3 + noise(p * 5.0) * 0.15;
  return smoothstep(0.44, 0.62, n + bias);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 size = vec2(0.24, 0.17);
  float row = floor(p.y / size.y);
  vec2 q = vec2(p.x / size.x + 0.5 * mod(row, 2.0), p.y / size.y);
  vec2 id = floor(q);
  vec2 f = fract(q) - 0.5;
  vec2 e = abs(f) - vec2(0.33, 0.29);
  float dist = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - 0.1;
  float aa = fwidth(dist) * 1.5 + 1e-4;
  float stone = 1.0 - smoothstep(-aa, aa, dist);
  float fine = clamp(1.6 - fwidth(q.x) * 3.0, 0.0, 1.0);
  float tone = hash2(id + vec2(row * 7.0, 3.0));
  vec3 rock = mix(vec3(0.16, 0.15, 0.145), vec3(0.3, 0.26, 0.22), tone) * (0.85 + 0.3 * hash2(id * 1.7 + 11.0));
  // A stone is lighter in its middle, as its round top catches the light.
  rock *= 0.8 + 0.35 * (1.0 - smoothstep(0.0, 0.45, length(f)));
  vec3 gap = vec3(0.05, 0.05, 0.06);
  vec3 stones = mix(vec3(0.17, 0.155, 0.14), mix(gap, rock, stone), fine);
  float rim = max(abs(p.x), abs(p.y)) - uHalf;
  float bias = clamp(rim * 0.035, -0.16, 0.3);
  // Past the square, and on the hills, the snow is whole.
  bias += 0.7 * smoothstep(5.0, 9.0, rim) + 2.0 * smoothstep(0.0, 0.25, vWorld.y - uFloor);
  float cover = snowCover(p, bias);
  vec2 toMoon = normalize(uMoon.xz);
  float near = 1.0 - smoothstep(10.0, 34.0, length(cameraPosition - vWorld));
  // The edge of a patch: above 0 where the snow lies between this place and the moon.
  float edge = (snowCover(p + toMoon * 0.09, bias) - cover) * (0.3 + 0.7 * near);
  // The drifts: the height of the snow rises and falls, and a slope toward the moon is lighter.
  vec2 d = p * 0.3 + 3.0;
  float slope = noise(d + toMoon * 0.15) - noise(d) + 0.2 * (noise(d * 4.1 + toMoon * 0.3) - noise(d * 4.1));
  float drift = clamp(1.0 + 1.5 * slope, 0.8, 1.2);
  vec3 snow = vec3(0.62, 0.7, 0.86) * mix(1.0, drift, cover) * (1.0 + 0.3 * clamp(edge * -1.0, 0.0, 1.0));
  // A dust of snow stays in the joints, and on the stones near a patch.
  stones = mix(stones, snow * 0.8, (1.0 - stone) * 0.35 * fine + cover * 0.25);
  stones *= 1.0 - 0.55 * clamp(edge, 0.0, 1.0);
  vec3 color = vColor * mix(stones, snow, cover * cover * (3.0 - 2.0 * cover));
  vec3 grid = vWorld * vec3(14.0, 4.0, 14.0);
  vec3 cell = floor(grid);
  float seed = hash(cell);
  if (seed > 0.93 && near > 0.0 && cover > 0.5) {
    vec3 spot = cell + 0.5 + (vec3(hash(cell + 2.3), 0.0, hash(cell + 4.1)) - 0.5) * 0.7;
    vec2 off = (grid - spot).xz;
    float dot1 = smoothstep(0.12, 0.0, length(off));
    vec3 view = normalize(cameraPosition - vWorld);
    vec3 facet = normalize(vec3(hash(cell + 7.0) - 0.5, 0.9, hash(cell + 9.0) - 0.5));
    float flash = pow(max(0.0, sin(dot(view, facet) * 60.0 + seed * 400.0 + uTime * 0.6)), 24.0);
    float lit = clamp(dot(vColor, vec3(0.3, 0.6, 0.1)) * 3.0, 0.0, 1.0);
    color += vec3(2.6, 2.7, 3.0) * dot1 * flash * near * (0.25 + 0.75 * lit);
  }
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}
`;
