import type { Steps } from '../score/steps.ts';

/**
 * A mesh with each triangle cut into four (design 4.4, fine bodies). The old vertices keep their
 * numbers and their places, and each cut edge adds one vertex after them.
 */
export interface RefinedMesh {
  /** The two old vertices of the edge of each new vertex. */
  readonly ends: Uint32Array;
  /** Three vertices for each fine triangle. */
  readonly index: Uint32Array;
  /** The place of each new vertex. */
  readonly places: Float32Array;
  /** The move of each new vertex for each corrective shape at full weight. */
  readonly moves: readonly Float32Array[];
}

/** The number of triangles or vertices of one step (design 7.2). */
const STEP_ITEMS = 2048;

/** The longest move of a new vertex off its edge, as a share of the length of the edge. */
const LARGEST_BEND = 0.12;

/**
 * Gives the first vertex with the same place for each vertex. Two vertices at one place differ in
 * a texture point or a normal, and the surface runs through both.
 */
function weldPlaces(positions: Float32Array): Uint32Array {
  const count = positions.length / 3;
  const bits = new Uint32Array(positions.buffer, positions.byteOffset, positions.length);
  const first = new Map<string, number>();
  const weld = new Uint32Array(count);
  for (let v = 0; v < count; v++) {
    const key = `${bits[v * 3] ?? 0},${bits[v * 3 + 1] ?? 0},${bits[v * 3 + 2] ?? 0}`;
    const known = first.get(key);
    if (known === undefined) {
      first.set(key, v);
    }
    weld[v] = known ?? v;
  }
  return weld;
}

/** Gives the smooth normal of each welded place, with each face counted by its corner angle. */
function* placeNormalSteps(
  positions: Float32Array,
  index: ArrayLike<number>,
  weld: Uint32Array,
): Steps<Float32Array> {
  const normals = new Float32Array(positions.length);
  const edge = new Float64Array(9);
  for (let t = 0; t + 2 < index.length; t += 3) {
    if (t % (STEP_ITEMS * 3) === 0) {
      yield;
    }
    for (let k = 0; k < 3; k++) {
      const from = index[t + k] ?? 0;
      const to = index[t + ((k + 1) % 3)] ?? 0;
      let length = 0;
      for (let axis = 0; axis < 3; axis++) {
        const d = (positions[to * 3 + axis] ?? 0) - (positions[from * 3 + axis] ?? 0);
        edge[k * 3 + axis] = d;
        length += d * d;
      }
      const scale = length > 0 ? 1 / Math.sqrt(length) : 0;
      for (let axis = 0; axis < 3; axis++) {
        edge[k * 3 + axis] = (edge[k * 3 + axis] ?? 0) * scale;
      }
    }
    const [ax = 0, ay = 0, az = 0, bx = 0, by = 0, bz = 0] = edge;
    const nx = ay * bz - az * by;
    const ny = az * bx - ax * bz;
    const nz = ax * by - ay * bx;
    const length = Math.hypot(nx, ny, nz);
    if (length === 0) {
      continue;
    }
    for (let k = 0; k < 3; k++) {
      const back = ((k + 2) % 3) * 3;
      const cos = -(
        (edge[k * 3] ?? 0) * (edge[back] ?? 0) +
        (edge[k * 3 + 1] ?? 0) * (edge[back + 1] ?? 0) +
        (edge[k * 3 + 2] ?? 0) * (edge[back + 2] ?? 0)
      );
      const weight = Math.acos(Math.min(1, Math.max(-1, cos))) / length;
      const v = (weld[index[t + k] ?? 0] ?? 0) * 3;
      normals[v] = (normals[v] ?? 0) + nx * weight;
      normals[v + 1] = (normals[v + 1] ?? 0) + ny * weight;
      normals[v + 2] = (normals[v + 2] ?? 0) + nz * weight;
    }
  }
  for (let v = 0; v < normals.length; v += 3) {
    const length = Math.hypot(normals[v] ?? 0, normals[v + 1] ?? 0, normals[v + 2] ?? 0);
    if (length > 0) {
      normals[v] = (normals[v] ?? 0) / length;
      normals[v + 1] = (normals[v + 1] ?? 0) / length;
      normals[v + 2] = (normals[v + 2] ?? 0) / length;
    }
  }
  return normals;
}

