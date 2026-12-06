import { smoothstep } from '../math.ts';
import { KEY_PLACE } from '../models/beam.ts';
import type { Vec3 } from '../models/tuples.ts';
import type { ShotKind } from './types.ts';
import { defaultDistance } from './view.ts';

/**
 * The weight of the light of a close shot for each kind of shot (design 4.5, 5.6). On a film set,
 * the crew lights each setup again: a close shot gets its own soft key, a kicker, a little more
 * exposure, and a stronger vignette. The wide shots keep the light of the stage.
 */
export const SHOT_LIGHT = {
  wide: 0,
  high: 0,
  conductor: 1,
  // A side shot shows a large part of the orchestra, so it keeps half of the light of the stage.
  side: 0.5,
  section: 1,
  solo: 1,
  insert: 1,
} as const satisfies Record<ShotKind, number>;

/**
 * The weight of the follow-spot for each kind of shot (design 4.5, 5.6): the soft key of a solo
 * shot becomes a narrow spot from higher up, as the follow-spot of a soloist in a concert hall.
 */
export const SHOT_SPOT = {
  wide: 0,
  high: 0,
  conductor: 0,
  side: 0,
  section: 0,
  solo: 1,
  insert: 0,
} as const satisfies Record<ShotKind, number>;

/**
 * The distance from the camera to the stage center as a factor of the default distance (design
 * 2.5, 4.5). Most section shots and about three quarters of the solo shots stand at 0.25 or less,
 * so a change to Free mode keeps their light. A view of the whole stage stands at about 0.43, and
 * a fade from 0.45 to 0.5 gave such a view half of the close light.
 */
export const FREE_LIGHT_FADE = [0.25, 0.4] as const;

/**
 * Calculates the weight of the light of a close shot in Free mode, from 0 (far) to 1 (near)
 * (design 2.5, 4.5). `stageSide` is in meters and `position` is in the stage axes.
 */
export function freeShotLight(stageSide: number, aspect: number, position: Vec3): number {
  const ratio = Math.hypot(...position) / defaultDistance(stageSide, aspect);
  const [near, far] = FREE_LIGHT_FADE;
  return 1 - smoothstep((ratio - near) / (far - near));
}

/** The angles of the lamps of a shot, in radians (design 4.5). */
export const SHOT_RIG = {
  keyTurn: (35 * Math.PI) / 180,
  keyElevation: (35 * Math.PI) / 180,
  spotElevation: (55 * Math.PI) / 180,
  kickerTurn: (140 * Math.PI) / 180,
  kickerElevation: (30 * Math.PI) / 180,
  /** The half angle of a cone, as a part of the vertical field of view of the camera. */
  cone: 0.7,
  /** The half angle of the cone of the follow-spot, as a part of the cone of the key. */
  spotCone: 0.6,
  /** The nearest and the farthest distance of a lamp from the target, in meters. */
  distance: [2, 12],
} as const;

export interface ShotLamp {
  readonly position: Vec3;
  readonly target: Vec3;
  /** The half angle of the cone, in radians. */
  readonly angle: number;
}

/** The lamps of the light of a close shot (design 4.5, 5.6). */
export interface ShotRig {
  /** The soft key, 35° from the axis of the camera, toward the side of the stage key light. */
  readonly key: ShotLamp;
  /** The kicker, behind the subject, on the side of the nearer stage light. */
  readonly kicker: ShotLamp;
  /**
   * The part of the subject that the camera sees in the shade of the stage key light, from 0
   * (the camera stands at the key light) to 1 (the camera faces the key light). The soft key and
   * the extra exposure of the shot take this part ({@link shadeShare}).
   */
  readonly shade: number;
}

/**
 * Gives the part of a subject in the shade of `KEY_PLACE`, from 0 to 1, as the phase of a lit
 * sphere for camera angles in radians. The stage key light stands far in front of the stage, so
 * its direction is the same for each subject, and a soft key on the lit side would make the light
 * fur clip.
 */
function shadeShare(azimuth: number, elevation: number): number {
  const key = KEY_PLACE;
  const cosine =
    Math.cos(elevation) * Math.cos(key.elevation) * Math.cos(azimuth - key.azimuth) +
    Math.sin(elevation) * Math.sin(key.elevation);
  return (1 - cosine) / 2;
}

/**
 * `azimuth` is in radians from +z to +x, `elevation` is in radians, and `distance` is in meters.
 */
function around(target: Vec3, azimuth: number, elevation: number, distance: number): Vec3 {
  const flat = distance * Math.cos(elevation);
  return [
    target[0] + flat * Math.sin(azimuth),
    target[1] + distance * Math.sin(elevation),
    target[2] + flat * Math.cos(azimuth),
  ];
}

function azimuthGap(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

/** Gives the angle to the nearer stage light: `KEY_PLACE` in front, or the rim lights at π. */
function stageLightGap(azimuth: number): number {
  return Math.min(azimuthGap(azimuth, KEY_PLACE.azimuth), azimuthGap(azimuth, Math.PI));
}

/**
 * Places the lamps of a shot around `target` (design 4.5, 5.6), with `fov` in degrees and `spot`
 * from 0 to 1. Pure: the lamps come only from the camera, so a seek gives the light at once. The
 * key turns toward `KEY_PLACE` so the lit side of the subject faces away from its shadow.
 */
export function shotRig(position: Vec3, target: Vec3, fov: number, spot: number): ShotRig {
  const rig = SHOT_RIG;
  const dx = position[0] - target[0];
  const dy = position[1] - target[1];
  const dz = position[2] - target[2];
  const azimuth = Math.atan2(dx, dz);
  // The key turns toward the key light of the stage, the short way around.
  const side = Math.sin(KEY_PLACE.azimuth - azimuth) >= 0 ? 1 : -1;
  const kickSide =
    stageLightGap(azimuth + rig.kickerTurn) <= stageLightGap(azimuth - rig.kickerTurn) ? 1 : -1;
  const [near, far] = rig.distance;
  const distance = Math.min(far, Math.max(near, Math.hypot(dx, dy, dz)));
  const cone = (fov * Math.PI * rig.cone) / 180;
  const elevation = rig.keyElevation + (rig.spotElevation - rig.keyElevation) * spot;
  return {
    key: {
      position: around(target, azimuth + side * rig.keyTurn, elevation, distance),
      target,
      angle: cone * (1 + (rig.spotCone - 1) * spot),
    },
    kicker: {
      position: around(target, azimuth + kickSide * rig.kickerTurn, rig.kickerElevation, distance),
      target,
      angle: cone,
    },
    shade: shadeShare(azimuth, Math.atan2(dy, Math.hypot(dx, dz))),
  };
}
