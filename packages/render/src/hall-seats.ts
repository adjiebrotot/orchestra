import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { frontZ } from './hall-front.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The seats of the hall (design 4.5, hall): the size of one seat, and the plan of the stalls. The
 * sizes are in meters, because a seat has the size of a person at each
 * size of the stage. The shader draws the seats from the world position with the same pitch
 * ({@link SEAT_PITCH}).
 */
export const SEATS = {
  /** The width of one seat. */
  pitch: 0.55,
  /** The height of the top of the cushion above the tread. */
  cushion: 0.46,
  /** The height of the top of the backrest above the tread. */
  back: 1,
  /** The depth of the cushion, in front of the backrest. */
  depth: 0.5,
  /** The width of an aisle between two blocks of seats, in seats. */
  aisle: 3,
  /** The half width of the middle block, in seats. */
  middle: 5,
  /** The most seats of a part of a block of the stalls: a part has its own first row at the curved stage edge. */
  part: 6,
  /** The free width between the blocks and the balcony columns at the side wall, in meters. */
  wallAisle: 0.6,
  /**
   * The stalls: the free depth between the front edge of the stage and the first row, in meters,
   * and the free depth between the last row and the wall at the audience end.
   */
  stalls: { frontGap: 1.6, endGap: 2.4, pitch: 1.05 },
  /**
   * The red carpet of the stalls, in meters: its height above the floor, the free width between
   * its edge and the seats, and the free depth between the stage and the carpet in front of the
   * stage. The carpet in front of the stage ends this far before the first row.
   */
  carpet: { lift: 0.015, edge: 0.15, stageGap: 0.7, rowGap: 0.3 },
  /**
   * The arm rest of wood between two seats of a row, in meters: its width, the free depth at the
   * backrest and at the front of the cushion, and its height above the cushion.
   */
  arm: { width: 0.05, back: 0.08, front: 0.04, height: 0.17 },
  /**
   * The backrest of one seat, in meters: the free gap between two backrests, the rise of its
   * rounded top above its corners, its thickness, and the number of flat parts of the top.
   */
  backrest: { gap: 0.035, rise: 0.09, thickness: 0.07, steps: 8 },
} as const;

/** The width of one seat, for the shader. */
export const SEAT_PITCH = SEATS.pitch;

/** A block of seats of one row: the first and the last place across the row, in meters. */
type SeatBlock = readonly [number, number];

/**
 * Gives the blocks of seats across a room: a middle block, an aisle on each side of it, and a
 * side block between each aisle and the free strip along the wall. The edges lie on whole seats,
 * counted from the middle of the room, so that the shader draws whole seats.
 *
 * @param halfWidth The half width of the room, in meters.
 * @param balconyDepth The width along each side wall that the blocks leave free, in meters: the depth
 *   of the balconies, which have columns on the floor.
 * @returns The blocks, from the left. The side blocks have no seat when the room is narrow.
 */
export function seatBlocks(halfWidth: number, balconyDepth: number): readonly SeatBlock[] {
  const pitch = SEATS.pitch;
  const middle = SEATS.middle * pitch;
  const outer = Math.floor((halfWidth - balconyDepth - SEATS.wallAisle) / pitch) * pitch;
  const inner = middle + SEATS.aisle * pitch;
  const blocks: SeatBlock[] = [[-middle, middle]];
  if (outer - inner >= pitch) {
    blocks.unshift([-outer, -inner]);
    blocks.push([inner, outer]);
  }
  return blocks;
}

/**
 * Gives the width along a side wall that is free of seats on the floor: the depth of the deepest
 * balcony, whose columns stand there.
 *
 * @param room The plan.
 * @returns The width, in meters.
 */
function reserved(room: HallRoom): number {
  return Math.max(0, ...room.tiers.map((tier) => tier.depth));
}

/** A row of seats: where it stands, which way it faces, and the height of its tread. */
interface SeatRow {
  /** The x and z of the backrest line at the place 0 across the row. */
  readonly origin: readonly [number, number];
  /** The unit direction across the row, on the floor plan. */
  readonly across: readonly [number, number];
  /** The unit direction that the sitters face, on the floor plan. */
  readonly toward: readonly [number, number];
  /** The height of the tread under the row. */
  readonly base: number;
}

/** A point of a row: the place across the row, the distance toward the sitters, and the height. */
type RowPoint = (a: number, d: number, y: number) => Vec3;

/**
 * Adds a fan of triangles from a middle point to an outline. The local value is 1 at the middle
 * and 0 on the outline, so that the shader finds the frame near the outline.
 *
 * @param list The triangles of the shell.
 * @param middle The middle point.
 * @param outline The points of the outline, in order.
 * @param color The linear color.
 * @param kind The kind of the faces.
 * @param facing The direction that the faces turn to.
 */
