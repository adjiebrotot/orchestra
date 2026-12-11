import { deskRowsOfSide, divideByWeights } from './desks.ts';
import { seatingFormOf } from './form.ts';
import { CHOIR_RISER, ROW_GEOMETRY, SEAT_ROOM, SOLOIST, STAGE_ROOM } from './geometry.ts';
import type { Placement, SeatGroup } from './groups.ts';
import { placementsOf, playersOfRow } from './groups.ts';
import {
  chamberOrderOf,
  completeRows,
  DEFAULT_SEATING_ROWS,
  groupsOfSection,
  isDeskSection,
} from './rows.ts';
import type { SeatingRows } from './rows.ts';
import type { Instrument, Orchestra, Seat, SeatingPlan, SeatingRow } from './types.ts';

interface Player extends Placement {
  /** The index of the seat. */
  readonly index: number;
  readonly partIndex: number;
  readonly playerIndex: number;
  readonly instrument: Instrument;
}

interface RowDraft {
  readonly players: readonly Player[];
  readonly desk: number | null;
  /** The player on the center line (0°) of the row, or `null` for a row centered as a group. */
  readonly center: Player | null;
}

interface RowArcs {
  /** The middle of each player, in meters along the arc from 0°. */
  readonly arcs: readonly number[];
  /** The largest distance of a row end from 0°, in meters along the arc. */
  readonly reach: number;
}

interface PlacedRows {
  readonly rows: readonly SeatingRow[];
  readonly seats: readonly Seat[];
}

/** Facing the audience (+z). */
export const AUDIENCE_FACING = Math.PI;

/**
 * The partner of a pianist in a recital: the offset from the middle of the case toward the tail
 * and toward the audience, in meters, and the turn from the audience to the pianist.
 */
const RECITAL_PARTNER = {
  side: 0.45,
  front: 1.6,
  turn: (25 * Math.PI) / 180,
} as const;

/**
 * Calculates where each player sits (design 4.2) with the standard room ({@link SEAT_ROOM}). The
 * scene then fits the real animals into the same rows. `seating` gives the rows of the panel
 * "Orchestra" (design 4.5).
 */
export function planSeating(
  orchestra: Orchestra,
  seating: SeatingRows = DEFAULT_SEATING_ROWS,
): SeatingPlan {
  const form = seatingFormOf(orchestra);
  const players = playersOf(orchestra);

  let placed: PlacedRows = { rows: [], seats: [] };
  if (form === 'solo' || form === 'recital') {
    placed = { rows: [], seats: frontSeats(players) };
  } else if (form === 'chamber') {
    const order = chamberOrderOf(seating).flatMap((group) =>
      players.filter((p) => p.group === group),
    );
    placed = placeRows(
      [{ players: order, desk: null, center: null }],
      ROW_GEOMETRY.chamberHalfSpan,
    );
  } else {
    const rows = placeRows(orchestraRows(players, seating), ROW_GEOMETRY.halfSpan);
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
 * Gives the rows from the front for the rows of the seating. The strings of a seating row put
 * their first desks in its first row and their other desks in rows of their own just behind it.
 * Only the desk rows of a front row that holds the violins split into the violins left of 0° and
 * the other strings right of it. With a continuo harpsichord, the double basses stand at its two
 * sides (`docs/reference/orchestra-seating.md`, section 5).
 */
function orchestraRows(players: readonly Player[], seating: SeatingRows): RowDraft[] {
  const inRows = players.filter((p) => p.area === 'row');
  const inGroup = (group: SeatGroup): Player[] => inRows.filter((p) => p.group === group);
  const hasContinuo = inRows.some((p) => p.group === 'continuo');
  const rows = completeRows(seating);
  const violinsFront = rows[0]?.includes('violin') ?? false;

  return rows
    .flatMap((sections, r): RowDraft[] => {
      const strings = sections.filter(isDeskSection);
      const left = strings.includes('violin')
        ? [inGroup('first-violin'), inGroup('second-violin')]
        : [];
      const right = strings.filter((s) => s !== 'violin').map((s) => inGroup(s));
      const deskRow = new Map([...deskRowsOfSide(left), ...deskRowsOfSide(right)]);
      const deskRows = Math.max(1, ...[...deskRow.values()].map((k) => k + 1));
      const groups = sections
        .flatMap(groupsOfSection)
        .flatMap((g): SeatGroup[] =>
          hasContinuo && g === 'contrabass'
            ? []
            : hasContinuo && g === 'continuo'
              ? ['contrabass', 'continuo', 'contrabass']
              : [g],
        );
      const split = r === 0 && violinsFront;

      return Array.from({ length: deskRows }, (_, k): RowDraft => {
        const row = playersOfRow(
          groups,
          inRows.filter((p) => (deskRow.has(p) ? deskRow.get(p) === k : k === 0)),
        );
        const center = split ? null : (row.find((p) => p.group === 'continuo') ?? null);
        return { players: row, desk: split ? k : null, center };
      });
    })
    .filter((row) => row.players.length > 0);
}

/**
 * Places rows on arcs around the podium center, from the front. Each side of a desk row sits in
 * the middle of its half of the arc. Other rows pack around their center player at 0° or as a
 * centered group.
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

/** In meters along the arc from 0°. */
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

/** `angle` 0 points to the back (-z), and negative angles are on the left. */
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

/** Seats the choir on the risers behind `radius` (design 4.5). */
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

/** Seats a solo player or a recital at the middle of the stage. */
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

function stageSizeOf(seats: readonly Seat[]): Pick<SeatingPlan, 'stageWidth' | 'stageDepth'> {
  const { podiumFromFront, margin, smallest } = STAGE_ROOM;
  const side = Math.max(0, ...seats.map((s) => Math.abs(s.position[0])));
  const back = Math.max(0, ...seats.map((s) => -s.position[2]));
  return {
    stageWidth: Math.max(smallest, 2 * (side + margin)),
    stageDepth: Math.max(smallest, podiumFromFront + back + margin),
  };
}

function levelRadius(base: number, level: number): number {
  return base + CHOIR_RISER.depth * level;
}

function roomOfPlayer(player: Player): number {
  return player.area === 'vocal-soloist' ? CHOIR_RISER.soloistRoom : SEAT_ROOM[player.instrument];
}

function roomOf(players: readonly Player[]): number {
  return players.reduce((sum, p) => sum + roomOfPlayer(p), 0);
}