/**
 * Gives the place of each new vertex: the middle of the edge on the curve that leaves each end at
 * a right angle to its normal. On a ball, this point lies on the ball. The place depends only on
 * the two places and their normals, so the two faces of an edge get one point and no crack opens.
 */
function* bentPlaceSteps(
  positions: Float32Array,
  index: ArrayLike<number>,
  weld: Uint32Array,
  ends: Uint32Array,
): Steps<Float32Array> {
  const normals = yield* placeNormalSteps(positions, index, weld);
  yield;
  const out = new Float32Array((ends.length / 2) * 3);
  for (let i = 0; i * 2 < ends.length; i++) {
    const a = (ends[i * 2] ?? 0) * 3;
    const b = (ends[i * 2 + 1] ?? 0) * 3;
    if (i % STEP_ITEMS === 0) {
      yield;
    }
    const na = (weld[a / 3] ?? 0) * 3;
    const nb = (weld[b / 3] ?? 0) * 3;
    let length = 0;
    let alongA = 0;
    let alongB = 0;
    for (let axis = 0; axis < 3; axis++) {
      const d = (positions[b + axis] ?? 0) - (positions[a + axis] ?? 0);
      length += d * d;
      alongA += d * (normals[na + axis] ?? 0);
      alongB += d * (normals[nb + axis] ?? 0);
    }
    const bend = [0, 1, 2].map(
      (axis) => (alongB * (normals[nb + axis] ?? 0) - alongA * (normals[na + axis] ?? 0)) / 8,
    );
    const [x = 0, y = 0, z = 0] = bend;
    const most = LARGEST_BEND * Math.sqrt(length);
    const size = Math.hypot(x, y, z);
    const scale = size > most ? most / size : 1;
    for (let axis = 0; axis < 3; axis++) {
      const middle = ((positions[a + axis] ?? 0) + (positions[b + axis] ?? 0)) / 2;
      out[i * 3 + axis] = middle + (bend[axis] ?? 0) * scale;
    }
  }
  return out;
}

/**
 * Cuts each triangle of `index` into four, and bends the new vertices onto a smooth surface
 * through the old ones, in steps (design 4.4, 7.2). `correctives` holds the move of each vertex
 * for each corrective shape.
 */
export function* refineMeshSteps(
  positions: Float32Array,
  index: ArrayLike<number>,
  correctives: readonly Float32Array[],
): Steps<RefinedMesh> {
  const count = positions.length / 3;
  const middles = new Map<number, number>();
  const ends: number[] = [];
  const fine = new Uint32Array(index.length * 4);
  const middleOf = (a: number, b: number): number => {
    const key = Math.min(a, b) * count + Math.max(a, b);
    let v = middles.get(key);
    if (v === undefined) {
      v = count + ends.length / 2;
      middles.set(key, v);
      ends.push(Math.min(a, b), Math.max(a, b));
    }
    return v;
  };
  for (let t = 0; t + 2 < index.length; t += 3) {
    if (t % (STEP_ITEMS * 3) === 0) {
      yield;
    }
    const a = index[t] ?? 0;
    const b = index[t + 1] ?? 0;
    const c = index[t + 2] ?? 0;
    const ab = middleOf(a, b);
    const bc = middleOf(b, c);
    const ca = middleOf(c, a);
    fine.set([a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca], t * 4);
  }
  yield;
  const edges = Uint32Array.from(ends);
  const weld = weldPlaces(positions);
  yield;
  const places = yield* bentPlaceSteps(positions, index, weld, edges);
  const moves: Float32Array[] = [];
  for (const corrective of correctives) {
    yield;
    const moved = positions.map((p, i) => p + (corrective[i] ?? 0));
    const bent = yield* bentPlaceSteps(moved, index, weld, edges);
    moves.push(bent.map((p, i) => p - (places[i] ?? 0)));
  }
  return { ends: edges, index: fine, places, moves };
}
