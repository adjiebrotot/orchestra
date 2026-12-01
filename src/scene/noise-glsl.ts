/**
 * The GLSL of the hash and of the value noise that the venue shaders share (design 4.5, venues).
 * Each snippet defines functions only, so a shader can include it with no uniform or varying.
 */

/** The GLSL of `hash2()`: a hash from a 2D place to a value from 0 to 1. */
export const HASH_GLSL = /* glsl */ `
float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;

/** The GLSL of `hash2()` and of `noise()`: a value noise from 0 to 1 with a smooth blend. */
export const VALUE_NOISE_GLSL = /* glsl */ `
${HASH_GLSL}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * The GLSL of `noiseSlope()`: the slope of a noise with a smooth second derivative, for the ripples
 * of the water and the heaps of the sand. It needs {@link HASH_GLSL}.
 */
export const NOISE_SLOPE_GLSL = /* glsl */ `
// Gives the slope of a noise (x, y) and its value (z).
vec3 noiseSlope(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  float a = hash2(i);
  float b = hash2(i + vec2(1.0, 0.0)) - a;
  float c = hash2(i + vec2(0.0, 1.0)) - a;
  float d = hash2(i + vec2(1.0, 1.0)) - a - b - c;
  return vec3(du * vec2(b + d * u.y, c + d * u.x), a + b * u.x + c * u.y + d * u.x * u.y);
}
`;
