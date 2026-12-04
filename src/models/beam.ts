import { MathUtils } from 'three';

import type { Vec3 } from './tuples.ts';

/**
 * The place of the key light (design 4.5), seen from the stage center on the stage top. The key
 * light is the spotlight of the stage, and the only light that casts shadows. It stands far in
 * front of the stage, high over the audience, and to the left, as the front light of a concert
 * hall. It lights the faces, and the shadows of the players fall to the back right of the stage,
 * parallel. A far light keeps the shadows parallel: a key light 1.4 S from the stage center casts
 * shadows that fan out from the middle.
 */
export const KEY_PLACE = {
  /** The distance from the stage center, in stage sides. */
  distance: 2.45,
  /**
   * The turn from the front of the stage axis toward the right side, in radians: a negative turn
   * goes to the left. The light stands to one side of the default camera, so each body keeps a
   * lit side and a shade side, and the shadows fall beside the players. With 20°, the fronts are
   * flat and the players hide most of their shadows. The default camera looks at the stage from
   * the front right, so the light stands at the left, far from that camera.
   */
  azimuth: -35 * MathUtils.DEG2RAD,
  /**
   * The angle above the stage top, in radians. A front light lights the fronts of the players by
   * the cosine of this angle and the floor by its sine, so a higher light keeps the white fur
   * below the shoulder of the tone curve. A shadow is 0.58 times as long as its player.
   */
  elevation: 60 * MathUtils.DEG2RAD,
} as const;

/**
 * Gives the position of the key light of a stage ({@link KEY_PLACE}). The stage axes have +x to
 * the right, +y up, and +z to the audience, so the front of the stage is at +z.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The position, in meters.
 */
export function keyLightPlace(stageSide: number): Vec3 {
  const { distance, azimuth, elevation } = KEY_PLACE;
  const flat = distance * stageSide * Math.cos(elevation);
  return [
    flat * Math.sin(azimuth),
    distance * stageSide * Math.sin(elevation),
    flat * Math.cos(azimuth),
  ];
}

/**
 * The place of the rim lights (design 4.5), seen from the stage center on the stage top: far
 * behind the orchestra, and high, as the back lights on a truss of a concert film. They light the
 * heads and the shoulders of the players from behind. They have no visible beam, because the
 * beams come from the lamps of the bridge ({@link LAMP_RIG}).
 */
export const RIM_PLACE = {
  /** The distance from the stage center, in stage sides. */
  distance: 2.45,
  /** The angle above the stage top, in radians. */
  elevation: 66 * MathUtils.DEG2RAD,
  /** The number of rim lights. 0 gives no rim light. */
  count: 1,
  /** The distance between two neighbor rim lights, in stage sides. */
  spread: 0.3,
} as const;

/**
 * Gives the x of each rim light of a stage ({@link RIM_PLACE}): the lights stand in a row across
 * the stage, centered on the stage axis.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The x of each light, in meters, from the left.
 */
export function rimLightXs(stageSide: number): number[] {
  const { count, spread } = RIM_PLACE;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spread * stageSide);
}

/**
 * Gives the position of a rim light of a stage ({@link RIM_PLACE}). The stage axes have +x to
 * the right, +y up, and +z to the audience, so the back of the stage is at -z.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param x The x of the light, in meters: 0 on the stage axis.
 * @returns The position, in meters.
 */
export function rimLightPlace(stageSide: number, x = 0): Vec3 {
  const { distance, elevation } = RIM_PLACE;
  return [
    x,
    distance * stageSide * Math.sin(elevation),
    -distance * stageSide * Math.cos(elevation),
  ];
}

/**
 * The overhead lamps and their beams (design 4.5): a row of spotlights on a lighting bridge above
 * and in front of the stage, as the front lights of a concert hall. The lamps stand in mirror
 * pairs about the stage axis (x = 0), with one lamp on the axis when the count is odd. Each pair
 * aims inward at mirror feet, so the beams, their cones, and their pools are mirror images of each
 * other. The key light keeps its own place, which gives each body a lit side and a shade side, so
 * the shadows do not follow the beams. A beam is the cone of the lamp: it starts at the lens,
 * widens along its axis, and ends in a pool on the stage top.
 */
export const LAMP_RIG = {
  /** The number of lamps, each with a beam. 0 gives no lamp and no beam. */
  count: 3,
  /** The distance between two neighbor lamps across the stage, in stage sides. */
  spread: 0.45,
  /**
   * The part of the x of a lamp that the foot of its beam keeps, from 0 to 1. A value below 1 turns
   * the outer lamps toward the stage axis, as the front lights of a hall aim at the middle of the
   * stage. 1 gives parallel beams.
   */
  focus: 0.65,
  /** The angle of the beam on the stage axis above the stage top, in radians. */
  elevation: 60 * MathUtils.DEG2RAD,
  /** The z of the feet of the beams on the stage top, in stage sides, toward the audience. */
  footZ: 0.15,
  /** The height of the lamps above the stage top, in stage sides. */
  height: 0.52,
  /**
   * The half angle of the cone of a beam, in radians. The field angle of a spotlight is the angle
   * where its light falls to 10% of the middle, and the usual series has 19°, 26°, and 36°
   * (`docs/reference/hall-reference.md`). The value is a field angle of 32°, between the two wide
   * lamps of the series.
   */
  halfAngle: 16 * MathUtils.DEG2RAD,
  /** The radius of the lens of a lamp, in meters. */
  lens: 0.12,
} as const;

