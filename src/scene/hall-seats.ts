import type { Vec3 } from '../models/tuples.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/**
 * The seats of the hall (design 4.5, hall): the size of one seat, and the plan of the stalls and
 * of the choir terrace. The sizes are in meters, because a seat has the size of a person at each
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
  /** The free width between the blocks and the balcony columns at the side wall, in meters. */
  wallAisle: 0.6,
  /**
   * The stalls: the free depth between the front edge of the stage and the first row, in meters,
   * and the free depth between the last row and the wall at the audience end.
   */
  stalls: { frontGap: 3, endGap: 2.4, pitch: 1.05 },
  /**
   * The choir terrace behind the stage: the number of rows, the rise of a row as a part of the
   * hall unit, the free depth between the stage and the first tread in meters, the free depth
   * between the last backrest and the wall, and the shortest depth of a row. The default view
   * sees the wall behind the stage only a little above the heads, so the rows of the terrace
   * fill the view behind the orchestra.
   */
  choir: { rows: 6, rise: 0.045, gap: 0.5, wallGap: 0.35, minPitch: 0.9 },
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

/**
 * Adds the seats of one row in the blocks: for each block, the front of the backrest, its back,
 * and the top of the cushion with its front. A seat back shows its cushion to the sitters.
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
  const rear: Vec3 = [-toward[0], 0, -toward[1]];
  const up: Vec3 = [0, 1, 0];
  const cushion = base + SEATS.cushion;
  const top = base + SEATS.back;
  for (const [a0, a1] of blocks) {
    addFacing(
      list,
      [at(a0, 0, cushion), at(a1, 0, cushion), at(a1, 0, top), at(a0, 0, top)],
      palette.fabric,
      HALL_KIND.seat,
      front,
    );
    addFacing(
      list,
      [at(a0, 0, base), at(a1, 0, base), at(a1, 0, top), at(a0, 0, top)],
      palette.fabric,
      HALL_KIND.seatBack,
      rear,
    );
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
  }
}

/**
 * Adds the stalls: flat rows of seats on the floor in front of the stage, with the blocks and the
 * aisles of {@link seatBlocks}. The seats face the stage.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addStalls(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { frontGap, endGap, pitch } = SEATS.stalls;
  const blocks = seatBlocks((room.x1 - room.x0) / 2, reserved(room));
  const first = room.stageHalf + frontGap + SEATS.depth;
  const last = room.z1 - endGap;
  for (let z = first; z <= last; z += pitch) {
    addSeatRow(
      list,
      { origin: [0, z], across: [1, 0], toward: [0, -1], base: room.floorY },
      blocks,
      palette,
    );
  }
}

/**
 * Adds the choir terrace behind the stage: rows of seats on treads that rise toward the wall, with
 * the blocks and the aisles of {@link seatBlocks}. The seats face the audience. The first tread is
 * at the height of the stage top, and each aisle has a runner and a lit riser.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addChoirTerrace(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { rows, rise, gap, wallGap, minPitch } = SEATS.choir;
  const halfWidth = (room.x1 - room.x0) / 2;
  const blocks = seatBlocks(halfWidth, reserved(room));
  const edge = -room.stageHalf - gap;
  const pitch = Math.max(minPitch, (edge - wallGap - room.z0) / rows);
  const step = rise * room.unit;
  const strips: SeatBlock[] = [];
  let from = -halfWidth;
  for (const [a0, a1] of blocks) {
    strips.push([from, a0], [a0, a1]);
    from = a1;
  }
  strips.push([from, halfWidth]);
  for (let k = 0; k < rows; k++) {
    const y = k * step;
    const lowY = k === 0 ? room.floorY : y - step;
    const front = edge - k * pitch;
    const back = front - pitch;
    // The tread is the floor of the row. The riser is the front of the tread. An aisle has a
    // red runner and a lit riser. Under a block of seats, the tread and the riser stay dark.
    for (const [index, [a0, a1]] of strips.entries()) {
      const aisle = index % 2 === 0;
      addFacing(
        list,
        [
          [a0, y, back],
          [a1, y, back],
          [a1, y, front],
          [a0, y, front],
        ],
        aisle ? palette.fabric : palette.dark,
        aisle ? HALL_KIND.tread : HALL_KIND.underside,
        [0, 1, 0],
      );
      addFacing(
        list,
        [
          [a0, lowY, front],
          [a1, lowY, front],
          [a1, y, front],
          [a0, y, front],
        ],
        aisle ? palette.wood : palette.dark,
        aisle ? HALL_KIND.riser : HALL_KIND.underside,
        [0, 0, 1],
      );
    }
    addSeatRow(
      list,
      { origin: [0, back], across: [1, 0], toward: [0, 1], base: y },
      blocks,
      palette,
    );
  }
}
