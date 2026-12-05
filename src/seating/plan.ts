import { deskRowsOfSide, divideByWeights } from './desks.ts';
import { seatingFormOf } from './form.ts';
import { CHOIR_RISER, ROW_GEOMETRY, SEAT_ROOM, SOLOIST, STAGE_ROOM } from './geometry.ts';
import type { Placement, SeatGroup } from './groups.ts';
import { backRowsOf, CHAMBER_ORDER, DESK_GROUPS, placementsOf, playersOfRow } from './groups.ts';
import type { Instrument, Orchestra, Seat, SeatingPlan, SeatingRow } from './types.ts';

/** One player of the orchestra, with its placement. The index is the index of its seat. */
interface Player extends Placement {
  readonly index: number;
  readonly partIndex: number;
  readonly playerIndex: number;
  readonly instrument: Instrument;
}

/** A row before the plan gives it a radius: its players from left to right. */
interface RowDraft {
  readonly players: readonly Player[];
  readonly desk: number | null;
  /** The player on the center line (0°) of the row, or `null` for a row centered as a group. */
  readonly center: Player | null;
}

/** The arc positions of the players of a row. */
interface RowArcs {
  /** The arc position of the middle of each player, in meters along the arc from 0°. */
  readonly arcs: readonly number[];
  /** The largest distance of a row end from 0°, in meters along the arc. */
  readonly reach: number;
}

/** The rows of a plan and the seats of their players. */
interface PlacedRows {
  readonly rows: readonly SeatingRow[];
  readonly seats: readonly Seat[];
}

/** The facing of a player that faces the audience (+z). */
const AUDIENCE_FACING = Math.PI;

/**
 * The partner of a pianist in a recital: its distance from the middle of the case toward the tail
 * and toward the audience, in meters, and its turn from the audience to the pianist (25°).
 */
const RECITAL_PARTNER = {
  side: 0.45,
  front: 1.6,
  turn: (25 * Math.PI) / 180,
} as const;

/**
 * Calculates where each player of an orchestra sits (design 4.2, seating plan). The plan uses the
 * standard room of each instrument ({@link SEAT_ROOM}). The scene then fits the real animals into
 * the same rows.
 *
 * @param orchestra The parts and their player counts.
 * @returns The plan: the form, the rows, one seat for each player, and the stage size.
 */
export function planSeating(orchestra: Orchestra): SeatingPlan {
  const form = seatingFormOf(orchestra);
  const players = playersOf(orchestra);

  let placed: PlacedRows = { rows: [], seats: [] };
  if (form === 'solo' || form === 'recital') {
    placed = { rows: [], seats: frontSeats(players) };
  } else if (form === 'chamber') {
    const order = CHAMBER_ORDER.flatMap((group) => players.filter((p) => p.group === group));
    placed = placeRows(
      [{ players: order, desk: null, center: null }],
      ROW_GEOMETRY.chamberHalfSpan,
    );
  } else {
    const rows = placeRows(orchestraRows(players), ROW_GEOMETRY.halfSpan);
    const last = rows.rows.at(-1)?.radius ?? ROW_GEOMETRY.firstRowRadius - ROW_GEOMETRY.rowStep;
    placed = {
      rows: rows.rows,
      seats: [
        ...rows.seats,
        ...soloistSeats(players),
        ...choirSeats(players, last + ROW_GEOMETRY.rowStep),
      ],
    };
  }

  const seats = placed.seats.toSorted(
    (a, b) => a.partIndex - b.partIndex || a.playerIndex - b.playerIndex,
  );
  return { form, rows: placed.rows, seats, ...stageSizeOf(seats) };
}

/**
 * Lists the players of an orchestra with their placements.
 *
 * @param orchestra The parts.
 * @returns The players, in the order of the parts, then of the players.
 */
