import type { Instrument, Orchestra, SeatArea } from './types.ts';

/**
 * The group of a player in the rows: an instrument, the first or the second violins, or the
 * harpsichord of the continuo.
 */
export type SeatGroup = Instrument | 'first-violin' | 'second-violin' | 'continuo';

/** The string sections that sit in desk wedges, from left to right as the audience sees them. */
export const DESK_GROUPS = ['first-violin', 'second-violin', 'viola', 'cello'] as const;

/** A string section that sits in a desk wedge. */
export type DeskGroup = (typeof DESK_GROUPS)[number];

/**
 * The rows of the orchestra behind the desk rows of the strings, from the front, with their groups
 * from left to right (design 4.5, seat geometry). It is the American seating with the double
 * basses in a line at the back. A keyboard of the orchestra sits at the left of the harp, behind
 * the violins. The harpsichord of the continuo sits in the same row, between the double basses
 * ({@link backRowsOf}).
 */
export const BACK_ROWS: readonly (readonly SeatGroup[])[] = [
  ['piano', 'continuo', 'harp', 'flute', 'oboe'],
  ['horn', 'clarinet', 'bassoon', 'trumpet'],
  ['percussion', 'contrabass', 'timpani', 'trombone', 'tuba'],
];

/**
 * The order of the groups in the arc of a chamber group, from left to right (design 4.5, seat
 * geometry). A keyboard sits at the left end. A string quartet sits from the first violin on the
 * left to the cello on the right, as the classic quartet half circle.
 */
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

/** The area and the group of one player. */
export interface Placement {
  readonly area: SeatArea;
  readonly group: SeatGroup;
}

/**
 * Gives the back rows of an orchestra. With a harpsichord of the continuo, the double basses leave
 * the last row and stand at the two sides of the harpsichord, as the bass instruments of the plan
 * of Quantz (1752, `docs/reference/orchestra-seating.md`, section 5). The row lists them twice, and
 * {@link playersOfRow} splits them.
 *
 * @param hasContinuo True if a part plays the continuo.
 * @returns The rows, from the front.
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
 * Lists the players of a row from its groups, from left to right. A group that the row lists
 * twice splits its players: the first half, rounded up, at its first place, and the rest at its
 * second place.
 *
 * @param groups The groups of the row, from left to right.
 * @param players The players of the rows, each with its group.
 * @returns The players of the row.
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
 * Finds the area and the group of each part of an orchestra (design 4.2):
 *
 * - A part with the role `soloist` has the place of the soloist. A choir part with this role holds
 *   the vocal soloists.
 * - With no soloist part, player 0 of the first keyboard part that does not play the continuo has
 *   the place of the soloist, as a piano at the front left of the conductor.
 * - The first half of the violin parts, rounded up, are the first violins. The other violin parts
 *   are the second violins (`docs/reference/orchestra-seating.md`, section 4).
 * - Each other player sits in the group of its instrument.
 *
 * @param orchestra The parts.
 * @returns For each part, the placement of each of its players.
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
