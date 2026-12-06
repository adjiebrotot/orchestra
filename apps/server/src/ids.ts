import { randomBytes } from 'node:crypto';

import {
  PIECE_ID_ALPHABET,
  PIECE_ID_LENGTH,
  PIECE_ID_PATTERN,
} from '@pawchestra/core/contract/api.ts';

const CHAR_MASK = PIECE_ID_ALPHABET.length - 1;

/**
 * Makes a new piece id (design 10.3). 256 is a multiple of 32, so each character has the same
 * chance.
 */
export function newPieceId(): string {
  return Array.from(
    randomBytes(PIECE_ID_LENGTH),
    (byte) => PIECE_ID_ALPHABET[byte & CHAR_MASK],
  ).join('');
}

/** A route refuses each other text before it queries (design 10.8). */
export function isPieceId(text: string): boolean {
  return PIECE_ID_PATTERN.test(text);
}
