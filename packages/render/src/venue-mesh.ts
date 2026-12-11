import { ShaderMaterial } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/** The six unit axis directions of a regular octahedron. */
export const OCTAHEDRON_AXES: readonly Vec3[] = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
  [-1, 0, 0],
  [0, -1, 0],
  [0, 0, -1],
];

/** The eight triangle faces of a regular octahedron, counterclockwise from the outside. */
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
 * The render order of the parts at the far plane (the sky, the clouds, the far hills). They draw
 * after the opaque parts, with the depth test and no depth write, so they shade only the pixels
 * that no part covers, and still draw before the blended parts.
 */
export const FAR_ORDER = 1000;

/** Gives the unit normal of a triangle whose corners are counterclockwise from the outside. */
export function normalOf(a: Vec3, b: Vec3, c: Vec3): Vec3 {
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = c[0] - a[0];
  const vy = c[1] - a[1];
  const vz = c[2] - a[2];
  const x = uy * vz - uz * vy;
  const y = uz * vx - ux * vz;
  const z = ux * vy - uy * vx;
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Blends two linear RGB colors by `t` from 0 to 1. */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Creates a venue shader material with a `uTime` uniform and `allowOverride = false`. `far` is
 * true for a part at the far plane, with no depth write ({@link FAR_ORDER}).
 */
export function bakedMaterial(
  vertex: string,
  fragment: string,
  far = false,
  colors = true,
): ShaderMaterial {
  const material = new ShaderMaterial({
    vertexShader: vertex,
    fragmentShader: fragment,
    vertexColors: colors,
    uniforms: { uTime: { value: 0 } },
  });
  if (far) {
    material.depthWrite = false;
  }
  material.allowOverride = false;
  return material;
}
