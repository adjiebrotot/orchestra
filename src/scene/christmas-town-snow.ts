import { pavingDistance } from './christmas-town-streets.ts';
import type { FloorPoint, Paving } from './christmas-town-streets.ts';

/**
 * The snow on the ground of the Christmas town (design 4.5, venues): the edge of the snow at the
 * paving, the bank of cleared snow along that edge, and the trodden paths. Each function of the
 * edge and of the bank has a twin in GLSL with the same numbers ({@link SNOW_GLSL}), so that the
 * mesh of the banks and the shader of the ground agree. The values are in meters.
 */

/** The sizes of the snow on the ground. */
export const SNOW = {
  /**
   * The wander of the edge of the snow, as the edge of a street that people cleared with shovels:
   * two layers of noise, each with its cells in each meter and its reach.
   */
  wander: [
    [0.2, 1.0],
    [0.6, 0.3],
  ],
  /**
   * The bank of cleared snow along the edge: its least and its largest height, the cells in each
   * meter of the noise that sets the height, the values of the noise between which the height
   * grows, the distances past the edge between which the bank rises, and the distances between
   * which it falls. Thus a bank is high in some places and almost flat in others, as the heaps
   * that people make with shovels.
   */
  bank: {
    height: [0.03, 0.3],
    lumps: 0.4,
    grow: [0.2, 0.8],
    rise: [-0.1, 0.55],
    fall: [0.7, 2.1],
  },
  /**
   * The mesh of the banks: the side of a cell of its grid, the least height of a bank that gets
   * a cell, how far the corners with no height lie below the ground, and the distance from the
   * hills over which the banks rise to their full height.
   */
  mesh: { step: 0.3, least: 0.012, sink: 0.03, fade: 1.5 },
  /**
   * A trodden path: the half of its width, the distance past its side at which the snow has its
   * full depth again, the depth of its packed snow, the depth of a footprint, and the step and
   * the sway of the walk that plans a path from a door to the paving.
   */
  path: { half: 0.3, soft: 0.35, packed: 0.035, print: 0.015, step: 0.6, sway: 0.3 },
  /**
   * The texture of the trodden paths: the side of a texel, the margin around the paths, and the
   * largest distance from the side of a path that a texel holds.
   */
  texture: { texel: 0.14, margin: 3, far: 2 },
} as const;

/** A trodden path in the snow: a line of points on the floor, and the half of its width. */
export interface Trodden {
  /** The points of the middle line. One point gives a round place. */
  readonly points: readonly FloorPoint[];
  /** The half of the width of the trodden snow. */
  readonly half: number;
}

/** The snow on the ground of one town. */
export interface GroundSnow {
  /** The paving. The snow is whole past its edge. */
  readonly paving: Paving;
  /** The trodden paths. */
  readonly paths: readonly Trodden[];
}

/**
 * Gives a fixed number from 0 to 1 for a cell of a grid. Each step is exact in 32-bit floats, so
 * that `snowHash()` of {@link SNOW_GLSL} gives the same number on each GPU.
 *
 * @param i The first index of the cell.
 * @param j The second index of the cell.
 * @returns The number.
 */
function snowHash(i: number, j: number): number {
  const x = ((i % 289) + 289) % 289;
  const y = ((j % 289) + 289) % 289;
  const a = (((x * 34 + 1) * x) % 289) + y;
  return (((a * 34 + 1) * a) % 289) / 289;
}

/**
 * Gives a smooth noise from 0 to 1 at a place, as `snowNoise()` of {@link SNOW_GLSL} does.
 *
 * @param x The first coordinate, in cells.
 * @param z The second coordinate, in cells.
 * @returns The noise.
 */
function snowNoise(x: number, z: number): number {
  const i = Math.floor(x);
  const j = Math.floor(z);
  const fx = x - i;
  const fz = z - j;
  const u = fx * fx * (3 - 2 * fx);
  const v = fz * fz * (3 - 2 * fz);
  const a = snowHash(i, j) + (snowHash(i + 1, j) - snowHash(i, j)) * u;
  const b = snowHash(i, j + 1) + (snowHash(i + 1, j + 1) - snowHash(i, j + 1)) * u;
  return a + (b - a) * v;
}

/**
 * Gives the smooth step of GLSL.
 *
 * @param a The value that gives 0.
 * @param b The value that gives 1.
 * @param x The value.
 * @returns The step, from 0 to 1.
 */
export function smoothStep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * Gives the distance of a place from the edge of the snow: the edge of the paving with its
 * wander ({@link SNOW}.wander).
 *
 * @param paving The paving.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The distance, in meters: below 0 on the cleared paving.
 */
export function snowEdge(paving: Paving, x: number, z: number): number {
  const [wide, fine] = SNOW.wander;
  return (
    pavingDistance(paving, x, z) +
    (snowNoise(x * wide[0] + 9, z * wide[0] + 9) - 0.5) * wide[1] +
    (snowNoise(x * fine[0] + 4, z * fine[0] + 4) - 0.5) * fine[1]
  );
}

