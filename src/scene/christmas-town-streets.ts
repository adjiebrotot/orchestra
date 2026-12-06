import { Vector4 } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Flat } from './christmas-town-land.ts';

/**
 * The paving of the Christmas town (design 4.5, venues): the bare cobbles of the square and of
 * the streets that lead into it. The shader of the ground draws cobbles on the paving and snow
 * past its edge, so that the square is a part of a town. The values are in meters.
 */

/** A point on the floor: its x and its z. */
export type FloorPoint = readonly [number, number];

/** One street: the points of its middle line, and its half width. */
export interface Street {
  /** The points of the middle line, from the square out. */
  readonly points: readonly FloorPoint[];
  /** The half of the width of the bare cobbles. */
  readonly half: number;
}

/** The paving of one town: the box of the square, and the streets. */
export interface Paving {
  /** The box of the bare cobbles of the square. */
  readonly square: Flat;
  /** The radius of the round corners of the box. */
  readonly round: number;
  /** The streets. */
  readonly streets: readonly Street[];
}

/**
 * Gives the distance from a point to a part of a line between two points.
 *
 * @param p The point.
 * @param a The first end.
 * @param b The second end.
 * @returns The distance, in meters.
 */
function segmentDistance(p: FloorPoint, a: FloorPoint, b: FloorPoint): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / Math.max(dx * dx + dz * dz, 1e-9);
  const t = Math.min(1, Math.max(0, along));
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}

/**
 * Gives the distance of a place from the edge of the paving, as `paved()` of
 * {@link PAVING_GLSL} does.
 *
 * @param paving The paving.
 * @param x The x of the place.
 * @param z The z of the place.
 * @returns The distance, in meters: below 0 on the paving.
 */
export function pavingDistance(paving: Paving, x: number, z: number): number {
  const [x0, x1, z0, z1] = paving.square;
  const ex = Math.abs(x - (x0 + x1) / 2) - (x1 - x0) / 2 + paving.round;
  const ez = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + paving.round;
  let distance =
    Math.hypot(Math.max(ex, 0), Math.max(ez, 0)) + Math.min(Math.max(ex, ez), 0) - paving.round;
  for (const street of paving.streets) {
    for (let k = 0; k + 1 < street.points.length; k++) {
      const d = segmentDistance([x, z], street.points[k]!, street.points[k + 1]!) - street.half;
      distance = Math.min(distance, d);
    }
  }
  return distance;
}

/** A place beside a street: the point on the floor, and the unit direction toward the street. */
interface StreetSide {
  /** The place: its x and its z. */
  readonly at: FloorPoint;
  /** The unit direction from the place to the middle line of the street: x and z. */
  readonly toStreet: FloorPoint;
}

/**
 * Gives a place beside a street, such as the place of a cottage or of a lamp post.
 *
 * @param street The street.
 * @param along The distance along the middle line from its first point.
 * @param side The side of the street, seen along it: -1 for the left and 1 for the right.
 * @param off The distance of the place from the middle line.
 * @returns The place. A distance past the end of the street gives a place beside its last point.
 */
export function besideStreet(street: Street, along: number, side: number, off: number): StreetSide {
  let rest = along;
  let last: StreetSide = { at: street.points[0]!, toStreet: [0, 1] };
  for (let k = 0; k + 1 < street.points.length; k++) {
    const a = street.points[k]!;
    const b = street.points[k + 1]!;
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const t = Math.min(rest, length) / Math.max(length, 1e-9);
    const dx = (b[0] - a[0]) / Math.max(length, 1e-9);
    const dz = (b[1] - a[1]) / Math.max(length, 1e-9);
    // The right of a direction on the floor is its turn by a quarter: (-dz, dx).
    const rx = -dz * side;
    const rz = dx * side;
    last = {
      at: [a[0] + (b[0] - a[0]) * t + rx * off, a[1] + (b[1] - a[1]) * t + rz * off],
      toStreet: [-rx, -rz],
    };
    if (rest <= length) {
      break;
    }
    rest -= length;
  }
  return last;
}

/**
 * Gives points along the middle lines of the streets, so that the forest keeps clear of them.
 *
 * @param paving The paving.
 * @param step The largest distance between two points of one street.
 * @returns The points on the floor, with a y of 0.
 */
export function streetPoints(paving: Paving, step: number): Vec3[] {
  const points: Vec3[] = [];
  for (const street of paving.streets) {
    for (let k = 0; k + 1 < street.points.length; k++) {
      const a = street.points[k]!;
      const b = street.points[k + 1]!;
      const count = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step));
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        points.push([a[0] + (b[0] - a[0]) * t, 0, a[1] + (b[1] - a[1]) * t]);
      }
    }
  }
  return points;
}

/** The uniforms of the paving for the shader of the ground ({@link PAVING_GLSL}). */
interface PavingUniforms {
  /** The box of the square: its middle, x and z, and its half sizes less the corner radius. */
  readonly uSquare: { readonly value: Vector4 };
  /** The radius of the round corners of the box. */
  readonly uSquareRound: { readonly value: number };
  /** The two ends of each part of a street: x and z of the first, and x and z of the second. */
  readonly uStreets: { readonly value: Vector4[] };
  /** The half width of each part of a street. */
  readonly uStreetHalf: { readonly value: number[] };
}

/**
 * Makes the uniforms of the paving. The material sets the define `STREET_PARTS` to the length of
 * `uStreets`.
 *
 * @param paving The paving.
 * @returns The uniforms.
 */
export function pavingUniforms(paving: Paving): PavingUniforms {
  const [x0, x1, z0, z1] = paving.square;
  const parts: Vector4[] = [];
  const halves: number[] = [];
  for (const street of paving.streets) {
    for (let k = 0; k + 1 < street.points.length; k++) {
      const a = street.points[k]!;
      const b = street.points[k + 1]!;
      parts.push(new Vector4(a[0], a[1], b[0], b[1]));
      halves.push(street.half);
    }
  }
  return {
    uSquare: {
      value: new Vector4(
        (x0 + x1) / 2,
        (z0 + z1) / 2,
        (x1 - x0) / 2 - paving.round,
        (z1 - z0) / 2 - paving.round,
      ),
    },
    uSquareRound: { value: paving.round },
    uStreets: { value: parts },
    uStreetHalf: { value: halves },
  };
}

/**
 * The GLSL function `paved()`: the distance of a place on the floor from the edge of the paving,
 * in meters, which is below 0 on the bare cobbles of the square or of a street
 * ({@link pavingDistance}).
 */
export const PAVING_GLSL = /* glsl */ `
uniform vec4 uSquare;
uniform float uSquareRound;
uniform vec4 uStreets[STREET_PARTS];
uniform float uStreetHalf[STREET_PARTS];

float paved(vec2 p) {
  vec2 e = abs(p - uSquare.xy) - uSquare.zw;
  float d = length(max(e, 0.0)) + min(max(e.x, e.y), 0.0) - uSquareRound;
  for (int i = 0; i < STREET_PARTS; i++) {
    vec2 a = uStreets[i].xy;
    vec2 ab = uStreets[i].zw - a;
    float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
    d = min(d, length(p - a - ab * t) - uStreetHalf[i]);
  }
  return d;
}
`;
