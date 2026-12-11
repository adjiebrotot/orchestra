import { Box3, Ray, Triangle, Vector3 } from 'three';

import type { PlayerModel } from '../models/player.ts';
import { boneIndex } from '../models/rig.ts';
import type { BoneName } from '../models/rig.ts';
import { HEAD_BONES } from './test-clearance.ts';
import type { PosedSkeleton } from './test-kinematics.ts';
import { posedCorner } from './test-skin.ts';

/**
 * The deepest that an arm part can go into the body, in head heights (design 5.2). The arms of the
 * reference images touch the torso, the thighs, and the instruments, and a contact of this depth
 * hides in the facets. A deeper part shows as an arm through the body.
 */
export const ARM_CONTACT_DEPTH = 0.02;

/** The groups of body parts that the arms keep clear of (design 5.2). */
const BODY_GROUPS = {
  trunk: ['spine', 'chest', 'neck', ...HEAD_BONES],
  legs: ['thighL', 'thighR', 'shinL', 'shinR'],
} as const satisfies Readonly<Record<string, readonly BoneName[]>>;

type BodyGroup = keyof typeof BODY_GROUPS;

type ArmPart = 'upperArm' | 'forearm' | 'hand';

const ARM_BONES = {
  L: { upperArm: ['upperArmL'], forearm: ['forearmL'], hand: ['handL', 'fingersL'] },
  R: { upperArm: ['upperArmR'], forearm: ['forearmR'], hand: ['handR', 'fingersR'] },
} as const satisfies Readonly<Record<'L' | 'R', Readonly<Record<ArmPart, readonly BoneName[]>>>>;

/**
 * The share of the upper arm, from the shoulder joint, that may enter the torso. The shoulder is
 * a ball that sinks into the torso in each turn of the arm (design 4.5), and the upper arm leaves
 * the side of the torso at a slant.
 */
const SHOULDER_SHARE = 0.5;

/**
 * One point of the surface of an arm part: a corner of the mesh, or the middle of an edge between
 * two corners.
 */
interface ArmPoint {
  readonly from: number;
  /** The index of the second corner, equal to `from` for a corner. */
  readonly to: number;
}

type ArmPoints = Readonly<Record<ArmPart, readonly ArmPoint[]>>;

/** One closed shell of the mesh: the triangles that share their corners, in the bind pose. */
interface Shell {
  /** The index of the first corner of each triangle. */
  readonly corners: readonly number[];
}

export interface ClearanceRig {
  readonly model: PlayerModel;
  readonly shells: Readonly<Record<BodyGroup, readonly Shell[]>>;
  readonly armL: ArmPoints;
  readonly armR: ArmPoints;
}

function cornerOf(model: PlayerModel, corner: number): Vector3 {
  const { positions } = model.mesh;
  return new Vector3(
    positions[corner * 3] ?? 0,
    positions[corner * 3 + 1] ?? 0,
    positions[corner * 3 + 2] ?? 0,
  );
}

/**
 * Splits the triangles of some bones into closed shells. A bone can carry several closed parts
 * that overlap, such as the knee ball and the shin, and the parity of the crossings of a ray is
 * correct only in one closed part.
 */
function shellsOf(model: PlayerModel, bones: readonly BoneName[]): Shell[] {
  const wanted = new Set(bones.map(boneIndex));
  const { bones: cornerBones } = model.mesh;
  const triangles: number[] = [];
  for (let v = 0; v < cornerBones.length; v += 3) {
    if (wanted.has(cornerBones[v] ?? -1)) {
      triangles.push(v);
    }
  }

  const parent = triangles.map((_, i) => i);
  const root = (i: number): number => {
    let r = i;
    while (parent[r] !== r) {
      r = parent[r] ?? r;
    }
    parent[i] = r;
    return r;
  };
  const owner = new Map<string, number>();
  for (const [i, v] of triangles.entries()) {
    for (let k = 0; k < 3; k++) {
      const key = cornerOf(model, v + k)
        .toArray()
        .join(' ');
      const other = owner.get(key);
      if (other === undefined) {
        owner.set(key, i);
      } else {
        parent[root(i)] = root(other);
      }
    }
  }

  const shells = new Map<number, number[]>();
  for (const [i, v] of triangles.entries()) {
    const r = root(i);
    shells.set(r, [...(shells.get(r) ?? []), v]);
  }
  return [...shells.values()].map((corners) => ({ corners }));
}

