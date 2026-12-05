import type { Vec3 } from '../models/tuples.ts';
import { smoothstep } from '../math.ts';
import { fitViewToRoom, roomExcess } from '../shots/room.ts';
import type { ShotRoom } from '../shots/room.ts';
import type { Focus } from './focus.ts';

/**
 * The blend between Free mode and Cinematic mode (design 2.5). A change of the mode moves the
 * camera, the field of view, the letterbox bars, the light of the shot, and the focus over this
 * time, as a crane move of a film. With reduced motion, the change is a hard cut.
 */
export const MODE_BLEND = {
  /** The time of the blend, in milliseconds. */
  durationMs: 1500,
  /**
   * The power of the curves of the camera: the late part of the move goes with `w ** power`, and
   * the early part with `1 - (1 - w) ** power`. A camera that comes nearer first turns and then
   * dollies in along the line of sight of the new camera. A camera that goes away first dollies
   * out and then turns. With 1, all parts move together, and in the probe of the demos 3% of the
   * middle samples of a blend from Free mode into a shot came nearer than `ANIMAL_FLOOR` to an
   * animal in the frame.
   */
  power: 3,
  /**
   * The swell of the distance at the middle of a blend with a half turn, as a part of the
   * distance: the camera swings out and around the stage, as a crane. A smaller turn swells less.
   * It is 0 at the start and at the end, so the distance floor of the shots holds there.
   */
  swell: 0.5,
} as const;

/** A camera: its position, the point that it looks at, and its vertical field of view. */
export interface OrbitView {
  readonly position: Vec3;
  readonly target: Vec3;
  /** The vertical field of view, in degrees. */
  readonly fov: number;
}

/**
 * Gives the weight of a blend of the mode at a time after its start (design 2.5): a smoothstep
 * over {@link MODE_BLEND}, so that the move starts and stops at rest.
 *
 * @param elapsedMs The time since the start of the blend, in milliseconds.
 * @returns The weight, from 0 (the start) to 1 (the end and later).
 */
export function modeBlendWeight(elapsedMs: number): number {
  const durationMs = MODE_BLEND.durationMs;
  if (durationMs <= 0) {
    return 1;
  }
  return smoothstep(elapsedMs / durationMs);
}

/**
 * Gives the share of the rest of the way that one frame of a blend moves (design 2.5). Each frame
 * moves the values on the screen by this share toward the live values of the new mode. With a
 * fixed end, the values thus follow the weight of {@link modeBlendWeight} exactly. A live end
 * that jumps, such as a cut of the shots or a seek, moves the values on the screen only by the
 * share, so the frame does not jump. The last frame of the blend has the share 1.
 *
 * @param before The weight of the blend in the last frame, from 0 to 1.
 * @param after The weight of the blend in this frame, from 0 to 1.
 * @returns The share, from 0 to 1.
 */
export function blendShare(before: number, after: number): number {
  if (before >= 1 || after >= 1) {
    return 1;
  }
  return Math.max(0, (after - before) / (1 - before));
}

/**
 * Mixes two numbers.
 *
 * @param from The value at the weight 0.
 * @param to The value at the weight 1.
 * @param w The weight.
 * @returns The value between them: exactly `from` at 0 and `to` at 1.
 */
export function mix(from: number, to: number, w: number): number {
  if (w <= 0) {
    return from;
  }
  if (w >= 1) {
    return to;
  }
  return from + (to - from) * w;
}

/**
 * Blends two focuses of the lens (design 2.5, 4.5): the focus distance, the blur scale, and the
 * limit of the near blur change linearly. The blur passes run while one of the two focuses needs them.
 *
 * @param from The focus at the weight 0.
 * @param to The focus at the weight 1.
 * @param w The weight, from 0 to 1.
 * @returns The focus between them: `to` at 1.
 */
export function blendFocus(from: Focus, to: Focus, w: number): Focus {
  if (w >= 1) {
    return to;
  }
  return {
    distance: mix(from.distance, to.distance, w),
    scale: mix(from.scale, to.scale, w),
    nearBlur: mix(from.nearBlur, to.nearBlur, w),
    active: from.active || to.active,
  };
}

