import type { Bounds } from './bounds.ts';
import type { Obstacle, PlacedBox } from './footprint.ts';
import type { PlayerPlace } from './layout.ts';
import type { PlayerModel } from './player.ts';
import { boneIndex } from './rig.ts';
import { PODIUM_SIZE } from './stage.ts';
import type { Vec3 } from './tuples.ts';
import { clamp01 } from '../math.ts';

const PODIUM_CENTER: Vec3 = [0, 0, 0];

/**
 * The conductor sight targets relative to the podium top under the bear, in meters (design 4.5).
 * Matches the posed regions that the `sight-lines` probe measures.
 */
export const CONDUCTOR_SIGHT = {
  /** The grid of `[x, y, z]` values of the head points, in meters. */
  head: [
    [-0.2, 0, 0.2],
    [1.15, 1.45],
    [-0.3, 0.02],
  ],
  baton: [
    [0.34, 1.2, -0.22],
    [0.42, 1.2, -0.22],
    [0.5, 1.2, -0.22],
    [0.34, 1.3, -0.22],
    [0.42, 1.3, -0.22],
    [0.5, 1.3, -0.22],
    [0.4, 1.3, -0.45],
    [0.4, 1.4, -0.6],
  ],
  cue: [
    [-0.5, 1.09, -0.3],
    [-0.34, 1.09, -0.3],
    [-0.5, 1.28, -0.3],
    [-0.34, 1.28, -0.3],
  ],
  /** The largest row nudge off the spread angle, in radians. */
  nudge: (15 * Math.PI) / 180,
  /** In radians. */
  nudgeStep: Math.PI / 180,
} as const;

export function pointOnStage(p: Vec3, position: Vec3, facing: number): Vec3 {
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  return [position[0] + p[0] * c + p[2] * s, position[1] + p[1], position[2] - p[0] * s + p[2] * c];
}

export function eyesOf(model: PlayerModel): Vec3 {
  const [l, r] = (['eyeL', 'eyeR'] as const).map(
    (bone): Vec3 => model.skeleton.positions[boneIndex(bone)] ?? [0, 0, 0],
  );
  return [
    ((l?.[0] ?? 0) + (r?.[0] ?? 0)) / 2,
    ((l?.[1] ?? 0) + (r?.[1] ?? 0)) / 2,
    ((l?.[2] ?? 0) + (r?.[2] ?? 0)) / 2,
  ];
}

/** Relative to the podium center. */
export interface SightTargets {
  /** A music stand can hide these points. */
  readonly head: readonly Vec3[];
  /** A music stand does not hide these points. */
  readonly baton: readonly Vec3[];
  /** A music stand does not hide these points. */
  readonly cue: readonly Vec3[];
}

export function sightTargets(): SightTargets {
  const top = PODIUM_SIZE[1];
  const lift = (points: readonly (readonly number[])[]): Vec3[] =>
    points.map(([x = 0, y = 0, z = 0]): Vec3 => [x, top + y, z]);
  const [xs, ys, zs] = CONDUCTOR_SIGHT.head;
  return {
    head: lift(zs.flatMap((z) => xs.flatMap((x) => ys.map((y) => [x, y, z])))),
    baton: lift(CONDUCTOR_SIGHT.baton),
    cue: lift(CONDUCTOR_SIGHT.cue),
  };
}

function segmentHitsBox(from: Vec3, to: Vec3, b: PlacedBox): boolean {
  const fx = from[0] - b.x;
  const fz = from[2] - b.z;
  const tx = to[0] - b.x;
  const tz = to[2] - b.z;
  const ax = fx * b.cos - fz * b.sin;
  const az = fx * b.sin + fz * b.cos;
  const ex = tx * b.cos - tz * b.sin;
  const ez = tx * b.sin + tz * b.cos;
  // Called millions of times in the sight sweep, so it allocates only one small span object.
  const span: Span = { t0: 0, t1: 1 };
  return (
    slabHit(ax, ex - ax, -b.halfX, b.halfX, span) &&
    slabHit(from[1], to[1] - from[1], b.minY, b.maxY, span) &&
    slabHit(az, ez - az, -b.halfZ, b.halfZ, span)
  );
}