function addFan(
  list: TriangleList,
  middle: Vec3,
  outline: readonly Vec3[],
  color: Rgb,
  kind: number,
  facing: Vec3,
): void {
  const anchor: [number, number] = [middle[0], middle[2]];
  for (const [i, a] of outline.entries()) {
    const b = outline[(i + 1) % outline.length] ?? a;
    const u: Vec3 = [a[0] - middle[0], a[1] - middle[1], a[2] - middle[2]];
    const v: Vec3 = [b[0] - middle[0], b[1] - middle[1], b[2] - middle[2]];
    const n: Vec3 = [
      u[1] * v[2] - u[2] * v[1],
      u[2] * v[0] - u[0] * v[2],
      u[0] * v[1] - u[1] * v[0],
    ];
    const turned = n[0] * facing[0] + n[1] * facing[1] + n[2] * facing[2] >= 0;
    list.add(turned ? [middle, a, b] : [middle, b, a], color, anchor, kind, [1, 0, 0]);
  }
}

/**
 * Adds the backrest of one seat: a slab of red velvet with a rounded top. Its front and its rear
 * are each a fan from its middle: the shader draws a frame of wood with a gilded bead near the
 * outline of the front, and a thin rim of wood with a gilded bead on the rear. The edge of the
 * slab is velvet.
 *
 * @param list The triangles of the shell.
 * @param at The points of the row.
 * @param middle The place of the middle of the seat across the row.
 * @param heights The height of the tread, of the cushion, and of the top of the backrest.
 * @param palette The colors.
 * @param front The direction that the sitters face.
 */
function addBackrest(
  list: TriangleList,
  at: RowPoint,
  middle: number,
  heights: readonly [base: number, cushion: number, top: number],
  palette: HallPalette,
  front: Vec3,
): void {
  const [base, cushion, top] = heights;
  const { gap, rise, thickness, steps } = SEATS.backrest;
  const half = (SEATS.pitch - gap) / 2;
  // The outline across the seat and in height, from the lower left corner around the top.
  const curve = (foot: number): [number, number][] => {
    const points: [number, number][] = [[middle + half, foot]];
    for (let i = 0; i <= steps; i++) {
      const t = 1 - (2 * i) / steps;
      points.push([middle + half * t, top - rise + rise * Math.sqrt(Math.max(0, 1 - t * t))]);
    }
    points.push([middle - half, foot]);
    return points;
  };
  const rear: Vec3 = [-front[0], 0, -front[2]];
  const face = curve(cushion).map(([a, y]) => at(a, 0, y));
  addFan(list, at(middle, 0, (cushion + top) / 2), face, palette.fabric, HALL_KIND.seat, front);
  const back = curve(base).map(([a, y]) => at(a, -thickness, y));
  addFan(
    list,
    at(middle, -thickness, (base + top) / 2),
    back,
    palette.fabric,
    HALL_KIND.seatBack,
    rear,
  );
  // The edge of the slab: the sides and the rounded top, in red velvet. Each part faces away from
  // the middle of the backrest.
  const edge = curve(cushion);
  const mid = at(middle, 0, (cushion + top) / 2);
  for (let i = 0; i + 1 < edge.length; i++) {
    const [a, ya] = edge[i] ?? [middle, top];
    const [b, yb] = edge[i + 1] ?? [middle, top];
    const from = at(a, 0, ya);
    const to = at(b, 0, yb);
    const away: Vec3 = [
      (from[0] + to[0]) / 2 - mid[0],
      (from[1] + to[1]) / 2 - mid[1],
      (from[2] + to[2]) / 2 - mid[2],
    ];
    addFacing(
      list,
      [from, to, at(b, -thickness, yb), at(a, -thickness, ya)],
      palette.fabric,
      HALL_KIND.velvet,
      away,
    );
  }
}

/**
 * Adds the seats of one row in the blocks: for each seat, a backrest with a rounded top; for each
 * block, the top of the cushion with its front, and the arm rests of wood.
 *
 * @param list The triangles of the shell.
 * @param row The row.
 * @param blocks The blocks of seats across the row.
 * @param palette The colors.
 */
export function addSeatRow(
  list: TriangleList,
  row: SeatRow,
  blocks: readonly SeatBlock[],
  palette: HallPalette,
): void {
  const { origin, across, toward, base } = row;
  const at = (a: number, d: number, y: number): Vec3 => [
    origin[0] + across[0] * a + toward[0] * d,
    y,
    origin[1] + across[1] * a + toward[1] * d,
  ];
  const front: Vec3 = [toward[0], 0, toward[1]];
  const up: Vec3 = [0, 1, 0];
  const cushion = base + SEATS.cushion;
  const top = base + SEATS.back;
  for (const [a0, a1] of blocks) {
    const seats = Math.round((a1 - a0) / SEATS.pitch);
    for (let k = 0; k < seats; k++) {
      addBackrest(list, at, a0 + (k + 0.5) * SEATS.pitch, [base, cushion, top], palette, front);
    }
    addFacing(
      list,
      [
        at(a0, 0, cushion),
        at(a1, 0, cushion),
        at(a1, SEATS.depth, cushion),
        at(a0, SEATS.depth, cushion),
      ],
      palette.fabric,
      HALL_KIND.seatTop,
      up,
    );
    addFacing(
      list,
      [
        at(a0, SEATS.depth, base + 0.12),
        at(a1, SEATS.depth, base + 0.12),
        at(a1, SEATS.depth, cushion),
        at(a0, SEATS.depth, cushion),
      ],
      palette.dark,
      HALL_KIND.underside,
      front,
    );
    // An arm rest of wood between two seats, and one at each end of the block.
    const arm = SEATS.arm;
    for (let k = 0; k <= seats; k++) {
      const place = a0 + k * SEATS.pitch;
      const from = at(place - arm.width / 2, arm.back, cushion);
      const to = at(place + arm.width / 2, SEATS.depth - arm.front, cushion + arm.height);
      addBox(
        list,
        [Math.min(from[0], to[0]), cushion, Math.min(from[2], to[2])],
        [Math.max(from[0], to[0]), cushion + arm.height, Math.max(from[2], to[2])],
        palette.wood,
        HALL_KIND.ornament,
        ['-y'],
      );
    }
  }
}

