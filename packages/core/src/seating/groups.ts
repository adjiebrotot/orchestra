import type { Instrument, Orchestra, SeatArea } from './types.ts';

export type SeatGroup = Instrument | 'first-violin' | 'second-violin' | 'continuo';

/** From left to right as the audience sees them. */
export const DESK_GROUPS = ['first-violin', 'second-violin', 'viola', 'cello'] as const;

export type DeskGroup = (typeof DESK_GROUPS)[number];

/**
 * The rows behind the desk rows of the strings, from the front and from left to right (design 4.5,
 * American seating).
 */
export const BACK_ROWS: readonly (readonly SeatGroup[])[] = [
  ['piano', 'continuo', 'harp', 'flute', 'oboe'],
  ['horn', 'clarinet', 'bassoon', 'trumpet'],
  ['percussion', 'contrabass', 'timpani', 'trombone', 'tuba'],
];

/** From left to right in the arc of a chamber group (design 4.5). */
export const CHAMBER_ORDER: readonly SeatGroup[] = [
  'piano',
  'continuo',
  'first-violin',
  'second-violin',
  'viola',
  'cello',
  'harp',
  'flute',
  'oboe',
  'horn',
  'clarinet',
  'bassoon',
  'trumpet',
  'percussion',
  'contrabass',
  'timpani',
  'trombone',
  'tuba',
  'choir',
];

export interface Placement {
  readonly area: SeatArea;
  readonly group: SeatGroup;
}

/**
 * Gives the back rows from the front. With a continuo harpsichord, the double basses stand at its
 * two sides, as in the plan of Quantz (1752, `docs/reference/orchestra-seating.md`, section 5).
 * The row lists them twice, and {@link playersOfRow} splits them.
 */
export function backRowsOf(hasContinuo: boolean): readonly (readonly SeatGroup[])[] {
  if (!hasContinuo) {
    return BACK_ROWS;
  }
  return BACK_ROWS.map((row) =>
    row.flatMap((g): SeatGroup[] =>
      g === 'contrabass' ? [] : g === 'continuo' ? ['contrabass', 'continuo', 'contrabass'] : [g],
    ),
  );
}

/**
 * Lists the players of a row from left to right. A group that the row lists twice puts the first
 * half, rounded up, at its first place and the rest at its second place.
 */
export function playersOfRow<T extends { readonly group: SeatGroup }>(
  groups: readonly SeatGroup[],
  players: readonly T[],
): T[] {
  const taken = new Map<SeatGroup, number>();
  return groups.flatMap((group) => {
    const all = players.filter((p) => p.group === group);
    const places = groups.filter((g) => g === group).length;
    const start = taken.get(group) ?? 0;
    const size = start === 0 && places > 1 ? Math.ceil(all.length / places) : all.length - start;
    taken.set(group, start + size);
    return all.slice(start, start + size);
  });
}

/**
 * Finds the placement of each player (design 4.2). With no soloist part, player 0 of the first
 * non-continuo keyboard takes the soloist place. The first half of the violin parts, rounded up,
 * are the first violins (`docs/reference/orchestra-seating.md`, section 4).
 */
export function placementsOf(orchestra: Orchestra): Placement[][] {
  const { parts } = orchestra;
  const isSolo = (i: number): boolean => parts[i]?.role === 'soloist';
  const hasSoloist = parts.some((p, i) => p.instrument !== 'choir' && isSolo(i));
  const soloKeyboard = hasSoloist
    ? -1
    : parts.findIndex(
        (p) => p.instrument === 'piano' && p.role !== 'continuo' && p.playerCount > 0,
      );
  const violins = parts.flatMap((p, i) => (p.instrument === 'violin' && !isSolo(i) ? [i] : []));
  const firstViolins = new Set(violins.slice(0, Math.ceil(violins.length / 2)));

  return parts.map((part, i) =>
    Array.from({ length: part.playerCount }, (_, player): Placement => {
      if (part.instrument === 'choir') {
        return { area: isSolo(i) ? 'vocal-soloist' : 'choir', group: 'choir' };
      }
      if (isSolo(i) || (i === soloKeyboard && player === 0)) {
        return { area: 'soloist', group: part.instrument };
      }
      if (part.instrument === 'violin') {
        return { area: 'row', group: firstViolins.has(i) ? 'first-violin' : 'second-violin' };
      }
      if (part.role === 'continuo' && part.instrument === 'piano') {
        return { area: 'row', group: 'continuo' };
      }
      return { area: 'row', group: part.instrument };
    }),
  );
}