interface Span {
  t0: number;
  t1: number;
}

function slabHit(start: number, d: number, low: number, high: number, span: Span): boolean {
  if (Math.abs(d) < 1e-12) {
    return !(start < low || start > high);
  }
  const ta = (low - start) / d;
  const tb = (high - start) / d;
  span.t0 = Math.max(span.t0, Math.min(ta, tb));
  span.t1 = Math.min(span.t1, Math.max(ta, tb));
  return !(span.t0 > span.t1);
}

interface SightNode extends Bounds {
  readonly kids: readonly [SightNode, SightNode] | null;
  readonly corners: Float32Array;
}

interface SightMesh {
  /** The largest horizontal radius from the model origin. */
  readonly reach: number;
  readonly root: SightNode;
}

interface MeshPlace {
  readonly model: PlayerModel;
  mesh: SightMesh | null;
  readonly position: Vec3;
  readonly cos: number;
  readonly sin: number;
}

const SIGHT_LEAF = 8;

const sightMeshes = new WeakMap<PlayerModel, SightMesh>();

/**
 * Sight lines test the mesh triangles because footprint boxes are much larger than ears and paws.
 */
const meshPlaces = new WeakMap<Obstacle, MeshPlace>();

/**
 * Links an obstacle to its player model so sight lines test triangles in place of footprint boxes.
 */
export function attachSightMesh(
  obstacle: Obstacle,
  model: PlayerModel,
  position: Vec3,
  facing: number,
): void {
  meshPlaces.set(obstacle, {
    model,
    mesh: null,
    position,
    cos: Math.cos(facing),
    sin: Math.sin(facing),
  });
}

