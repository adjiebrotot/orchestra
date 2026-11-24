import { Sphere, Vector3 } from 'three';
import type { Frustum, SkinnedMesh } from 'three';

import { STAGE_THICKNESS } from '../models/stage.ts';
import { bindSphere } from './bounds.ts';
import type { BoneSpheres } from './bounds.ts';

/**
 * The cull of the poses (design 9.7): the stage poses only the players that a frame can draw. A
 * player outside the view of the camera whose shadow cannot fall into that view draws no pixel
 * and casts no shadow on a pixel, so the frame skips its pose and its bone matrices
 * ({@link markNeeded}).
 */
export const POSE_CULL = {
  /**
   * The margin of the sphere of a player over its bind sphere, in meters. Over each demo and
   * `perf-60.mid`, in play, rest, lift, lowering, the end bow, and a play during the bow, the
   * fitted pose sphere went at most 0.35 m past the bind sphere (the conductor, in the turn back
   * after a play during the bow), and 0.24 m for a player. The margin is more than two times that
   * value.
   */
  margin: 0.8,
} as const;

/** The spheres of the players of a layout, and the players that the current frame needs. */
export interface PoseCull {
  /**
   * The sphere of each player mesh, in world axes, which holds the player in each pose, or `null`
   * for a mesh with no bone spheres, which the cull always keeps.
   */
  readonly spheres: readonly (Sphere | null)[];
  /** One flag for each player mesh: 1 when the frame needs its pose, else 0. */
  readonly needed: Uint8Array;
}

/**
 * Creates the cull of the poses of the players of a layout. Each sphere is the bind sphere of the
 * mesh (`bindSphere()`) plus {@link POSE_CULL}.margin, at the place of the mesh on the stage.
 *
 * @param meshes The player meshes, at their places, with their world matrices.
 * @param culled The bone spheres of each mesh that has them.
 * @returns The cull, with all players needed.
 */
export function createPoseCull(
  meshes: readonly SkinnedMesh[],
  culled: ReadonlyMap<SkinnedMesh, BoneSpheres>,
): PoseCull {
  const spheres = meshes.map((mesh) => {
    const bones = culled.get(mesh);
    if (!bones) {
      return null;
    }
    const sphere = bindSphere(bones, new Sphere()).applyMatrix4(mesh.matrixWorld);
    sphere.radius += POSE_CULL.margin;
    return sphere;
  });
  return { spheres, needed: new Uint8Array(meshes.length).fill(1) };
}

/** The key shadow of a frame, for the cull (design 4.5, 9.7). */
export interface CullShadow {
  /** The view of the shadow camera of the key light. */
  readonly view: Frustum;
  /** The place of the key light, in world axes. */
  readonly light: Vector3;
}

/**
 * Marks the players that a frame needs: each player whose sphere meets the view of the camera,
 * and each player in the view of the key shadow whose shadow can fall into the view of the camera
 * ({@link shadowMeetsView}). A player in the view of the key shadow whose shadow falls outside
 * the view of the camera draws no pixel, so a frame of Free mode, whose key shadow holds the full
 * stage, also skips the players outside its view.
 *
 * @param cull The cull. Its flags change.
 * @param camera The view of the camera.
 * @param shadow The key shadow, or `null` when the key light casts no shadow.
 */
export function markNeeded(cull: PoseCull, camera: Frustum, shadow: CullShadow | null): void {
  const { spheres, needed } = cull;
  for (let i = 0; i < needed.length; i++) {
    const sphere = spheres[i];
    needed[i] =
      !sphere ||
      camera.intersectsSphere(sphere) ||
      (shadow !== null &&
        shadow.view.intersectsSphere(sphere) &&
        shadowMeetsView(sphere, shadow.light, camera))
        ? 1
        : 0;
  }
}

/** The far end of the shadow of a player, which {@link shadowMeetsView} writes before each read. */
const shadowEnd = new Vector3();

/**
 * Tells if the shadow of a sphere can fall into a view. Each point that the sphere shades lies
 * in the cone from the light through the sphere, from the sphere down to the floor of the hall
 * (`STAGE_THICKNESS` below the stage top). No mesh below the floor receives a shadow. The test
 * takes the capsule from the center of the sphere to the point of the floor on the line from the
 * light, with the radius of the cone at the floor, which holds the cone. The capsule is outside
 * the view when both of its ends are outside one plane of the view by more than the radius. As
 * `Frustum.intersectsSphere()`, the test can keep a player whose shadow is outside the view, and
 * it never drops a player whose shadow is inside it.
 *
 * @param sphere The sphere of the player, in world axes.
 * @param light The place of the key light, in world axes.
 * @param view The view of the camera.
 * @returns True if the shadow can fall into the view. A light that is not above the center of
 *   the sphere, or that is in the sphere, gives true.
 */
function shadowMeetsView(sphere: Sphere, light: Vector3, view: Frustum): boolean {
  const center = sphere.center;
  const drop = center.y - light.y;
  const reach = center.distanceTo(light);
  if (drop >= 0 || reach <= sphere.radius) {
    return true;
  }

  // The line from the light through the center reaches the floor at t times the distance from
  // the light to the center, past the center. The cone of the shadow has the half angle a with
  // sin(a) = radius / reach, and its radius at the floor is (1 + t) reach tan(a).
  const t = Math.max(0, (-STAGE_THICKNESS - center.y) / drop);
  shadowEnd.subVectors(center, light).multiplyScalar(t).add(center);
  const radius =
    ((1 + t) * reach * sphere.radius) / Math.sqrt(reach * reach - sphere.radius * sphere.radius);
  for (const plane of view.planes) {
    if (plane.distanceToPoint(center) < -radius && plane.distanceToPoint(shadowEnd) < -radius) {
      return false;
    }
  }
  return true;
}
