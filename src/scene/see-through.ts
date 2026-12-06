import { DataTexture, FloatType, NearestFilter, RedFormat } from 'three';
import type { Object3D } from 'three';

import type { Vec3 } from '../models/tuples.ts';
import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';
import type { FocusSpot } from './focus.ts';

/**
 * The see-through objects of the venues (design 4.5, venues). An object of a venue, such as a
 * palm, a house, or a bay of the hall, stays solid until it hides a player from the camera. Then
 * it fades to a low opacity, and it fades back when the camera moves on. The test runs on the CPU
 * once in each frame: a segment from the camera to a few points of each player meets the solid
 * parts of the object. The opacity of each object is in a small texture, which the vertex shader
 * of the venue reads by the id of the object ({@link SEE_VERTEX}).
 */
export const SEE = {
  /**
   * The opacity of an object that hides a player: the least value for an object at the camera,
   * and the largest value for an object far from it. A near object fills much of the image, so a
   * near palm or wall must fade more than a far one.
   */
  opacity: [0.1, 0.3],
  /** The distances from the camera to the bounds of an object between which the opacity rises. */
  reach: [3, 12],
  /**
   * The time constant of the fade, in seconds. The fade reaches 95 % of its way in three time
   * constants, which is about 0.25 s.
   */
  easeSec: 0.085,
  /** The margin around each solid part for the test, in meters. */
  margin: 0.1,
  /** The half width of the body of a player for the test, in meters. */
  radius: 0.3,
  /** The height of the top of the head above the middle of the head, in meters. */
  headLift: 0.15,
  /** The test points on the column of a player, as parts of its height. */
  heights: [0.05, 0.4, 0.75, 1],
  /** The height of the points at the sides of the body, as a part of the height of the column. */
  sideHeight: 0.6,
  /**
   * An object that hid a player keeps its fade for this time after the last frame that it hid
   * one, so that a segment that grazes its edge makes no flicker, in seconds.
   */
  hold: 0.12,
  /** A camera that moves more than this in one frame is a cut: the fade snaps, in meters. */
  jump: 3,
  /** A frame after a pause of more than this snaps the fade, in seconds. */
  gap: 0.5,
  /** The opacity below which an object counts as a see-through object. */
  shown: 0.995,
} as const;

/** The solid parts of the objects of a venue, in the world axes. */
interface SeeParts {
  /** The number of objects. */
  readonly count: number;
  /** The box around each object: x, y, z of the low corner, and of the high corner. */
  readonly bounds: Float32Array;
  /** The first box of each object in {@link SeeParts.boxes}, and the end at the index `count`. */
  readonly start: Uint32Array;
  /** The boxes, six values each, as {@link SeeParts.bounds}. */
  readonly boxes: Float32Array;
}

/** The id of the vertex of a part that stays solid in each view. */
export const NO_SEE = -1;

/** The number of cells that a key keeps on each axis. */
const CELL_RANGE = 8192;

/**
 * Collects the solid parts of the objects from their triangles. Each triangle splits until it
 * fits a cell, and the boxes of one cell join, so a thin wall stays thin and a roof keeps its
 * slope.
 */
class PartsBuilder {
  readonly #cell: number;
  readonly #boxes: number[][] = [];
  readonly #cells: Map<number, number>[] = [];
  readonly #stack: number[] = [];

  /**
   * @param cell The size of a cell, in meters.
   */
  constructor(cell: number) {
    this.#cell = cell;
  }

