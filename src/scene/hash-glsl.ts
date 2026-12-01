/**
 * The GLSL of the hash that the hall and the other venue shaders share (design 4.5, venues). It
 * has its own module, so that the first download carries no noise code of a lazy venue.
 */

/** The GLSL of `hash2()`: a hash from a 2D place to a value from 0 to 1. */
export const HASH_GLSL = /* glsl */ `
float hash2(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}
`;