/**
 * Gives the distance of a place from the side of the nearest trodden path.
 *
 * @param paths The paths.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The distance, in meters: below 0 on a path, and infinite with no path.
 */
export function troddenDistance(paths: readonly Trodden[], x: number, z: number): number {
  let distance = Infinity;
  for (const path of paths) {
    const last = Math.max(1, path.points.length - 1);
    for (let k = 0; k < last; k++) {
      const a = path.points[k]!;
      const b = path.points[Math.min(k + 1, path.points.length - 1)]!;
      const dx = b[0] - a[0];
      const dz = b[1] - a[1];
      const along = ((x - a[0]) * dx + (z - a[1]) * dz) / Math.max(dx * dx + dz * dz, 1e-9);
      const t = Math.min(1, Math.max(0, along));
      const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - path.half;
      distance = Math.min(distance, d);
    }
  }
  return distance;
}

/**
 * Gives the height of the bank of cleared snow at a place, above the ground. A trodden path
 * cuts the bank.
 *
 * @param snow The snow.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The height, in meters.
 */
export function bankHeight(snow: GroundSnow, x: number, z: number): number {
  const { height, lumps, grow, rise, fall } = SNOW.bank;
  const d = snowEdge(snow.paving, x, z);
  if (d <= rise[0] || d >= fall[1]) {
    return 0;
  }
  const heap = smoothStep(grow[0], grow[1], snowNoise(x * lumps + 20, z * lumps + 20));
  const top = height[0] + (height[1] - height[0]) * heap;
  const bank = top * smoothStep(rise[0], rise[1], d) * (1 - smoothStep(fall[0], fall[1], d));
  return bank * smoothStep(0, SNOW.path.soft, troddenDistance(snow.paths, x, z));
}

/**
 * Plans a trodden path from a place in the snow to the paving: a walk down the slope of the
 * distance from the edge of the snow, with a sway, as a person goes the short way to the street.
 *
 * @param paving The paving.
 * @param from The start of the path, such as the place in front of a door.
 * @param seed The seed of the sway.
 * @returns The points of the path, or one point for a start on the paving.
 */
export function walkToPaving(paving: Paving, from: FloorPoint, seed: number): FloorPoint[] {
  const { step, sway } = SNOW.path;
  const points: FloorPoint[] = [from];
  let [x, z] = from;
  for (let k = 0; k < 40 && snowEdge(paving, x, z) > -0.4; k++) {
    const e = 0.3;
    const gx = snowEdge(paving, x + e, z) - snowEdge(paving, x - e, z);
    const gz = snowEdge(paving, x, z + e) - snowEdge(paving, x, z - e);
    const turn = Math.atan2(-gz, -gx) + sway * Math.sin(k * 1.1 + seed);
    x += Math.cos(turn) * step;
    z += Math.sin(turn) * step;
    points.push([x, z]);
  }
  return points;
}

/**
 * Writes a number as a GLSL float.
 *
 * @param value The number.
 * @returns The text, with a decimal point.
 */
export function glslFloat(value: number): string {
  return value.toFixed(4);
}

/**
 * The GLSL twins of the functions of this module: `snowHash()`, `snowNoise()`, `snowWander()`,
 * which the shader adds to `paved()` of `PAVING_GLSL` to get {@link snowEdge}, and `snowBank()`,
 * the height of {@link bankHeight} at a distance past that edge, with no path.
 */
export const SNOW_GLSL = /* glsl */ `
float snowHash(vec2 i) {
  i = mod(i, 289.0);
  float a = mod((i.x * 34.0 + 1.0) * i.x, 289.0) + i.y;
  return mod((a * 34.0 + 1.0) * a, 289.0) / 289.0;
}

float snowNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(snowHash(i), snowHash(i + vec2(1.0, 0.0)), f.x), mix(snowHash(i + vec2(0.0, 1.0)), snowHash(i + vec2(1.0, 1.0)), f.x), f.y);
}

float snowWander(vec2 p) {
  return (snowNoise(p * ${glslFloat(SNOW.wander[0][0])} + 9.0) - 0.5) * ${glslFloat(SNOW.wander[0][1])} + (snowNoise(p * ${glslFloat(SNOW.wander[1][0])} + 4.0) - 0.5) * ${glslFloat(SNOW.wander[1][1])};
}

float snowBank(vec2 p, float d) {
  float heap = smoothstep(${glslFloat(SNOW.bank.grow[0])}, ${glslFloat(SNOW.bank.grow[1])}, snowNoise(p * ${glslFloat(SNOW.bank.lumps)} + 20.0));
  float top = ${glslFloat(SNOW.bank.height[0])} + ${glslFloat(SNOW.bank.height[1] - SNOW.bank.height[0])} * heap;
  return top * smoothstep(${glslFloat(SNOW.bank.rise[0])}, ${glslFloat(SNOW.bank.rise[1])}, d) * (1.0 - smoothstep(${glslFloat(SNOW.bank.fall[0])}, ${glslFloat(SNOW.bank.fall[1])}, d));
}
`;