  /**
   * Adds a triangle of an object.
   *
   * @param id The id of the object.
   * @param p The values of the corners.
   * @param o The index of the first of the nine values of the three corners.
   */
  add(id: number, p: ArrayLike<number>, o: number): void {
    while (this.#boxes.length <= id) {
      this.#boxes.push([]);
      this.#cells.push(new Map());
    }
    const stack = this.#stack;
    stack.length = 0;
    for (let k = 0; k < 9; k++) {
      stack.push(p[o + k] ?? 0);
    }
    while (stack.length > 0) {
      const cz = stack.pop() ?? 0;
      const cy = stack.pop() ?? 0;
      const cx = stack.pop() ?? 0;
      const bz = stack.pop() ?? 0;
      const by = stack.pop() ?? 0;
      const bx = stack.pop() ?? 0;
      const az = stack.pop() ?? 0;
      const ay = stack.pop() ?? 0;
      const ax = stack.pop() ?? 0;
      const lowX = Math.min(ax, bx, cx);
      const lowY = Math.min(ay, by, cy);
      const lowZ = Math.min(az, bz, cz);
      const highX = Math.max(ax, bx, cx);
      const highY = Math.max(ay, by, cy);
      const highZ = Math.max(az, bz, cz);
      const size = Math.max(highX - lowX, highY - lowY, highZ - lowZ);
      if (size <= this.#cell || stack.length > 4000) {
        this.#addBox(id, lowX, lowY, lowZ, highX, highY, highZ);
        continue;
      }

      // Split the longest edge at its middle.
      const ab = (ax - bx) ** 2 + (ay - by) ** 2 + (az - bz) ** 2;
      const bc = (bx - cx) ** 2 + (by - cy) ** 2 + (bz - cz) ** 2;
      const ca = (cx - ax) ** 2 + (cy - ay) ** 2 + (cz - az) ** 2;
      if (ab >= bc && ab >= ca) {
        const [mx, my, mz] = [(ax + bx) / 2, (ay + by) / 2, (az + bz) / 2];
        stack.push(ax, ay, az, mx, my, mz, cx, cy, cz);
        stack.push(mx, my, mz, bx, by, bz, cx, cy, cz);
      } else if (bc >= ca) {
        const [mx, my, mz] = [(bx + cx) / 2, (by + cy) / 2, (bz + cz) / 2];
        stack.push(ax, ay, az, bx, by, bz, mx, my, mz);
        stack.push(ax, ay, az, mx, my, mz, cx, cy, cz);
      } else {
        const [mx, my, mz] = [(cx + ax) / 2, (cy + ay) / 2, (cz + az) / 2];
        stack.push(ax, ay, az, bx, by, bz, mx, my, mz);
        stack.push(mx, my, mz, bx, by, bz, cx, cy, cz);
      }
    }
  }

  #addBox(
    id: number,
    lowX: number,
    lowY: number,
    lowZ: number,
    highX: number,
    highY: number,
    highZ: number,
  ): void {
    const cell = this.#cell;
    const half = CELL_RANGE / 2;
    const ix = Math.floor((lowX + highX) / 2 / cell) + half;
    const iy = Math.floor((lowY + highY) / 2 / cell) + half;
    const iz = Math.floor((lowZ + highZ) / 2 / cell) + half;
    const key = (ix * CELL_RANGE + iy) * CELL_RANGE + iz;
    const cells = this.#cells[id];
    const boxes = this.#boxes[id];
    if (!cells || !boxes) {
      return;
    }

    const found = cells.get(key);
    if (found === undefined) {
      cells.set(key, boxes.length);
      boxes.push(lowX, lowY, lowZ, highX, highY, highZ);
      return;
    }

    boxes[found] = Math.min(boxes[found] ?? lowX, lowX);
    boxes[found + 1] = Math.min(boxes[found + 1] ?? lowY, lowY);
    boxes[found + 2] = Math.min(boxes[found + 2] ?? lowZ, lowZ);
    boxes[found + 3] = Math.max(boxes[found + 3] ?? highX, highX);
    boxes[found + 4] = Math.max(boxes[found + 4] ?? highY, highY);
    boxes[found + 5] = Math.max(boxes[found + 5] ?? highZ, highZ);
  }

  /**
   * Makes the parts.
   *
   * @param count The number of objects: an object with no triangle has no box.
   * @returns The parts.
   */
  build(count: number): SeeParts {
    const total = this.#boxes.reduce((sum, boxes) => sum + boxes.length, 0);
    const boxes = new Float32Array(total);
    const bounds = new Float32Array(count * 6);
    const start = new Uint32Array(count + 1);
    let at = 0;
    for (let id = 0; id < count; id++) {
      start[id] = at / 6;
      const own = this.#boxes[id] ?? [];
      boxes.set(own, at);
      at += own.length;
      const low = [Infinity, Infinity, Infinity];
      const high = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < own.length; k += 6) {
        for (let axis = 0; axis < 3; axis++) {
          low[axis] = Math.min(low[axis] ?? Infinity, own[k + axis] ?? Infinity);
          high[axis] = Math.max(high[axis] ?? -Infinity, own[k + 3 + axis] ?? -Infinity);
        }
      }
      bounds.set(own.length > 0 ? [...low, ...high] : [0, -1e6, 0, 0, -1e6, 0], id * 6);
    }
    start[count] = at / 6;
    return { count, bounds, start, boxes };
  }
}

