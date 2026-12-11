import { MathUtils } from 'three';

import type { Vec3 } from '../models/tuples.ts';
import type { ShotKey } from './types.ts';
import { defaultDistance } from './view.ts';

/**
 * Calculates the distance of a camera key from its target, in meters (design 5.6). A close shot
 * stands at the distance at which its field of view shows `halfHeight` at the target, so the frame
 * does not depend on the aspect. A `halfHeight` of 0 uses the default distance for `stageSide`, in
 * meters.
 */
export function keyDistance(
  stageSide: number,
  halfHeight: number,
  key: ShotKey,
  aspect: number,
): number {
  const base =
    halfHeight > 0
      ? halfHeight / Math.tan((key.fov / 2) * MathUtils.DEG2RAD)
      : defaultDistance(stageSide, aspect);
  return base * key.zoom;
}

/**
 * Writes the camera position of a key into `out` (design 5.6). `azimuth` is in radians from +z to
 * +x, `elevation` is in radians above the stage plane, and `distance` is in meters.
 */
export function writeKeyPosition(
  target: Vec3,
  azimuth: number,
  elevation: number,
  distance: number,
  out: [number, number, number],
): void {
  const flat = Math.cos(elevation) * distance;
  out[0] = target[0] + Math.sin(azimuth) * flat;
  out[1] = target[1] + Math.sin(elevation) * distance;
  out[2] = target[2] + Math.cos(azimuth) * flat;
}

/**
 * Calculates the angle between the view directions of two keys, in radians from 0 to π. The jump
 * cut rule of design 5.6 compares it with 30°.
 */
export function viewAngle(a: ShotKey, b: ShotKey): number {
  const dot =
    Math.cos(a.elevation) * Math.cos(b.elevation) * Math.cos(a.azimuth - b.azimuth) +
    Math.sin(a.elevation) * Math.sin(b.elevation);
  return Math.acos(Math.min(1, Math.max(-1, dot)));
}

/**
 * The forward (`f`), right (`r`), and up (`u`) axes of a camera with no roll, which
 * {@link cameraAxes} writes before each read. The right axis lies in the stage plane.
 */
export interface CameraAxes {
  fx: number;
  fy: number;
  fz: number;
  rx: number;
  rz: number;
  ux: number;
  uy: number;
  uz: number;
}

const axes: CameraAxes = { fx: 0, fy: 0, fz: 1, rx: 1, rz: 0, ux: 0, uy: 1, uz: 0 };

/**
 * Writes the axes of a camera that looks at `look` with no roll, as `lookAt()` of three.js. The
 * function writes them into one shared object, so a caller reads them before the next call.
 */
export function cameraAxes(camera: Vec3, look: Vec3): CameraAxes {
  let fx = look[0] - camera[0];
  let fy = look[1] - camera[1];
  let fz = look[2] - camera[2];
  const length = Math.hypot(fx, fy, fz) || 1;
  fx /= length;
  fy /= length;
  fz /= length;
  // right = forward × (0, 1, 0), and up = right × forward
  const flat = Math.hypot(fx, fz) || 1;
  axes.fx = fx;
  axes.fy = fy;
  axes.fz = fz;
  axes.rx = -fz / flat;
  axes.rz = fx / flat;
  axes.ux = -axes.rz * fy;
  axes.uy = axes.rz * fx - axes.rx * fz;
  axes.uz = axes.rx * fy;
  return axes;
}

/** Gives the azimuth of a direction in the stage plane, in radians from +z to +x. */
export function azimuthOf(x: number, z: number): number {
  return Math.atan2(x, z);
}

/** Gives `a - b` in radians, wrapped to the range from -π to π. */
export function angleDifference(a: number, b: number): number {
  const d = (a - b) % (2 * Math.PI);
  if (d > Math.PI) {
    return d - 2 * Math.PI;
  }
  return d < -Math.PI ? d + 2 * Math.PI : d;
}
