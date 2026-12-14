import { Box3, Matrix4, Mesh, Vector3 } from 'three';
import type { BufferGeometry, Object3D } from 'three';

/**
 * The triangles of a venue in the buckets of a 3D grid (design 4.5, dressing places), for the
 * exact test of an item that keeps its place in a hall: a batten that hangs a few centimeters in
 * front of a wall is too near the wall for the plan grid of `clearance.ts`.
 */
export interface VenueTriangles {
  /** The corners of each triangle, nine values for each. */
  readonly corners: ArrayLike<number>;
  /** The triangles in each bucket, by the key of the bucket (`bucketKey()`). */
  readonly buckets: ReadonlyMap<number, readonly number[]>;
}

/** Triangles in buckets that grow: the test triangles of the items placed so far in a hall. */
export interface PlacedTriangles extends VenueTriangles {
  readonly corners: number[];
  readonly buckets: Map<number, number[]>;
}

/** The side of a bucket, in meters. */
const BUCKET = 0.5;

/** The height above the ground below which a triangle counts as the floor, in meters. */
const FLOOR_SKIP = 0.02;

/** The offset of the bucket indices, so that each key is a positive number. */
const OFFSET = 512;

/**
 * Gives the key of a bucket.
 *
 * @param i The index along x.
 * @param j The index along y.
 * @param k The index along z.
 * @returns The key.
 */
function bucketKey(i: number, j: number, k: number): number {
  const span = 2 * OFFSET;
  return i + OFFSET + span * (j + OFFSET + span * (k + OFFSET));
}

const corner = new Vector3();

/**
 * Collects the triangles of parts of the scene. A triangle on the floor does not count, so an
 * item can stand on the floor.
 *
 * @param roots The parts. Their world matrices must be up to date.
 * @param ground The height of the ground at a point of the plan.
 * @returns The triangles.
 */
export function venueTriangles(
  roots: readonly Object3D[],
  ground: (x: number, z: number) => number,
): VenueTriangles {
  const corners: number[] = [];
  for (const root of roots) {
    root.traverseVisible((object) => {
      if (!(object instanceof Mesh)) {
        return;
      }
      const geometry: BufferGeometry = object.geometry;
      const position = geometry.getAttribute('position');
      if (!position) {
        return;
      }
      const index = geometry.getIndex();
      const total = index ? index.count : position.count;
      const start = Math.max(0, geometry.drawRange.start);
      const end = Math.min(total, geometry.drawRange.start + geometry.drawRange.count);
      const triangle: number[] = [];
      for (let n = start; n + 2 < end; n += 3) {
        triangle.length = 0;
        let flat = true;
        for (let r = 0; r < 3; r++) {
          const vertex = index ? index.getX(n + r) : n + r;
          corner.fromBufferAttribute(position, vertex).applyMatrix4(object.matrixWorld);
          triangle.push(corner.x, corner.y, corner.z);
          flat &&= corner.y <= ground(corner.x, corner.z) + FLOOR_SKIP;
        }
        if (!flat) {
          corners.push(...triangle);
        }
      }
    });
  }
  const buckets = new Map<number, number[]>();
  bucketFrom(corners, buckets, 0);
  return { corners: new Float32Array(corners), buckets };
}

/**
 * Puts triangles into their buckets.
 *
 * @param corners The corners of all the triangles.
 * @param buckets The buckets.
 * @param first The index of the first triangle to put.
 */
function bucketFrom(
  corners: ArrayLike<number>,
  buckets: Map<number, number[]>,
  first: number,
): void {
  for (let t = first; t < corners.length / 9; t++) {
    const [i0, i1, j0, j1, k0, k1] = bucketRange(corners, 9 * t);
    for (let k = k0; k <= k1; k++) {
      for (let j = j0; j <= j1; j++) {
        for (let i = i0; i <= i1; i++) {
          const key = bucketKey(i, j, k);
          const list = buckets.get(key);
          if (list) {
            list.push(t);
          } else {
            buckets.set(key, [t]);
          }
        }
      }
    }
  }
}

/**
 * Adds the triangles of an item (`itemTriangles()`) at a shift to the placed items.
 *
 * @param placed The placed items.
 * @param corners The corners of the triangles of the item.
 * @param shift The shift of the item, in world axes.
 */
export function addPlaced(placed: PlacedTriangles, corners: Float32Array, shift: Vector3): void {
  const first = placed.corners.length / 9;
  for (let at = 0; at + 2 < corners.length; at += 3) {
    placed.corners.push(
      corners[at]! + shift.x,
      corners[at + 1]! + shift.y,
      corners[at + 2]! + shift.z,
    );
  }
  bucketFrom(placed.corners, placed.buckets, first);
}