/**
 * The blend of the camera of a change of the mode (design 2.5). Each frame moves its base camera
 * toward the live camera of the new mode, so that a cut of the shots in the blend does not jump
 * ({@link blendShare}). The camera on the screen is the base camera with the swell.
 */
export interface OrbitBlend {
  /** The camera of the blend with no swell. */
  readonly base: OrbitView;
  /** The weight of the blend in the last frame, from 0 to 1. */
  readonly weight: number;
  /** True when the new camera stood nearer to its point than the camera of the change. */
  readonly inward: boolean;
  /** The swell of the distance at the middle of the blend, as a part of the distance. */
  readonly swell: number;
  /**
   * The free space of the venue, or `null` for a venue with no walls (design 2.5, 5.6). Each
   * camera on the screen stands inside it.
   */
  readonly room: ShotRoom | null;
  /**
   * The distance of the camera of the change out of {@link room}, in meters: 0 for a camera
   * inside it, such as each camera of the shots and the default view.
   */
  readonly slack: number;
  /**
   * The camera of the straight move from the camera of the change to the live camera, with no
   * turn around the stage. Each frame moves it toward the live camera, as {@link base}.
   */
  readonly line: Vec3;
  /**
   * The share of the straight move in the camera on the screen, from 0 to 1: 0 with no room, and
   * the least share that keeps the whole crane move inside the room (`leanOf()`).
   */
  readonly lean: number;
}

/** The number of parts of a blend that `leanOf()` tests against the room. */
const LEAN_SAMPLES = 48;

/** The number of halvings that find the share of the straight move in `leanOf()`. */
const LEAN_ITERATIONS = 16;

/**
 * Eases a part of a blend that moves late, with the power of {@link MODE_BLEND}.
 *
 * @param x The weight, from 0 to 1.
 * @returns The eased weight, from 0 to 1.
 */
function lateCurve(x: number): number {
  return x ** MODE_BLEND.power;
}

/**
 * Eases a part of a blend that moves early, with the power of {@link MODE_BLEND}.
 *
 * @param x The weight, from 0 to 1.
 * @returns The eased weight, from 0 to 1.
 */
function earlyCurve(x: number): number {
  return 1 - (1 - x) ** MODE_BLEND.power;
}

/**
 * Gives the camera of a crane move at a weight, when its live camera does not move: the camera
 * that {@link stepOrbitBlend} gives frame by frame then, with the swell.
 *
 * @param from The camera of the change.
 * @param to The live camera.
 * @param inward True when the live camera stands nearer to its point.
 * @param swell The swell of the distance at the middle.
 * @param w The weight, from 0 to 1.
 * @returns The position of the camera.
 */
function craneAt(from: OrbitView, to: OrbitView, inward: boolean, swell: number, w: number): Vec3 {
  const a = sphereOf(from);
  const b = sphereOf(to);
  const turn = (inward ? earlyCurve : lateCurve)(w);
  const dolly = (inward ? lateCurve : earlyCurve)(w);
  const target: Vec3 = [
    mix(from.target[0], to.target[0], turn),
    mix(from.target[1], to.target[1], turn),
    mix(from.target[2], to.target[2], turn),
  ];
  const place: SpherePlace = {
    azimuth: a.azimuth + shortTurn(a.azimuth, b.azimuth) * turn,
    elevation: mix(a.elevation, b.elevation, turn),
    distance: a.distance * (b.distance / a.distance) ** dolly * (1 + swell * Math.sin(Math.PI * w)),
  };
  return orbitView(target, place, from.fov).position;
}

/**
 * Gives the slack of the room at a weight of a blend: the slack of the camera of the change at the
 * start, and the distance of the live camera out of the room at the end.
 *
 * @param slack The distance of the camera of the change out of the room, in meters.
 * @param room The room.
 * @param live The live camera.
 * @param w The weight, from 0 to 1.
 * @returns The slack, in meters.
 */
function slackAt(slack: number, room: ShotRoom, live: OrbitView, w: number): number {
  return Math.max(slack * (1 - w), Math.max(0, roomExcess(room, live.position)) * w);
}

