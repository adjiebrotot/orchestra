import { MathUtils } from 'three';

import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { FloorPoint } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { WOOD_ROOM, planNormal, planPoint, woodHallUnit } from './wood-hall-room.ts';
import { TERRACE_DEPTH, shellRim, shellTop } from './wood-hall-shells.ts';
import type { ShellSpec } from './wood-hall-shells.ts';
import { WOOD_STAGE, woodStageArc } from './wood-hall-stage.ts';

/**
 * The seats of the wood hall (design 4.5, wood hall), in meters. A seat has the size of a person.
 */
export const WOOD_SEATS = {
  /** From one seat to the next in a row. */
  pitch: 0.56,
  /**
   * From one row to the next: the least depth of a row of a terrace, and the step of the stalls.
   */
  row: 0.95,
  /** The rise from one row of a terrace to the next. */
  rise: 0.38,
  /** The floor of the first row of a terrace, below the lowest point of the top of its parapet. */
  drop: 0.85,
  /** The most rows of one terrace. */
  rows: 5,
  /** The wall behind the last row of a terrace. */
  backWall: 1.1,
  /** From the top edge of the parapet to the floor of the first row. */
  inset: 0.2,
  /** The part of each end of a parapet with no terrace. */
  endGap: 0.03,
  /** From the last step of the stage to the first row of the stalls. */
  frontGap: 2.2,
  /** Half of the width of the aisle on the audience axis. */
  aisle: 0.75,
  /** The largest plan scale of a seat of the stalls, in front of the parapets. */
  stallReach: 0.94,
  /** The largest angle of a seat of the stalls from the audience axis, in degrees. */
  stallTurn: 75,
} as const;

/**
 * A seat: the middle of its foot in meters, and the direction that it faces, in radians from +z to
 * +x.
 */
export interface SeatPlace {
  readonly position: Vec3;
  readonly facing: number;
}

/** One level of a terrace: a strip of floor between two lines, with the wall behind it. */
export interface TerraceRow {
  /** The points of the edge toward the room and of the edge away from it, in meters. */
  readonly inner: readonly FloorPoint[];
  readonly outer: readonly FloorPoint[];
  /** The height of the floor, in meters. */
  readonly y: number;
  /** The height of the wall at the outer edge, in meters. */
  readonly wall: number;
  readonly seats: readonly SeatPlace[];
}

/** The count of steps along a parapet in the search for the lowest point of its top edge. */
const RIM_SAMPLES = 8;

function between(a: FloorPoint, b: FloorPoint): number {
  return Math.hypot(b[0] - a[0], b[1] - a[1]);
}

/**
 * Gives the rows of the terrace behind a parapet, with `stageSide` in meters. The rows follow the
 * top edge of the parapet and rise toward the feet of the ribbons.
 */
export function terraceRows(parapet: ShellSpec, stageSide: number): TerraceRow[] {
  const unit = woodHallUnit(stageSide);
  const seats = WOOD_SEATS;
  const at = (s: number, back: number): FloorPoint => {
    const [angle, scale] = shellRim(parapet, s);
    const [x, z] = planPoint(angle * MathUtils.DEG2RAD, scale + back);
    return [x * unit, z * unit];
  };
  const inset = seats.inset / unit;
  const depth = between(at(0.5, inset), at(0.5, TERRACE_DEPTH));
  const count = Math.min(seats.rows, Math.max(1, Math.floor(depth / seats.row)));
  const step = (TERRACE_DEPTH - inset) / count;
  const length = between(at(seats.endGap, inset), at(0.5, inset)) * 2;
  const pieces = Math.max(4, Math.ceil(length / seats.pitch / 2));
  const rim = Array.from({ length: RIM_SAMPLES + 1 }, (_, k) => shellTop(parapet, k / RIM_SAMPLES));
  const base = Math.min(...rim) * unit - seats.drop;

  const rows: TerraceRow[] = [];
  for (let row = 0; row < count; row++) {
    const line = (back: number): FloorPoint[] =>
      Array.from({ length: pieces + 1 }, (_, k) =>
        at(seats.endGap + ((1 - 2 * seats.endGap) * k) / pieces, back),
      );
    const inner = line(inset + row * step);
    const outer = line(inset + (row + 1) * step);
    const y = base + row * seats.rise;

    // The seats stand on the middle line of the row, one pitch apart, with the same gap at each
    // end.
    const middle = line(inset + (row + 0.55) * step);
    const lengths = middle.slice(1).map((point, k) => between(middle[k] ?? point, point));
    const total = lengths.reduce((sum, value) => sum + value, 0);
    const seatCount = Math.floor(total / seats.pitch);
    const places: SeatPlace[] = [];
    let piece = 0;
    let before = 0;
    for (let k = 0; k < seatCount; k++) {
      const along = (total - (seatCount - 1) * seats.pitch) / 2 + k * seats.pitch;
      while (piece + 1 < lengths.length && before + (lengths[piece] ?? 0) < along) {
        before += lengths[piece] ?? 0;
        piece++;
      }
      const from = middle[piece] ?? [0, 0];
      const to = middle[piece + 1] ?? from;
      const t = (along - before) / (lengths[piece] ?? 1);
      const s = seats.endGap + ((1 - 2 * seats.endGap) * (piece + t)) / pieces;
      const [nx, nz] = planNormal(shellRim(parapet, s)[0] * MathUtils.DEG2RAD);
      places.push({
        position: [from[0] + (to[0] - from[0]) * t, y, from[1] + (to[1] - from[1]) * t],
        facing: Math.atan2(-nx, -nz),
      });
    }
    rows.push({
      inner,
      outer,
      y,
      wall: row === count - 1 ? seats.backWall : seats.rise,
      seats: places,
    });
  }
  return rows;
}

/** Gives the plan scale of a point in meters: 1 on the wall of the camera room. */
function planScale(x: number, z: number, unit: number): number {
  const ahead = z / unit - WOOD_ROOM.centerZ;
  const depth = ahead < 0 ? WOOD_ROOM.reach[0] : WOOD_ROOM.reach[1];
  return Math.hypot(x / unit / WOOD_ROOM.halfWidth, ahead / depth);
}

/**
 * Gives the seats of the stalls, with `stageSide` in meters: rows on circles around the middle
 * of the front of the stage, on the flat floor in front of it, with an aisle on the audience axis.
 */
export function stallSeats(stageSide: number): SeatPlace[] {
  const unit = woodHallUnit(stageSide);
  const arc = woodStageArc(stageSide);
  const seats = WOOD_SEATS;
  const first = arc.radius + (WOOD_STAGE.steps - 1) * WOOD_STAGE.tread + seats.frontGap;
  const places: SeatPlace[] = [];
  for (let radius = first; ; radius += seats.row) {
    if (planScale(0, arc.centerZ + radius, unit) > seats.stallReach) {
      break;
    }
    const turn = seats.pitch / radius;
    const start = seats.aisle / radius + turn / 2;
    for (let angle = start; angle < seats.stallTurn * MathUtils.DEG2RAD; angle += turn) {
      for (const side of [-1, 1]) {
        const x = side * radius * Math.sin(angle);
        const z = arc.centerZ + radius * Math.cos(angle);
        if (planScale(x, z, unit) <= seats.stallReach) {
          places.push({
            position: [x, -STAGE_THICKNESS, z],
            facing: Math.atan2(-x, arc.centerZ - z),
          });
        }
      }
    }
  }
  return places;
}