/**
 * Gives the x of each lamp of a stage, from the left: the lamps stand in a row across the stage, in
 * mirror pairs about the stage axis ({@link LAMP_RIG}).
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The x of each lamp, in meters.
 */
export function lampXs(stageSide: number): number[] {
  const { count, spread } = LAMP_RIG;
  return Array.from({ length: count }, (_, i) => (i - (count - 1) / 2) * spread * stageSide);
}

/**
 * Gives the x of the foot of each beam of a stage, from the left: the feet are the mirror pairs of
 * the lamps, drawn toward the stage axis by `LAMP_RIG.focus`.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param scale The factor of the spread, from 0 to 1: a solo gathers the beams on the soloist (2.4).
 * @returns The x of each foot, in meters.
 */
export function lampFootXs(stageSide: number, scale = 1): number[] {
  return lampXs(stageSide).map((x) => x * LAMP_RIG.focus * scale);
}

/**
 * Gives the place of a lamp ({@link LAMP_RIG}): at the height of the bridge, in a row across the
 * stage, in front of the default foot of the beam on the stage axis. The lamps stay at these
 * places. A solo turns them.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param index The index of the lamp, from the left.
 * @returns The position, in the stage axes.
 */
export function lampPlace(stageSide: number, index: number): Vec3 {
  const height = LAMP_RIG.height * stageSide;
  return [
    lampXs(stageSide)[index] ?? 0,
    height,
    LAMP_RIG.footZ * stageSide + height / Math.tan(LAMP_RIG.elevation),
  ];
}

/**
 * The lamps of a venue: where each one stands, and how wide its cone is. The default set is the
 * row of {@link LAMP_RIG}. A venue with its own lamps, such as the lamps in the ceiling of the hall,
 * gives its own set.
 */
export interface LampSet {
  /** The place of each lamp, in the stage axes, from the left. */
  readonly places: readonly Vec3[];
  /** The half angle of the cone of each lamp, in radians. */
  readonly halfAngle: number;
  /** The radius of the lens of each lamp, in meters. */
  readonly lens: number;
}

/**
 * Gives the default lamps of a stage: the row of {@link LAMP_RIG}.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The lamps.
 */
export function rowLamps(stageSide: number): LampSet {
  return {
    places: Array.from({ length: LAMP_RIG.count }, (_, i) => lampPlace(stageSide, i)),
    halfAngle: LAMP_RIG.halfAngle,
    lens: LAMP_RIG.lens,
  };
}

/** The cone of one beam: the lamp, the axis, and the length to the foot. */
export interface LampBeam {
  /** The place of the lamp, which is the tip of the cone. */
  readonly apex: Vec3;
  /** The unit axis of the cone, from the lamp to the foot. */
  readonly axis: Vec3;
  /** The distance from the lamp to the foot on the stage top, in meters. */
  readonly length: number;
  /** The half angle of the cone, in radians. */
  readonly halfAngle: number;
  /** The radius of the lens of the lamp, in meters. */
  readonly lens: number;
}

/**
 * Gives the cone of a beam for a foot on the stage top.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param index The index of the lamp, from the left.
 * @param foot The foot of the beam on the stage top, as (x, z), in meters. Without it, the
 *   default foot ({@link LAMP_RIG}).
 * @param lamps The lamps of the venue. Without them, the row of {@link LAMP_RIG}.
 * @returns The cone.
 */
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

/** The pool that a beam makes on the stage top: an ellipse that the slant of the beam stretches. */
export interface LampFootprint {
  /** The radius along the horizontal direction of the beam, in meters. */
  readonly along: number;
  /** The radius across the beam, in meters. */
  readonly across: number;
  /** The unit direction of the beam on the stage top, from the lamp to the foot, as (x, z). */
  readonly direction: readonly [x: number, z: number];
  /** The shift of the beam toward the lamp for each meter of height, in meters. */
  readonly lean: number;
}

/**
 * Gives the pool of a beam on the stage top ({@link LAMP_RIG}): the cone of the lamp cut by the
 * stage top. A mirror pair of lamps has mirror pools. The beam at a height `y` has its middle
 * `lean × y` toward the lamp, so a shader finds the part of a player that the beam lights.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param index The index of the lamp, from the left.
 * @param foot The foot of the beam on the stage top, as (x, z), in meters. Without it, the
 *   default foot ({@link LAMP_RIG}).
 * @param lamps The lamps of the venue. Without them, the row of {@link LAMP_RIG}.
 * @returns The pool.
 */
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

/**
 * The height of the cone that the shot planner keeps clear of cameras, in stage sides (design
 * 5.6). The cone stands upright on the stage center. It holds the cones of the lamps
 * ({@link LAMP_RIG}) over the stage, and it keeps the plans of the shots as they were with one
 * wide beam.
 */
export const BEAM_HEIGHT_IN_SIDES = 1.2;

/** The radius of the cone of the shot planner on the stage, in stage sides (design 4.5). */
export const BEAM_RADIUS_IN_SIDES = 0.75;

/** The radius of the cone of the shot planner at its top, in stage sides. */
export const BEAM_TOP_RADIUS_IN_SIDES = 0.02;

/**
 * Tells if a point is inside the cone that the shot planner keeps clear (design 5.6): an upright
 * cone from the circle on the stage top around the stage center up to
 * {@link BEAM_HEIGHT_IN_SIDES}. A camera stays on one side of it for a full shot.
 *
 * @param stageSide The stage side `S`, in meters.
 * @param point The point, in the stage axes.
 * @param margin A distance in meters that makes the cone narrower and lower, or wider and higher
 *   for a negative value. 0 by default.
 * @returns True inside the cone.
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
