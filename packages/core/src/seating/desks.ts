import { ROW_GEOMETRY } from './geometry.ts';

/** The players of a desk: two string players share one stand. */
export const DESK_SIZE = 2;

/** A player of a string section, as the desk rows need it. */
export interface DeskPlayer {
  readonly partIndex: number;
  readonly playerIndex: number;
}

/**
 * Splits the players of a string section into desks. Players 0 and 1 of a part share a stand, then
 * players 2 and 3. The last player of a part with an odd count has a desk alone.
 *
 * @param players The players of the section, in the order of the parts, then of the players.
 * @returns The desks, in the same order.
 */
export function desksOf<T extends DeskPlayer>(players: readonly T[]): T[][] {
  const desks: T[][] = [];
  for (const player of players) {
    const last = desks.at(-1);
    const head = last?.[0];
    const partner =
      head?.partIndex === player.partIndex &&
      Math.floor(head.playerIndex / DESK_SIZE) === Math.floor(player.playerIndex / DESK_SIZE);
    if (last && partner) {
      last.push(player);
    } else {
      desks.push([player]);
    }
  }
  return desks;
}

/**
 * The number of desks that the arc of one side of a desk row holds at the radius of the row:
 * `halfSpan × (firstRowRadius + row × rowStep) / seatArc` players, in whole desks, and at least one
 * desk.
 *
 * @param row The desk row, from 0 at the front.
 * @returns The number of desks.
 */
export function desksInRow(row: number): number {
  const { firstRowRadius, rowStep, halfSpan, seatArc } = ROW_GEOMETRY;
  const players = (halfSpan * (firstRowRadius + row * rowStep)) / seatArc;
  return Math.max(1, Math.floor(players / DESK_SIZE));
}

/**
 * Divides a whole number in proportion to weights, by the largest remainder. Of two equal
 * remainders, the first wins.
 *
 * @param total The number to divide.
 * @param weights The weights. Their sum is more than 0.
 * @returns The parts, which add up to `total`.
 */
export function divideByWeights(total: number, weights: readonly number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (total * w) / sum);
  const parts = exact.map((e) => Math.floor(e));
  const order = exact
    .map((e, i) => ({ rest: e - Math.floor(e), i }))
    .toSorted((a, b) => b.rest - a.rest || a.i - b.i);

  let left = total - parts.reduce((a, b) => a + b, 0);
  for (const { i } of order) {
    if (left <= 0) {
      break;
    }
    parts[i] = (parts[i] ?? 0) + 1;
    left--;
  }
  return parts;
}

/**
 * Gives the desk rows of the string sections of one side of 0 (design 4.2), as the wedges of a
 * real orchestra (`docs/reference/orchestra-seating.md`):
 *
 * - The first desk of each section sits in desk row 0, next to the podium.
 * - The other desks fill the desk rows behind it, from the front. They use the fewest rows whose
 *   arcs hold them ({@link desksInRow}), and each row takes a share in proportion to its arc.
 * - In each row, each section with desks left gets one desk, so a small section forms a line of
 *   desks from the front to the back. The rest of the row goes to the sections in proportion to
 *   their desks left.
 *
 * Thus the desks of the first part of a section sit in front of the desks of its later parts.
 *
 * @param sections The players of each section of the side, from left to right, in the order of
 *   the parts, then of the players.
 * @returns The desk row of each player.
 */
export function deskRowsOfSide<T extends DeskPlayer>(
  sections: readonly (readonly T[])[],
): Map<T, number> {
  const rows = new Map<T, number>();
  const put = (desk: readonly T[], row: number): void => {
    for (const player of desk) {
      rows.set(player, row);
    }
  };

  const left = sections.map((players) => desksOf(players)).filter((desks) => desks.length > 0);
  for (const desks of left) {
    const first = desks.shift();
    if (first) {
      put(first, 0);
    }
  }

  const total = left.reduce((sum, desks) => sum + desks.length, 0);
  let count = 0;
  let room = 0;
  while (room < total) {
    count++;
    room += desksInRow(count);
  }
  const shares = divideByWeights(
    total,
    Array.from({ length: count }, (_, k) => desksInRow(k + 1)),
  );

  for (let row = 1; left.some((desks) => desks.length > 0); row++) {
    const open = left.filter((desks) => desks.length > 0);
    for (const desks of open) {
      const desk = desks.shift();
      if (desk) {
        put(desk, row);
      }
    }
    const rest = (shares[row - 1] ?? 0) - open.length;
    const weights = open.map((desks) => desks.length);
    if (rest > 0 && weights.some((w) => w > 0)) {
      const parts = divideByWeights(rest, weights);
      open.forEach((desks, i) => {
        for (const desk of desks.splice(0, parts[i] ?? 0)) {
          put(desk, row);
        }
      });
    }
  }
  return rows;
}