function armPointsOf(model: PlayerModel, side: 'L' | 'R'): ArmPoints {
  const { positions } = model.skeleton;
  const shoulder = new Vector3(...(positions[boneIndex(`upperArm${side}`)] ?? [0, 0, 0]));
  const elbow = new Vector3(...(positions[boneIndex(`forearm${side}`)] ?? [0, 0, 0]));
  const upper = elbow.clone().sub(shoulder);
  const length = upper.length();
  upper.normalize();

  const pointsOf = (part: ArmPart): ArmPoint[] => {
    const bones = new Set<number>(ARM_BONES[side][part].map(boneIndex));
    const places = new Map<string, ArmPoint>();
    const { bones: cornerBones } = model.mesh;
    for (let v = 0; v < cornerBones.length; v += 3) {
      const bone = cornerBones[v] ?? -1;
      if (!bones.has(bone)) {
        continue;
      }
      const pairs = [
        [v, v],
        [v + 1, v + 1],
        [v + 2, v + 2],
        [v, v + 1],
        [v + 1, v + 2],
        [v + 2, v],
      ] as const;
      for (const [from, to] of pairs) {
        const bind = cornerOf(model, from).lerp(cornerOf(model, to), 0.5);
        if (
          part === 'upperArm' &&
          bind.clone().sub(shoulder).dot(upper) < SHOULDER_SHARE * length
        ) {
          continue;
        }
        places.set(bind.toArray().join(' '), { from, to });
      }
    }
    return [...places.values()];
  };

  return { upperArm: pointsOf('upperArm'), forearm: pointsOf('forearm'), hand: pointsOf('hand') };
}

export function clearanceRig(model: PlayerModel): ClearanceRig {
  return {
    model,
    shells: {
      trunk: shellsOf(model, BODY_GROUPS.trunk),
      legs: shellsOf(model, BODY_GROUPS.legs),
    },
    armL: armPointsOf(model, 'L'),
    armR: armPointsOf(model, 'R'),
  };
}

interface PosedShell {
  readonly triangles: readonly Triangle[];
  readonly boxes: readonly Box3[];
  /**
   * The boxes of the triangles as one array, six values for each triangle: the smallest x, y,
   * and z, then the largest. A loop over it is faster than a loop over the objects.
   */
  readonly bounds: Float64Array;
  readonly box: Box3;
}

function posedShell(posed: PosedSkeleton, shell: Shell): PosedShell {
  // Each corner follows its own two bones, as the skin of the GPU does: the welded trunk joins
  // the spine, the chest, the neck, and the head.
  const posedAt = (corner: number): Vector3 => new Vector3(...posedCorner(posed, corner));
  const triangles = shell.corners.map((v) => {
    const [a, b, c] = [0, 1, 2].map((k) => posedAt(v + k));
    return new Triangle(a, b, c);
  });

  const box = new Box3();
  const bounds = new Float64Array(triangles.length * 6);
  const boxes = triangles.map((t, i) => {
    const b = new Box3().setFromPoints([t.a, t.b, t.c]);
    b.min.toArray(bounds, i * 6);
    b.max.toArray(bounds, i * 6 + 3);
    box.union(b);
    return b;
  });
  return { triangles, boxes, bounds, box };
}

/** The smallest gap between one arm part and one body group, in head heights. */
interface ArmGap {
  readonly side: 'L' | 'R';
  readonly part: ArmPart;
  readonly group: BodyGroup;
  /** The gap: negative if the arm part goes into the group, by that depth. */
  readonly gap: number;
}

