import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { TriangleList } from './hall-mesh.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { HALL_KIND } from './hall-shader.ts';
import { splayWalls } from './hall-splay.ts';

/**
 * The cove between the walls and the ceiling (design 4.5, hall), as parts of the hall unit: a
 * curved band of ivory that rises from the cornice of the walls and turns in to the edge of the
 * coffered ceiling, as the coves of the great halls. It runs around the whole room, also along the
 * slat walls and over the organ, with a mitre at each corner. Gilded ribs cross it on the grid of
 * the bays of the side walls and of the wall at the audience end.
 */
export const COVE = {
  /** The height of the cove: the cornice of the walls stands this far under the ceiling. */
  height: 0.05,
  /** How far the cove reaches into the room at the ceiling. */
  reach: 0.07,
  /** The number of flat parts of the curve of the cove. */
  steps: 6,
  /** The width of a gilded rib, and how far it stands out of the cove. */
  rib: { width: 0.012, out: 0.003 },
} as const;

/** A corner of the outline of the room on the plan: x and z. */
export type PlanPoint = readonly [number, number];

/**
 * Gives the outline of the room under the ceiling on the plan, as the walls run around the room:
 * the wall behind the organ, the right slat wall, the right side wall, the wall at the audience
 * end, the left side wall, and the left slat wall.
 *
 * @param room The plan.
 * @returns The corners, in order around the room.
 */
function outline(room: HallRoom): PlanPoint[] {
  const [left, right] = splayWalls(room);
  if (!left || !right) {
    return [];
  }
  const end = (wall: typeof left): PlanPoint => [
    wall.frame.origin[0] + wall.frame.along[0] * wall.length,
    wall.frame.origin[1] + wall.frame.along[1] * wall.length,
  ];
  return [
    left.frame.origin,
    right.frame.origin,
    end(right),
    [room.x1, room.z1],
    [room.x0, room.z1],
    end(left),
  ];
}

/**
 * Gives the outline moved into the room by a distance, with a mitre at each corner: each corner
 * moves along the bisector of its two walls, so that the two moved walls meet.
 *
 * @param points The outline.
 * @param inward The unit direction into the room of each wall, from the corner of the same index.
 * @param distance The distance in meters.
 * @returns The moved corners.
 */
function inset(
  points: readonly PlanPoint[],
  inward: readonly PlanPoint[],
  distance: number,
): PlanPoint[] {
  return points.map((point, i) => {
    const before = inward[(i + inward.length - 1) % inward.length] ?? [0, 0];
    const after = inward[i] ?? [0, 0];
    const scale = distance / (1 + before[0] * after[0] + before[1] * after[1]);
    return [point[0] + (before[0] + after[0]) * scale, point[1] + (before[1] + after[1]) * scale];
  });
}

/**
 * Gives the inner edge of the cove on the plan: the outline of the room moved into the room by the
 * reach of the cove. The coffered field of the ceiling lies inside it.
 *
 * @param room The plan.
 * @returns The corners, in order around the room.
 */
export function coveEdge(room: HallRoom): PlanPoint[] {
  const points = outline(room);
  return inset(points, inwardOf(points), COVE.reach * room.unit);
}

/**
 * Gives the unit direction into the room of each wall of an outline, from the corner of the same
 * index to the next corner.
 *
 * @param points The outline.
 * @returns The directions.
 */
function inwardOf(points: readonly PlanPoint[]): PlanPoint[] {
  const count = points.length;
  const cx = points.reduce((sum, point) => sum + point[0], 0) / Math.max(count, 1);
  const cz = points.reduce((sum, point) => sum + point[1], 0) / Math.max(count, 1);
  return points.map((point, i) => {
    const next = points[(i + 1) % count] ?? point;
    const dx = next[0] - point[0];
    const dz = next[1] - point[1];
    const run = Math.hypot(dx, dz) || 1;
    const normal: PlanPoint = [-dz / run, dx / run];
    const toward = (cx - point[0]) * normal[0] + (cz - point[1]) * normal[1];
    return toward >= 0 ? normal : [-normal[0], -normal[1]];
  });
}

/**
 * Adds a quad of two triangles that faces a direction, with a local value at each corner.
 *
 * @param list The triangles of the shell.
 * @param corners The corners, in order around the quad.
 * @param locals The local value of each corner.
 * @param color The linear color.
 * @param facing The direction that the face turns to.
 */
function addSheet(
  list: TriangleList,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  locals: readonly [number, number, number, number],
  color: Rgb,
  facing: Vec3,
): void {
  const [a, b, c, d] = corners;
  const u: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const v: Vec3 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
  const n: Vec3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
  const turned = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] >= 0;
  const anchor: [number, number] = [(a[0] + c[0]) / 2, (a[2] + c[2]) / 2];
  const kind = HALL_KIND.cove;
  if (turned) {
    list.add([a, b, c], color, anchor, kind, [locals[0], locals[1], locals[2]]);
    list.add([a, c, d], color, anchor, kind, [locals[0], locals[2], locals[3]]);
  } else {
    list.add([b, a, d], color, anchor, kind, [locals[1], locals[0], locals[3]]);
    list.add([b, d, c], color, anchor, kind, [locals[1], locals[3], locals[2]]);
  }
}

