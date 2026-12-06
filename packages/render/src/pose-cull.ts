import { Sphere, Vector3 } from 'three';
import type { Frustum, SkinnedMesh } from 'three';

import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import { bindSphere } from './bounds.ts';
import type { BoneSpheres } from './bounds.ts';

/**
 * The cull of the poses (design 9.7): the stage poses only the players that a frame can draw or
 * whose shadow can fall into the view.
 */
const POSE_CULL = {
  /**
   * The margin of the sphere of a player over its bind sphere, in meters. Over each demo and
   * `perf-60.mid`, the fitted pose sphere went at most 0.35 m past the bind sphere (0.24 m for a
   * player). The margin is more than two times that value.
   */
  margin: 0.8,
} as const;

export interface PoseCull {
  /**
   * The sphere of each player mesh, in world axes, or `null` for a mesh with no bone spheres,
   * which the cull always keeps.
   */
  readonly spheres: readonly (Sphere | null)[];
  /** 1 when the frame needs the pose of the mesh, else 0. */
  readonly needed: Uint8Array;
}

/** `meshes` must already have their world matrices. */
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

/**
 * Marks the players that a frame needs: each player in the view of the camera, and each player in
 * the key shadow whose shadow can fall into the view (so Free mode, whose key shadow holds the
 * full stage, also skips players outside its view). `light` is the key light, in world axes.
 */
export function markNeeded(
  cull: PoseCull,
  camera: Frustum,
  shadow: Frustum | null,
  light: Vector3,
): void {
  const { spheres, needed } = cull;
  for (let i = 0; i < needed.length; i++) {
    const sphere = spheres[i];
    needed[i] =
      !sphere ||
      camera.intersectsSphere(sphere) ||
      (shadow !== null && shadow.intersectsSphere(sphere) && shadowMeetsView(sphere, light, camera))
        ? 1
        : 0;
  }
}

/**
 * The least cosine of the angle between the far edge of the shadow cone and the vertical. A
 * flatter edge reaches the floor far away, or never, so the test keeps the player.
 */
const MIN_EDGE_COSINE = 0.05;

/** The point of the floor on the axis of a shadow, which {@link shadowMeetsView} writes first. */
const shadowEnd = new Vector3();

/**
 * Tells if the shadow of a sphere can fall into a view. No mesh below the floor of the hall
 * (`-STAGE_THICKNESS`) receives a shadow.
 *
 * The cone has the half angle a, with sin(a) = radius / reach, and its axis makes the angle
 * theta with the vertical. The axis meets the floor at the distance D from the light. The cone
 * meets the floor in an ellipse, whose far point is D sin(a) / cos(theta + a) from the point of
 * the axis. That distance is never less than D tan(a), so the capsule from the center of the
 * sphere to that floor point, with that radius, holds the sphere, the cone down to the floor,
 * and the ellipse. The test never drops a player whose shadow is inside the view.
 */
function shadowMeetsView(sphere: Sphere, light: Vector3, view: Frustum): boolean {
  const center = sphere.center;
  const floorY = -STAGE_THICKNESS;
  const drop = center.y - light.y;
  const reach = center.distanceTo(light);
  if (drop >= 0 || reach <= sphere.radius || center.y <= floorY) {
    return true;
  }

  const cosTheta = -drop / reach;
  const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
  const sinA = sphere.radius / reach;
  const cosA = Math.sqrt(1 - sinA * sinA);
  const cosEdge = cosTheta * cosA - sinTheta * sinA;
  if (cosEdge < MIN_EDGE_COSINE) {
    return true;
  }
  const distance = (light.y - floorY) / cosTheta;
  shadowEnd
    .subVectors(center, light)
    .multiplyScalar(distance / reach)
    .add(light);
  const radius = (distance * sinA) / cosEdge;
  for (const plane of view.planes) {
    if (plane.distanceToPoint(center) < -radius && plane.distanceToPoint(shadowEnd) < -radius) {
      return false;
    }
  }
  return true;
}
