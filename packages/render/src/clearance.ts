import { Mesh, Vector3 } from 'three';
import type { BufferGeometry, Object3D } from 'three';
import type { VenueTriangles } from './venue-triangles.ts';

/**
 * The free space of a venue over its ground, on a plan grid (design 4.5, dressing places). Each
 * cell holds the lowest and the highest point of the parts of the venue in it, above the ground,
 * in two layers: the parts near the ground, and the parts high above it (`OVERHEAD`), such as a
 * ceiling or the crown of a palm. Thus a low part and a ceiling in one cell leave the space
 * between them free. The dressing reads it, so no flag group stands in a palm, a wall, a tier,
 * or a market stall.
 */
export interface Clearance {
  /** The side of a cell, in meters. */
  readonly cell: number;
  /** The x and the z of the corner of the first cell. */
  readonly x0: number;
  readonly z0: number;
  /** The count of the cells along x and along z. */
  readonly nx: number;
  readonly nz: number;
  /** The lowest point of a part in each cell, or `Infinity` for a free cell. */
  readonly low: Float32Array;
  /** The highest point of a part in each cell, or `-Infinity` for a free cell. */
  readonly high: Float32Array;
  /** The lowest and the highest point of a part high above the ground in each cell. */
  readonly overLow: Float32Array;
  readonly overHigh: Float32Array;
  /**
   * The exact triangles of a venue where each item keeps its place, or `null`. An item there
   * moves out from its wall or gets smaller until it is free (`Backdrop.#place()`).
   */
  readonly triangles: VenueTriangles | null;
}

/** The height above the ground from which a part is in the high layer of a cell, in meters. */
const OVERHEAD = 4.5;

/**
 * The height above the ground below which a part of the venue counts as the ground, in meters:
 * the triangles of the sand or of the floor, which follow the ground of the anchors only
 * roughly.
 */
const GROUND_SKIP = 0.3;

/**
 * The meshes of water, which mark each cell where the water stands above the ground: no item
 * stands in the sea.
 */
const WATER: ReadonlySet<string> = new Set(['sea']);

/** The height above the ground from which a part is too high to matter to the dressing. */
const SKY = 25;

/** The side of a cell of the plan grid, in meters. */
const CELL = 0.2;

const corner = new Vector3();

/**
 * Gives the corners of the plan of the grid of a venue, `[x0, z0, x1, z1]`, in meters: the stage
 * and the ground around it where the dressing can stand.
 *
 * @param stageSide The stage side, in meters.
 * @returns The corners.
 */
export function clearanceBounds(stageSide: number): [number, number, number, number] {
  const half = stageSide / 2;
  return [-half - 14, -half - 14, half + 14, half + 4];
}

/**
 * Makes an empty plan grid.
 *
 * @param bounds The corners of the plan, `[x0, z0, x1, z1]`, in meters.
 * @returns The grid, with each cell free.
 */
export function emptyClearance(bounds: readonly [number, number, number, number]): Clearance {
  const [x0, z0, x1, z1] = bounds;
  const nx = Math.max(1, Math.ceil((x1 - x0) / CELL));
  const nz = Math.max(1, Math.ceil((z1 - z0) / CELL));
  return {
    cell: CELL,
    x0,
    z0,
    nx,
    nz,
    low: new Float32Array(nx * nz).fill(Infinity),
    high: new Float32Array(nx * nz).fill(-Infinity),
    overLow: new Float32Array(nx * nz).fill(Infinity),
    overHigh: new Float32Array(nx * nz).fill(-Infinity),
    triangles: null,
  };
}

/**
 * Adds the meshes of a part of the scene to a plan grid. Each triangle marks the cells that it
 * crosses with the heights of its part in each cell. A part near the ground marks no cell, except
 * water above the ground.
 *
 * @param grid The grid, which this changes.
 * @param root The part. Its world matrices must be up to date.
 * @param ground The height of the ground at a point of the plan.
 */
export function addToClearance(
  grid: Clearance,
  root: Object3D,
  ground: (x: number, z: number) => number,
): void {
  const points = new Float32Array(9);
  // The height of the ground at the middle of each cell.
  const floor = new Float32Array(grid.nx * grid.nz);
  for (let j = 0; j < grid.nz; j++) {
    for (let i = 0; i < grid.nx; i++) {
      floor[j * grid.nx + i] = ground(
        grid.x0 + (i + 0.5) * grid.cell,
        grid.z0 + (j + 0.5) * grid.cell,
      );
    }
  }
  root.traverseVisible((object) => {
    if (object instanceof Mesh) {
      const geometry: BufferGeometry = object.geometry;
      const position = geometry.getAttribute('position');
      if (!position) {
        return;
      }
      const index = geometry.getIndex();
      const range = geometry.drawRange;
      const total = index ? index.count : position.count;
      const start = Math.max(0, range.start);
      const end = Math.min(total, range.start + range.count);
      for (let i = start; i + 2 < end; i += 3) {
        for (let k = 0; k < 3; k++) {
          const vertex = index ? index.getX(i + k) : i + k;
          corner.fromBufferAttribute(position, vertex).applyMatrix4(object.matrixWorld);
          points[k * 3] = corner.x;
          points[k * 3 + 1] = corner.y;
          points[k * 3 + 2] = corner.z;
        }
        markTriangle(grid, points, floor, WATER.has(object.name) ? 0 : GROUND_SKIP);
      }
    }
  });
}