function playersOf(orchestra: Orchestra): Player[] {
  const placements = placementsOf(orchestra);
  const players: Player[] = [];
  orchestra.parts.forEach((part, partIndex) => {
    for (const [playerIndex, placement] of (placements[partIndex] ?? []).entries()) {
      players.push({
        ...placement,
        index: players.length,
        partIndex,
        playerIndex,
        instrument: part.instrument,
      });
    }
  });
  return players;
}

/**
 * Gives the rows of an orchestra: the desk rows of the strings, then the back rows.
 *
 * @param players All players.
 * @returns The rows from the front. A row with no players is not in the list.
 */
function orchestraRows(players: readonly Player[]): RowDraft[] {
  const inRows = players.filter((p) => p.area === 'row');
  const inGroup = (group: SeatGroup): Player[] => inRows.filter((p) => p.group === group);
  const deskRow = new Map([
    ...deskRowsOfSide([inGroup('first-violin'), inGroup('second-violin')]),
    ...deskRowsOfSide([inGroup('viola'), inGroup('cello')]),
  ]);
  const deskRows = Math.max(0, ...[...deskRow.values()].map((k) => k + 1));

  const desks = Array.from({ length: deskRows }, (_, k): RowDraft => ({
    players: DESK_GROUPS.flatMap((group) => inGroup(group).filter((p) => deskRow.get(p) === k)),
    desk: k,
    center: null,
  }));
  const back = backRowsOf(inRows.some((p) => p.group === 'continuo')).map((groups): RowDraft => {
    const row = playersOfRow(groups, inRows);
    return { players: row, desk: null, center: row.find((p) => p.group === 'continuo') ?? null };
  });
  return [...desks, ...back].filter((row) => row.players.length > 0);
}

/**
 * Places rows on arcs around the podium center, from the front. A row is at least one row step
 * behind the row in front of it, and it moves back until its players fit in its arc with their
 * standard room. Each side of a desk row sits in the middle of its half of the arc: the violins on
 * the left, the violas and the cellos on the right. The players of another row sit next to each
 * other, in the middle of the arc, or around its center player at 0° ({@link backRowArcs}).
 *
 * @param drafts The rows, from the front.
 * @param halfSpan The largest angle of a player from the middle of the arc.
 * @returns The rows and the seats of their players.
 */
function placeRows(drafts: readonly RowDraft[], halfSpan: number): PlacedRows {
  const rows: SeatingRow[] = [];
  const seats: Seat[] = [];
  let radius = ROW_GEOMETRY.firstRowRadius - ROW_GEOMETRY.rowStep;

  for (const draft of drafts) {
    const row = rows.length;
    const center = draft.center ? draft.center.index : null;
    if (draft.desk === null) {
      const { arcs, reach } = backRowArcs(draft.players, draft.center);
      radius = Math.max(radius + ROW_GEOMETRY.rowStep, reach / halfSpan);
      const at = radius;
      seats.push(...draft.players.map((p, i) => seatOf(p, row, 0, at, (arcs[i] ?? 0) / at)));
      rows.push({
        seats: draft.players.map((p) => p.index),
        desk: null,
        radius,
        centerSeat: center,
      });
      continue;
    }
    const isLeft = (p: Player): boolean =>
      p.group === 'first-violin' || p.group === 'second-violin';
    const sides = [
      { players: draft.players.filter(isLeft), middle: -halfSpan / 2, span: halfSpan },
      {
        players: draft.players.filter((p) => !isLeft(p)),
        middle: halfSpan / 2,
        span: halfSpan,
      },
    ];
    radius = Math.max(
      radius + ROW_GEOMETRY.rowStep,
      ...sides.map((side) => roomOf(side.players) / side.span),
    );
    for (const side of sides) {
      seats.push(...arcSeats(side.players, row, 0, radius, side.middle));
    }
    rows.push({
      seats: draft.players.map((p) => p.index),
      desk: draft.desk,
      radius,
      centerSeat: null,
    });
  }
  return { rows, seats };
}