/**
 * Gives the least share of the straight move that keeps the whole crane move of a blend inside a
 * room (design 2.5): the camera on the screen stands at that share of the way from the camera of
 * the crane to the camera of the straight move. The room is convex, so the straight move between
 * two cameras inside it stays inside it, and the share 1 always holds. The share holds for the
 * whole blend, so the move keeps one smooth form, with no bend at a wall. A crane move that stays
 * inside keeps the share 0.
 *
 * @param from The camera of the change.
 * @param to The live camera at the change.
 * @param inward True when the live camera stands nearer to its point.
 * @param swell The swell of the distance at the middle.
 * @param room The room.
 * @param slack The distance of the camera of the change out of the room, in meters.
 * @returns The share, from 0 to 1.
 */
function leanOf(
  from: OrbitView,
  to: OrbitView,
  inward: boolean,
  swell: number,
  room: ShotRoom,
  slack: number,
): number {
  const fits = (lean: number): boolean => {
    for (let i = 1; i < LEAN_SAMPLES; i++) {
      const w = i / LEAN_SAMPLES;
      const crane = craneAt(from, to, inward, swell, w);
      const point: Vec3 = [
        mix(crane[0], mix(from.position[0], to.position[0], w), lean),
        mix(crane[1], mix(from.position[1], to.position[1], w), lean),
        mix(crane[2], mix(from.position[2], to.position[2], w), lean),
      ];
      if (roomExcess(room, point) > slackAt(slack, room, to, w)) {
        return false;
      }
    }
    return true;
  };
  if (fits(0)) {
    return 0;
  }
  let low = 0;
  let high = 1;
  for (let k = 0; k < LEAN_ITERATIONS; k++) {
    const middle = (low + high) / 2;
    if (fits(middle)) {
      high = middle;
    } else {
      low = middle;
    }
  }
  return high;
}

/** One frame of a blend of the camera: the blend of the frame, and the camera on the screen. */
interface OrbitStep {
  readonly blend: OrbitBlend;
  readonly view: OrbitView;
}

/**
 * Starts the blend of the camera of a change of the mode (design 2.5).
 *
 * @param from The camera on the screen at the change.
 * @param to The live camera of the new mode in the frame of the change.
 * @param room The free space of the venue, or `null` for a venue with no walls.
 * @returns The blend, at the weight 0.
 */
export function startOrbitBlend(
  from: OrbitView,
  to: OrbitView,
  room: ShotRoom | null = null,
): OrbitBlend {
  const a = sphereOf(from);
  const b = sphereOf(to);
  const inward = b.distance < a.distance;
  const swell = (MODE_BLEND.swell * Math.abs(shortTurn(a.azimuth, b.azimuth))) / Math.PI;
  const slack = room ? Math.max(0, roomExcess(room, from.position)) : 0;
  return {
    base: from,
    weight: 0,
    inward,
    swell,
    room,
    slack,
    line: from.position,
    lean: room ? leanOf(from, to, inward, swell, room, slack) : 0,
  };
}

/**
 * Moves the blend of the camera to the weight of a frame (design 2.5), as a crane move around the
 * points that the cameras look at. The point moves on a straight line. The camera stands on a
 * sphere around that point: the azimuth turns the short way around the vertical axis, the
 * elevation changes linearly, and the distance changes by a constant factor for each step. Thus
 * a camera on the other side of the stage goes around the players, and not through them. The
 * point, the azimuth, and the elevation go together, and the distance and the field of view go
 * together, on the two curves of {@link MODE_BLEND}.power. The distance swells in the middle
 * ({@link MODE_BLEND}.swell).
 *
 * In a venue with walls, the camera on the screen stays inside the room of the blend. A crane
 * move that would go behind a wall or above the chandeliers leans toward the straight move from
 * the camera of the change to the live camera, by one share for the whole blend (`leanOf()`).
 * Thus the move keeps one smooth form. A live camera that moves in the blend can still take the
 * camera out, and that camera then comes along its line of sight toward the point that it looks
 * at, up to the first wall ({@link fitViewToRoom}). A camera of the change outside the room, such
 * as a free camera after a zoom out, gives a slack that goes to 0 over the blend, so the blend
 * does not jump at its start.
 *
 * @param blend The blend of the last frame.
 * @param live The live camera of the new mode.
 * @param w The weight of the blend in this frame, from 0 to 1.
 * @returns The blend of this frame, and the camera on the screen: `live` at the weight 1.
 */
