import { BufferAttribute, BufferGeometry } from 'three';
import type { InterleavedBufferAttribute, TypedArray } from 'three';

import { refineMeshSteps } from '@pawchestra/core/models/refine.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { firstSameVertices, keepDepthGeometry } from './shared-corners.ts';

/** The bones of one vertex. */
const INFLUENCES = 4;

/** The number of vertices of one step (design 7.2). */
const STEP_ITEMS = 2048;

function plain(attribute: BufferAttribute | InterleavedBufferAttribute): BufferAttribute {
  if (!(attribute instanceof BufferAttribute)) {
    throw new Error('The geometry of a player has an attribute with no array of its own.');
  }
  return attribute;
}

function floats(attribute: BufferAttribute): Float32Array {
  if (!(attribute.array instanceof Float32Array)) {
    throw new Error('An attribute of a player has no 32-bit floats.');
  }
  return attribute.array;
}

function longerArray(from: TypedArray, length: number): TypedArray {
  let to: TypedArray;
  if (from instanceof Float32Array) {
    to = new Float32Array(length);
  } else if (from instanceof Uint16Array) {
    to = new Uint16Array(length);
  } else if (from instanceof Int16Array) {
    to = new Int16Array(length);
  } else {
    throw new Error('An attribute of a player has an array type with no fine copy.');
  }
  to.set(from);
  return to;
}

/** Gives a copy of `attribute` with room for `count` vertices. */
export function longerAttribute(attribute: BufferAttribute, count: number): BufferAttribute {
  const array = longerArray(attribute.array, count * attribute.itemSize);
  const copy = new BufferAttribute(array, attribute.itemSize, attribute.normalized);
  copy.setUsage(attribute.usage);
  return copy;
}

/** Writes the mean of the two ends of its edge to each new vertex. */
function writeMeans(attribute: BufferAttribute, ends: Uint32Array, first: number): void {
  const { array, itemSize } = attribute;
  for (let i = 0; i * 2 < ends.length; i++) {
    const a = (ends[i * 2] ?? 0) * itemSize;
    const b = (ends[i * 2 + 1] ?? 0) * itemSize;
    for (let k = 0; k < itemSize; k++) {
      array[(first + i) * itemSize + k] = ((array[a + k] ?? 0) + (array[b + k] ?? 0)) / 2;
    }
  }
}

function scaleToUnit(array: TypedArray, at: number): void {
  const length = Math.hypot(array[at] ?? 0, array[at + 1] ?? 0, array[at + 2] ?? 0);
  if (length > 0) {
    for (let k = at; k < at + 3; k++) {
      array[k] = (array[k] ?? 0) / length;
    }
  }
}

/** Writes the unit mean of the normals of the two ends of its edge to each new vertex. */
function writeNormals(normal: BufferAttribute, ends: Uint32Array, first: number): void {
  writeMeans(normal, ends, first);
  for (let i = first * 3; i < normal.array.length; i += 3) {
    scaleToUnit(normal.array, i);
  }
}

/** Writes the turn of the normal of each new vertex in a corrective shape. */
function writeNormalMoves(
  move: BufferAttribute,
  normal: BufferAttribute,
  ends: Uint32Array,
  first: number,
): void {
  const moves = move.array;
  const normals = normal.array;
  const moved = new Float32Array(3);
  for (let i = 0; i * 2 < ends.length; i++) {
    const a = (ends[i * 2] ?? 0) * 3;
    const b = (ends[i * 2 + 1] ?? 0) * 3;
    for (let k = 0; k < 3; k++) {
      moved[k] =
        (normals[a + k] ?? 0) + (moves[a + k] ?? 0) + (normals[b + k] ?? 0) + (moves[b + k] ?? 0);
    }
    scaleToUnit(moved, 0);
    const to = (first + i) * 3;
    for (let k = 0; k < 3; k++) {
      moves[to + k] = (moved[k] ?? 0) - (normals[to + k] ?? 0);
    }
  }
}

/**
 * Writes the bones of each new vertex: the {@link INFLUENCES} bones with the largest mean weights
 * of the two ends of its edge. Bones with equal weights keep the order of their numbers, so the
 * two faces of an edge get the same bones.
 */
function* writeSkinSteps(
  bones: BufferAttribute,
  weights: BufferAttribute,
  ends: Uint32Array,
  first: number,
): Steps<undefined> {
  const sums = new Map<number, number>();
  for (let i = 0; i * 2 < ends.length; i++) {
    if (i % STEP_ITEMS === 0) {
      yield;
    }
    sums.clear();
    for (const end of [ends[i * 2] ?? 0, ends[i * 2 + 1] ?? 0]) {
      for (let k = end * INFLUENCES; k < (end + 1) * INFLUENCES; k++) {
        const weight = weights.array[k] ?? 0;
        if (weight > 0) {
          const bone = bones.array[k] ?? 0;
          sums.set(bone, (sums.get(bone) ?? 0) + weight);
        }
      }
    }
    const kept = [...sums].toSorted((a, b) => b[1] - a[1] || a[0] - b[0]).slice(0, INFLUENCES);
    const total = kept.reduce((sum, [, weight]) => sum + weight, 0);
    for (const [k, [bone, weight]] of kept.entries()) {
      bones.array[(first + i) * INFLUENCES + k] = bone;
      weights.array[(first + i) * INFLUENCES + k] = weight / total;
    }
  }
  return undefined;
}