/**
 * Gives the arc positions of the players of a back row, in meters along the arc from 0°. The
 * players sit next to each other with their standard room. With a center player, it sits at 0°,
 * and the players at its left and at its right pack outward from it. Else the row is centered as
 * a group.
 *
 * @param players The players, from left to right.
 * @param center The player at 0°, or `null`.
 * @returns The arc position of the middle of each player, and the largest distance of a row end
 *   from 0°.
 */
function backRowArcs(players: readonly Player[], center: Player | null): RowArcs {
  const at = center ? players.indexOf(center) : -1;
  const arcs = players.map(() => 0);
  if (!center || at < 0) {
    let along = -roomOf(players) / 2;
    players.forEach((p, i) => {
      arcs[i] = along + roomOfPlayer(p) / 2;
      along += roomOfPlayer(p);
    });
    return { arcs, reach: roomOf(players) / 2 };
  }

  let left = -roomOfPlayer(center) / 2;
  for (let i = at - 1; i >= 0; i--) {
    const p = players[i];
    if (p) {
      arcs[i] = left - roomOfPlayer(p) / 2;
      left -= roomOfPlayer(p);
    }
  }
  let right = roomOfPlayer(center) / 2;
  for (let i = at + 1; i < players.length; i++) {
    const p = players[i];
    if (p) {
      arcs[i] = right + roomOfPlayer(p) / 2;
      right += roomOfPlayer(p);
    }
  }
  return { arcs, reach: Math.max(-left, right) };
}

/**
 * Seats players next to each other on an arc around the podium center. Each player takes the
 * standard room of its instrument along the arc, and the group is centered on an angle.
 *
 * @param players The players, from left to right.
 * @param row The index of the row, or `null` for a seat outside the rows.
 * @param riser The riser level.
 * @param radius The radius of the arc.
 * @param middle The angle of the middle of the group.
 * @returns The seats.
 */
function arcSeats(
  players: readonly Player[],
  row: number | null,
  riser: number,
  radius: number,
  middle: number,
): Seat[] {
  let along = -roomOf(players) / 2;
  return players.map((player) => {
    const room = roomOfPlayer(player);
    const angle = middle + (along + room / 2) / radius;
    along += room;
    return seatOf(player, row, riser, radius, angle);
  });
}

/**
 * Seats one player on an arc around the podium center. The player faces the podium center.
 *
 * @param player The player.
 * @param row The index of the row, or `null` for a seat outside the rows.
 * @param riser The riser level.
 * @param radius The radius of the arc.
 * @param angle The angle of the seat. 0 points to the back, and negative angles are on the left.
 * @returns The seat.
 */
function seatOf(
  player: Player,
  row: number | null,
  riser: number,
  radius: number,
  angle: number,
): Seat {
  return {
    partIndex: player.partIndex,
    playerIndex: player.playerIndex,
    area: player.area,
    row,
    riser,
    position: [radius * Math.sin(angle), 0, -radius * Math.cos(angle)],
    facing: Math.PI - angle,
  };
}

/**
 * Seats the soloists of an orchestra at the place of the soloist, at the front left of the podium.
 *
 * @param players All players.
 * @returns The seats of the soloists.
 */
function soloistSeats(players: readonly Player[]): Seat[] {
  const [x, z] = SOLOIST.place;
  return players
    .filter((p) => p.area === 'soloist')
    .map((p) => ({
      partIndex: p.partIndex,
      playerIndex: p.playerIndex,
      area: p.area,
      row: null,
      riser: 0,
      position: [x, 0, z],
      facing: SOLOIST.facing,
    }));
}

/**
 * Seats the choir on the risers behind the last row (design 4.5, seat geometry). The vocal
 * soloists stand alone on the lowest level. The singers use the fewest levels whose arcs hold
 * them, and a larger arc holds more singers. If even all levels do not hold them, the risers move
 * back.
 *
 * @param players All players.
 * @param radius The smallest radius of the lowest level.
 * @returns The seats of the singers.
 */