/**
 * The number of triangles of each step of {@link seePartsSteps}: about 2 ms on the development
 * Mac (design 7.2).
 */
const SEE_PARTS_STEP = 4000;

/**
 * Collects the solid parts of the objects of a mesh of triangles in steps, so that the build of
 * the scene runs in short tasks (design 7.2).
 *
 * @param positions The corners of the triangles: x, y, z of each, three corners for each triangle.
 * @param ids The id of the object of each corner, or {@link NO_SEE}.
 * @param count The number of objects.
 * @param cell The size of a cell, in meters: a part is at most this big, and a triangle splits
 *   until it fits.
 * @param keep Tells if the triangle with this corner index takes part, or `null` for each one.
 * @returns The steps, which return the parts.
 */
export function* seePartsSteps(
  positions: ArrayLike<number>,
  ids: ArrayLike<number>,
  count: number,
  cell: number,
  keep: ((corner: number) => boolean) | null = null,
): Steps<SeeParts> {
  const builder = new PartsBuilder(cell);
  for (let corner = 0; corner + 2 < ids.length; corner += 3) {
    if (corner > 0 && corner % (SEE_PARTS_STEP * 3) === 0) {
      yield;
    }
    const id = ids[corner] ?? NO_SEE;
    if (id < 0 || (keep && !keep(corner))) {
      continue;
    }
    builder.add(id, positions, corner * 3);
  }
  yield;
  return builder.build(count);
}

/**
 * Collects the solid parts of the objects of a mesh of triangles in one call, as
 * {@link seePartsSteps} does.
 *
 * @param positions The corners of the triangles: x, y, z of each, three corners for each triangle.
 * @param ids The id of the object of each corner, or {@link NO_SEE}.
 * @param count The number of objects.
 * @param cell The size of a cell, in meters.
 * @param keep Tells if the triangle with this corner index takes part, or `null` for each one.
 * @returns The parts.
 */
export function seeParts(
  positions: ArrayLike<number>,
  ids: ArrayLike<number>,
  count: number,
  cell: number,
  keep: ((corner: number) => boolean) | null = null,
): SeeParts {
  return runAll(seePartsSteps(positions, ids, count, cell, keep));
}

/**
 * Tells if a segment meets a box (the slab test).
 *
 * @param ox The x of the start of the segment.
 * @param oy The y of the start.
 * @param oz The z of the start.
 * @param dx The x of the vector from the start to the end.
 * @param dy The y of the vector.
 * @param dz The z of the vector.
 * @param boxes The array of the boxes.
 * @param at The index of the first value of the box.
 * @param margin The margin around the box.
 * @returns True if the segment meets the box.
 */
function meetsBox(
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  boxes: Float32Array,
  at: number,
  margin: number,
): boolean {
  let near = 0;
  let far = 1;
  // The test runs for each object and each segment in each frame, so it makes no array.
  for (let axis = 0; axis < 3; axis++) {
    const o = axis === 0 ? ox : axis === 1 ? oy : oz;
    const d = axis === 0 ? dx : axis === 1 ? dy : dz;
    const low = (boxes[at + axis] ?? 0) - margin;
    const high = (boxes[at + 3 + axis] ?? 0) + margin;
    if (Math.abs(d) < 1e-9) {
      if (o < low || o > high) {
        return false;
      }
      continue;
    }

    const a = (low - o) / d;
    const b = (high - o) / d;
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
    if (near > far) {
      return false;
    }
  }
  return true;
}

/**
 * The slack of the boxes of {@link overlapsBox}, in meters. The slab test of {@link meetsBox} can
 * round a meeting at an end of a segment to a point a little outside the box of the segment. The
 * slack is much larger than this error, so the pre-test rejects only boxes that the slab test
 * rejects too.
 */
const BOX_SLACK = 1e-3;

/**
 * Tells if a box, with a margin, overlaps another box. A segment lies inside the box of its two
 * ends, so a box that does not overlap it cannot meet the segment: a fast exact pre-test of
 * {@link meetsBox}.
 *
 * @param boxes The array of the boxes.
 * @param at The index of the first value of the box.
 * @param margin The margin around the box.
 * @param other The other box: the low corner, and then the high corner. It includes
 *   {@link BOX_SLACK}.
 * @param from The index of the first value of the other box.
 * @returns False if the boxes are apart.
 */
