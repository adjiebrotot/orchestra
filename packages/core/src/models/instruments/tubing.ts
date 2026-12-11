import { Quaternion, Vector3 } from 'three';
import { toQuat, toVec3 } from '../tuples.ts';
import { transform } from '../mesh.ts';
import type { Vec3 } from '../tuples.ts';
import type { Finish, Rgb } from '../mesh.ts';
import { lathe, sweep } from '../primitives.ts';
import type { ProfilePoint } from '../primitives.ts';
import type { PieceBuilder } from './piece.ts';

/** Segment count around a wind tube: a face angle of 60° shades as round. */
export const TUBE_SEGMENTS = 6;

/** Segment count around a thin brace or key rod. */
export const ROD_SEGMENTS = 4;

/** Parallel-transported rings along `points` (at least 2, no equal neighbors) for `sweep()`. */
function tubeRings(points: readonly Vec3[], radius: readonly number[], segments: number): Vec3[][] {
  const at = points.map((p) => new Vector3(...p));
  const tangents = at.map((p, i) => {
    const before = at[Math.max(0, i - 1)] ?? p;
    const after = at[Math.min(at.length - 1, i + 1)] ?? p;
    const into = p.clone().sub(before).normalize();
    const out = after.clone().sub(p).normalize();
    return into.add(out).normalize();
  });
  const first = tangents[0] ?? new Vector3(1, 0, 0);
  const helper = Math.abs(first.y) < 0.9 ? new Vector3(0, 1, 0) : new Vector3(1, 0, 0);
  let normal = helper.clone().projectOnPlane(first).normalize();
  let previous = first;
  return at.map((p, i) => {
    const tangent = tangents[i] ?? previous;
    normal.applyQuaternion(new Quaternion().setFromUnitVectors(previous, tangent));
    normal = normal.projectOnPlane(tangent).normalize();
    previous = tangent;
    const binormal = new Vector3().crossVectors(tangent, normal);
    const r = radius[i] ?? radius.at(-1) ?? 0;
    const ring: Vec3[] = [];
    for (let k = 0; k < segments; k++) {
      const angle = (k / segments) * 2 * Math.PI;
      ring.push(
        toVec3(
          p
            .clone()
            .addScaledVector(normal, r * Math.cos(angle))
            .addScaledVector(binormal, r * Math.sin(angle)),
        ),
      );
    }
    return ring;
  });
}

/**
 * Sweeps a metal tube along `points` (design 4.6). A shorter `radius` list repeats its last
 * entry.
 */
export function tubeAlong(
  piece: PieceBuilder,
  points: readonly Vec3[],
  radius: readonly number[],
  segments: number,
  color: Rgb,
): void {
  piece.add(sweep(tubeRings(points, radius, segments)), color, transform(), 'metal');
}

/** Corners gentler than this, in radians, stay one point without a curve. */
const GENTLE_TURN = 35 * (Math.PI / 180);

/**
 * Rounds each inner corner sharper than {@link GENTLE_TURN} with a quadratic bend of `radius`
 * meters.
 */
export function rounded(points: readonly Vec3[], radius: number, steps: number): Vec3[] {
  const out: Vec3[] = [];
  const first = points[0];
  if (first) {
    out.push(first);
  }
  for (let i = 1; i + 1 < points.length; i++) {
    const a = new Vector3(...(points[i - 1] ?? [0, 0, 0]));
    const p = new Vector3(...(points[i] ?? [0, 0, 0]));
    const b = new Vector3(...(points[i + 1] ?? [0, 0, 0]));
    const toA = a.clone().sub(p);
    const toB = b.clone().sub(p);
    if (Math.PI - toA.angleTo(toB) < GENTLE_TURN) {
      out.push(toVec3(p));
      continue;
    }
    const cut = Math.min(radius, toA.length() / 2, toB.length() / 2);
    const start = p.clone().addScaledVector(toA.normalize(), cut);
    const end = p.clone().addScaledVector(toB.normalize(), cut);
    for (let s = 0; s <= steps; s++) {
      const t = s / steps;
      // A quadratic curve from the start through the pull of the corner to the end.
      out.push(
        toVec3(
          start
            .clone()
            .multiplyScalar((1 - t) * (1 - t))
            .addScaledVector(p, 2 * t * (1 - t))
            .addScaledVector(end, t * t),
        ),
      );
    }
  }
  const last = points.at(-1);
  if (last && points.length > 1) {
    out.push(last);
  }
  return out;
}

/**
 * `steps + 1` points on an arc in the plane of unit vectors `u` (0) and `v` (π/2). Angles are in
 * radians.
 */
export function arc(
  center: Vec3,
  u: Vec3,
  v: Vec3,
  radius: number,
  from: number,
  to: number,
  steps: number,
): Vec3[] {
  const out: Vec3[] = [];
  for (let s = 0; s <= steps; s++) {
    const angle = from + ((to - from) * s) / steps;
    const c = radius * Math.cos(angle);
    const d = radius * Math.sin(angle);
    out.push([
      center[0] + u[0] * c + v[0] * d,
      center[1] + u[1] * c + v[1] * d,
      center[2] + u[2] * c + v[2] * d,
    ]);
  }
  return out;
}

export function turned(
  piece: PieceBuilder,
  from: Vec3,
  axis: Vec3,
  profile: readonly ProfilePoint[],
  segments: number,
  color: Rgb,
  finish: Finish = 'metal',
): void {
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(...axis).normalize(),
  );
  piece.add(lathe(profile, segments), color, transform(from, toQuat(turn)), finish);
}