/**
 * Splits the blocks of the stalls into parts of at most {@link SEATS}.part seats. A part has the
 * same width, and its edges lie on whole seats, as the edges of a block.
 *
 * @param blocks The blocks across the room.
 * @returns The parts, from the left.
 */
function seatParts(blocks: readonly SeatBlock[]): readonly SeatBlock[] {
  return blocks.flatMap(([from, to]) => {
    const seats = Math.round((to - from) / SEATS.pitch);
    const count = Math.max(1, Math.ceil(seats / SEATS.part));
    return Array.from({ length: count }, (_, k): SeatBlock => {
      const a = from + Math.round((seats * k) / count) * SEATS.pitch;
      const b = from + Math.round((seats * (k + 1)) / count) * SEATS.pitch;
      return [a, b];
    });
  });
}

/**
 * Adds the stalls: flat rows of seats on the floor in front of the stage, with the blocks and the
 * aisles of {@link seatBlocks}. The seats face the stage. The rows stand on one grid from the wall
 * at the audience end, and each part of a block starts at the first row that keeps
 * {@link SEATS}.stalls.frontGap from the curved front edge of the stage, so the front of the
 * stalls follows the curve in steps.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addStalls(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { frontGap, endGap, pitch } = SEATS.stalls;
  const parts = seatParts(seatBlocks((room.x1 - room.x0) / 2, reserved(room)));
  const last = room.z1 - endGap;
  for (const part of parts) {
    // The edge of the stage is nearest to the seats at the place of the part nearest to the axis.
    const near = part[0] <= 0 && part[1] >= 0 ? 0 : Math.min(Math.abs(part[0]), Math.abs(part[1]));
    const first = frontZ(room.front, near) + frontGap + SEATS.depth;
    for (let z = last; z >= first - 1e-6; z -= pitch) {
      addSeatRow(
        list,
        { origin: [0, z], across: [1, 0], toward: [0, -1], base: room.floorY },
        [part],
        palette,
      );
    }
  }
}

/**
 * Adds a flat carpet on the floor. The height on the face runs across its short side, so that the
 * shader draws its border.
 *
 * @param list The triangles of the shell.
 * @param box The least x, the least z, the largest x, and the largest z, in meters.
 * @param y The height of the carpet.
 * @param palette The colors.
 */
function addCarpet(
  list: TriangleList,
  box: readonly [x0: number, z0: number, x1: number, z1: number],
  y: number,
  palette: HallPalette,
): void {
  const [x0, z0, x1, z1] = box;
  const acrossX = x1 - x0 <= z1 - z0;
  const corners: readonly [Vec3, Vec3, Vec3, Vec3] = acrossX
    ? [
        [x0, y, z0],
        [x0, y, z1],
        [x1, y, z1],
        [x1, y, z0],
      ]
    : [
        [x0, y, z0],
        [x1, y, z0],
        [x1, y, z1],
        [x0, y, z1],
      ];
  addFacing(list, corners, palette.fabric, HALL_KIND.carpet + FIXED_KIND, [0, 1, 0]);
}

/**
 * Adds the red carpets of the stalls: one in front of the stage, between the aisles, and one in
 * each aisle between two blocks, from the carpet in front to the last row.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addCarpets(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { lift, edge, stageGap, rowGap } = SEATS.carpet;
  const { frontGap, endGap } = SEATS.stalls;
  const blocks = seatBlocks((room.x1 - room.x0) / 2, reserved(room));
  // The carpet in front of the stage joins the aisles: it runs from the inner edge of the first
  // block to the inner edge of the last block, or across the only block of a narrow room.
  const wide = blocks.length > 1;
  const left = (wide ? blocks[0]?.[1] : blocks[0]?.[0]) ?? 0;
  const right = (wide ? blocks.at(-1)?.[0] : blocks[0]?.[1]) ?? 0;
  const y = room.floorY + lift;
  const front = room.front.apex + frontGap;
  const frontNear = room.front.apex + stageGap;
  const frontFar = front - rowGap;
  addCarpet(list, [left, frontNear, right, frontFar], y, palette);
  for (let k = 1; k < blocks.length; k++) {
    const from = blocks[k - 1]?.[1] ?? 0;
    const to = blocks[k]?.[0] ?? 0;
    addCarpet(list, [from + edge, frontFar, to - edge, room.z1 - endGap + rowGap], y, palette);
  }
}
