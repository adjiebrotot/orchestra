import { Matrix4, Quaternion, Vector3 } from 'three';

import type { Quat, Vec3 } from './tuples.ts';

const MIXAMO_PREFIX = /^mixamorig\d*:/;

const TOP_BONE = 'Hips';

/** The rest-pose Mixamo skeleton in file axes (y up, +z front, +x left; design 4.4). */
interface SourceSkeleton {
  /** Prefix-stripped; every parent comes before its children. */
  readonly names: readonly string[];
  /** The parent index, or -1 for the top bone. */
  readonly parents: readonly number[];
  readonly translations: readonly Vec3[];
  readonly rotations: readonly Quat[];
  /** The column-major world matrix of the parent of the top bone. */
  readonly base: readonly number[];
}

export interface SourceTrack {
  readonly bone: number;
  readonly path: 'translation' | 'rotation';
  /** In seconds from clip start. */
  readonly times: Float32Array;
  readonly values: Float32Array;
  readonly step: boolean;
}

export interface SourceClip {
  readonly name: string;
  /** In seconds. */
  readonly duration: number;
  readonly tracks: readonly SourceTrack[];
}

export interface SourceFile {
  readonly skeleton: SourceSkeleton;
  readonly clips: readonly SourceClip[];
}

interface GltfNode {
  readonly name?: string;
  readonly children?: readonly number[];
  readonly translation?: readonly number[];
  readonly rotation?: readonly number[];
  readonly scale?: readonly number[];
  readonly matrix?: readonly number[];
}

interface GltfAccessor {
  readonly bufferView?: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
  readonly normalized?: boolean;
}

interface GltfBufferView {
  readonly byteOffset?: number;
  readonly byteLength: number;
  readonly byteStride?: number;
}

interface GltfChannel {
  readonly sampler: number;
  readonly target: { readonly node?: number; readonly path: string };
}

interface GltfSampler {
  readonly input: number;
  readonly output: number;
  readonly interpolation?: string;
}

interface GltfAnimation {
  readonly name?: string;
  readonly channels: readonly GltfChannel[];
  readonly samplers: readonly GltfSampler[];
}

interface Gltf {
  readonly nodes?: readonly GltfNode[];
  readonly accessors?: readonly GltfAccessor[];
  readonly bufferViews?: readonly GltfBufferView[];
  readonly animations?: readonly GltfAnimation[];
}

const COMPONENTS: ReadonlyMap<string, number> = new Map([
  ['SCALAR', 1],
  ['VEC3', 3],
  ['VEC4', 4],
]);

function readFloats(gltf: Gltf, bin: Uint8Array, index: number): Float32Array {
  const accessor = gltf.accessors?.[index];
  const n = accessor ? COMPONENTS.get(accessor.type) : undefined;
  if (!accessor || n === undefined || accessor.componentType !== 5126) {
    throw new Error(`The accessor ${index} holds no float scalars, VEC3, or VEC4 values.`);
  }

  const view =
    accessor.bufferView === undefined ? undefined : gltf.bufferViews?.[accessor.bufferView];
  const out = new Float32Array(accessor.count * n);
  if (!view) {
    return out;
  }
  const data = new DataView(bin.buffer, bin.byteOffset, bin.byteLength);
  const stride = view.byteStride ?? 4 * n;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  for (let i = 0; i < accessor.count; i++) {
    for (let k = 0; k < n; k++) {
      out[i * n + k] = data.getFloat32(start + i * stride + 4 * k, true);
    }
  }
  return out;
}

function restMatrix(node: GltfNode): Matrix4 {
  if (node.matrix) {
    return new Matrix4().fromArray(node.matrix);
  }
  const [tx = 0, ty = 0, tz = 0] = node.translation ?? [];
  const [rx = 0, ry = 0, rz = 0, rw = 1] = node.rotation ?? [];
  const [sx = 1, sy = 1, sz = 1] = node.scale ?? [];
  return new Matrix4().compose(
    new Vector3(tx, ty, tz),
    new Quaternion(rx, ry, rz, rw),
    new Vector3(sx, sy, sz),
  );
}

interface GlbParts {
  readonly gltf: Gltf;
  readonly bin: Uint8Array;
}

