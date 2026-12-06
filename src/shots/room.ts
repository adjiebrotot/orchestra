import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { writeKeyPosition } from './camera-keys.ts';

/**
 * One flat wall of a room, as a half-space (design 5.6): a point is inside it when
 * `nx × x + ny × y + nz × z <= d`. The normal `[nx, ny, nz]` has the length 1 and points out of
 * the room, so `d` is the distance of the wall from the origin along it.
 */
export type RoomPlane = readonly [nx: number, ny: number, nz: number, d: number];

/**
 * The free space of a venue with walls (design 5.6): the space in which a film camera can stand,
 * as the meeting of some half-spaces. It is convex, so the line between two points inside it stays
 * inside. A venue with no walls has none (`null`). The shot planner and `cameraAt()` read it as a
 * plain input, so `shots/` reads no scene graph.
 */
export interface ShotRoom {
  readonly planes: readonly RoomPlane[];
}

/**
 * Gives how far a point is out of a room: the largest distance beyond a wall.
 *
 * @param room The room.
 * @param point The point, in meters.
 * @returns A distance in meters: more than 0 outside the room, and 0 or less inside it.
 */
export function roomExcess(room: ShotRoom, point: Vec3): number {
  const [x, y, z] = point;
  let worst = -Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    worst = Math.max(worst, nx * x + ny * y + nz * z - d);
  }
  return worst;
}

/**
 * Gives the height of the top of a room: the lowest of its planes that face straight up, such as
 * a ceiling (design 5.6).
 *
 * @param room The room.
 * @returns The height, in meters, or `Infinity` for a room with no such plane.
 */
export function roomTop(room: ShotRoom): number {
  let top = Infinity;
  for (const [nx, ny, nz, d] of room.planes) {
    if (nx === 0 && nz === 0 && ny > 0) {
      top = Math.min(top, d / ny);
    }
  }
  return top;
}

/** The camera of a key that {@link fitKeyToRoom} writes: the three values of its place. */
export interface RoomKey {
  azimuth: number;
  elevation: number;
  distance: number;
}

/** The number of steps of the sweep of the azimuth of {@link fitKeyToRoom}. */
const SWEEP_STEPS = 64;

/** The number of halvings that find the edge of the room in {@link fitKeyToRoom}. */
const EDGE_ITERATIONS = 24;

const scratchPoint: [number, number, number] = [0, 0, 0];

/**
 * Tells how far the camera of a key is out of a room.
 *
 * @param room The room.
 * @param target The target of the shot.
 * @param azimuth The azimuth of the camera, in radians.
 * @param elevation The elevation of the camera, in radians.
 * @param distance The distance of the camera from the target, in meters.
 * @returns The distance beyond the farthest wall: 0 or less inside the room.
 */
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
 * Tells how far the camera of a key is above the top or under the floor of a room: beyond its
 * planes that face straight up or down. A swing around the target keeps this value.
 *
 * @param room The room.
 * @param target The target of the shot.
 * @param elevation The elevation of the camera, in radians.
 * @param distance The distance of the camera from the target, in meters.
 * @returns The distance beyond the farther of these planes: 0 or less between them, and
 *   `-Infinity` for a room with no such plane.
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
 * Keeps the camera of a key inside a room (design 5.6). A camera that stands inside the room does
 * not change. A swing keeps the height of the camera, so a camera above the top of the room or
 * under its floor first moves along its line of sight toward the target, until it stands between
 * them. A camera outside the walls then swings around its target toward the audience axis, at the
 * same distance and the same elevation, up to the first azimuth at which it stands inside. Thus
 * the frame of the shot keeps its size and its height, and the subject stays in the middle of the
 * frame. A camera that no azimuth brings inside then stands on the audience axis and moves along
 * its line of sight toward the target, until it stands inside. A camera that crosses the top or a
 * wall moves on with no jump. Pure: the same input gives the same key.
 *
 * @param room The room.
 * @param target The target of the shot. It must stand inside the room.
 * @param azimuth The azimuth of the camera, in radians from +z to +x.
 * @param elevation The elevation of the camera, in radians.
 * @param distance The distance of the camera from the target, in meters.
 * @param out The key to write. It is the input when the camera stands inside the room.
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

  // The camera first comes between the top and the floor, along its line of sight.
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

  // The sweep goes from the wanted azimuth to the audience axis. It stops at the first step that
  // stands inside, and the halvings find the edge between that step and the step before it.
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

  // No azimuth works: the camera stands on the audience axis and moves toward the target.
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
 * Gives how far a ray from a point inside a room goes before it leaves the room (design 5.6). The
 * room is convex, so the ray leaves it at the nearest wall that it goes toward. For a point inside
 * the room, the result changes continuously with the direction.
 *
 * @param room The room.
 * @param origin The start of the ray, inside the room.
 * @param direction The direction of the ray, with the length 1.
 * @param slack The distance by which each wall moves out of the room, in meters: 0 or more.
 * @returns The distance along the ray, in meters, or `Infinity` when no wall stops the ray.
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
 * Gives the distance of a camera after a zoom out toward a wall of a room (design 2.5). Far from
 * the wall, the zoom moves the camera by its full step. In the last part of the reach
 * ({@link ZOOM_STOP_SHARE}), the zoom slows down, and the camera comes nearer to the wall with
 * each step, but it never gets to it. The speed of the zoom does not jump where it starts to slow
 * down. Pure: the same input gives the same distance.
 *
 * @param from The distance from the target before the zoom, in meters.
 * @param to The distance that the zoom gives with no wall, in meters: more than `from`.
 * @param reach The distance from the target to the wall along the line of sight, in meters.
 * @returns The distance after the zoom, in meters: `from` when the camera is at the wall or behind
 *   it, `to` when no wall stops the ray, else less than `reach`.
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
  /** The point that the camera looks at. */
  readonly target: Vec3;
  /** The camera position. */
  readonly position: Vec3;
  /** The distance from the camera to the target, in meters. */
  readonly distance: number;
}

/**
 * Keeps a camera that looks at a target inside a room (design 4.5, 5.6), such as the default view
 * of a tall window, which stands behind the wall at the audience end. A camera inside the room
 * keeps its exact position. A camera outside it moves along its line of sight toward the target,
 * up to the first wall. Thus the camera keeps its direction, and the target keeps its place in the
 * frame. The result is continuous in the view, so a resize of the window moves the camera with no
 * jump. Pure: the same input gives the same view.
 *
 * @param room The room.
 * @param view The view. A view with its target outside the room does not change.
 * @param slack The distance by which each wall moves out of the room, in meters: 0 or more. A
 *   blend from a camera outside the room starts with the slack of that camera, so it does not
 *   jump at its start.
 * @returns The view itself when the camera stands inside the room, else a new view.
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
