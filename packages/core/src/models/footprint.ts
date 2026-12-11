import type { Bounds } from './bounds.ts';
import type { Vec3 } from './tuples.ts';
import { placeCorners } from './instruments/piece.ts';
import type { PlayerModel } from './player.ts';
import { buildMusicStand, buildSupport } from './props.ts';
import { boneIndex } from './rig.ts';

/**
 * Local-axis boxes of an item on the stage. For a player, it faces -z from the floor under the
 * seat.
 */
export interface Footprint {
  readonly boxes: readonly Bounds[];
  readonly bounds: Bounds;
}

/** A footprint box placed on the stage, rotated around y by `(cos, sin)`. */
export interface PlacedBox {
  readonly x: number;
  readonly z: number;
  readonly cos: number;
  readonly sin: number;
  readonly halfX: number;
  readonly halfZ: number;
  readonly minY: number;
  readonly maxY: number;
}

export function boundsAround(boxes: readonly Bounds[]): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (const box of boxes) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k] ?? Infinity, box.min[k] ?? 0);
      max[k] = Math.max(max[k] ?? -Infinity, box.max[k] ?? 0);
    }
  }
  return {
    min: [min[0] ?? 0, min[1] ?? 0, min[2] ?? 0],
    max: [max[0] ?? 0, max[1] ?? 0, max[2] ?? 0],
  };
}

export function cornerBounds(corners: ArrayLike<number>): Bounds {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < corners.length; i++) {
    const a = i % 3;
    const v = corners[i] ?? 0;
    min[a] = Math.min(min[a] ?? Infinity, v);
    max[a] = Math.max(max[a] ?? -Infinity, v);
  }
  return {
    min: [min[0] ?? 0, min[1] ?? 0, min[2] ?? 0],
    max: [max[0] ?? 0, max[1] ?? 0, max[2] ?? 0],
  };
}

function groupBoxes(p: ArrayLike<number>, groupOf: (triangle: number) => number): Bounds[] {
  const boxes = new Map<number, { min: number[]; max: number[] }>();
  for (let t = 0; t < p.length / 9; t++) {
    const group = groupOf(t);
    const box = boxes.get(group) ?? {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    };
    for (let i = t * 9; i < t * 9 + 9; i++) {
      const k = i % 3;
      box.min[k] = Math.min(box.min[k] ?? Infinity, p[i] ?? 0);
      box.max[k] = Math.max(box.max[k] ?? -Infinity, p[i] ?? 0);
    }
    boxes.set(group, box);
  }
  return [...boxes.values()].map((box): Bounds => ({
    min: [box.min[0] ?? 0, box.min[1] ?? 0, box.min[2] ?? 0],
    max: [box.max[0] ?? 0, box.max[1] ?? 0, box.max[2] ?? 0],
  }));
}

export function footprintOf(boxes: readonly Bounds[]): Footprint {
  return { boxes, bounds: boundsAround(boxes) };
}

/** In meters. */
const BAND_HEIGHT = 0.2;

const playerFootprints = new WeakMap<PlayerModel, Footprint>();

/**
 * Cached bind-pose footprint of a player in player axes: one box per bone per 0.2 m height band
 * plus the support, using `InstrumentPiece.footprint` where present.
 */
export function playerFootprint(player: PlayerModel): Footprint {
  const known = playerFootprints.get(player);
  if (known) {
    return known;
  }
  const replaced = new Set(
    player.pieces.flatMap(({ piece }) => (piece.footprint ? [boneIndex(piece.bone)] : [])),
  );
  const positions: number[] = [];
  const bones: number[] = [];
  const mesh = player.mesh;
  for (let t = 0; t < mesh.positions.length / 9; t++) {
    const bone = mesh.bones[t * 3] ?? 0;
    if (!replaced.has(bone)) {
      positions.push(...mesh.positions.subarray(t * 9, t * 9 + 9));
      bones.push(bone);
    }
  }
  for (const { piece, at } of player.pieces) {
    if (!piece.footprint) {
      continue;
    }
    // Match the Float32 rounding of `mesh.positions`.
    const placed = placeCorners(piece.footprint, at).map((c) => Math.fround(c));
    positions.push(...placed);
    for (let t = 0; t < placed.length / 9; t++) {
      bones.push(boneIndex(piece.bone));
    }
  }
  const boxes = groupBoxes(positions, (t) => {
    const y =
      ((positions[t * 9 + 1] ?? 0) + (positions[t * 9 + 4] ?? 0) + (positions[t * 9 + 7] ?? 0)) / 3;
    return (bones[t] ?? 0) * 100 + Math.floor(y / BAND_HEIGHT);
  });
  const seat = buildSupport(player.support, player.seat);
  if (seat) {
    boxes.push(...groupBoxes(seat.positions, () => 0));
  }
  const footprint = footprintOf(boxes);
  playerFootprints.set(player, footprint);
  return footprint;
}

