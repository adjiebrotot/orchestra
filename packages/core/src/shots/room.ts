import type { Vec3 } from '../models/tuples.ts';
import { writeKeyPosition } from './camera-keys.ts';

/**
 * One flat wall of a room, as a half-space (design 5.6): a point is inside it when
 * `nx × x + ny × y + nz × z <= d`. The normal `[nx, ny, nz]` has the length 1 and points out of
 * the room, so `d` is the distance of the wall from the origin along it.
 */
export type RoomPlane = readonly [nx: number, ny: number, nz: number, d: number];

/**
 * The free space of a venue with walls, as the meeting of half-spaces (design 5.6). It is convex,
 * so the line between two points inside it stays inside.
 */
export interface ShotRoom {
  readonly planes: readonly RoomPlane[];
}

/** Gives the distance of `point` beyond the farthest wall, in meters: 0 or less inside the room. */
export function roomExcess(room: ShotRoom, point: Vec3): number {
  const [x, y, z] = point;
  let worst = -Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    worst = Math.max(worst, nx * x + ny * y + nz * z - d);
  }
  return worst;
}

/** Gives the height of the lowest plane that faces straight up, in meters, or `Infinity` (design 5.6). */
export function roomTop(room: ShotRoom): number {
  let top = Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    if (nx === 0 && nz === 0 && ny > 0) {
      top = Math.min(top, d / ny);
    }
  }
  return top;
}

export interface RoomKey {
  azimuth: number;
  elevation: number;
  distance: number;
}

const SWEEP_STEPS = 64;

const EDGE_ITERATIONS = 24;

const scratchPoint: [number, number, number] = [0, 0, 0];

function keyExcess(
  room: ShotRoom,
  target: Vec3,
  azimuth: number,
  elevation: number,
  distance: number,
): number {
  writeKeyPosition(target, azimuth, elevation, distance, scratchPoint);
  return roomExcess(room, scratchPoint);
}

/**
 * Gives the distance beyond the top or the floor planes, in meters. A swing around the target
 * keeps this value.
 */
function levelExcess(room: ShotRoom, target: Vec3, elevation: number, distance: number): number {
  const y = target[1] + Math.sin(elevation) * distance;
  let worst = -Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    if (nx === 0 && nz === 0) {
      worst = Math.max(worst, ny * y - d);
    }
  }
  return worst;
}

/**
 * Keeps the camera of a key inside `room` and writes it into `out` (design 5.6). After coming
 * between the top and the floor, a camera outside the walls swings toward the audience axis at the
 * same distance and elevation so the frame keeps its size and height. `target` must stand inside
 * the room; `azimuth` (from +z to +x) and `elevation` are in radians, and `distance` is in meters.
 */
export function fitKeyToRoom(
  room: ShotRoom,
  target: Vec3,
  azimuth: number,
  elevation: number,
  distance: number,
  out: RoomKey,
): void {
  out.azimuth = azimuth;
  out.elevation = elevation;
  out.distance = distance;
  if (keyExcess(room, target, azimuth, elevation, distance) <= 0 || roomExcess(room, target) > 0) {
    return;
  }

  let reach = distance;
  if (levelExcess(room, target, elevation, distance) > 0) {
    let between = 0;
    let beyond = distance;
    for (let k = 0; k < EDGE_ITERATIONS; k++) {
      const middle = (between + beyond) / 2;
      if (levelExcess(room, target, elevation, middle) <= 0) {
        between = middle;
      } else {
        beyond = middle;
      }
    }
    reach = between;
    out.distance = reach;
    if (keyExcess(room, target, azimuth, elevation, reach) <= 0) {
      return;
    }
  }

  let outer = azimuth;
  for (let i = 1; i <= SWEEP_STEPS; i++) {
    const inner = azimuth * (1 - i / SWEEP_STEPS);
    if (keyExcess(room, target, inner, elevation, reach) <= 0) {
      let near = inner;
      for (let k = 0; k < EDGE_ITERATIONS; k++) {
        const middle = (near + outer) / 2;
        if (keyExcess(room, target, middle, elevation, reach) <= 0) {
          near = middle;
        } else {
          outer = middle;
        }
      }
      out.azimuth = near;
      return;
    }
    outer = inner;
  }

  out.azimuth = 0;
  let inside = 0;
  let beyond = reach;
  for (let k = 0; k < EDGE_ITERATIONS; k++) {
    const middle = (inside + beyond) / 2;
    if (keyExcess(room, target, 0, elevation, middle) <= 0) {
      inside = middle;
    } else {
      beyond = middle;
    }
  }
  out.distance = inside;
}

/**
 * Gives how far a ray from `origin` inside `room` goes in `direction` (with the length 1) before
 * it leaves the room, in meters, or `Infinity` (design 5.6). `slack` moves each wall out of the
 * room, in meters.
 */
export function roomReach(room: ShotRoom, origin: Vec3, direction: Vec3, slack = 0): number {
  const [dx, dy, dz] = direction;
  let reach = Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    const along = nx * dx + ny * dy + nz * dz;
    if (along > 0) {
      const wall = d + slack - (nx * origin[0] + ny * origin[1] + nz * origin[2]);
      reach = Math.min(reach, wall / along);
    }
  }
  return reach;
}

/**
 * The part of the reach of a ray in which a zoom out of the free camera slows down before the wall
 * (design 2.5).
 */
export const ZOOM_STOP_SHARE = 0.1;

/**
 * Gives the distance after a zoom out from `from` toward `to` (more than `from`), in meters,
 * slowing down in the last {@link ZOOM_STOP_SHARE} of `reach` with no jump in speed so the camera
 * never gets to the wall (design 2.5).
 */
export function zoomOutToReach(from: number, to: number, reach: number): number {
  if (from >= reach) {
    return from;
  }
  if (reach === Infinity) {
    return to;
  }
  const knee = ZOOM_STOP_SHARE * reach;
  const start = reach - knee;
  // The free distance is the distance that the zooms would give with no slow down.
  const free = from <= start ? from : start - knee * Math.log((reach - from) / knee);
  const next = free + (to - from);
  return next <= start ? next : reach - knee * Math.exp(-(next - start) / knee);
}

/** A camera that looks at a target, such as the default view of design 4.5. */
export interface RoomView {
  readonly target: Vec3;
  readonly position: Vec3;
  /** In meters. */
  readonly distance: number;
}

/**
 * Moves a camera outside `room` along its line of sight toward the target so the target keeps its
 * place in the frame (design 4.5, 5.6). `slack` (in meters, 0 or more) lets a blend from a camera
 * outside the room start with no jump.
 */
export function fitViewToRoom(room: ShotRoom, view: RoomView, slack = 0): RoomView {
  const { target, position } = view;
  if (roomExcess(room, position) <= slack || roomExcess(room, target) > 0) {
    return view;
  }

  const dx = position[0] - target[0];
  const dy = position[1] - target[1];
  const dz = position[2] - target[2];
  const distance = Math.hypot(dx, dy, dz);
  const direction: Vec3 = [dx / distance, dy / distance, dz / distance];
  const reach = Math.min(distance, roomReach(room, target, direction, slack));
  const share = reach / distance;
  return {
    target,
    position: [target[0] + dx * share, target[1] + dy * share, target[2] + dz * share],
    distance: reach,
  };
}
