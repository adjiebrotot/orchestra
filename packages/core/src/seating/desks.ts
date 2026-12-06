import { ROW_GEOMETRY } from './geometry.ts';

/** Two string players share one stand. */
export const DESK_SIZE = 2;

export interface DeskPlayer {
  readonly partIndex: number;
  readonly playerIndex: number;
}

/** Splits the players of a string section (in part, then player order) into desks. */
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

/** The number of desks that fit in one side of desk row `row` (from 0 at the front). */
export function desksInRow(row: number): number {
  const { firstRowRadius, rowStep, halfSpan, seatArc } = ROW_GEOMETRY;
  const players = (halfSpan * (firstRowRadius + row * rowStep)) / seatArc;
  return Math.max(1, Math.floor(players / DESK_SIZE));
}

/**
 * Divides `total` in proportion to `weights` (whose sum is more than 0) by the largest remainder.
 * Of two equal remainders, the first wins.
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
 * Gives the desk row of each player of the string sections on one side of 0 (design 4.2,
 * `docs/reference/orchestra-seating.md`). The first desk of each section sits in row 0, and each
 * back row gives one desk to each section with desks left before splitting the rest by proportion.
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