function overlapsBox(
  boxes: Float32Array,
  at: number,
  margin: number,
  other: Float64Array,
  from: number,
): boolean {
  for (let axis = 0; axis < 3; axis++) {
    if (
      (boxes[at + axis] ?? 0) - margin > (other[from + 3 + axis] ?? 0) ||
      (boxes[at + 3 + axis] ?? 0) + margin < (other[from + axis] ?? 0)
    ) {
      return false;
    }
  }
  return true;
}

/**
 * The objects of one venue and their opacity. Call {@link SeeThrough.update} in each frame with the
 * camera and the players. The texture {@link SeeThrough.texture} holds the opacity of each object.
 */
export class SeeThrough {
  /** The opacity of each object, one float each: the texture of the shaders of the venue. */
  readonly texture: DataTexture;
  /** The uniform of the shaders of the venue: the texture. */
  readonly uniform: { value: DataTexture };
  readonly #parts: SeeParts;
  readonly #ghostRange: readonly [number, number];
  readonly #opacity: Float32Array;
  /** The time of the last frame in which each object hid a player. */
  readonly #lastHit: Float64Array;
  /** The bounding sphere of each object: x, y, z, and the radius. */
  readonly #spheres: Float32Array;
  /** The ends of the test segments: x, y, z of each. */
  #ends = new Float32Array(0);
  /**
   * The box of each test segment, from the camera to its end, and then the box of all segments:
   * the low corner and the high corner of each, with {@link BOX_SLACK}.
   */
  #boxes = new Float64Array(0);
  #lastSec = Number.NaN;
  readonly #lastCamera = new Float32Array(3);

  /**
   * @param parts The solid parts of the objects.
   * @param ghost The least and the largest opacity of an object that hides a player, as
   *   {@link SEE}.opacity.
   */
  constructor(parts: SeeParts, ghost: readonly [number, number] = SEE.opacity) {
    this.#parts = parts;
    this.#ghostRange = ghost;
    const width = Math.max(1, parts.count);
    this.#opacity = new Float32Array(width).fill(1);
    this.#lastHit = new Float64Array(width).fill(-Infinity);
    this.texture = new DataTexture(this.#opacity, width, 1, RedFormat, FloatType);
    this.texture.minFilter = NearestFilter;
    this.texture.magFilter = NearestFilter;
    this.texture.generateMipmaps = false;
    this.texture.needsUpdate = true;
    this.uniform = { value: this.texture };
    this.#spheres = new Float32Array(parts.count * 4);
    for (let id = 0; id < parts.count; id++) {
      const b = (axis: number): number => parts.bounds[id * 6 + axis] ?? 0;
      const half = [(b(3) - b(0)) / 2, (b(4) - b(1)) / 2, (b(5) - b(2)) / 2] as const;
      this.#spheres.set(
        [b(0) + half[0], b(1) + half[1], b(2) + half[2], Math.hypot(...half)],
        id * 4,
      );
    }
  }

  /** The number of objects. */
  get count(): number {
    return this.#parts.count;
  }

