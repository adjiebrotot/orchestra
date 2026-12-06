import { MeshBuilder } from '@pawchestra/core/models/mesh.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { STAGE_COLORS } from '@pawchestra/core/models/props.ts';
import {
  PLANK_LENGTH,
  PLANK_LINE_WIDTH,
  PLANK_WIDTH,
  plankColor,
  plankHash,
} from '@pawchestra/core/models/stage.ts';
import type { StageParts } from '@pawchestra/core/models/stage.ts';
import { FRONT_STEP, frontCorners, frontZ } from './hall-front.ts';
import { hallRoom } from './hall.ts';
import type { HallRoom } from './hall-room.ts';
import { SPLAY, splayDepth } from './hall-splay.ts';
import type { StageStyle } from './stage.ts';
import { WALNUT_STAGE } from './stage.ts';

/** The box of the stage top of the hall: the least and the largest x, then z, in meters. */
type StageBox = readonly [x0: number, x1: number, z0: number, z1: number];

/** A corner on the stage top: x and z. */
type Corner = readonly [number, number];

/**
 * Cuts a convex polygon of the stage top at a line: it keeps the part with `z <= from + slope * x`,
 * or the part with `z >= from + slope * x` when `keepAbove` is true.
 *
 * @param polygon The corners, in order around the polygon.
 * @param from The z of the line at x = 0.
 * @param slope The change of z of the line for one meter of x.
 * @param keepAbove True to keep the part with the larger z.
 * @returns The corners of the part that stays, which can be empty.
 */
