import { Vector4 } from 'three';

import { clamp01 } from '@pawchestra/core/math.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Flat } from './christmas-town-land.ts';

/**
 * The paving of the Christmas town (design 4.5, venues): the bare cobbles of the square and of
 * the streets that lead into it. The values are in meters.
 */

/** A point on the floor: its x and its z. */
export type FloorPoint = readonly [number, number];

export interface Street {
  /** The points of the middle line, from the square out. */
  readonly points: readonly FloorPoint[];
  /** The half of the width of the bare cobbles. */
  readonly half: number;
}

export interface Paving {
  readonly square: Flat;
  /** The radius of the round corners of the box. */
  readonly round: number;
  readonly streets: readonly Street[];
}

function segmentDistance(p: FloorPoint, a: FloorPoint, b: FloorPoint): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const along = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / Math.max(dx * dx + dz * dz, 1e-9);
  const t = clamp01(along);
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}

/**
 * Gives the distance of a place from the edge of the paving, below 0 on the paving, as `paved()`
 * of {@link PAVING_GLSL} does.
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

interface StreetSide {
  readonly at: FloorPoint;
  /** The unit direction from the place to the middle line of the street. */
  readonly toStreet: FloorPoint;
}

/**
 * Gives a place at distance `along` from the start of `street` and `off` from its middle line.
 * `side` is -1 for the left and 1 for the right, seen along the street. A distance past the end
 * of the street gives a place beside its last point.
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
 * Gives points along the middle lines of the streets, with a y of 0 and at most `step` apart, so
 * that the forest keeps clear of them.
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

interface PavingUniforms {
  /** The box of the square: its middle, x and z, and its half sizes less the corner radius. */
  readonly uSquare: { readonly value: Vector4 };
  readonly uSquareRound: { readonly value: number };
  /** The two ends of each part of a street: x and z of the first, and x and z of the second. */
  readonly uStreets: { readonly value: Vector4[] };
  readonly uStreetHalf: { readonly value: number[] };
}

/** The material sets the define `STREET_PARTS` to the length of `uStreets`. */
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

/** The GLSL function `paved()`, below 0 on the paving ({@link pavingDistance}). */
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