/**
 * The direction of the ray that counts the crossings of the surface: the direction of
 * `signedDistance()` of `test-clearance.ts`, with no simple ratio, so that a ray passes no edge
 * of the mesh.
 */
const RAY_DIRECTION = new Vector3(0.31, 0.89, 0.17).normalize();

const ray = new Ray();
const hit = new Vector3();
const nearestPoint = new Vector3();

/**
 * Gives the signed distance from a point to the surface of a closed posed shell, in meters:
 * negative inside the shell, or `limit` for a point outside the shell and at least `limit` from
 * it.
 */
function shellDistance(shell: PosedShell, point: Vector3, limit: number): number {
  const { triangles, boxes, bounds } = shell;
  const count = triangles.length;
  const { x, y, z } = point;
  ray.set(point, RAY_DIRECTION);
  let crossings = 0;
  for (let i = 0; i < count; i++) {
    // The ray goes up in x, y, and z, so it misses a box that ends below the point on an axis.
    const k = i * 6;
    if ((bounds[k + 3] ?? 0) < x || (bounds[k + 4] ?? 0) < y || (bounds[k + 5] ?? 0) < z) {
      continue;
    }
    const t = triangles[i];
    const b = boxes[i];
    if (t && b && ray.intersectsBox(b) && ray.intersectTriangle(t.a, t.b, t.c, false, hit)) {
      crossings++;
    }
  }
  const inside = crossings % 2 === 1;

  let nearest = inside ? Infinity : limit;
  for (let i = 0; i < count; i++) {
    const k = i * 6;
    const dx = Math.max((bounds[k] ?? 0) - x, 0, x - (bounds[k + 3] ?? 0));
    const dy = Math.max((bounds[k + 1] ?? 0) - y, 0, y - (bounds[k + 4] ?? 0));
    const dz = Math.max((bounds[k + 2] ?? 0) - z, 0, z - (bounds[k + 5] ?? 0));
    if (dx * dx + dy * dy + dz * dz >= nearest * nearest) {
      continue;
    }
    const t = triangles[i];
    if (t) {
      nearest = Math.min(nearest, t.closestPointToPoint(point, nearestPoint).distanceTo(point));
    }
  }
  return inside ? -nearest : nearest;
}

const near = new Box3();

/**
 * Measures the smallest gap between each arm part and each body group of a posed player, in head
 * heights. A gap of `limit` or more counts as `limit`.
 */
export function armGaps(rig: ClearanceRig, posed: PosedSkeleton, limit: number): ArmGap[] {
  const h = rig.model.body.headHeight;
  const sides = [
    ['L', rig.armL],
    ['R', rig.armR],
  ] as const;
  const parts = ['upperArm', 'forearm', 'hand'] as const;

  const points = sides.map(([, arm]) =>
    parts.map((part) =>
      arm[part].map(({ from, to }) =>
        new Vector3(...posedCorner(posed, from)).lerp(new Vector3(...posedCorner(posed, to)), 0.5),
      ),
    ),
  );

  const gaps: ArmGap[] = [];
  const groups = Object.keys(BODY_GROUPS).filter((g): g is BodyGroup => g in rig.shells);
  for (const group of groups) {
    const shells = rig.shells[group].map((shell) => posedShell(posed, shell));
    for (const [s, [side]] of sides.entries()) {
      for (const [p, part] of parts.entries()) {
        let gap = limit;
        for (const point of points[s]?.[p] ?? []) {
          for (const shell of shells) {
            if (
              !near
                .copy(shell.box)
                .expandByScalar(gap * h)
                .containsPoint(point)
            ) {
              continue;
            }
            gap = Math.min(gap, shellDistance(shell, point, gap * h) / h);
          }
        }
        gaps.push({ side, part, group, gap });
      }
    }
  }
  return gaps;
}