/**
 * Marks the cells under a box of the plan with a height range.
 *
 * @param grid The grid, which this changes.
 * @param x The x range.
 * @param z The z range.
 * @param y The height range.
 */
export function markBox(
  grid: Clearance,
  x: readonly [number, number],
  z: readonly [number, number],
  y: readonly [number, number],
): void {
  const [i0, i1] = cellRange(x[0], x[1], grid.x0, grid.nx);
  const [j0, j1] = cellRange(z[0], z[1], grid.z0, grid.nz);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      mark(grid, j * grid.nx + i, y[0], y[1], false);
    }
  }
}

/** The band above the ground that a person walks through, in meters (`closeUnreached()`). */
const WALK: readonly [number, number] = [GROUND_SKIP, 3.5];

/**
 * Fills each cell that a person cannot reach on foot from the stage, so that the search for a
 * free place does not go through a wall to the space behind it. A cell is open when no part of
 * the grid is in the band above the ground where a person walks (`WALK`). The walk starts at the
 * open cells around the stage and goes from cell to cell along their sides.
 *
 * @param grid The grid, which this changes.
 * @param ground The height of the ground at a point of the plan.
 * @param stageSide The stage side, in meters.
 */
export function closeUnreached(
  grid: Clearance,
  ground: (x: number, z: number) => number,
  stageSide: number,
): void {
  const { nx, nz, cell } = grid;
  const open = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const c = j * nx + i;
      const base = ground(grid.x0 + (i + 0.5) * cell, grid.z0 + (j + 0.5) * cell);
      const low = grid.low[c]!;
      const high = grid.high[c]!;
      open[c] = high < base + WALK[0] || low > base + WALK[1] ? 1 : 0;
    }
  }
  const reached = new Uint8Array(nx * nz);
  const queue: number[] = [];
  // The ring of cells around the stage, a cell out from its edge.
  const edge = stageSide / 2 + cell;
  const [i0, i1] = cellRange(-edge, edge, grid.x0, nx);
  const [j0, j1] = cellRange(-edge, edge, grid.z0, nz);
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      const c = j * nx + i;
      if ((i === i0 || i === i1 || j === j0 || j === j1) && open[c]) {
        reached[c] = 1;
        queue.push(c);
      }
    }
  }
  for (let k = 0; k < queue.length; k++) {
    const c = queue[k]!;
    const i = c % nx;
    const next = [i > 0 ? c - 1 : -1, i < nx - 1 ? c + 1 : -1, c - nx, c + nx];
    for (const n of next) {
      if (n >= 0 && n < nx * nz && open[n] && !reached[n]) {
        reached[n] = 1;
        queue.push(n);
      }
    }
  }
  for (let c = 0; c < nx * nz; c++) {
    if (!reached[c] && open[c]) {
      grid.low[c] = -Infinity;
      grid.high[c] = Infinity;
    }
  }
}

/**
 * Tells if a round column of the plan is free between two heights.
 *
 * @param grid The grid.
 * @param x The x of the middle.
 * @param z The z of the middle.
 * @param radius The radius, in meters.
 * @param y The height range.
 * @param first True to stop at the first full cell.
 * @returns The count of the cells of the column that a part of the grid fills, or 1 for a column
 *   that leaves the grid.
 */
export function columnHits(
  grid: Clearance,
  x: number,
  z: number,
  radius: number,
  y: readonly [number, number],
  first = false,
): number {
  const size = grid.cell;
  // The grid holds all the space where the dressing can stand: a column out of it does not fit.
  if (
    x - radius < grid.x0 ||
    z - radius < grid.z0 ||
    x + radius > grid.x0 + grid.nx * size ||
    z + radius > grid.z0 + grid.nz * size
  ) {
    return 1;
  }
  const [i0, i1] = cellRange(x - radius, x + radius, grid.x0, grid.nx);
  const [j0, j1] = cellRange(z - radius, z + radius, grid.z0, grid.nz);
  // A cell counts when the column reaches any part of it.
  const reach = radius + size * Math.SQRT1_2;
  let hits = 0;
  for (let j = j0; j <= j1; j++) {
    const cz = grid.z0 + (j + 0.5) * size;
    for (let i = i0; i <= i1; i++) {
      const cx = grid.x0 + (i + 0.5) * size;
      if ((cx - x) ** 2 + (cz - z) ** 2 > reach * reach) {
        continue;
      }
      const cell = j * grid.nx + i;
      if (
        (grid.low[cell]! <= y[1] && grid.high[cell]! >= y[0]) ||
        (grid.overLow[cell]! <= y[1] && grid.overHigh[cell]! >= y[0])
      ) {
        hits += 1;
        if (first) {
          return hits;
        }
      }
    }
  }
  return hits;
}

