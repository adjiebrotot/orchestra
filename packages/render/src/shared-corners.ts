import { BufferAttribute, BufferGeometry, StaticDrawUsage } from 'three';
import type { TypedArray } from 'three';

const MORPH_KEYS = ['position', 'normal', 'color'] as const;

interface Channel {
  readonly bits: Uint32Array;
  readonly size: number;
}

/**
 * Gives the values of an attribute as 32-bit integers for a compare by bits: a float array as
 * its bits, so that `-0` differs from `0`, and an integer array as a copy. One array type keeps
 * the loops of the compare fast.
 */
function bitsOf(array: TypedArray): Uint32Array | null {
  if (array instanceof Float32Array) {
    return new Uint32Array(array.buffer, array.byteOffset, array.length);
  }
  const integers =
    array instanceof Uint8Array ||
    array instanceof Uint8ClampedArray ||
    array instanceof Int8Array ||
    array instanceof Uint16Array ||
    array instanceof Int16Array ||
    array instanceof Uint32Array ||
    array instanceof Int32Array;
  return integers ? Uint32Array.from(array) : null;
}

function sameVertex(channels: readonly Channel[], a: number, b: number): boolean {
  for (const { bits, size } of channels) {
    const from = a * size;
    const to = b * size;
    for (let k = 0; k < size; k++) {
      if (bits[from + k] !== bits[to + k]) {
        return false;
      }
    }
  }
  return true;
}

function vertexHash(channels: readonly Channel[], v: number): number {
  let hash = 0x811c9dc5;
  for (let c = 0; c < Math.min(2, channels.length); c++) {
    const { bits, size } = channels[c] ?? { bits: [], size: 0 };
    for (let k = 0; k < size; k++) {
      hash = Math.imul(hash ^ (bits[v * size + k] ?? 0), 0x01000193);
    }
  }
  return hash >>> 0;
}

interface DistinctVertices {
  /** The number in `kept` of the first vertex with the same bits, for each vertex. */
  readonly index: Uint32Array;
  readonly kept: Uint32Array;
}

function distinctVertices(channels: readonly Channel[], count: number): DistinctVertices {
  let slots = 1;
  while (slots < count * 2) {
    slots *= 2;
  }
  const table = new Int32Array(slots).fill(-1);
  const index = new Uint32Array(count);
  const kept = new Uint32Array(count);
  let keptCount = 0;
  for (let v = 0; v < count; v++) {
    let slot = vertexHash(channels, v) & (slots - 1);
    for (;;) {
      const id = table[slot] ?? -1;
      if (id < 0) {
        table[slot] = keptCount;
        kept[keptCount] = v;
        index[v] = keptCount;
        keptCount += 1;
        break;
      }
      if (sameVertex(channels, kept[id] ?? 0, v)) {
        index[v] = id;
        break;
      }
      slot = (slot + 1) & (slots - 1);
    }
  }
  return { index, kept: kept.subarray(0, keptCount) };
}

/**
 * Gives the first vertex with the same bits in all `attributes` for each of the first `count`
 * vertices.
 */
export function firstSameVertices(
  attributes: readonly BufferAttribute[],
  count: number,
): Uint32Array {
  const channels = attributes.map((attribute): Channel => {
    const bits = bitsOf(attribute.array);
    if (!bits) {
      throw new Error('An attribute of a player has an array type with no compare by bits.');
    }
    return { bits, size: attribute.itemSize };
  });
  const { index, kept } = distinctVertices(channels, count);
  return index.map((id) => kept[id] ?? 0);
}

function keptAttribute(attribute: BufferAttribute, kept: Uint32Array): BufferAttribute {
  const size = attribute.itemSize;
  const from = attribute.array;
  // A slice of the array gives an array of the same type and of the new length.
  const to = from.slice(0, kept.length * size);
  for (let i = 0; i < kept.length; i++) {
    const v = kept[i] ?? 0;
    for (let k = 0; k < size; k++) {
      to[i * size + k] = from[v * size + k] ?? 0;
    }
  }
  const copy = new BufferAttribute(to, size, attribute.normalized);
  copy.setUsage(attribute.usage);
  return copy;
}

