import { MathUtils } from 'three';

import type { Vec3 } from './tuples.ts';

/**
 * The place of the key light from the stage center (design 4.5). At 1.4 S, shadows fan out from
 * the middle.
 */
export const KEY_PLACE = {
  /** In stage sides. */
  distance: 2.45,
  /**
   * In radians from +z toward +x. With 20°, the fronts are flat and the players hide most of
   * their shadows.
   */
  azimuth: -35 * MathUtils.DEG2RAD,
  /** In radians above the stage top. Keeps white fur below the shoulder of the tone curve. */
  elevation: 60 * MathUtils.DEG2RAD,
} as const;

/** In stage axes (+x right, +y up, +z to the audience), in meters. */
export function keyLightPlace(stageSide: number): Vec3 {
  const { distance, azimuth, elevation } = KEY_PLACE;
  const flat = distance * stageSide * Math.cos(elevation);
  return [
    flat * Math.sin(azimuth),
    distance * stageSide * Math.sin(elevation),
    flat * Math.cos(azimuth),
  ];
}

/** Design 4.5. Distances are in stage sides and angles in radians. */
export const RIM_PLACE = {
  distance: 2.45,
  elevation: 66 * MathUtils.DEG2RAD,
  count: 1,
  spread: 0.3,
} as const;

/** In meters from the left. */
export function rimLightXs(stageSide: number): number[] {
  const { count, spread } = RIM_PLACE;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spread * stageSide);
}

/** In stage axes, in meters. */
export function rimLightPlace(stageSide: number, x = 0): Vec3 {
  const { distance, elevation } = RIM_PLACE;
  return [
    x,
    distance * stageSide * Math.sin(elevation),
    -distance * stageSide * Math.cos(elevation),
  ];
}

/**
 * The height of the lamp of a visible beam above the stage top, in stage sides (design 4.5). The
 * rim light stands high above the hall walls, out of each frame, so the beam seemed to come out of
 * the dark in a tall frame. A lamp on a batten over the back of the stage, on the line from the
 * foot of the beam to the rim light, gives the beam a visible source. At 0.8 S, the default view of
 * a phone shows the lamp near the top of the image, and the default view of a wide window does not.
 */
export const BEAM_SOURCE_HEIGHT_IN_SIDES = 0.8;

/**
 * Gives the place of the lamp of a visible beam ({@link BEAM_SOURCE_HEIGHT_IN_SIDES}): the point
 * at that height on the line from the stage top under the rim light to the rim light.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param x The x of the rim light, in meters: 0 on the stage axis.
 * @returns The position, in meters.
 */
export function beamSourcePlace(stageSide: number, x = 0): Vec3 {
  const [, lightY, lightZ] = rimLightPlace(stageSide, x);
  const t = (BEAM_SOURCE_HEIGHT_IN_SIDES * stageSide) / lightY;
  return [x, lightY * t, lightZ * t];
}

/**
 * Overhead lamps and their beams (design 4.5). Distances are in stage sides except `lens` (meters).
 */
export const LAMP_RIG = {
  count: 3,
  spread: 0.45,
  /** From 0 to 1; 1 gives parallel beams. */
  focus: 0.65,
  /** In radians above the stage top. */
  elevation: 60 * MathUtils.DEG2RAD,
  footZ: 0.15,
  height: 0.52,
  /** In radians: a 32° field angle (`docs/reference/hall-reference.md`). */
  halfAngle: 16 * MathUtils.DEG2RAD,
  /** In meters. */
  lens: 0.12,
} as const;

/** In meters from the left. */
export function lampXs(stageSide: number): number[] {
  const { count, spread } = LAMP_RIG;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spread * stageSide);
}

/** In meters from the left. `scale` (0 to 1) gathers the beams on a soloist (design 2.4). */
export function lampFootXs(stageSide: number, scale = 1): number[] {
  return lampXs(stageSide).map((x) => x * LAMP_RIG.focus * scale);
}