function cutAbove(
  polygon: readonly Corner[],
  from: number,
  slope: number,
  keepAbove = false,
): Corner[] {
  const kept: Corner[] = [];
  const sign = keepAbove ? -1 : 1;
  const height = ([x, z]: Corner): number => sign * (from + slope * x - z);
  for (const [i, a] of polygon.entries()) {
    const b = polygon[(i + 1) % polygon.length] ?? a;
    const ha = height(a);
    const hb = height(b);
    if (ha >= 0) {
      kept.push(a);
    }
    if (ha >= 0 !== hb >= 0) {
      const t = ha / (ha - hb);
      kept.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return kept;
}

/** A line on the floor plan: z = from + slope * x. */
interface FloorLine {
  /** The z of the line at x = 0. */
  readonly from: number;
  /** The change of z for one meter of x. */
  readonly slope: number;
}

/**
 * Gives the line of the slat wall of one side on the floor plan: z = from + slope * x.
 *
 * @param room The plan.
 * @param side -1 for the left wall, 1 for the right wall.
 * @returns The line.
 */
function slatLine(room: HallRoom, side: number): FloorLine {
  const inner = SPLAY.inner * room.unit;
  const slope = (side * splayDepth(room)) / (room.x1 - inner);
  return { from: room.z0 - side * slope * inner, slope };
}

/**
 * Adds a rectangle of the stage top at y = 0, as triangles that face up. The part of the
 * rectangle in front of the curved edge is cut off. The edge is the polyline of the corners of
 * {@link frontCorners}, so each board meets the edge in the same line as the nosing and the front.
 *
 * @param builder The builder.
 * @param box The least and the largest x, then the least and the largest z.
 * @param color The linear color.
 * @param room The plan.
 */
function addTopRect(builder: MeshBuilder, box: StageBox, color: Rgb, room: HallRoom): void {
  const [x0, x1, z0, z1] = box;
  const corners = frontCorners(room.x0, room.x1, FRONT_STEP);
  for (const [k, left] of corners.entries()) {
    const right = corners[k + 1];
    if (right === undefined || right <= x0 || left >= x1) {
      continue;
    }
    const a = Math.max(left, x0);
    const b = Math.min(right, x1);
    const zl = frontZ(room.front, left);
    const slope = (frontZ(room.front, right) - zl) / (right - left);
    let polygon = cutAbove(
      [
        [a, z0],
        [a, z1],
        [b, z1],
        [b, z0],
      ],
      zl - slope * left,
      slope,
    );
    // The stage top ends at the slat wall of each side, so that no floor stands behind it.
    for (const side of [-1, 1]) {
      const wall = slatLine(room, side);
      polygon = cutAbove(polygon, wall.from, wall.slope, true);
    }
    const [first, ...rest] = polygon;
    if (!first) {
      continue;
    }
    for (let i = 1; i + 1 < polygon.length; i++) {
      const p = rest[i - 1] ?? first;
      const q = rest[i] ?? first;
      builder.add([first[0], 0, first[1], p[0], 0, p[1], q[0], 0, q[1]], { color });
    }
  }
}

/**
 * Adds the boards of the stage top of the hall: rows from the wall behind the stage to the
 * curved front edge, and in each row boards of several lengths from one side wall to the other,
 * with a dark line between two boards. The rows and the boards follow the rules of the planks of
 * the stage of the layout (`models/stage.ts`), so the boards have its tones and its lines. The
 * boards end at the edge, in the polyline of {@link frontCorners}.
 *
 * @param builder The builder.
 * @param room The plan.
 */
function addBoards(builder: MeshBuilder, room: HallRoom): void {
  const left = room.x0;
  const right = room.x1;
  const back = room.z0;
  const front = room.front.apex;
  const half = PLANK_LINE_WIDTH / 2;
  const rows = Math.ceil((front - back) / PLANK_WIDTH - 1e-9);
  const top = (box: StageBox, color: Rgb): void => {
    addTopRect(builder, box, color, room);
  };
  for (let row = 0; row < rows; row++) {
    const z0 = back + row * PLANK_WIDTH;
    const z1 = Math.min(z0 + PLANK_WIDTH, front);
    const isLast = row === rows - 1;
    const plankZ0 = row === 0 ? z0 : z0 + half;
    const plankZ1 = isLast ? z1 : z1 - half;
    if (!isLast) {
      top([left, right, plankZ1, z1 + half], STAGE_COLORS.seam);
    }
    // The first board of a row starts at a staggered place, before the left wall.
    let x0 = left - plankHash(row, -1) * (PLANK_LENGTH.min + PLANK_LENGTH.extra);
    for (let index = 0; x0 < right - 1e-9; index++) {
      const x1 = x0 + PLANK_LENGTH.min + PLANK_LENGTH.extra * plankHash(row, index);
      const plankLeft = x0 <= left ? left : x0 + half;
      const plankRight = x1 >= right ? right : x1 - half;
      if (plankRight > plankLeft) {
        top([plankLeft, plankRight, plankZ0, plankZ1], plankColor(row, index));
      }
      if (x1 < right) {
        top([plankRight, x1 + half, plankZ0, plankZ1], STAGE_COLORS.seam);
      }
      x0 = x1;
    }
  }
}

/**
 * Gives the parts of the stage of the concert hall (design 4.5, hall): boards across the full
 * width of the room, with a curved front edge. The top of the stage is at y = 0, as the podium of the layout. The board
 * lines, the boards, and the finish are the same as those of the walnut stage, so the stage has
 * no seam, no notch at a corner, and no overlap of two faces. The front of the stage and its edge
 * are in the shell of the hall (`addApron()`), so the mesh has no edge.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The top and the edge.
 */
export function hallStageParts(stageSide: number): StageParts {
  const room = hallRoom(stageSide);
  return {
    addTop: (builder) => {
      addBoards(builder, room);
    },
    addEdge: () => {},
  };
}

/**
 * Gives the style of the stage of the concert hall (design 4.5, hall): the boards of
 * {@link hallStageParts} with the walnut surface.
 *
 * @param stageSide The stage side `S`, in meters.
 * @returns The style.
 */
export function hallStage(stageSide: number): StageStyle {
  return { parts: hallStageParts(stageSide), surface: WALNUT_STAGE.surface };
}