/**
 * Gives the places of the gilded ribs along each wall of the outline, as distances from the first
 * corner of the wall: the pilaster axes of the side walls, of the wall at the audience end, and of
 * the slat walls. The wall behind the organ has no rib.
 *
 * @param room The plan.
 * @param length The length of each wall of the outline.
 * @returns The places of the ribs of each wall.
 */
function ribPlaces(room: HallRoom, length: readonly number[]): number[][] {
  const [sideBay, endBay] = room.bayWidth;
  const splay = splayWalls(room)[0]?.bay ?? endBay;
  const bays = [0, splay, sideBay, endBay, sideBay, splay];
  const margin = (COVE.reach + COVE.rib.width) * room.unit;
  return length.map((total, i) => {
    const bay = bays[i] ?? 0;
    const places: number[] = [];
    if (bay <= 0) {
      return places;
    }
    // A side wall runs from the slat wall to the audience end, so its grid starts at the wall
    // behind the stage. The left side wall runs the other way.
    const start = i === 2 ? room.z1 - room.z0 - total : 0;
    for (let k = Math.ceil(start / bay); k * bay - start < total; k++) {
      const s = i === 4 ? total - (k * bay - start) : k * bay - start;
      if (s > margin && s < total - margin) {
        places.push(s);
      }
    }
    return places;
  });
}

/**
 * Adds the cove (design 4.5, hall): a curved band of ivory around the room, from the cornice of the
 * walls to the edge of the ceiling, with a mitre at each corner, and a gilded rib on each pilaster
 * axis. The local value runs from 0 at the foot of the cove to 1 at its top. The faces have the
 * kind `cove`, which stays solid in each view.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addCove(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const points = outline(room);
  const count = points.length;
  if (count < 3) {
    return;
  }
  const { unit, top } = room;
  const height = COVE.height * unit;
  const reach = COVE.reach * unit;
  const inward = inwardOf(points);
  const length = points.map((point, i) => {
    const next = points[(i + 1) % count] ?? point;
    return Math.hypot(next[0] - point[0], next[1] - point[1]);
  });
  // The profile of the cove: a quarter of an ellipse from the wall at the cornice to the ceiling.
  const profile = Array.from({ length: COVE.steps + 1 }, (_, k) => {
    const angle = (k / COVE.steps) * (Math.PI / 2);
    return {
      t: k / COVE.steps,
      d: reach * (1 - Math.cos(angle)),
      y: top - height + height * Math.sin(angle),
    };
  });
  const rings = profile.map((step) => inset(points, inward, step.d));
  for (let i = 0; i < count; i++) {
    const n = inward[i] ?? [0, 0];
    const facing: Vec3 = [n[0], -1, n[1]];
    for (let k = 0; k < COVE.steps; k++) {
      const low = profile[k];
      const high = profile[k + 1];
      const lowRing = rings[k];
      const highRing = rings[k + 1];
      if (!low || !high || !lowRing || !highRing) {
        continue;
      }
      const a = lowRing[i] ?? [0, 0];
      const b = lowRing[(i + 1) % count] ?? [0, 0];
      const c = highRing[(i + 1) % count] ?? [0, 0];
      const d = highRing[i] ?? [0, 0];
      addSheet(
        list,
        [
          [a[0], low.y, a[1]],
          [b[0], low.y, b[1]],
          [c[0], high.y, c[1]],
          [d[0], high.y, d[1]],
        ],
        [low.t, low.t, high.t, high.t],
        palette.plaster,
        facing,
      );
    }
  }
  // The gilded ribs: a strip along the profile on each pilaster axis, a little out of the cove.
  const half = (COVE.rib.width * unit) / 2;
  const out = COVE.rib.out * unit;
  for (const [i, places] of ribPlaces(room, length).entries()) {
    const start = points[i] ?? [0, 0];
    const next = points[(i + 1) % count] ?? start;
    const run = length[i] ?? 1;
    const along: PlanPoint = [(next[0] - start[0]) / run, (next[1] - start[1]) / run];
    const n = inward[i] ?? [0, 0];
    const facing: Vec3 = [n[0], -1, n[1]];
    for (const s of places) {
      for (let k = 0; k < COVE.steps; k++) {
        const low = profile[k];
        const high = profile[k + 1];
        if (!low || !high) {
          continue;
        }
        const at = (step: typeof low, side: number): Vec3 => {
          const angle = step.t * (Math.PI / 2);
          // The normal of the cove at the step, on the plan and in height, to lift the rib off it.
          const lift = [Math.cos(angle), -Math.sin(angle)] as const;
          return [
            start[0] + along[0] * (s + side) + n[0] * (step.d + out * lift[0]),
            step.y + out * lift[1],
            start[1] + along[1] * (s + side) + n[1] * (step.d + out * lift[0]),
          ];
        };
        addSheet(
          list,
          [at(low, -half), at(low, half), at(high, half), at(high, -half)],
          [low.t, low.t, high.t, high.t],
          palette.gold,
          facing,
        );
      }
    }
  }
}
