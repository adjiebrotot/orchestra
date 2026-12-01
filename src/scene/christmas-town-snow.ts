import { pavingDistance } from './christmas-town-streets.ts';
import type { Paving } from './christmas-town-streets.ts';

/**
 * The snow on the ground of the Christmas town (design 4.5, venues): the edge of the snow at the
 * paving, and the bank of cleared snow along that edge. Each function has a twin in GLSL with the
 * same numbers ({@link SNOW_GLSL}), so that the mesh of the banks and the shader of the ground
 * agree. The values are in meters.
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
   * meter of the noise that sets the height, the distances past the edge between which it rises,
   * and the distances between which it falls.
   */
  bank: { height: [0.07, 0.3], lumps: 0.45, rise: [-0.1, 0.55], fall: [0.7, 2.1] },
  /**
   * The mesh of the banks: the side of a cell of its grid, the least height of a bank that gets
   * a cell, how far the corners with no height lie below the ground, and the distance from the
   * hills over which the banks rise to their full height.
   */
  mesh: { step: 0.3, least: 0.012, sink: 0.03, fade: 1.5 },
} as const;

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
 * Gives the height of the bank of cleared snow at a place, above the ground.
 *
 * @param paving The paving.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The height, in meters.
 */
export function bankHeight(paving: Paving, x: number, z: number): number {
  const { height, lumps, rise, fall } = SNOW.bank;
  const d = snowEdge(paving, x, z);
  if (d <= rise[0] || d >= fall[1]) {
    return 0;
  }
  const top = height[0] + (height[1] - height[0]) * snowNoise(x * lumps + 20, z * lumps + 20);
  return top * smoothStep(rise[0], rise[1], d) * (1 - smoothStep(fall[0], fall[1], d));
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
 * which `paved()` of `PAVING_GLSL` takes to give {@link snowEdge}, and `snowBank()`, the height of
 * {@link bankHeight} at a distance past that edge.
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
  float top = ${glslFloat(SNOW.bank.height[0])} + ${glslFloat(SNOW.bank.height[1] - SNOW.bank.height[0])} * snowNoise(p * ${glslFloat(SNOW.bank.lumps)} + 20.0);
  return top * smoothstep(${glslFloat(SNOW.bank.rise[0])}, ${glslFloat(SNOW.bank.rise[1])}, d) * (1.0 - smoothstep(${glslFloat(SNOW.bank.fall[0])}, ${glslFloat(SNOW.bank.fall[1])}, d));
}
`;
