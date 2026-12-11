import type { Bounds } from '@pawchestra/core/models/bounds.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import { BONE_NAMES, boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/** A part view of the gallery (the query `part`, design 7.1). */
export interface PartView {
  readonly bones: readonly BoneName[];
  /** The margin around the part, as a share of the radius of its ball. */
  readonly margin: number;
  /**
   * In degrees. 0 is the front of the animal, and a positive turn moves the camera to the right
   * side of the animal.
   */
  readonly azimuth: number;
  /** In degrees, from {@link MIN_PART_ELEVATION} to {@link MAX_PART_ELEVATION}. */
  readonly elevation: number;
  /** True to put the near plane of the camera at the ball of the part. */
  readonly cut: boolean;
}

/** In degrees. */
const MIN_PART_ELEVATION = -89;

/** In degrees. */
const MAX_PART_ELEVATION = 89;

const DEFAULT_PART_MARGIN = 0.25;

/** Reads a part view from the query of the gallery (design 7.1). */
export function partView(search: URLSearchParams): PartView | null {
  const names = (search.get('part') ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  const bones = names.flatMap((name) => BONE_NAMES.find((bone) => bone === name) ?? []);
  if (bones.length === 0 || bones.length !== names.length) {
    return null;
  }
  const read = (name: string, fallback: number): number => {
    const value = Number(search.get(name) ?? Number.NaN);
    return Number.isFinite(value) ? value : fallback;
  };
  return {
    bones,
    margin: Math.max(0, read('margin', DEFAULT_PART_MARGIN)),
    azimuth: read('azimuth', 0),
    elevation: Math.min(MAX_PART_ELEVATION, Math.max(MIN_PART_ELEVATION, read('elevation', 20))),
    cut: search.has('cut'),
  };
}

/** The points of one bone of a part in the bind pose, in the axes of the model. */
export interface PartBone {
  /** The index of the bone in `BONE_NAMES`. */
  readonly bone: number;
  readonly head: Vec3;
  /**
   * The head and the eight corners of the box around the corners of the mesh on the bone, or only
   * the head.
   */
  readonly corners: readonly Vec3[];
}

/**
 * Gives the points of each bone of a part in the bind pose. A corner of the mesh counts when its
 * main bone and its second bone are bones of the part, so the skin of the chest that blends into
 * an upper arm does not make the box of the arm wider.
 */
export function partBones(
  mesh: MeshData,
  heads: readonly Vec3[],
  bones: readonly BoneName[],
): PartBone[] {
  const indices = bones.map(boneIndex);
  const boxes = new Map<number, { min: [number, number, number]; max: [number, number, number] }>();
  for (const bone of indices) {
    boxes.set(bone, {
      min: [Infinity, Infinity, Infinity],
      max: [-Infinity, -Infinity, -Infinity],
    });
  }
  for (let v = 0; v < mesh.bones.length; v++) {
    const box = boxes.get(mesh.bones[v] ?? -1);
    if (!box || !boxes.has(mesh.blendBones[v] ?? -1)) {
      continue;
    }
    for (const axis of [0, 1, 2] as const) {
      const value = mesh.positions[v * 3 + axis] ?? 0;
      box.min[axis] = Math.min(box.min[axis], value);
      box.max[axis] = Math.max(box.max[axis], value);
    }
  }

  return indices.map((bone): PartBone => {
    const head = heads[bone] ?? [0, 0, 0];
    const box = boxes.get(bone);
    return {
      bone,
      head,
      corners: box && box.min[0] <= box.max[0] ? [head, ...boxCorners(box)] : [head],
    };
  });
}

/** Returns the eight corner points of a 3D bounding box. */
export function boxCorners(box: Bounds): Vec3[] {
  return [box.min[0], box.max[0]].flatMap((x) =>
    [box.min[1], box.max[1]].flatMap((y) => [box.min[2], box.max[2]].map((z): Vec3 => [x, y, z])),
  );
}

interface PartFrame {
  readonly center: Vec3;
  /** In meters. */
  readonly radius: number;
}

/**
 * Gives the ball around the posed points of a part. `margin` is a share of the radius with no
 * margin.
 */
export function partFrame(points: readonly Vec3[], margin: number): PartFrame {
  const middle = ([0, 1, 2] as const).map((axis) => {
    const values = points.map((point) => point[axis]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  });
  const center: Vec3 = [middle[0] ?? 0, middle[1] ?? 0, middle[2] ?? 0];
  const reach = Math.max(
    ...points.map((point) =>
      Math.hypot(point[0] - center[0], point[1] - center[1], point[2] - center[2]),
    ),
  );
  return { center, radius: reach * (1 + margin) };
}

/** In the axes of the gallery. */
interface PartCamera {
  readonly position: Vec3;
  readonly target: Vec3;
  /** In meters. */
  readonly distance: number;
}

/**
 * Places the camera so that the ball of the part fills the shorter side of the frame. An animal
 * faces -z in its own axes, so the front of an animal with the turn `facing` (in radians) is at
 * the azimuth 180° minus the facing.
 */
export function partCamera(
  frame: PartFrame,
  view: Pick<PartView, 'azimuth' | 'elevation'>,
  facing: number,
  fovDeg: number,
  aspect: number,
): PartCamera {
  const vertical = (fovDeg * Math.PI) / 360;
  const half = Math.min(vertical, Math.atan(Math.tan(vertical) * aspect));
  const distance = frame.radius / Math.sin(half);
  const azimuth = ((view.azimuth + 180) * Math.PI) / 180 - facing;
  const elevation = (view.elevation * Math.PI) / 180;
  const across = distance * Math.cos(elevation);
  const [x, y, z] = frame.center;
  return {
    position: [
      x - across * Math.sin(azimuth),
      y + distance * Math.sin(elevation),
      z + across * Math.cos(azimuth),
    ],
    target: frame.center,
    distance,
  };
}