  /**
   * Updates the opacity of each object for the camera of a frame.
   *
   * @param camera The camera position.
   * @param spots The players, as columns from the stage top to their heads. No player: no object
   *   hides one, and each object fades back to solid.
   * @param nowSec The time of the frame, in seconds, from a clock that runs also in the reduced
   *   motion mode.
   */
  update(camera: Vec3, spots: readonly FocusSpot[], nowSec: number): void {
    const parts = this.#parts;
    if (parts.count === 0) {
      return;
    }

    const [cx, cy, cz] = camera;
    const moved = Math.hypot(
      cx - (this.#lastCamera[0] ?? cx),
      cy - (this.#lastCamera[1] ?? cy),
      cz - (this.#lastCamera[2] ?? cz),
    );
    const elapsed = nowSec - this.#lastSec;
    // A cut, a long pause, or the first frame: the fade snaps.
    const snap = Number.isNaN(elapsed) || elapsed > SEE.gap || elapsed < 0 || moved > SEE.jump;
    this.#lastSec = nowSec;
    this.#lastCamera.set([cx, cy, cz]);
    const share = snap ? 1 : 1 - Math.exp(-elapsed / SEE.easeSec);

    const segments = this.#segments(camera, spots);
    const group = this.#group(spots);
    const spheres = this.#spheres;
    let changed = false;
    for (let id = 0; id < parts.count; id++) {
      const hit = this.#hides(id, camera, segments, group, spheres);
      if (hit) {
        this.#lastHit[id] = nowSec;
      }
      const hidden = snap ? hit : nowSec - (this.#lastHit[id] ?? -Infinity) <= SEE.hold;
      const target = hidden ? this.#ghost(id, camera) : 1;
      const opacity = this.#opacity[id] ?? 1;
      let next = opacity + (target - opacity) * share;
      if (Math.abs(next - target) < 0.004) {
        next = target;
      }
      if (next !== opacity) {
        this.#opacity[id] = next;
        changed = true;
      }
    }
    if (changed) {
      this.texture.needsUpdate = true;
    }
  }

  /** The opacity of an object that hides a player, from its distance to the camera. */
  #ghost(id: number, camera: Vec3): number {
    const bounds = this.#parts.bounds;
    let sum = 0;
    for (let axis = 0; axis < 3; axis++) {
      const low = bounds[id * 6 + axis] ?? 0;
      const high = bounds[id * 6 + 3 + axis] ?? 0;
      const c = camera[axis] ?? 0;
      sum += (c < low ? low - c : c > high ? c - high : 0) ** 2;
    }
    const [near, far] = SEE.reach;
    const share = Math.min(1, Math.max(0, (Math.sqrt(sum) - near) / (far - near)));
    const [least, most] = this.#ghostRange;
    return least + (most - least) * share * share * (3 - 2 * share);
  }

  /** Fills the ends of the test segments, and gives their number. */
  #segments(camera: Vec3, spots: readonly FocusSpot[]): number {
    const per = SEE.heights.length + 2;
    if (this.#ends.length < spots.length * per * 3) {
      this.#ends = new Float32Array(spots.length * per * 3);
    }

    const ends = this.#ends;
    let at = 0;
    for (const spot of spots) {
      const top = spot.top + SEE.headLift;
      for (const share of SEE.heights) {
        ends[at++] = spot.x;
        ends[at++] = top * share;
        ends[at++] = spot.z;
      }

      // Two points at the sides of the body, across the view from the camera.
      const dx = spot.x - camera[0];
      const dz = spot.z - camera[2];
      const length = Math.hypot(dx, dz) || 1;
      for (const side of [-1, 1]) {
        ends[at++] = spot.x - (dz / length) * SEE.radius * side;
        ends[at++] = top * SEE.sideHeight;
        ends[at++] = spot.z + (dx / length) * SEE.radius * side;
      }
    }
    const count = at / 3;
    this.#fillBoxes(camera, count);
    return count;
  }

  /** Fills the box of each test segment and the box of all segments. */
  #fillBoxes(camera: Vec3, count: number): void {
    if (this.#boxes.length < (count + 1) * 6) {
      this.#boxes = new Float64Array((count + 1) * 6);
    }
    const boxes = this.#boxes;
    const ends = this.#ends;
    const all = count * 6;
    for (let axis = 0; axis < 3; axis++) {
      const c = camera[axis] ?? 0;
      let low = c;
      let high = c;
      for (let k = 0; k < count; k++) {
        const e = ends[k * 3 + axis] ?? 0;
        boxes[k * 6 + axis] = Math.min(c, e) - BOX_SLACK;
        boxes[k * 6 + 3 + axis] = Math.max(c, e) + BOX_SLACK;
        low = Math.min(low, e);
        high = Math.max(high, e);
      }
      boxes[all + axis] = low - BOX_SLACK;
      boxes[all + 3 + axis] = high + BOX_SLACK;
    }
  }

  /** The sphere around all players: x, y, z, radius. */
  #group(spots: readonly FocusSpot[]): readonly [number, number, number, number] {
    let [lowX, lowZ, highX, highZ, top] = [Infinity, Infinity, -Infinity, -Infinity, 0];
    for (const spot of spots) {
      lowX = Math.min(lowX, spot.x);
      highX = Math.max(highX, spot.x);
      lowZ = Math.min(lowZ, spot.z);
      highZ = Math.max(highZ, spot.z);
      top = Math.max(top, spot.top + SEE.headLift);
    }
    const half = [(highX - lowX) / 2 + SEE.radius, top / 2, (highZ - lowZ) / 2 + SEE.radius];
    return [
      (lowX + highX) / 2,
      top / 2,
      (lowZ + highZ) / 2,
      Math.hypot(half[0] ?? 0, half[1] ?? 0, half[2] ?? 0),
    ];
  }

