import type { SeatGroup } from './groups.ts';
import type { Instrument } from './types.ts';

/**
 * A section that sits in a row of the orchestra: each section except the choir, which stands on
 * the risers.
 */
export type RowSection = Exclude<Instrument, 'choir'>;

/**
 * The rows of the orchestra, from the front, with their sections from left to right (design 4.5,
 * seat geometry). The panel "Orchestra" changes them. A violin, viola, or cello section sits with
 * its first desk in its row and its other desks in rows of their own just behind it.
 */
export type SeatingRows = readonly (readonly RowSection[])[];

/**
 * The default rows: the American seating with the contrabasses in a line at the back. A keyboard
 * of the orchestra (the celesta, the harpsichord, or a piano that is not the soloist) sits at the
 * left of the harp, behind the violins, as in a professional orchestra.
 */
export const DEFAULT_SEATING_ROWS: SeatingRows = [
  ['violin', 'viola', 'cello'],
  ['piano', 'harp', 'flute', 'oboe'],
  ['horn', 'clarinet', 'bassoon', 'trumpet'],
  ['percussion', 'contrabass', 'timpani', 'trombone', 'tuba'],
];

/** Each section of the rows, in the order of the default rows. */
export const ROW_SECTIONS: readonly RowSection[] = DEFAULT_SEATING_ROWS.flat();

/** The most rows of the orchestra, before the choir. */
export const MAX_SEATING_ROWS = 6;

/** The sections that sit in desks of two players. */
const DESK_SECTIONS: ReadonlySet<RowSection> = new Set(['violin', 'viola', 'cello']);

/**
 * Gives the rows of the seating with each section once. A missing section joins the last row, so
 * each player has a row.
 *
 * @param rows The rows of the panel.
 * @returns The rows, with no empty row.
 */
export function completeRows(rows: SeatingRows): RowSection[][] {
  const seen = new Set<RowSection>();
  const out = rows.slice(0, MAX_SEATING_ROWS).map((row) =>
    row.filter((section) => {
      const fresh = ROW_SECTIONS.includes(section) && !seen.has(section);
      seen.add(section);
      return fresh;
    }),
  );
  const missing = ROW_SECTIONS.filter((section) => !seen.has(section));
  const kept = out.filter((row) => row.length > 0);
  if (missing.length > 0) {
    const last = kept.at(-1);
    if (last) {
      last.push(...missing);
    } else {
      kept.push(missing);
    }
  }
  return kept;
}

/** Finds if a section sits in desks of two players. */
export function isDeskSection(section: RowSection): boolean {
  return DESK_SECTIONS.has(section);
}

/**
 * Gives the seat groups of a section: the first and the second violins for the violins, and the
 * keyboard of the orchestra with the continuo harpsichord for the piano.
 */
export function groupsOfSection(section: RowSection): SeatGroup[] {
  if (section === 'violin') {
    return ['first-violin', 'second-violin'];
  }
  return section === 'piano' ? ['piano', 'continuo'] : [section];
}

/**
 * Gives the order of the players in the arc of a chamber group, from left to right (design 4.5,
 * seat geometry). A keyboard sits at the left end and faces along the arc, as a keyboard of the
 * orchestra does. The other players follow the order of the rows. Thus with the default rows, a
 * string quartet sits from the first violin on the left to the cello on the right, as the classic
 * quartet half circle.
 *
 * @param rows The rows of the seating.
 * @returns The seat groups, from left to right.
 */
export function chamberOrderOf(rows: SeatingRows): SeatGroup[] {
  const groups = completeRows(rows)
    .flat()
    .filter((section) => section !== 'piano')
    .flatMap(groupsOfSection);
  return ['piano', 'continuo', ...groups, 'choir'];
}