const standFootprints = new Map<number, Footprint>();

/** Cached music-stand footprint for a desk height in meters. The reader is at +z. */
export function standFootprint(deskHeight: number): Footprint {
  const known = standFootprints.get(deskHeight);
  if (known) {
    return known;
  }
  // `buildMusicStand()` emits three legs, the post, and the desk as 12-triangle boxes, then the
  // sheet.
  const parts = 4;
  const footprint = footprintOf(
    groupBoxes(buildMusicStand(deskHeight).positions, (t) => Math.min(Math.floor(t / 12), parts)),
  );
  standFootprints.set(deskHeight, footprint);
  return footprint;
}

/** Places a footprint at `position`, turned around y by `facing` in radians (0 faces -z). */
export function placeFootprint(footprint: Footprint, position: Vec3, facing: number): PlacedBox[] {
  const cos = Math.cos(facing);
  const sin = Math.sin(facing);
  return footprint.boxes.map((box) => {
    const cx = (box.min[0] + box.max[0]) / 2;
    const cz = (box.min[2] + box.max[2]) / 2;
    return {
      x: position[0] + cx * cos + cz * sin,
      z: position[2] - cx * sin + cz * cos,
      cos,
      sin,
      halfX: (box.max[0] - box.min[0]) / 2,
      halfZ: (box.max[2] - box.min[2]) / 2,
      minY: position[1] + box.min[1],
      maxY: position[1] + box.max[1],
    };
  });
}

export function boxCorners(b: PlacedBox): (readonly [x: number, z: number])[] {
  return ([-1, 1] as const).flatMap((sx) =>
    ([-1, 1] as const).map(
      (sz) =>
        [
          b.x + sx * b.halfX * b.cos + sz * b.halfZ * b.sin,
          b.z - sx * b.halfX * b.sin + sz * b.halfZ * b.cos,
        ] as const,
    ),
  );
}

/** Half extent of `box` projected onto the unit horizontal axis `(nx, nz)`, in meters. */
export function reachOn(box: PlacedBox, nx: number, nz: number): number {
  return (
    box.halfX * Math.abs(box.cos * nx - box.sin * nz) +
    box.halfZ * Math.abs(box.sin * nx + box.cos * nz)
  );
}

function axisSeparates(
  a: PlacedBox,
  b: PlacedBox,
  dx: number,
  dz: number,
  nx: number,
  nz: number,
  gap: number,
): boolean {
  return Math.abs(dx * nx + dz * nz) >= reachOn(a, nx, nz) + reachOn(b, nx, nz) + gap;
}

/** True when `a` and `b` overlap in y and come closer than `gap` (in meters) in x-z. */
export function boxesTouch(a: PlacedBox, b: PlacedBox, gap: number): boolean {
  if (a.minY >= b.maxY - 1e-9 || b.minY >= a.maxY - 1e-9) {
    return false;
  }
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  // Unrolled separating-axis test: called millions of times during layout, so allocate no array.
  return !(
    axisSeparates(a, b, dx, dz, a.cos, -a.sin, gap) ||
    axisSeparates(a, b, dx, dz, a.sin, a.cos, gap) ||
    axisSeparates(a, b, dx, dz, b.cos, -b.sin, gap) ||
    axisSeparates(a, b, dx, dz, b.sin, b.cos, gap)
  );
}

export interface Obstacle {
  readonly label: string;
  readonly boxes: readonly PlacedBox[];
  readonly x: number;
  readonly z: number;
  readonly radius: number;
  /** Stage-axis box grown by {@link BOUND_MARGIN} when `boxes.length > BOUND_BOXES`, or `null`. */
  readonly bound: Bounds | null;
}

const BOUND_BOXES = 4;

/**
 * In meters. It is larger than box-test rounding errors so missing the bound guarantees missing
 * every box.
 */
const BOUND_MARGIN = 1e-6;

function placedBound(boxes: readonly PlacedBox[]): Bounds {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const b of boxes) {
    const cos = Math.abs(b.cos);
    const sin = Math.abs(b.sin);
    const rx = b.halfX * cos + b.halfZ * sin;
    const rz = b.halfX * sin + b.halfZ * cos;
    min[0] = Math.min(min[0], b.x - rx);
    max[0] = Math.max(max[0], b.x + rx);
    min[1] = Math.min(min[1], b.minY);
    max[1] = Math.max(max[1], b.maxY);
    min[2] = Math.min(min[2], b.z - rz);
    max[2] = Math.max(max[2], b.z + rz);
  }
  return {
    min: [min[0] - BOUND_MARGIN, min[1] - BOUND_MARGIN, min[2] - BOUND_MARGIN],
    max: [max[0] + BOUND_MARGIN, max[1] + BOUND_MARGIN, max[2] + BOUND_MARGIN],
  };
}

