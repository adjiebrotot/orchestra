import type { Score } from '../score/types.ts';

/** A piece of a library for the stage (design 10.2, 10.3). */
export interface LibraryPiece {
  /** The id of the link. */
  readonly id: string;
  /** The title. */
  readonly title: string;
  /** The composer, or an empty text. */
  readonly composer: string;
  /** The public name of the owner that the title shows, or `null` for none. */
  readonly sharedBy: string | null;
  /** The MIDI bytes of the head. */
  readonly bytes: Uint8Array;
  /** The score of the bytes when the page built it already, or `null`. */
  readonly score: Score | null;
}
