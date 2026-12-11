import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/**
 * A smooth surface as a grid of points (design 4.5, wood hall). The grid has `columns + 1` points
 * along the surface and `rows + 1` points across it. The point of the column `i` and the row `j`
 * has the index `j * (columns + 1) + i`.
 */
export interface SurfaceGrid {
  readonly columns: number;
  readonly rows: number;
  /** In meters. */
  readonly positions: Float32Array;
  /** Unit normals. They point to the side of `inside` of {@link loftSurface}. */
  readonly normals: Float32Array;
  /** The distance along the surface and across it, in meters, for the grain of the wood. */
  readonly uvs: Float32Array;
}

/** Gives a point of a surface, in meters. `s` and `t` go from 0 to 1 along and across it. */
export type SurfacePoint = (s: number, t: number) => Vec3;

/** The step of the central difference of the normals, as a part of the surface. */
const SLOPE_STEP = 1e-3;

function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
}

/** Gives the unit normal of a surface from its slopes along and across it. */
function slopeNormal(surface: SurfacePoint, s: number, t: number): Vec3 {
  const a = surface(Math.max(0, s - SLOPE_STEP), t);
  const b = surface(Math.min(1, s + SLOPE_STEP), t);
  const c = surface(s, Math.max(0, t - SLOPE_STEP));
  const d = surface(s, Math.min(1, t + SLOPE_STEP));
  const ux = b[0] - a[0];
  const uy = b[1] - a[1];
  const uz = b[2] - a[2];
  const vx = d[0] - c[0];
  const vy = d[1] - c[1];
  const vz = d[2] - c[2];
  const nx = uy * vz - uz * vy;
  const ny = uz * vx - ux * vz;
  const nz = ux * vy - uy * vx;
  const length = Math.hypot(nx, ny, nz) || 1;
  return [nx / length, ny / length, nz / length];
}

/**
 * Samples a surface into a grid. The normal of each point comes from the slopes of the surface,
 * so the light on the grid has no facets. The normals point to the side of the point `inside`.
 */
export function loftSurface(
  surface: SurfacePoint,
  columns: number,
  rows: number,
  inside: Vec3,
): SurfaceGrid {
  const width = columns + 1;
  const count = width * (rows + 1);
  const positions = new Float32Array(count * 3);
  const normals = new Float32Array(count * 3);
  const uvs = new Float32Array(count * 2);

  // The lengths along the middle row and the middle column give the grain one scale on the grid.
  const along = [0];
  for (let i = 1; i <= columns; i++) {
    const length = distance(surface((i - 1) / columns, 0.5), surface(i / columns, 0.5));
    along.push((along[i - 1] ?? 0) + length);
  }
  const across = [0];
  for (let j = 1; j <= rows; j++) {
    const length = distance(surface(0.5, (j - 1) / rows), surface(0.5, j / rows));
    across.push((across[j - 1] ?? 0) + length);
  }

  // The normal at the middle gives one side to the whole grid.
  const middle = surface(0.5, 0.5);
  const [mx, my, mz] = slopeNormal(surface, 0.5, 0.5);
  const facing =
    mx * (inside[0] - middle[0]) + my * (inside[1] - middle[1]) + mz * (inside[2] - middle[2]);
  const side = facing >= 0 ? 1 : -1;

  for (let j = 0; j <= rows; j++) {
    for (let i = 0; i <= columns; i++) {
      const s = i / columns;
      const t = j / rows;
      const [nx, ny, nz] = slopeNormal(surface, s, t);
      const k = j * width + i;
      positions.set(surface(s, t), k * 3);
      normals.set([nx * side, ny * side, nz * side], k * 3);
      uvs.set([along[i] ?? 0, across[j] ?? 0], k * 2);
    }
  }
  return { columns, rows, positions, normals, uvs };
}