function splitGlb(bytes: Uint8Array): GlbParts {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.byteLength < 20 || view.getUint32(0, true) !== 0x46546c67) {
    throw new Error('The file is not a GLB file.');
  }

  const jsonLength = view.getUint32(12, true);
  const binAt = 20 + jsonLength;
  const binLength = binAt + 8 <= bytes.byteLength ? view.getUint32(binAt, true) : 0;
  // SAFETY: the JSON chunk of a GLB file holds a glTF document. The reader checks each field
  // that it reads before it uses the field.
  const gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, binAt))) as Gltf;
  return { gltf, bin: bytes.subarray(binAt + 8, binAt + 8 + binLength) };
}

/**
 * Reads a Mixamo GLB skeleton (rooted at `Hips`) and its translation and rotation clips (design
 * 4.4).
 */
export function readSourceFile(bytes: Uint8Array): SourceFile {
  const { gltf, bin } = splitGlb(bytes);
  const nodes = gltf.nodes ?? [];
  const parentOf = new Map<number, number>();
  for (const [i, node] of nodes.entries()) {
    for (const child of node.children ?? []) {
      parentOf.set(child, i);
    }
  }
  const nameOf = (i: number): string => (nodes[i]?.name ?? '').replace(MIXAMO_PREFIX, '');
  const top = nodes.findIndex((_, i) => nameOf(i) === TOP_BONE);
  if (top < 0) {
    throw new Error(`The file has no bone "${TOP_BONE}".`);
  }

  const base = new Matrix4();
  for (let at = parentOf.get(top); at !== undefined; at = parentOf.get(at)) {
    base.premultiply(restMatrix(nodes[at] ?? {}));
  }

  const order: number[] = [];
  const queue = [top];
  for (let next = queue.shift(); next !== undefined; next = queue.shift()) {
    order.push(next);
    queue.push(...(nodes[next]?.children ?? []));
  }
  const boneOf = new Map(order.map((node, bone) => [node, bone]));
  const position = new Vector3();
  const rotation = new Quaternion();
  const scale = new Vector3();
  const translations: Vec3[] = [];
  const rotations: Quat[] = [];
  for (const node of order) {
    restMatrix(nodes[node] ?? {}).decompose(position, rotation, scale);
    translations.push([position.x, position.y, position.z]);
    rotations.push([rotation.x, rotation.y, rotation.z, rotation.w]);
  }
  const skeleton: SourceSkeleton = {
    names: order.map(nameOf),
    parents: order.map((node) => boneOf.get(parentOf.get(node) ?? -1) ?? -1),
    translations,
    rotations,
    base: base.toArray(),
  };

  const clips = (gltf.animations ?? []).map((animation, a): SourceClip => {
    const tracks: SourceTrack[] = [];
    for (const channel of animation.channels) {
      const bone = boneOf.get(channel.target.node ?? -1);
      const path = channel.target.path;
      const sampler = animation.samplers[channel.sampler];
      if (bone === undefined || !sampler || (path !== 'translation' && path !== 'rotation')) {
        continue;
      }
      const size = path === 'rotation' ? 4 : 3;
      const times = readFloats(gltf, bin, sampler.input);
      const raw = readFloats(gltf, bin, sampler.output);
      // Drop cubic spline tangents and keep only the key values for linear blending.
      const cubic = sampler.interpolation === 'CUBICSPLINE';
      const values = cubic ? new Float32Array(times.length * size) : raw;
      if (cubic) {
        for (let k = 0; k < times.length; k++) {
          values.set(raw.subarray((3 * k + 1) * size, (3 * k + 2) * size), k * size);
        }
      }
      if (values.length !== times.length * size) {
        throw new Error(
          `An animation of the file has ${values.length} values for ${times.length} keys.`,
        );
      }
      tracks.push({ bone, path, times, values, step: sampler.interpolation === 'STEP' });
    }
    const start = Math.min(...tracks.map((t) => t.times[0] ?? 0));
    const end = Math.max(...tracks.map((t) => t.times.at(-1) ?? 0));
    for (const track of tracks) {
      for (let k = 0; k < track.times.length; k++) {
        track.times[k] = (track.times[k] ?? 0) - start;
      }
    }
    return {
      name: animation.name ?? `clip${a}`,
      duration: tracks.length > 0 ? end - start : 0,
      tracks,
    };
  });
  return { skeleton, clips };
}
