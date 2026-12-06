import { PIECE_ID_PATTERN } from '@pawchestra/core/contract/api.ts';
import type { PieceDetail } from '@pawchestra/core/contract/api.ts';
import { ApiFailure, getPiece, getScore, pieceMidi } from './client.ts';
import { LIBRARY_TEXTS } from './texts.ts';

/** A piece of a link with its MIDI bytes. */
interface LinkedPiece {
  /** The facts of the piece for its reader. */
  readonly detail: PieceDetail;
  /** The MIDI bytes of the head. */
  readonly bytes: Uint8Array;
}

/** A link that opens no piece: its message (design 10.2). */
interface LinkFailure {
  /** True when no piece is at the link for this user (404). False when the server gave no answer. */
  readonly missing: boolean;
  /** The text of the message. */
  readonly text: string;
}

/**
 * Loads the piece of a link `/m/<id>` (design 10.3, 10.10): the piece and its MIDI bytes, in two
 * requests at the same time. Only this module of the chunk `library` loads before the first frame
 * of the piece. The session cookie goes with each request, so the owner also opens a private
 * piece. The page refuses an id that does not match `PIECE_ID_PATTERN` with no request.
 *
 * @param id The id of the path.
 * @returns The piece, or the failure with its message.
 */
export async function loadLinkedPiece(id: string): Promise<LinkedPiece | LinkFailure> {
  const missing = { missing: true, text: LIBRARY_TEXTS.missing };
  if (!PIECE_ID_PATTERN.test(id)) {
    return missing;
  }

  try {
    const [detail, bytes] = await Promise.all([getPiece(id), pieceMidi(id)]);
    return { detail, bytes };
  } catch (error) {
    if (error instanceof ApiFailure && error.code === 'not-found') {
      return missing;
    }
    console.error(error);
    return { missing: false, text: LIBRARY_TEXTS.serverFailed };
  }
}

/**
 * Loads the score text of the head of a piece for the sheet music (design 11.6).
 *
 * @param id The id.
 * @returns The text, or `null` for a head of the kind `midi`.
 * @throws ApiFailure when the request fails.
 */
export async function loadScoreText(id: string): Promise<string | null> {
  return (await getScore(id)).text;
}