export function obstacleOf(label: string, boxes: readonly PlacedBox[]): Obstacle {
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (const b of boxes) {
    minX = Math.min(minX, b.x - b.halfX - b.halfZ);
    maxX = Math.max(maxX, b.x + b.halfX + b.halfZ);
    minZ = Math.min(minZ, b.z - b.halfX - b.halfZ);
    maxZ = Math.max(maxZ, b.z + b.halfX + b.halfZ);
  }
  const x = (minX + maxX) / 2;
  const z = (minZ + maxZ) / 2;
  const radius = Math.hypot(maxX - x, maxZ - z);
  const bound = boxes.length > BOUND_BOXES ? placedBound(boxes) : null;
  return { label, boxes, x, z, radius, bound };
}

/** In meters. It is larger than rounding errors so the broad phase matches {@link boxesTouch}. */
const BROAD_MARGIN = 1e-9;

/** Packed `[uMin, uMax, vMin, vMax]` per box along the two axes of a reference box. */
type Projections = Float64Array;

/**
 * Projects `boxes` onto the axes of `axes`. If `own` is true, any box with different axes gets an
 * infinite span so the broad phase does not skip it.
 */
function project(
  boxes: readonly PlacedBox[],
  axes: PlacedBox,
  x: number,
  z: number,
  pad: number,
  own: boolean,
): Projections {
  const out = new Float64Array(boxes.length * 4);
  boxes.forEach((box, i) => {
    if (own && (box.cos !== axes.cos || box.sin !== axes.sin)) {
      out[i * 4] = -Infinity;
      out[i * 4 + 1] = Infinity;
      out[i * 4 + 2] = -Infinity;
      out[i * 4 + 3] = Infinity;
      return;
    }
    const dx = box.x - x;
    const dz = box.z - z;
    const u = dx * axes.cos - dz * axes.sin;
    const v = dx * axes.sin + dz * axes.cos;
    const ru = reachOn(box, axes.cos, -axes.sin) + pad;
    const rv = reachOn(box, axes.sin, axes.cos) + pad;
    out[i * 4] = u - ru;
    out[i * 4 + 1] = u + ru;
    out[i * 4 + 2] = v - rv;
    out[i * 4 + 3] = v + rv;
  });
  return out;
}

function spansOverlap(p: Projections, i: number, q: Projections, j: number): boolean {
  return (
    (p[i * 4] ?? 0) < (q[j * 4 + 1] ?? 0) &&
    (q[j * 4] ?? 0) < (p[i * 4 + 1] ?? 0) &&
    (p[i * 4 + 2] ?? 0) < (q[j * 4 + 3] ?? 0) &&
    (q[j * 4 + 2] ?? 0) < (p[i * 4 + 3] ?? 0)
  );
}

/** True when any box of `a` comes closer than `gap` (in meters) to any box of `b`. */
export function obstaclesTouch(a: Obstacle, b: Obstacle, gap: number): boolean {
  if (Math.hypot(a.x - b.x, a.z - b.z) >= a.radius + b.radius + gap) {
    return false;
  }
  const axes = a.boxes[0];
  if (!axes) {
    return false;
  }
  const own = project(a.boxes, axes, a.x, a.z, gap + BROAD_MARGIN, true);
  const other = project(b.boxes, axes, a.x, a.z, 0, false);

  const all = new Float64Array([Infinity, -Infinity, Infinity, -Infinity]);
  for (let i = 0; i < a.boxes.length; i++) {
    all[0] = Math.min(all[0] ?? 0, own[i * 4] ?? 0);
    all[1] = Math.max(all[1] ?? 0, own[i * 4 + 1] ?? 0);
    all[2] = Math.min(all[2] ?? 0, own[i * 4 + 2] ?? 0);
    all[3] = Math.max(all[3] ?? 0, own[i * 4 + 3] ?? 0);
  }
  const near: number[] = [];
  for (let j = 0; j < b.boxes.length; j++) {
    if (spansOverlap(all, 0, other, j)) {
      near.push(j);
    }
  }

  for (const [i, p] of a.boxes.entries()) {
    for (const j of near) {
      const q = b.boxes[j];
      if (
        q &&
        !(p.minY >= q.maxY - 1e-9 || q.minY >= p.maxY - 1e-9) &&
        spansOverlap(own, i, other, j) &&
        boxesTouch(p, q, gap)
      ) {
        return true;
      }
    }
  }
  return false;
}