  /** Tells if an object hides a test point of a player from the camera. */
  #hides(
    id: number,
    camera: Vec3,
    segments: number,
    group: readonly [number, number, number, number],
    spheres: Float32Array,
  ): boolean {
    if (segments === 0) {
      return false;
    }

    const parts = this.#parts;
    // Most objects of a venue are far from all segments: one test against the box of all
    // segments rejects them.
    const boxes = this.#boxes;
    if (!overlapsBox(parts.bounds, id * 6, SEE.margin, boxes, segments * 6)) {
      return false;
    }
    const [cx, cy, cz] = camera;
    const [gx, gy, gz, gr] = group;
    const sx = spheres[id * 4] ?? 0;
    const sy = spheres[id * 4 + 1] ?? 0;
    const sz = spheres[id * 4 + 2] ?? 0;
    const sr = (spheres[id * 4 + 3] ?? 0) + SEE.margin;
    const toObject = Math.hypot(sx - cx, sy - cy, sz - cz);
    const toGroup = Math.hypot(gx - cx, gy - cy, gz - cz);
    // The cone from the camera to the players against the sphere of the object.
    if (toObject > sr && toGroup > gr) {
      if (toObject - sr > toGroup + gr) {
        return false;
      }
      const dot =
        ((sx - cx) * (gx - cx) + (sy - cy) * (gy - cy) + (sz - cz) * (gz - cz)) /
        (toObject * toGroup);
      const angle = Math.acos(Math.min(1, Math.max(-1, dot)));
      if (angle > Math.asin(Math.min(1, gr / toGroup)) + Math.asin(Math.min(1, sr / toObject))) {
        return false;
      }
    }

    const ends = this.#ends;
    const first = parts.start[id] ?? 0;
    const last = parts.start[id + 1] ?? 0;
    for (let k = 0; k < segments; k++) {
      if (!overlapsBox(parts.bounds, id * 6, SEE.margin, boxes, k * 6)) {
        continue;
      }
      const dx = (ends[k * 3] ?? 0) - cx;
      const dy = (ends[k * 3 + 1] ?? 0) - cy;
      const dz = (ends[k * 3 + 2] ?? 0) - cz;
      if (!meetsBox(cx, cy, cz, dx, dy, dz, parts.bounds, id * 6, SEE.margin)) {
        continue;
      }
      for (let box = first; box < last; box++) {
        if (meetsBox(cx, cy, cz, dx, dy, dz, parts.boxes, box * 6, SEE.margin)) {
          return true;
        }
      }
    }
    return false;
  }

  /** Frees the texture. */
  dispose(): void {
    this.texture.dispose();
  }
}

/** The key of `userData` of the group of a venue that holds its {@link SeeThrough}. */
export const SEE_KEY = 'seeThrough';

/**
 * Updates the see-through objects of a venue group for the camera of a frame. A group with no
 * objects does nothing.
 *
 * @param venue The group of the venue.
 * @param camera The camera position.
 * @param spots The players.
 * @param nowSec The time of the frame, in seconds.
 */
export function updateSeeThrough(
  venue: Object3D,
  camera: Vec3,
  spots: readonly FocusSpot[],
  nowSec: number,
): void {
  const see = venue.userData[SEE_KEY];
  if (see instanceof SeeThrough) {
    see.update(camera, spots, nowSec);
  }
}

/**
 * The GLSL of the vertex shader of an object that can be see-through: the attribute with the id
 * of the object, the texture of the opacities, and the varying that the fragment shader writes
 * into the alpha. The material needs `alphaToCoverage`, so that the multisample target turns the
 * opacity into a cover of its samples: no sort, no blend, and the depth stays right.
 */
export const SEE_VERTEX_HEAD = /* glsl */ `
attribute float see;
uniform sampler2D uSee;
varying float vSee;
`;

/** The line of the vertex shader that reads the opacity of the object of the vertex. */
export const SEE_VERTEX_BODY = /* glsl */ `
  vSee = see < 0.0 ? 1.0 : texelFetch(uSee, ivec2(int(see + 0.5), 0), 0).r;
`;

/** The line of the fragment shader head: the varying of the opacity. */
export const SEE_FRAGMENT_HEAD = /* glsl */ `
varying float vSee;
`;
