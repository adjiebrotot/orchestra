import type { Vec3 } from '../models/tuples.ts';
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
 * Keeps the camera of a key inside a room (design 5.6). A camera that stands inside the room does
 * not change. A camera outside it swings around its target toward the audience axis, at the same
 * distance and the same elevation, up to the first azimuth at which it stands inside. Thus the
 * frame of the shot keeps its size and its height, and the subject stays in the middle of the
 * frame. A camera that no azimuth brings inside, such as one above the ceiling, then stands on the
 * audience axis and moves along its line of sight toward the target, until it stands inside. The
 * result is continuous in the key: a camera that moves along a path never jumps. Pure: the same
 * input gives the same key.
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
  // The sweep goes from the wanted azimuth to the audience axis. It stops at the first step that
  // stands inside, and the halvings find the edge between that step and the step before it.
  let outer = azimuth;
  for (let i = 1; i <= SWEEP_STEPS; i++) {
    const inner = azimuth * (1 - i / SWEEP_STEPS);
    if (keyExcess(room, target, inner, elevation, distance) <= 0) {
      let near = inner;
      for (let k = 0; k < EDGE_ITERATIONS; k++) {
        const middle = (near + outer) / 2;
        if (keyExcess(room, target, middle, elevation, distance) <= 0) {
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
  let beyond = distance;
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