/** In stage axes, in meters. */
export function lampPlace(stageSide: number, index: number): Vec3 {
  const height = LAMP_RIG.height * stageSide;
  return [
    lampXs(stageSide)[index] ?? 0,
    height,
    LAMP_RIG.footZ * stageSide + height / Math.tan(LAMP_RIG.elevation),
  ];
}

export interface LampSet {
  /** In stage axes, from the left. */
  readonly places: readonly Vec3[];
  /** In radians. */
  readonly halfAngle: number;
  /** In meters. */
  readonly lens: number;
}

export function rowLamps(stageSide: number): LampSet {
  return {
    places: Array.from({ length: LAMP_RIG.count }, (_, i) => lampPlace(stageSide, i)),
    halfAngle: LAMP_RIG.halfAngle,
    lens: LAMP_RIG.lens,
  };
}

export interface LampBeam {
  readonly apex: Vec3;
  /** Unit axis from the lamp to the foot. */
  readonly axis: Vec3;
  /** In meters. */
  readonly length: number;
  /** In radians. */
  readonly halfAngle: number;
  /** In meters. */
  readonly lens: number;
}

export function lampBeam(
  stageSide: number,
  index: number,
  foot?: readonly [number, number],
  lamps?: LampSet,
): LampBeam {
  const apex = lamps ? (lamps.places[index] ?? [0, 0, 0]) : lampPlace(stageSide, index);
  const [fx, fz] = foot ?? [lampFootXs(stageSide)[index] ?? 0, LAMP_RIG.footZ * stageSide];
  const to: Vec3 = [fx - apex[0], -apex[1], fz - apex[2]];
  const length = Math.hypot(...to);
  return {
    apex,
    axis: [to[0] / length, to[1] / length, to[2] / length],
    length,
    halfAngle: lamps?.halfAngle ?? LAMP_RIG.halfAngle,
    lens: lamps?.lens ?? LAMP_RIG.lens,
  };
}

/** The elliptical pool that a beam cuts on the stage top. */
export interface LampFootprint {
  /** Radius along the beam direction, in meters. */
  readonly along: number;
  /** Radius across the beam, in meters. */
  readonly across: number;
  /** Unit horizontal direction from the lamp to the foot. */
  readonly direction: readonly [x: number, z: number];
  /** Horizontal shift toward the lamp per meter of height. */
  readonly lean: number;
}

export function lampFootprint(
  stageSide: number,
  index: number,
  foot?: readonly [number, number],
  lamps?: LampSet,
): LampFootprint {
  const { axis, length, halfAngle, lens } = lampBeam(stageSide, index, foot, lamps);
  const down = -axis[1];
  const flat = Math.hypot(axis[0], axis[2]);
  const across = lens + length * Math.tan(halfAngle);
  return {
    along: across / down,
    across,
    direction: flat > 0 ? [axis[0] / flat, axis[2] / flat] : [0, -1],
    lean: flat / down,
  };
}

/** In stage sides (design 5.6). It keeps the shot planner clear of the lamp cones. */
const BEAM_HEIGHT_IN_SIDES = 1.2;

/** In stage sides (design 4.5). */
const BEAM_RADIUS_IN_SIDES = 0.75;

/** In stage sides. */
const BEAM_TOP_RADIUS_IN_SIDES = 0.02;

/**
 * Tells whether `point` (in stage axes) lies inside the shot-planner beam cone (design 5.6).
 * Positive `margin` (in meters) shrinks the cone.
 */
export function insideBeam(stageSide: number, point: Vec3, margin = 0): boolean {
  const height = BEAM_HEIGHT_IN_SIDES * stageSide;
  const [x, y, z] = point;
  if (y < 0 || y >= height - margin) {
    return false;
  }
  const bottom = BEAM_RADIUS_IN_SIDES * stageSide;
  const top = BEAM_TOP_RADIUS_IN_SIDES * stageSide;
  return Math.hypot(x, z) < bottom + (top - bottom) * (y / height) - margin;
}
