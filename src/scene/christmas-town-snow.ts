/**
 * The snow on the ground of the Christmas town (design 4.5, venues): the edge of the snow at the
 * paving, and the bank of cleared snow along that edge. The values are in meters.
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
} as const;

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
 * The GLSL functions of the snow: `snowHash()` and `snowNoise()`, whose steps are exact in 32-bit
 * floats, so that each GPU gives the same numbers, `snowWander()`, which `paved()` of
 * `PAVING_GLSL` takes to give the distance from the edge of the snow, and `snowBank()`, the
 * height of the bank at a distance past that edge.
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