export function stepOrbitBlend(blend: OrbitBlend, live: OrbitView, w: number): OrbitStep {
  const before = blend.weight;
  const next = { ...blend, weight: w };
  if (w >= 1) {
    return { blend: { ...next, base: live }, view: live };
  }

  const turnCurve = blend.inward ? earlyCurve : lateCurve;
  const dollyCurve = blend.inward ? lateCurve : earlyCurve;
  const turn = blendShare(turnCurve(before), turnCurve(w));
  const dolly = blendShare(dollyCurve(before), dollyCurve(w));

  const a = sphereOf(blend.base);
  const b = sphereOf(live);
  const target: Vec3 = [
    mix(blend.base.target[0], live.target[0], turn),
    mix(blend.base.target[1], live.target[1], turn),
    mix(blend.base.target[2], live.target[2], turn),
  ];
  const place: SpherePlace = {
    azimuth: a.azimuth + shortTurn(a.azimuth, b.azimuth) * turn,
    elevation: mix(a.elevation, b.elevation, turn),
    distance: a.distance * (b.distance / a.distance) ** dolly,
  };
  const fov = mix(blend.base.fov, live.fov, dolly);
  const base = orbitView(target, place, fov);
  const swell = 1 + blend.swell * Math.sin(Math.PI * w);
  const view = orbitView(target, { ...place, distance: place.distance * swell }, fov);
  const room = blend.room;
  if (!room) {
    return { blend: { ...next, base }, view };
  }
  // The straight move follows the live camera with the weight, as the base camera does.
  const share = blendShare(before, w);
  const line: Vec3 = [
    mix(blend.line[0], live.position[0], share),
    mix(blend.line[1], live.position[1], share),
    mix(blend.line[2], live.position[2], share),
  ];
  const position: Vec3 = [
    mix(view.position[0], line[0], blend.lean),
    mix(view.position[1], line[1], blend.lean),
    mix(view.position[2], line[2], blend.lean),
  ];
  const distance = Math.hypot(
    position[0] - target[0],
    position[1] - target[1],
    position[2] - target[2],
  );
  const slack = slackAt(blend.slack, room, live, w);
  const fitted = fitViewToRoom(room, { target, position, distance }, slack);
  return { blend: { ...next, base, line }, view: { ...view, position: fitted.position } };
}

/** The place of a camera on the sphere around the point that it looks at. */
interface SpherePlace {
  /** Radians around y, from +z (the audience) to +x. */
  readonly azimuth: number;
  /** Radians above the horizontal plane. */
  readonly elevation: number;
  /** The distance from the point, in meters. */
  readonly distance: number;
}

/**
 * Gives the place of a camera on the sphere around the point that it looks at.
 *
 * @param view The camera.
 * @returns The place. A camera on the point gets a small distance, so a blend has no division by 0.
 */
function sphereOf(view: OrbitView): SpherePlace {
  const x = view.position[0] - view.target[0];
  const y = view.position[1] - view.target[1];
  const z = view.position[2] - view.target[2];
  const distance = Math.max(1e-3, Math.hypot(x, y, z));
  return {
    azimuth: Math.atan2(x, z),
    elevation: Math.asin(Math.max(-1, Math.min(1, y / distance))),
    distance,
  };
}

/**
 * Gives the short turn from one azimuth to another.
 *
 * @param from The first azimuth, in radians.
 * @param to The second azimuth, in radians.
 * @returns The turn, from -π to π.
 */
function shortTurn(from: number, to: number): number {
  const turn = to - from;
  return turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));
}

/**
 * Gives the camera at a place on the sphere around a point.
 *
 * @param target The point.
 * @param place The place.
 * @param fov The vertical field of view, in degrees.
 * @returns The camera.
 */
function orbitView(target: Vec3, place: SpherePlace, fov: number): OrbitView {
  const flat = place.distance * Math.cos(place.elevation);
  return {
    position: [
      target[0] + flat * Math.sin(place.azimuth),
      target[1] + place.distance * Math.sin(place.elevation),
      target[2] + flat * Math.cos(place.azimuth),
    ],
    target,
    fov,
  };
}