function indexOf(values: Uint32Array, vertexCount: number): BufferAttribute {
  return new BufferAttribute(vertexCount <= 0x1_00_00 ? Uint16Array.from(values) : values, 1);
}

/**
 * Creates the depth geometry of a fine geometry. It draws the buffers of the fine geometry with an
 * index that joins the vertices with the same place and skin, so it needs no buffer of its own.
 */
function* createFineDepthSteps(
  fine: BufferGeometry,
  index: Uint32Array,
  ends: Uint32Array,
  joined: number,
): Steps<undefined> {
  const depth = new BufferGeometry();
  const names = ['position', 'skinIndex', 'skinWeight'] as const;
  for (const name of names) {
    depth.setAttribute(name, fine.getAttribute(name));
  }
  const moves = fine.morphAttributes.position ?? [];
  depth.morphAttributes.position = moves;
  depth.morphTargetsRelative = fine.morphTargetsRelative;
  for (const group of fine.groups) {
    depth.addGroup(group.start, group.count, group.materialIndex);
  }

  const count = fine.getAttribute('position').count;
  const first = count - ends.length / 2;
  const same = Uint32Array.from({ length: count }, (_, v) => v);
  same.set(
    firstSameVertices(
      [...names.map((name) => plain(fine.getAttribute(name))), ...moves.map(plain)],
      joined,
    ),
  );
  yield;
  const middles = new Map<number, number>();
  for (let i = 0; i * 2 < ends.length; i++) {
    const a = same[ends[i * 2] ?? 0] ?? 0;
    const b = same[ends[i * 2 + 1] ?? 0] ?? 0;
    const key = Math.min(a, b) * count + Math.max(a, b);
    const known = middles.get(key);
    if (known === undefined) {
      middles.set(key, first + i);
    } else {
      same[first + i] = known;
    }
  }
  yield;
  depth.setIndex(
    indexOf(
      index.map((v) => same[v] ?? v),
      count,
    ),
  );
  keepDepthGeometry(fine, depth);
  return undefined;
}

/**
 * Creates the fine geometry of a player in steps (design 4.4, 7.2): each of the first
 * `bodyCorners` corners belongs to the body, whose triangles become four each on a smooth surface
 * through the old vertices. The instrument stays as it is. The vertices of `geometry` keep their
 * numbers, and the new ones follow. The texture points of the body must be loaded.
 */
export function* createFineGeometrySteps(
  geometry: BufferGeometry,
  bodyCorners: number,
): Steps<BufferGeometry> {
  const old = plain(geometry.getAttribute('position'));
  const attributes = Object.entries(geometry.attributes);
  const placeMoves = (geometry.morphAttributes.position ?? []).map(plain);
  const normalMoves = (geometry.morphAttributes.normal ?? []).map(plain);
  const corners = geometry.index?.array ?? null;
  const body = corners
    ? Uint32Array.from(corners.slice(0, bodyCorners))
    : firstSameVertices(
        [...attributes.map(([, attribute]) => plain(attribute)), ...placeMoves, ...normalMoves],
        bodyCorners,
      );
  yield;
  const refined = yield* refineMeshSteps(floats(old), body, placeMoves.map(floats));
  yield;
  const { ends } = refined;
  const first = old.count;
  const count = first + ends.length / 2;

  const fine = new BufferGeometry();
  for (const [name, attribute] of attributes) {
    yield;
    const long = longerAttribute(plain(attribute), count);
    fine.setAttribute(name, long);
    if (name === 'position') {
      long.array.set(refined.places, first * 3);
    } else if (name === 'normal') {
      writeNormals(long, ends, first);
    } else if (name !== 'skinIndex' && name !== 'skinWeight') {
      writeMeans(long, ends, first);
    }
  }
  yield* writeSkinSteps(
    plain(fine.getAttribute('skinIndex')),
    plain(fine.getAttribute('skinWeight')),
    ends,
    first,
  );
  yield;
  fine.morphAttributes.position = placeMoves.map((move, s) => {
    const long = longerAttribute(move, count);
    long.array.set(refined.moves[s] ?? [], first * 3);
    return long;
  });
  fine.morphAttributes.normal = normalMoves.map((move) => {
    const long = longerAttribute(move, count);
    writeNormalMoves(long, plain(fine.getAttribute('normal')), ends, first);
    return long;
  });
  fine.morphTargetsRelative = geometry.morphTargetsRelative;

  const rest = corners
    ? Uint32Array.from(corners.slice(bodyCorners))
    : Uint32Array.from({ length: first - bodyCorners }, (_, i) => bodyCorners + i);
  const index = new Uint32Array(refined.index.length + rest.length);
  index.set(refined.index);
  index.set(rest, refined.index.length);
  fine.setIndex(indexOf(index, count));
  fine.addGroup(0, index.length, 0);
  yield;
  yield* createFineDepthSteps(fine, index, ends, corners ? first : bodyCorners);
  return fine;
}