function choirSeats(players: readonly Player[], radius: number): Seat[] {
  const soloists = players.filter((p) => p.area === 'vocal-soloist');
  const singers = players.filter((p) => p.area === 'choir');
  if (soloists.length === 0 && singers.length === 0) {
    return [];
  }

  const first = soloists.length > 0 ? 1 : 0;
  const fits = (levels: Player[][], base: number): boolean =>
    levels.every((level, k) => roomOf(level) <= 2 * ROW_GEOMETRY.halfSpan * levelRadius(base, k));
  const levelsOf = (count: number): Player[][] => {
    const sizes = divideByWeights(
      singers.length,
      Array.from({ length: count }, (_, k) => levelRadius(radius, first + k)),
    );
    let next = 0;
    const levels = sizes.map((size) => {
      const level = singers.slice(next, next + size);
      next += size;
      return level;
    });
    return soloists.length > 0 ? [soloists, ...levels] : levels;
  };

  const most = Math.max(1, Math.min(CHOIR_RISER.levels - first, singers.length));
  let levels = levelsOf(most);
  for (let count = 1; count < most; count++) {
    if (fits(levelsOf(count), radius)) {
      levels = levelsOf(count);
      break;
    }
  }
  let base = radius;
  while (!fits(levels, base)) {
    base += CHOIR_RISER.depth;
  }
  return levels.flatMap((level, k) => arcSeats(level, null, k + 1, levelRadius(base, k), 0));
}

/**
 * Seats a player alone or a recital at the middle of the stage, where the first row of an
 * orchestra sits. A pianist sits at the middle. The partner of a pianist stands in front of the
 * curved side of the case and turns to the pianist.
 *
 * @param players The players: one, or a pianist and a partner.
 * @returns The seats.
 */
function frontSeats(players: readonly Player[]): Seat[] {
  const z = -ROW_GEOMETRY.firstRowRadius;
  const hasPianist = players.length > 1 && players.some((p) => p.instrument === 'piano');
  return players.map((p) => {
    const partner = hasPianist && p.instrument !== 'piano';
    return {
      partIndex: p.partIndex,
      playerIndex: p.playerIndex,
      area: p.area,
      row: null,
      riser: 0,
      position: partner ? [RECITAL_PARTNER.side, 0, z + RECITAL_PARTNER.front] : [0, 0, z],
      facing: partner ? AUDIENCE_FACING - RECITAL_PARTNER.turn : AUDIENCE_FACING,
    };
  });
}

/**
 * Calculates the stage that holds the seats: the podium center stands
 * `STAGE_ROOM.podiumFromFront` behind the front edge, and each seat keeps the margin from the
 * sides and the back.
 *
 * @param seats The seats.
 * @returns The width and the depth of the stage.
 */
function stageSizeOf(seats: readonly Seat[]): Pick<SeatingPlan, 'stageWidth' | 'stageDepth'> {
  const { podiumFromFront, margin, smallest } = STAGE_ROOM;
  const side = Math.max(0, ...seats.map((s) => Math.abs(s.position[0])));
  const back = Math.max(0, ...seats.map((s) => -s.position[2]));
  return {
    stageWidth: Math.max(smallest, 2 * (side + margin)),
    stageDepth: Math.max(smallest, podiumFromFront + back + margin),
  };
}

/**
 * Gives the radius of a level of the choir risers.
 *
 * @param base The radius of the lowest level.
 * @param level The level, from 0 at the front.
 * @returns The radius.
 */
function levelRadius(base: number, level: number): number {
  return base + CHOIR_RISER.depth * level;
}

/**
 * Gives the standard room of a player along its arc.
 *
 * @param player The player.
 * @returns The room, in meters.
 */
function roomOfPlayer(player: Player): number {
  return player.area === 'vocal-soloist' ? CHOIR_RISER.soloistRoom : SEAT_ROOM[player.instrument];
}

/**
 * Adds up the standard room of players along their arc.
 *
 * @param players The players.
 * @returns The room, in meters.
 */
function roomOf(players: readonly Player[]): number {
  return players.reduce((sum, p) => sum + roomOfPlayer(p), 0);
}
