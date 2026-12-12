import { Vector3 } from 'three';

import type { WindFrom, WindSettings, WindStrength } from './backdrop-settings.ts';
import type { SceneId } from './venue.ts';

/** The strengths of the wind with a value, with no `venue`. */
export type WindLevel = Exclude<WindStrength, 'venue'>;

/**
 * The air of each wind strength (design 4.5, wind): the mean speed of the wind in meters per
 * second, the share of the speed that the gusts add and remove at the full gust setting, and the
 * small random push on each particle of the cloth in meters per second squared. A draft of air
 * conditioning gives a slow drift and a small ripple, so an indoor cloth moves a little.
 */
export const WIND_LEVELS: Readonly<
  Record<WindLevel, { readonly speed: number; readonly gust: number; readonly ripple: number }>
> = {
  still: { speed: 0, gust: 0, ripple: 0 },
  draft: { speed: 0.3, gust: 0.5, ripple: 0.03 },
  breeze: { speed: 2.5, gust: 0.7, ripple: 0.08 },
  medium: { speed: 5, gust: 0.6, ripple: 0.1 },
  strong: { speed: 9, gust: 0.5, ripple: 0.1 },
};

/**
 * The wind of each venue with the strength `venue`: a draft in the halls, and a medium wind in the
 * outdoor venues.
 */
export const VENUE_WIND: Readonly<Record<SceneId, WindLevel>> = {
  hall: 'draft',
  'wood-hall': 'draft',
  'christmas-town': 'medium',
  'sunny-island': 'medium',
};

/**
 * The direction to which the wind blows from each side, in the stage axes (+x to the right, +z to
 * the audience). A small part across the main direction keeps the wind off the exact plane of a
 * flag, where it gives no push.
 */
const WIND_DIRECTIONS: Readonly<Record<WindFrom, readonly [number, number]>> = {
  left: [1, 0.3],
  right: [-1, 0.3],
  back: [0.3, 1],
  front: [0.3, -1],
};

/** The wind of a frame: the mean speed, the gusts, and the ripple. */
export interface WindState {
  /** The mean speed, in meters per second. */
  readonly speed: number;
  /** The unit direction to which the wind blows, in the plane x-z. */
  readonly dx: number;
  readonly dz: number;
  /** The share of the speed that the gusts add and remove. */
  readonly gust: number;
  /** The small random push on each particle, in meters per second squared. */
  readonly ripple: number;
}

/**
 * Gives the wind of the settings in a venue.
 *
 * @param settings The wind settings.
 * @param scene The venue, for the strength `venue`.
 * @returns The wind.
 */
export function windState(settings: WindSettings, scene: SceneId): WindState {
  const level = settings.strength === 'venue' ? VENUE_WIND[scene] : settings.strength;
  const air = WIND_LEVELS[level];
  const [x, z] = WIND_DIRECTIONS[settings.from];
  const length = Math.hypot(x, z);
  return {
    speed: air.speed,
    dx: x / length,
    dz: z / length,
    gust: air.gust * settings.gusts,
    ripple: air.ripple,
  };
}

/**
 * Gives the velocity of the wind at a place and a time. The gusts are a sum of slow waves with
 * no common period, and they move with the wind. Thus a gust reaches the flags upwind first, and
 * two flags do not move as one. A gust also turns the wind a little and lifts it a little.
 *
 * @param wind The wind.
 * @param time The time, in seconds.
 * @param x The x of the place, in the stage axes.
 * @param z The z of the place, in the stage axes.
 * @param target The velocity, in meters per second.
 * @returns The target.
 */
export function windAt(
  wind: WindState,
  time: number,
  x: number,
  z: number,
  target: Vector3,
): Vector3 {
  if (wind.speed <= 0) {
    return target.set(0, 0, 0);
  }
  const phase = time - (x * wind.dx + z * wind.dz) / Math.max(wind.speed, 1);
  const swell =
    0.5 * Math.sin(0.29 * phase) +
    0.3 * Math.sin(0.83 * phase + 1.3) +
    0.2 * Math.sin(2.1 * phase + 0.4);
  const speed = wind.speed * Math.max(0, 1 + wind.gust * swell);
  const turn = 0.35 * wind.gust * (Math.sin(0.17 * phase + 2) + 0.5 * Math.sin(0.61 * phase));
  const cos = Math.cos(turn);
  const sin = Math.sin(turn);
  const lift = 0.06 * wind.gust * Math.sin(0.47 * phase + 0.8);
  return target.set(
    speed * (wind.dx * cos - wind.dz * sin),
    speed * lift,
    speed * (wind.dx * sin + wind.dz * cos),
  );
}

/**
 * Gives the distance that the air moves from the time 0 to a time at the stage center: the sum of
 * {@link windAt} over the time, with no turn of the gusts. The falling snow of the town moves by
 * it (design 4.5, wind), so a seek or a pause needs no state.
 *
 * @param wind The wind.
 * @param time The time, in seconds.
 * @param target The distance on x and z, in meters, in the `x` and the `z` of the target.
 * @returns The target.
 */
export function windDrift(wind: WindState, time: number, target: Vector3): Vector3 {
  // The sum over the time of the swell of windAt() at the stage center.
  const swell =
    (-0.5 * Math.cos(0.29 * time)) / 0.29 -
    (0.3 * Math.cos(0.83 * time + 1.3)) / 0.83 -
    (0.2 * Math.cos(2.1 * time + 0.4)) / 2.1;
  const distance = wind.speed * (time + wind.gust * swell);
  return target.set(distance * wind.dx, 0, distance * wind.dz);
}
