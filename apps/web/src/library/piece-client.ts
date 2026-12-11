import { PIECE_ID_PATTERN } from '@pawchestra/core/contract/api.ts';
import type { PieceDetail } from '@pawchestra/core/contract/api.ts';
import { ApiFailure, getPiece, getScore, pieceMidi } from './client.ts';
import { LIBRARY_TEXTS } from './texts.ts';

interface LinkedPiece {
  readonly detail: PieceDetail;
  readonly bytes: Uint8Array;
}

interface LinkFailure {
  /** True for 404; false when the server gave no answer. */
  readonly missing: boolean;
  readonly text: string;
}

/**
 * Loads the piece and MIDI bytes of `/m/<id>` in parallel (design 10.3, 10.10). Only this module
 * of the chunk `library` loads before the first frame of the piece.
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

/** Returns `null` for a head of the kind `midi` (design 11.6). */
export async function loadScoreText(id: string): Promise<string | null> {
  return (await getScore(id)).text;
}