/**
 * Marks the cells under a round column of the plan with a height range.
 *
 * @param grid The grid, which this changes.
 * @param x The x of the middle.
 * @param z The z of the middle.
 * @param radius The radius, in meters.
 * @param y The height range.
 */
export function markColumn(
  grid: Clearance,
  x: number,
  z: number,
  radius: number,
  y: readonly [number, number],
): void {
  const size = grid.cell;
  const [i0, i1] = cellRange(x - radius, x + radius, grid.x0, grid.nx);
  const [j0, j1] = cellRange(z - radius, z + radius, grid.z0, grid.nz);
  const reach = radius + size * Math.SQRT1_2;
  for (let j = j0; j <= j1; j++) {
    const cz = grid.z0 + (j + 0.5) * size;
    for (let i = i0; i <= i1; i++) {
      const cx = grid.x0 + (i + 0.5) * size;
      if ((cx - x) ** 2 + (cz - z) ** 2 <= reach * reach) {
        mark(grid, j * grid.nx + i, y[0], y[1], false);
      }
    }
  }
}

/**
 * Adds the cells of one grid to another, each widened by a distance, so the parts of the first
 * grid keep a gap in the second. The grids have the same cells.
 *
 * @param target The grid, which this changes.
 * @param source The grid to add.
 * @param distance The gap, in meters.
 */
export function addWidened(target: Clearance, source: Clearance, distance: number): void {
  const steps = Math.ceil(distance / source.cell);
  const layers = [
    [source.low, source.high, false],
    [source.overLow, source.overHigh, true],
  ] as const;
  for (let j = 0; j < source.nz; j++) {
    for (let i = 0; i < source.nx; i++) {
      const cell = j * source.nx + i;
      for (const [lows, highs, over] of layers) {
        const low = lows[cell]!;
        if (low === Infinity) {
          continue;
        }
        const high = highs[cell]!;
        for (let dj = -steps; dj <= steps; dj++) {
          for (let di = -steps; di <= steps; di++) {
            const ni = i + di;
            const nj = j + dj;
            const inside = ni >= 0 && nj >= 0 && ni < source.nx && nj < source.nz;
            if (inside && di * di + dj * dj <= steps * steps) {
              mark(target, nj * source.nx + ni, low - distance, high + distance, over);
            }
          }
        }
      }
    }
  }
}

/**
 * Makes an empty grid with the cells of another grid.
 *
 * @param grid The grid.
 * @returns The empty grid.
 */
export function emptyLike(grid: Clearance): Clearance {
  return {
    ...grid,
    low: new Float32Array(grid.low.length).fill(Infinity),
    high: new Float32Array(grid.high.length).fill(-Infinity),
    overLow: new Float32Array(grid.low.length).fill(Infinity),
    overHigh: new Float32Array(grid.high.length).fill(-Infinity),
  };
}

/**
 * Gives a copy of a grid.
 *
 * @param grid The grid.
 * @returns The copy.
 */
export function copyClearance(grid: Clearance): Clearance {
  return {
    ...grid,
    low: grid.low.slice(),
    high: grid.high.slice(),
    overLow: grid.overLow.slice(),
    overHigh: grid.overHigh.slice(),
  };
}

/**
 * Gives the range of the cells that a span of the plan crosses, clamped to the grid.
 *
 * @param a The start of the span.
 * @param b The end of the span.
 * @param origin The start of the grid.
 * @param count The count of the cells.
 * @returns The first and the last cell, with the last before the first for an empty range.
 */
function cellRange(a: number, b: number, origin: number, count: number): [number, number] {
  const first = Math.max(0, Math.floor((a - origin) / CELL));
  const last = Math.min(count - 1, Math.floor((b - origin) / CELL));
  return [first, last];
}

function mark(grid: Clearance, cell: number, low: number, high: number, over: boolean): void {
  const lows = over ? grid.overLow : grid.low;
  const highs = over ? grid.overHigh : grid.high;
  lows[cell] = Math.min(lows[cell]!, low);
  highs[cell] = Math.max(highs[cell]!, high);
}