/**
 * Gives the buckets that the box of a triangle touches.
 *
 * @param corners The corners of the triangles.
 * @param at The index of the first value of the triangle.
 * @returns The first and the last index along x, y, and z.
 */
function bucketRange(
  corners: ArrayLike<number>,
  at: number,
): [number, number, number, number, number, number] {
  const range: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  for (let axis = 0; axis < 3; axis++) {
    const a = corners[at + axis]!;
    const b = corners[at + 3 + axis]!;
    const c = corners[at + 6 + axis]!;
    range[2 * axis] = Math.floor(Math.min(a, b, c) / BUCKET);
    range[2 * axis + 1] = Math.floor(Math.max(a, b, c) / BUCKET);
  }
  return range;
}

/** The part of a segment at each end that does not count in a crossing, so a touch does not. */
const TOUCH = 1e-4;

/**
 * Tells if a segment crosses a triangle (the test of Moller and Trumbore).
 *
 * @param from The values of the start of the segment.
 * @param fromAt The index of the first value of the start.
 * @param to The values of the end of the segment.
 * @param toAt The index of the first value of the end.
 * @param corners The corners of the triangle.
 * @param at The index of the first value of the triangle.
 * @returns True for a crossing.
 */
function segmentCrosses(
  from: ArrayLike<number>,
  fromAt: number,
  to: ArrayLike<number>,
  toAt: number,
  corners: ArrayLike<number>,
  at: number,
): boolean {
  const ax = corners[at]!;
  const ay = corners[at + 1]!;
  const az = corners[at + 2]!;
  const e1x = corners[at + 3]! - ax;
  const e1y = corners[at + 4]! - ay;
  const e1z = corners[at + 5]! - az;
  const e2x = corners[at + 6]! - ax;
  const e2y = corners[at + 7]! - ay;
  const e2z = corners[at + 8]! - az;
  const dx = to[toAt]! - from[fromAt]!;
  const dy = to[toAt + 1]! - from[fromAt + 1]!;
  const dz = to[toAt + 2]! - from[fromAt + 2]!;
  const hx = dy * e2z - dz * e2y;
  const hy = dz * e2x - dx * e2z;
  const hz = dx * e2y - dy * e2x;
  const det = e1x * hx + e1y * hy + e1z * hz;
  if (Math.abs(det) < 1e-12) {
    return false;
  }
  const f = 1 / det;
  const sx = from[fromAt]! - ax;
  const sy = from[fromAt + 1]! - ay;
  const sz = from[fromAt + 2]! - az;
  const u = f * (sx * hx + sy * hy + sz * hz);
  if (u < 0 || u > 1) {
    return false;
  }
  const qx = sy * e1z - sz * e1y;
  const qy = sz * e1x - sx * e1z;
  const qz = sx * e1y - sy * e1x;
  const v = f * (dx * qx + dy * qy + dz * qz);
  if (v < 0 || u + v > 1) {
    return false;
  }
  const t = f * (e2x * qx + e2y * qy + e2z * qz);
  return t > TOUCH && t < 1 - TOUCH;
}

/**
 * Tells if two triangles cross: an edge of one crosses the other.
 *
 * @param a The corners of the first triangle.
 * @param aAt The index of its first value.
 * @param b The corners of the second triangle.
 * @param bAt The index of its first value.
 * @returns True for a crossing.
 */