/**
 * Gives the corners of a geometry with no index one vertex each when all their attribute and
 * morph values have the same bits (design 4.5, 9.7). A geometry with an index, an interleaved
 * attribute, or an array of 64-bit floats does not change.
 */
export function shareCorners(geometry: BufferGeometry): BufferGeometry {
  const position = geometry.getAttribute('position');
  if (geometry.index || !(position instanceof BufferAttribute)) {
    return geometry;
  }
  const names = ['position', ...Object.keys(geometry.attributes).filter((n) => n !== 'position')];
  const attributes: BufferAttribute[] = [];
  for (const name of names) {
    const attribute = geometry.getAttribute(name);
    if (!(attribute instanceof BufferAttribute)) {
      return geometry;
    }
    attributes.push(attribute);
  }
  const morphs: BufferAttribute[] = [];
  for (const key of MORPH_KEYS) {
    for (const attribute of geometry.morphAttributes[key] ?? []) {
      if (!(attribute instanceof BufferAttribute)) {
        return geometry;
      }
      morphs.push(attribute);
    }
  }
  const channels: Channel[] = [];
  for (const attribute of [...attributes, ...morphs]) {
    const bits = bitsOf(attribute.array);
    if (!bits) {
      return geometry;
    }
    channels.push({ bits, size: attribute.itemSize });
  }

  const { index, kept: keptCorners } = distinctVertices(channels, position.count);
  const keptCount = keptCorners.length;
  for (const [i, name] of names.entries()) {
    const attribute = attributes[i];
    if (attribute) {
      geometry.setAttribute(name, keptAttribute(attribute, keptCorners));
    }
  }
  for (const key of MORPH_KEYS) {
    const list = geometry.morphAttributes[key];
    if (list) {
      geometry.morphAttributes[key] = list.map((attribute) =>
        attribute instanceof BufferAttribute ? keptAttribute(attribute, keptCorners) : attribute,
      );
    }
  }
  geometry.setIndex(new BufferAttribute(keptCount <= 0xffff ? new Uint16Array(index) : index, 1));
  return geometry;
}

const DEPTH_ATTRIBUTES = ['position', 'skinIndex', 'skinWeight'] as const;

const depthGeometries = new WeakMap<BufferGeometry, BufferGeometry>();

/** Keeps `depth` as the depth geometry of `geometry` for {@link depthGeometryOf}. */
export function keepDepthGeometry(geometry: BufferGeometry, depth: BufferGeometry): void {
  depthGeometries.set(geometry, depth);
}

/**
 * Creates the geometry of the depth passes and of the shadow maps of a geometry, and keeps it for
 * {@link depthGeometryOf} (design 4.5, 9.7). A depth pass needs only positions, skin, and morph
 * positions, so more corners share one vertex. The corners of a dynamic position attribute, such
 * as a keyboard, keep one vertex each.
 */
export function createDepthGeometry(geometry: BufferGeometry): BufferGeometry {
  const depth = new BufferGeometry();
  for (const name of DEPTH_ATTRIBUTES) {
    if (geometry.hasAttribute(name)) {
      depth.setAttribute(name, geometry.getAttribute(name));
    }
  }
  const moves = geometry.morphAttributes.position;
  if (moves) {
    depth.morphAttributes.position = moves;
  }
  depth.morphTargetsRelative = geometry.morphTargetsRelative;
  for (const group of geometry.groups) {
    depth.addGroup(group.start, group.count, group.materialIndex);
  }
  const position = geometry.getAttribute('position');
  if (position instanceof BufferAttribute && position.usage === StaticDrawUsage) {
    shareCorners(depth);
  }
  depthGeometries.set(geometry, depth);
  return depth;
}

export function depthGeometryOf(geometry: BufferGeometry): BufferGeometry | null {
  return depthGeometries.get(geometry) ?? null;
}
