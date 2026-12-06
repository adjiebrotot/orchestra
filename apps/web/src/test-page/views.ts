import { MathUtils, Vector3 } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { CameraPose } from '@pawchestra/core/shots/types.ts';
import { DEFAULT_TARGET, FIELD_OF_VIEW, orbitMinDistance } from '@pawchestra/core/shots/view.ts';

export type ViewName = 'front' | 'side' | 'back' | 'close';

interface ViewAngles {
  /**
   * In degrees around the vertical line from the side that the animal faces. For a player who faces
   * +z, 90 is +x.
   */
  readonly azimuth: number;
  /** In degrees above the stage top, inside the orbit limits of 10° to 80°. */
  readonly elevation: number;
  /** True to show the whole animal. False is for a close view at the near limit of Free mode. */
  readonly whole: boolean;
}

/** The near limit of Free mode stops the close view (design 2.5). */
const VIEWS = {
  front: { azimuth: 0, elevation: 12, whole: true },
  side: { azimuth: 90, elevation: 12, whole: true },
  back: { azimuth: 180, elevation: 20, whole: true },
  close: { azimuth: 30, elevation: 35, whole: false },
} as const satisfies Readonly<Record<ViewName, ViewAngles>>;

/**
 * In meters. Free mode moves a target that is 1 m or more from the default target back to the
 * stage center after a shot (design 2.5), so the preset target stays nearer.
 */
const TARGET_REACH = 0.9;

/** In meters. */
const LIMIT_MARGIN = 0.1;

const HEAD_MARGIN = 0.1;

/** In meters. */
const DISTANCE_STEP = 0.05;

export interface ViewSubject {
  /** In meters above the stage top. */
  readonly top: number;
  /**
   * In radians around the vertical line from the audience side: 0 for a player, and π for the
   * conductor.
   */
  readonly turn: number;
  /** In meters. */
  readonly stageSide: number;
  /** In meters (`playersTop()`). */
  readonly playersTop: number;
}

function keepsLimit(from: Vector3, camera: Vector3, subject: ViewSubject): boolean {
  const offset = camera.clone().sub(from);
  const limit = orbitMinDistance(
    from.toArray(),
    offset.clone().normalize().toArray(),
    subject.stageSide,
    subject.playersTop,
  );
  return offset.length() >= limit + LIMIT_MARGIN;
}

/**
 * Calculates the camera of a preset outside the near limit of Free mode, so Free mode keeps the
 * camera (`StageCamera.update()`, design 7.1).
 */
export function viewCamera(name: ViewName, subject: ViewSubject): CameraPose {
  const view: ViewAngles = VIEWS[name];
  const center = new Vector3(...DEFAULT_TARGET);
  const reach = new Vector3(0, subject.top / 2, 0).sub(center);
  if (reach.length() > TARGET_REACH) {
    reach.setLength(TARGET_REACH);
  }
  const target = center.clone().add(reach);

  const azimuth = view.azimuth * MathUtils.DEG2RAD + subject.turn;
  const elevation = view.elevation * MathUtils.DEG2RAD;
  const direction = new Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  );
  const halfFov = (FIELD_OF_VIEW / 2) * MathUtils.DEG2RAD;
  // The target is low, so the upper half of the frame must reach above the head.
  const above = subject.top * (1 + HEAD_MARGIN) - target.y;
  let distance = view.whole ? above / Math.tan(halfFov) : 0;
  const camera = (): Vector3 => target.clone().addScaledVector(direction, distance);
  while (!keepsLimit(target, camera(), subject) || !keepsLimit(center, camera(), subject)) {
    distance += DISTANCE_STEP;
  }

  const position: Vec3 = camera().toArray();
  return {
    position,
    target: target.toArray(),
    fov: FIELD_OF_VIEW,
    beam: 1,
    close: false,
    light: 0,
    spot: 0,
  };
}
