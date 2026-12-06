import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { SurfaceGrid } from './wood-hall-loft.ts';

/** A surface that stops the light of the stage on its way to another surface. */
export interface Occluder {
  /** Nine numbers for each triangle, in meters. */
  readonly triangles: Float32Array;
  /** The sphere around all triangles, in meters. */
  readonly center: Vec3;
  readonly radius: number;
}

/**
 * Gives the occluder of a grid. It keeps each point of the grid at a multiple of `stride`, and
 * the last point of each direction, because the soft shade needs no finer edge.
 */
export function gridOccluder(grid: SurfaceGrid, stride: number): Occluder {
  const picks = (count: number): number[] => {
    const list: number[] = [];
    for (let k = 0; k < count; k += stride) {
      list.push(k);
    }
    list.push(count);
    return list;
  };
  const columns = picks(grid.columns);
  const rows = picks(grid.rows);
  const width = grid.columns + 1;
  const corner = (i: number, j: number): number => ((rows[j] ?? 0) * width + (columns[i] ?? 0)) * 3;
  const triangles = new Float32Array((columns.length - 1) * (rows.length - 1) * 18);
  const low = [Infinity, Infinity, Infinity];
  const high = [-Infinity, -Infinity, -Infinity];
  let at = 0;
  for (let j = 0; j + 1 < rows.length; j++) {
    for (let i = 0; i + 1 < columns.length; i++) {
      const [a, b, c, d] = [corner(i, j), corner(i + 1, j), corner(i + 1, j + 1), corner(i, j + 1)];
      for (const from of [a, b, c, a, c, d]) {
        for (let axis = 0; axis < 3; axis++) {
          const value = grid.positions[from + axis] ?? 0;
          triangles[at++] = value;
          low[axis] = Math.min(low[axis] ?? 0, value);
          high[axis] = Math.max(high[axis] ?? 0, value);
        }
      }
    }
  }
  const [x0 = 0, y0 = 0, z0 = 0] = low;
  const [x1 = 0, y1 = 0, z1 = 0] = high;
  return {
    triangles,
    center: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    radius: Math.hypot(x1 - x0, y1 - y0, z1 - z0) / 2,
  };
}

/**
 * The part of a segment at each end that hits no triangle, so that a surface does not shade its own
 * edge.
 */
const END_GAP = 0.02;

/**
 * Tells if the segment from `from` along `step` (to its end) goes through a triangle of `occluder`.
 */
function isBlocked(occluder: Occluder, from: Vec3, step: Vec3): boolean {
  const [px, py, pz] = from;
  const [dx, dy, dz] = step;

  // The nearest point of the segment to the middle of the sphere.
  const [cx, cy, cz] = occluder.center;
  const lengthSq = dx * dx + dy * dy + dz * dz;
  const along = ((cx - px) * dx + (cy - py) * dy + (cz - pz) * dz) / lengthSq;
  const near = Math.min(1, Math.max(0, along));
  const gap = Math.hypot(px + dx * near - cx, py + dy * near - cy, pz + dz * near - cz);
  if (gap > occluder.radius) {
    return false;
  }

  // The test of Möller and Trumbore for each triangle.
  const t = occluder.triangles;
  for (let k = 0; k < t.length; k += 9) {
    const ax = t[k] ?? 0;
    const ay = t[k + 1] ?? 0;
    const az = t[k + 2] ?? 0;
    const e1x = (t[k + 3] ?? 0) - ax;
    const e1y = (t[k + 4] ?? 0) - ay;
    const e1z = (t[k + 5] ?? 0) - az;
    const e2x = (t[k + 6] ?? 0) - ax;
    const e2y = (t[k + 7] ?? 0) - ay;
    const e2z = (t[k + 8] ?? 0) - az;
    const hx = dy * e2z - dz * e2y;
    const hy = dz * e2x - dx * e2z;
    const hz = dx * e2y - dy * e2x;
    const det = e1x * hx + e1y * hy + e1z * hz;
    if (Math.abs(det) < 1e-9) {
      continue;
    }
    const sx = px - ax;
    const sy = py - ay;
    const sz = pz - az;
    const u = (sx * hx + sy * hy + sz * hz) / det;
    if (u < 0 || u > 1) {
      continue;
    }
    const qx = sy * e1z - sz * e1y;
    const qy = sz * e1x - sx * e1z;
    const qz = sx * e1y - sy * e1x;
    const v = (dx * qx + dy * qy + dz * qz) / det;
    if (v < 0 || u + v > 1) {
      continue;
    }
    const hit = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (hit > END_GAP && hit < 1 - END_GAP) {
      return true;
    }
  }
  return false;
}

/**
 * Gives the share of the lights that a point sees, from 0 to 1. `skip` is the index of the
 * occluder of the surface of the point, or -1.
 */
export function lightShare(
  point: Vec3,
  lights: readonly Vec3[],
  occluders: readonly Occluder[],
  skip: number,
): number {
  let seen = 0;
  for (const light of lights) {
    const step: Vec3 = [light[0] - point[0], light[1] - point[1], light[2] - point[2]];
    const blocked = occluders.some(
      (occluder, index) => index !== skip && isBlocked(occluder, point, step),
    );
    if (!blocked) {
      seen++;
    }
  }
  return seen / lights.length;
}

/**
 * Gives the light share of each point of a grid, with a blur over the nearest points, so that the
 * few lights give a soft edge to each shade.
 */
export function gridShares(
  grid: SurfaceGrid,
  lights: readonly Vec3[],
  occluders: readonly Occluder[],
  skip: number,
): Float32Array {
  const width = grid.columns + 1;
  const height = grid.rows + 1;
  const sharp = new Float32Array(width * height);
  for (let k = 0; k < sharp.length; k++) {
    const point: Vec3 = [
      grid.positions[k * 3] ?? 0,
      grid.positions[k * 3 + 1] ?? 0,
      grid.positions[k * 3 + 2] ?? 0,
    ];
    sharp[k] = lightShare(point, lights, occluders, skip);
  }

  const soft = new Float32Array(sharp.length);
  for (let j = 0; j < height; j++) {
    for (let i = 0; i < width; i++) {
      let sum = 0;
      let count = 0;
      for (let dj = -1; dj <= 1; dj++) {
        for (let di = -1; di <= 1; di++) {
          const ni = i + di;
          const nj = j + dj;
          if (ni >= 0 && ni < width && nj >= 0 && nj < height) {
            sum += sharp[nj * width + ni] ?? 0;
            count++;
          }
        }
      }
      soft[j * width + i] = sum / count;
    }
  }
  return soft;
}