function trianglesBounds(p: Float32Array, ids: Uint32Array, lo: number, hi: number): Bounds {
  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;
  for (let slot = lo; slot < hi; slot++) {
    const t = ids[slot] ?? 0;
    for (let i = t * 9; i < t * 9 + 9; i += 3) {
      const x = p[i] ?? 0;
      const y = p[i + 1] ?? 0;
      const z = p[i + 2] ?? 0;
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minY = Math.min(minY, y);
      maxY = Math.max(maxY, y);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
  }
  return { min: [minX, minY, minZ], max: [maxX, maxY, maxZ] };
}

/**
 * Partitions `ids` from `lo` to `hi` around slot `k` by Hoare selection so no full sort is needed.
 */
function selectMiddle(
  ids: Uint32Array,
  middles: Float64Array,
  axis: number,
  lo: number,
  hi: number,
  k: number,
): void {
  const middleAt = (slot: number): number => middles[(ids[slot] ?? 0) * 3 + axis] ?? 0;
  let left = lo;
  let right = hi - 1;
  while (left < right) {
    const pivot = middleAt(k);
    let i = left;
    let j = right;
    while (i <= j) {
      while (middleAt(i) < pivot) {
        i++;
      }
      while (pivot < middleAt(j)) {
        j--;
      }
      if (i <= j) {
        const swap = ids[i] ?? 0;
        ids[i] = ids[j] ?? 0;
        ids[j] = swap;
        i++;
        j--;
      }
    }
    if (j < k) {
      left = i;
    }
    if (k < i) {
      right = j;
    }
  }
}

function sightMeshOf(model: PlayerModel): SightMesh {
  const known = sightMeshes.get(model);
  if (known) {
    return known;
  }
  const p = model.mesh.positions;
  const count = p.length / 9;
  const middles = new Float64Array(count * 3);
  for (let t = 0; t < count; t++) {
    for (let a = 0; a < 3; a++) {
      middles[t * 3 + a] = (p[t * 9 + a] ?? 0) + (p[t * 9 + 3 + a] ?? 0) + (p[t * 9 + 6 + a] ?? 0);
    }
  }
  const ids = new Uint32Array(count);
  for (let t = 0; t < count; t++) {
    ids[t] = t;
  }

  const build = (lo: number, hi: number): SightNode => {
    const box = trianglesBounds(p, ids, lo, hi);
    if (hi - lo <= SIGHT_LEAF) {
      const corners = new Float32Array((hi - lo) * 9);
      for (let slot = lo; slot < hi; slot++) {
        const t = ids[slot] ?? 0;
        corners.set(p.subarray(t * 9, t * 9 + 9), (slot - lo) * 9);
      }
      return { ...box, kids: null, corners };
    }
    const size = [0, 1, 2].map((a) => (box.max[a] ?? 0) - (box.min[a] ?? 0));
    const axis = size.indexOf(Math.max(...size));
    const half = lo + Math.floor((hi - lo) / 2);
    selectMiddle(ids, middles, axis, lo, hi, half);
    return {
      ...box,
      kids: [build(lo, half), build(half, hi)],
      corners: new Float32Array(0),
    };
  };
  const root = build(0, count);
  const reach = Math.max(
    ...[root.min[0], root.max[0]].flatMap((x) =>
      [root.min[2], root.max[2]].map((z) => Math.hypot(x, z)),
    ),
  );
  const mesh: SightMesh = { reach, root };
  sightMeshes.set(model, mesh);
  return mesh;
}

function placedMesh(placed: MeshPlace): SightMesh {
  placed.mesh ??= sightMeshOf(placed.model);
  return placed.mesh;
}

export function rayHitsBox(o: Vec3, d: Vec3, min: Vec3, max: Vec3): boolean {
  const span: Span = { t0: 0, t1: 1 };
  return (
    slabHit(o[0], d[0], min[0], max[0], span) &&
    slabHit(o[1], d[1], min[1], max[1], span) &&
    slabHit(o[2], d[2], min[2], max[2], span)
  );
}

/**
 * Tests segment `(o, o + d)` against triangle `i` by Moller and Trumbore, matching the
 * `sight-lines` probe.
 */
export function rayHitsTriangle(
  o: Vec3,
  d: Vec3,
  c: Float32Array | Float64Array,
  i: number,
): boolean {
  const ax = c[i] ?? 0;
  const ay = c[i + 1] ?? 0;
  const az = c[i + 2] ?? 0;
  const e1x = (c[i + 3] ?? 0) - ax;
  const e1y = (c[i + 4] ?? 0) - ay;
  const e1z = (c[i + 5] ?? 0) - az;
  const e2x = (c[i + 6] ?? 0) - ax;
  const e2y = (c[i + 7] ?? 0) - ay;
  const e2z = (c[i + 8] ?? 0) - az;
  const px = d[1] * e2z - d[2] * e2y;
  const py = d[2] * e2x - d[0] * e2z;
  const pz = d[0] * e2y - d[1] * e2x;
  const det = e1x * px + e1y * py + e1z * pz;
  if (Math.abs(det) < 1e-12) {
    return false;
  }
  const inv = 1 / det;
  const tx = o[0] - ax;
  const ty = o[1] - ay;
  const tz = o[2] - az;
  const u = (tx * px + ty * py + tz * pz) * inv;
  if (u < 0 || u > 1) {
    return false;
  }
  const qx = ty * e1z - tz * e1y;
  const qy = tz * e1x - tx * e1z;
  const qz = tx * e1y - ty * e1x;
  const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv;
  if (v < 0 || u + v > 1) {
    return false;
  }
  const t = (e2x * qx + e2y * qy + e2z * qz) * inv;
  return t > 1e-4 && t < 0.999;
}

function segmentHitsMesh(from: Vec3, to: Vec3, placed: MeshPlace): boolean {
  const { position, cos, sin } = placed;
  const local = (p: Vec3): Vec3 => {
    const dx = p[0] - position[0];
    const dz = p[2] - position[2];
    return [dx * cos - dz * sin, p[1] - position[1], dx * sin + dz * cos];
  };
  const o = local(from);
  const e = local(to);
  const d: Vec3 = [e[0] - o[0], e[1] - o[1], e[2] - o[2]];
  const stack: SightNode[] = [placedMesh(placed).root];
  for (let node = stack.pop(); node; node = stack.pop()) {
    if (!rayHitsBox(o, d, node.min, node.max)) {
      continue;
    }
    if (node.kids) {
      stack.push(node.kids[0], node.kids[1]);
      continue;
    }
    for (let i = 0; i < node.corners.length; i += 9) {
      if (rayHitsTriangle(o, d, node.corners, i)) {
        return true;
      }
    }
  }
  return false;
}

function nearSegment(from: Vec3, to: Vec3, o: Obstacle, margin: number): boolean {
  return nearPlaced(from, to, o, margin, meshPlaces.get(o));
}

function nearPlaced(
  from: Vec3,
  to: Vec3,
  o: Obstacle,
  margin: number,
  placed: MeshPlace | undefined,
): boolean {
  const cx = placed ? placed.position[0] : o.x;
  const cz = placed ? placed.position[2] : o.z;
  const reach = Math.max(placed ? placedMesh(placed).reach : 0, o.radius) + margin;
  const dx = to[0] - from[0];
  const dz = to[2] - from[2];
  const length = dx * dx + dz * dz;
  const t = length > 0 ? clamp01(((cx - from[0]) * dx + (cz - from[2]) * dz) / length) : 0;
  const ex = from[0] + t * dx - cx;
  const ez = from[2] + t * dz - cz;
  return ex * ex + ez * ez <= reach * reach;
}

function segmentHitsObstacle(from: Vec3, to: Vec3, o: Obstacle): boolean {
  const placed = meshPlaces.get(o);
  if (!nearPlaced(from, to, o, 0, placed)) {
    return false;
  }
  if (placed) {
    return segmentHitsMesh(from, to, placed);
  }
  if (o.bound && !segmentHitsBounds(from, to, o.bound)) {
    return false;
  }
  return o.boxes.some((b) => segmentHitsBox(from, to, b));
}

function segmentHitsBounds(from: Vec3, to: Vec3, b: Bounds): boolean {
  const span: Span = { t0: 0, t1: 1 };
  return (
    slabHit(from[0], to[0] - from[0], b.min[0], b.max[0], span) &&
    slabHit(from[1], to[1] - from[1], b.min[1], b.max[1], span) &&
    slabHit(from[2], to[2] - from[2], b.min[2], b.max[2], span)
  );
}

export interface SightBlockers {
  /** Players with their instruments and seats. They hide every target. */
  readonly solid: readonly Obstacle[];
  /** Music stands. They hide only the head targets. */
  readonly stands: readonly Obstacle[];
}

/**
 * 0: all targets clear; 1: head and baton clear, left paw blocked; 2: head or baton blocked (design
 * 4.5).
 */
type Sight = 0 | 1 | 2;

export interface SightResult {
  readonly sight: Sight;
  /** The hidden share of the head points plus the hidden share of the baton points, from 0 to 2. */
  readonly hidden: number;
}

/** In meters. It is the farthest conductor target from the podium center in the stage plane. */
const SIGHT_REACH = 0.9;

/** Measures how much of the conductor a player sees (design 4.5). */
export function sightOf(
  eyes: Vec3,
  place: PlayerPlace,
  targets: SightTargets,
  blockers: SightBlockers,
): SightResult {
  const eye = pointOnStage(eyes, place.position, place.facing);
  const near = (items: readonly Obstacle[]): Obstacle[] =>
    items.filter((o) => nearSegment(eye, PODIUM_CENTER, o, SIGHT_REACH));
  const solid = near(blockers.solid);
  const stands = near(blockers.stands);
  const hides = (point: Vec3, items: readonly Obstacle[]): boolean =>
    items.some((o) => segmentHitsObstacle(eye, point, o));
  const share = (points: readonly Vec3[], items: readonly Obstacle[]): number =>
    points.filter((p) => hides(p, items)).length / points.length;
  const head = share(targets.head, [...solid, ...stands]);
  const baton = share(targets.baton, solid);
  let sight: Sight = 0;
  if (head > 0 || baton > 0) {
    sight = 2;
  } else if (targets.cue.some((p) => hides(p, solid))) {
    sight = 1;
  }
  return { sight, hidden: head + baton };
}

/** Lists the obstacles that hide at least one head or baton point from a player. */
export function hidersOf(
  eyes: Vec3,
  place: PlayerPlace,
  targets: SightTargets,
  blockers: SightBlockers,
): Obstacle[] {
  const eye = pointOnStage(eyes, place.position, place.facing);
  const near = (items: readonly Obstacle[]): Obstacle[] =>
    items.filter((o) => nearSegment(eye, PODIUM_CENTER, o, SIGHT_REACH));
  const hides = (o: Obstacle, points: readonly Vec3[]): boolean =>
    points.some((p) => segmentHitsObstacle(eye, p, o));
  return [
    ...near(blockers.solid).filter((o) => hides(o, targets.head) || hides(o, targets.baton)),
    ...near(blockers.stands).filter((o) => hides(o, targets.head)),
  ];
}

/** Audience camera positions as multiples of the stage side from the podium center (design 4.5). */
const AUDIENCE = {
  cameras: [
    [0, 0.36, 1.3],
    [0, 0.6, 1.25],
    [-0.9, 0.5, 1.4],
    [0.9, 0.5, 1.4],
  ],
  /** Offsets around the eyes (side and height), in meters. */
  head: [
    [0, 0],
    [-0.1, 0.05],
    [0.1, 0.05],
    [0, 0.15],
  ],
} as const;

/** In meters. */
const VIEW_MARGIN = 0.3;

/** Gives the share of a player head hidden from {@link AUDIENCE}, from 0 to 1. */
export function audienceShare(
  eyes: Vec3,
  place: PlayerPlace,
  solid: readonly Obstacle[],
  side: number,
): number {
  const [x, y, z] = eyes;
  const points = AUDIENCE.head.map(([dx, dy]): Vec3 => {
    const p = pointOnStage([x + dx, y, z], place.position, place.facing);
    return [p[0], p[1] + dy, p[2]];
  });
  let hidden = 0;
  for (const [cx, cy, cz] of AUDIENCE.cameras) {
    const camera: Vec3 = [cx * side, cy * side, cz * side];
    const items = solid.filter((o) => nearSegment(camera, points[0] ?? camera, o, VIEW_MARGIN));
    hidden += points.filter((p) => items.some((o) => segmentHitsObstacle(camera, p, o))).length;
  }
  return hidden / (AUDIENCE.cameras.length * points.length);
}

/**
 * Returns true if `o` can affect {@link sightOf} or (when `side` is non-null) {@link
 * audienceShare}.
 */
export function sightNear(
  eyes: Vec3,
  place: PlayerPlace,
  o: Obstacle,
  side: number | null,
): boolean {
  const eye = pointOnStage(eyes, place.position, place.facing);
  if (nearSegment(eye, PODIUM_CENTER, o, SIGHT_REACH)) {
    return true;
  }
  if (side === null) {
    return false;
  }
  return AUDIENCE.cameras.some(([cx, cy, cz]) =>
    nearSegment([cx * side, cy * side, cz * side], eye, o, VIEW_MARGIN),
  );
}

/**
 * Blocked outweighs partial sight, partial outweighs 1° nudges, and `hidden` guides blocked seats
 * toward a gap.
 */
export function sightCost(result: SightResult): number {
  return ([0, 1000, 1_000_000][result.sight] ?? 0) + 300 * result.hidden;
}