/**
 * Marks the cells that a triangle crosses. In each cell, the part of the triangle over the cell
 * gives the heights, so a long sloped face marks each cell with its own heights.
 *
 * @param grid The grid, which this changes.
 * @param t The corners of the triangle, as x, y, z.
 * @param floor The height of the ground at the middle of each cell.
 * @param skip The height above the ground below which the triangle marks no cell.
 */
function markTriangle(grid: Clearance, t: Float32Array, floor: Float32Array, skip: number): void {
  const ground = (x: number, z: number): number => {
    const i = Math.min(grid.nx - 1, Math.max(0, Math.floor((x - grid.x0) / grid.cell)));
    const j = Math.min(grid.nz - 1, Math.max(0, Math.floor((z - grid.z0) / grid.cell)));
    return floor[j * grid.nx + i]!;
  };
  // A triangle of the ground, or one high in the sky, marks no cell.
  const minY = Math.min(t[1]!, t[4]!, t[7]!);
  const maxY = Math.max(t[1]!, t[4]!, t[7]!);
  const g0 = ground(t[0]!, t[2]!);
  const g1 = ground(t[3]!, t[5]!);
  const g2 = ground(t[6]!, t[8]!);
  if (maxY <= Math.min(g0, g1, g2) + skip || minY > Math.max(g0, g1, g2) + SKY) {
    return;
  }
  const minX = Math.min(t[0]!, t[3]!, t[6]!);
  const maxX = Math.max(t[0]!, t[3]!, t[6]!);
  const minZ = Math.min(t[2]!, t[5]!, t[8]!);
  const maxZ = Math.max(t[2]!, t[5]!, t[8]!);
  const [i0, i1] = cellRange(minX, maxX, grid.x0, grid.nx);
  const [j0, j1] = cellRange(minZ, maxZ, grid.z0, grid.nz);
  if (i0 > i1 || j0 > j1) {
    return;
  }
  const size = grid.cell;
  const one = i0 === i1 && j0 === j1;
  for (let j = j0; j <= j1; j++) {
    const z0 = grid.z0 + j * size;
    for (let i = i0; i <= i1; i++) {
      const x0 = grid.x0 + i * size;
      if (one) {
        span[0] = minY;
        span[1] = maxY;
      } else if (!clipHeights(t, x0, z0, size)) {
        continue;
      }
      const base = floor[j * grid.nx + i]!;
      if (span[1]! > base + skip) {
        mark(grid, j * grid.nx + i, span[0]!, span[1]!, span[0]! > base + OVERHEAD);
      }
    }
  }
}

/** The heights of the last clip (`clipHeights()`), and the two buffers of the clip. */
const span = new Float64Array(2);
const clipA = new Float64Array(24);
const clipB = new Float64Array(24);

/**
 * Finds the lowest and the highest point of the part of a triangle over a cell of the plan: the
 * polygon that the four sides of the cell clip from the triangle. The heights go to `span`.
 *
 * @param t The corners of the triangle, as x, y, z.
 * @param x0 The x of the corner of the cell.
 * @param z0 The z of the corner of the cell.
 * @param size The side of the cell.
 * @returns False when the triangle does not cross the cell.
 */
function clipHeights(t: Float32Array, x0: number, z0: number, size: number): boolean {
  let from = clipA;
  let to = clipB;
  from.set(t);
  let count = 3;
  // Each side of the cell keeps the part of the polygon where `sign * (p[axis] - edge) >= 0`.
  for (let side = 0; side < 4; side++) {
    const axis = side < 2 ? 0 : 2;
    const edge = (side < 2 ? x0 : z0) + (side % 2 === 1 ? size : 0);
    const sign = side % 2 === 0 ? 1 : -1;
    let next = 0;
    for (let k = 0; k < count; k++) {
      const a = k * 3;
      const b = ((k + 1) % count) * 3;
      const da = sign * (from[a + axis]! - edge);
      const db = sign * (from[b + axis]! - edge);
      if (da >= 0) {
        to[next * 3] = from[a]!;
        to[next * 3 + 1] = from[a + 1]!;
        to[next * 3 + 2] = from[a + 2]!;
        next += 1;
      }
      if (da >= 0 !== db >= 0) {
        const f = da / (da - db);
        for (let c = 0; c < 3; c++) {
          to[next * 3 + c] = from[a + c]! + (from[b + c]! - from[a + c]!) * f;
        }
        next += 1;
      }
    }
    if (next === 0) {
      return false;
    }
    count = next;
    [from, to] = [to, from];
  }
  let low = Infinity;
  let high = -Infinity;
  for (let k = 0; k < count; k++) {
    low = Math.min(low, from[k * 3 + 1]!);
    high = Math.max(high, from[k * 3 + 1]!);
  }
  span[0] = low;
  span[1] = high;
  return true;
}