function trianglesCross(
  a: ArrayLike<number>,
  aAt: number,
  b: ArrayLike<number>,
  bAt: number,
): boolean {
  for (let axis = 0; axis < 3; axis++) {
    const aMin = Math.min(a[aAt + axis]!, a[aAt + 3 + axis]!, a[aAt + 6 + axis]!);
    const aMax = Math.max(a[aAt + axis]!, a[aAt + 3 + axis]!, a[aAt + 6 + axis]!);
    const bMin = Math.min(b[bAt + axis]!, b[bAt + 3 + axis]!, b[bAt + 6 + axis]!);
    const bMax = Math.max(b[bAt + axis]!, b[bAt + 3 + axis]!, b[bAt + 6 + axis]!);
    if (aMax < bMin || bMax < aMin) {
      return false;
    }
  }
  for (let edge = 0; edge < 3; edge++) {
    const from = 3 * edge;
    const to = 3 * ((edge + 1) % 3);
    if (
      segmentCrosses(a, aAt + from, a, aAt + to, b, bAt) ||
      segmentCrosses(b, bAt + from, b, bAt + to, a, aAt)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * How a mesh of an item counts in the test (`crossesVenue()`): a solid part, a cloth that sways,
 * or a part that does not count, such as a pole that rises out of a wall.
 */
export type MeshTest = 'solid' | 'cloth' | 'skip';

const triangle = new Float32Array(9);
const axis = new Vector3();

/**
 * Tells if an item crosses the venue (design 4.5, dressing places). A cloth sways, so each
 * triangle of a cloth also counts at a shift to each side of the item.
 *
 * @param venue The triangles of the venue.
 * @param item The item. Its world matrices must be up to date.
 * @param test How each mesh counts.
 * @param sway The shift of a cloth to each side, in meters.
 * @param push The shift of each solid part out along the axis of the item, in meters, so a part
 *   that starts on a wall does not count at its foot.
 * @returns True for a crossing.
 */
export function crossesVenue(
  venue: VenueTriangles,
  item: Object3D,
  test: (mesh: Mesh) => MeshTest,
  sway: number,
  push = 0,
): boolean {
  axis.setFromMatrixColumn(item.matrixWorld, 2).normalize();
  let crossed = false;
  item.traverseVisible((object) => {
    if (crossed || !(object instanceof Mesh) || test(object) === 'skip') {
      return;
    }
    const geometry: BufferGeometry = object.geometry;
    const position = geometry.getAttribute('position');
    if (!position) {
      return;
    }
    const index = geometry.getIndex();
    const total = index ? index.count : position.count;
    const shifts = test(object) === 'cloth' ? [0, sway, -sway] : [push];
    for (let n = 0; n + 2 < total && !crossed; n += 3) {
      for (const shift of shifts) {
        for (let r = 0; r < 3; r++) {
          const vertex = index ? index.getX(n + r) : n + r;
          corner.fromBufferAttribute(position, vertex).applyMatrix4(object.matrixWorld);
          corner.addScaledVector(axis, shift);
          triangle[3 * r] = corner.x;
          triangle[3 * r + 1] = corner.y;
          triangle[3 * r + 2] = corner.z;
        }
        if (crossesBuckets(venue, triangle)) {
          crossed = true;
          break;
        }
      }
    }
  });
  return crossed;
}

/**
 * Tells if a triangle crosses a triangle of the venue in the buckets that its box touches.
 *
 * @param venue The triangles of the venue.
 * @param corners The corners of the triangle.
 * @param floor A triangle of the venue below this height does not count, in meters.
 * @returns True for a crossing.
 */
function crossesBuckets(venue: VenueTriangles, corners: Float32Array, floor = -Infinity): boolean {
  const [i0, i1, j0, j1, k0, k1] = bucketRange(corners, 0);
  for (let k = k0; k <= k1; k++) {
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        for (const t of venue.buckets.get(bucketKey(i, j, k)) ?? []) {
          const v = venue.corners;
          if (Math.max(v[9 * t + 1]!, v[9 * t + 4]!, v[9 * t + 7]!) <= floor) {
            continue;
          }
          if (trianglesCross(corners, 0, venue.corners, 9 * t)) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/** The corners of a box by the bits of their index: x, y, and z, 1 for the high side. */
const BOX_FACES = [
  [0, 1, 3],
  [0, 3, 2],
  [4, 6, 7],
  [4, 7, 5],
  [0, 4, 5],
  [0, 5, 1],
  [2, 3, 7],
  [2, 7, 6],
  [0, 2, 6],
  [0, 6, 4],
  [1, 5, 7],
  [1, 7, 3],
] as const;

/** The margin of a cloth past its settled form, in the axes of its item, in meters. */
export interface ClothPad {
  /** To each side, along x. */
  readonly side: number;
  /** To the front, along +z. */
  readonly front: number;
  /** To the back, along -z. */
  readonly back: number;
}

/** The box around the settled form of a cloth, in the axes of its item (`itemTriangles()`). */
export interface ClothBox {
  /** The matrix from world axes to the axes of the item. */
  readonly toItem: Matrix4;
  readonly box: Box3;
}

/** The test hull of an item (`itemTriangles()`). */
export interface ItemHull {
  /** The corners of the triangles, nine values for each, in world axes. */
  readonly corners: Float32Array;
  /** The box of each cloth. */
  readonly boxes: readonly ClothBox[];
}

const inverse = new Matrix4();
const local = new Matrix4();
const box = new Box3();

/**
 * Collects the triangles of an item for its test against the venue (`shiftedCrossesVenue()`),
 * in world axes. A solid part gives its own triangles. A cloth gives the box around its settled
 * form in the axes of the item, with the margin of its swing in the wind: the faces of the box,
 * and the box itself, so that a small part of the venue in the box also counts. These few
 * triangles let the search of `Backdrop.#place()` test many shifts of one item quickly.
 *
 * @param item The item. Its world matrices must be up to date.
 * @param test How each mesh counts.
 * @param pad The margin of a cloth.
 * @returns The hull.
 */
export function itemTriangles(
  item: Object3D,
  test: (mesh: Mesh) => MeshTest,
  pad: ClothPad,
): ItemHull {
  const corners: number[] = [];
  const boxes: ClothBox[] = [];
  inverse.copy(item.matrixWorld).invert();
  const push = (bits: number, z: number): void => {
    corner.set(bits & 1 ? box.max.x : box.min.x, bits & 2 ? box.max.y : box.min.y, z);
    corner.applyMatrix4(item.matrixWorld);
    corners.push(corner.x, corner.y, corner.z);
  };
  item.traverseVisible((object) => {
    if (!(object instanceof Mesh) || test(object) === 'skip') {
      return;
    }
    const geometry: BufferGeometry = object.geometry;
    const position = geometry.getAttribute('position');
    if (!position) {
      return;
    }
    if (test(object) === 'solid') {
      const index = geometry.getIndex();
      const count = index ? index.count : position.count;
      const total = count - (count % 3);
      for (let n = 0; n < total; n++) {
        corner.fromBufferAttribute(position, index ? index.getX(n) : n);
        corner.applyMatrix4(object.matrixWorld);
        corners.push(corner.x, corner.y, corner.z);
      }
      return;
    }
    local.multiplyMatrices(inverse, object.matrixWorld);
    box.makeEmpty();
    for (let i = 0; i < position.count; i++) {
      box.expandByPoint(corner.fromBufferAttribute(position, i).applyMatrix4(local));
    }
    if (box.isEmpty()) {
      return;
    }
    box.min.x -= pad.side;
    box.max.x += pad.side;
    box.min.z -= pad.back;
    box.max.z += pad.front;
    for (const face of BOX_FACES) {
      for (const bits of face) {
        push(bits, bits & 4 ? box.max.z : box.min.z);
      }
    }
    boxes.push({ toItem: inverse.clone(), box: box.clone() });
  });
  return { corners: new Float32Array(corners), boxes };
}

/**
 * Tells if the triangles of an item (`itemTriangles()`) cross the venue at a shift. A part of the
 * venue below the lowest point of the item, such as the platform that the item stands on, does
 * not count.
 *
 * @param venue The triangles of the venue.
 * @param hull The test hull of the item.
 * @param shift The shift of the item, in world axes.
 * @returns True for a crossing.
 */
export function shiftedCrossesVenue(
  venue: VenueTriangles,
  hull: ItemHull,
  shift: Vector3,
): boolean {
  const { corners } = hull;
  let lowest = Infinity;
  for (let at = 1; at < corners.length; at += 3) {
    lowest = Math.min(lowest, corners[at]!);
  }
  const floor = lowest + shift.y + FLOOR_SKIP;
  for (let at = 0; at + 8 < corners.length; at += 9) {
    for (let r = 0; r < 3; r++) {
      triangle[3 * r] = corners[at + 3 * r]! + shift.x;
      triangle[3 * r + 1] = corners[at + 3 * r + 1]! + shift.y;
      triangle[3 * r + 2] = corners[at + 3 * r + 2]! + shift.z;
    }
    if (crossesBuckets(venue, triangle, floor)) {
      return true;
    }
  }
  return hull.boxes.some((cloth) => cornerInBox(venue, cloth, shift, floor));
}

const reach = new Box3();

/**
 * Tells if a corner of a triangle of the venue lies in the box of a cloth at a shift.
 *
 * @param venue The triangles of the venue.
 * @param cloth The box of the cloth.
 * @param shift The shift of the item, in world axes.
 * @param floor A triangle of the venue below this height does not count, in meters.
 * @returns True for a corner in the box.
 */
function cornerInBox(
  venue: VenueTriangles,
  cloth: ClothBox,
  shift: Vector3,
  floor: number,
): boolean {
  const toWorld = local.copy(cloth.toItem).invert();
  reach.copy(cloth.box).applyMatrix4(toWorld).translate(shift);
  const v = venue.corners;
  for (let k = Math.floor(reach.min.z / BUCKET); k <= Math.floor(reach.max.z / BUCKET); k++) {
    for (let j = Math.floor(reach.min.y / BUCKET); j <= Math.floor(reach.max.y / BUCKET); j++) {
      for (let i = Math.floor(reach.min.x / BUCKET); i <= Math.floor(reach.max.x / BUCKET); i++) {
        for (const t of venue.buckets.get(bucketKey(i, j, k)) ?? []) {
          if (Math.max(v[9 * t + 1]!, v[9 * t + 4]!, v[9 * t + 7]!) <= floor) {
            continue;
          }
          for (let r = 0; r < 3; r++) {
            corner.set(v[9 * t + 3 * r]!, v[9 * t + 3 * r + 1]!, v[9 * t + 3 * r + 2]);
            corner.sub(shift).applyMatrix4(cloth.toItem);
            if (cloth.box.containsPoint(corner)) {
              return true;
            }
          }
        }
      }
    }
  }
  return false;
}
