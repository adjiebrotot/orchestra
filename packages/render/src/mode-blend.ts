import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { smoothstep } from '@pawchestra/core/math.ts';
import { fitViewToRoom, roomExcess } from '@pawchestra/core/shots/room.ts';
import type { ShotRoom } from '@pawchestra/core/shots/room.ts';
import { mixFocus } from '@pawchestra/core/lens/focus.ts';
import type { Focus } from '@pawchestra/core/lens/focus.ts';

/**
 * The blend between Free mode and Cinematic mode (design 2.5). With reduced motion, the change is
 * a hard cut.
 */
export const MODE_BLEND = {
  durationMs: 1500,
  /**
   * The power of the early and late curves of the camera: a camera that comes nearer turns first
   * and then dollies in, and one that goes away dollies out first. With 1, 3% of the middle
   * samples came nearer than `ANIMAL_FLOOR` to an animal in the frame.
   */
  power: 3,
  /**
   * The swell of the distance at the middle of a blend with a half turn, as a part of the
   * distance, so the camera swings out and around the stage.
   */
  swell: 0.5,
} as const;

export interface OrbitView {
  readonly position: Vec3;
  readonly target: Vec3;
  /** In degrees. */
  readonly fov: number;
}

/** Gives the smoothstep weight of a blend of the mode, from 0 to 1 (design 2.5). */
export function modeBlendWeight(elapsedMs: number): number {
  const durationMs = MODE_BLEND.durationMs;
  if (durationMs <= 0) {
    return 1;
  }
  return smoothstep(elapsedMs / durationMs);
}

/**
 * Gives the share of the rest of the way to move in one frame, from weight `before` to `after`
 * (design 2.5). A fixed end follows {@link modeBlendWeight}, while a live cut does not jump.
 */
export function blendShare(before: number, after: number): number {
  if (before >= 1 || after >= 1) {
    return 1;
  }
  return Math.max(0, (after - before) / (1 - before));
}

export function mix(from: number, to: number, w: number): number {
  if (w <= 0) {
    return from;
  }
  if (w >= 1) {
    return to;
  }
  return from + (to - from) * w;
}

/** Blends two focuses linearly for `w` from 0 to 1, giving `to` at 1 (design 2.5, 4.5). */
export function blendFocus(from: Focus, to: Focus, w: number): Focus {
  return w >= 1 ? to : mixFocus(from, to, w);
}

/** The blend of the camera of a change of the mode (design 2.5). */
export interface OrbitBlend {
  /** The camera of the blend with no swell. */
  readonly base: OrbitView;
  /** From 0 to 1. */
  readonly weight: number;
  /** True when the new camera stood nearer to its point than the camera of the change. */
  readonly inward: boolean;
  /** The swell of the distance at the middle of the blend, as a part of the distance. */
  readonly swell: number;
  /** The free space of the venue, or `null` for a venue with no walls (design 2.5, 5.6). */
  readonly room: ShotRoom | null;
  /** The distance of the camera of the change out of {@link room}, in meters. */
  readonly slack: number;
  /** The camera of the straight move toward the live camera, with no turn around the stage. */
  readonly line: Vec3;
  /**
   * The share of the straight move in the camera on the screen, from 0 to 1, to keep the whole
   * crane move inside {@link room}.
   */
  readonly lean: number;
}

const LEAN_SAMPLES = 48;

const LEAN_ITERATIONS = 16;

function lateCurve(x: number): number {
  return x ** MODE_BLEND.power;
}

function earlyCurve(x: number): number {
  return 1 - (1 - x) ** MODE_BLEND.power;
}

/**
 * Gives the camera position of a crane move at weight `w` for a fixed live camera, with the swell.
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

function slackAt(slack: number, room: ShotRoom, live: OrbitView, w: number): number {
  return Math.max(slack * (1 - w), Math.max(0, roomExcess(room, live.position)) * w);
}

/**
 * Gives the least share of the straight move, from 0 to 1, that keeps the whole crane move inside
 * the convex room with no bend at a wall (design 2.5).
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

interface OrbitStep {
  readonly blend: OrbitBlend;
  readonly view: OrbitView;
}

/** Starts a blend of the camera at the weight 0, inside `room` if given (design 2.5). */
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
 * Moves the blend of the camera to the weight `w` (from 0 to 1) toward `live` as a crane move
 * around the target, kept inside `blend.room` by `lean`, `slack`, and {@link fitViewToRoom}
 * (design 2.5). Returns `live` at the weight 1.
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

interface SpherePlace {
  /** Radians around y, from +z (the audience) to +x. */
  readonly azimuth: number;
  /** Radians above the horizontal plane. */
  readonly elevation: number;
  /** In meters. */
  readonly distance: number;
}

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

/** Gives the short turn in radians, from -π to π. */
function shortTurn(from: number, to: number): number {
  const turn = to - from;
  return turn - 2 * Math.PI * Math.round(turn / (2 * Math.PI));
}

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
