import { randomBytes } from 'node:crypto';

import {
  PIECE_ID_ALPHABET,
  PIECE_ID_LENGTH,
  PIECE_ID_PATTERN,
} from '@pawchestra/core/contract/api.ts';

/** The mask of the low 5 bits of a random byte, which give one character of an id. */
const CHAR_MASK = PIECE_ID_ALPHABET.length - 1;

/**
 * Makes a new piece id (design 10.3): 12 characters of the lower-case Crockford base 32
 * alphabet from the random source of the system. Each character takes the low 5 bits of one
 * random byte. 256 is a multiple of 32, so each character has the same chance.
 *
 * @returns The id, such as `7k2m9x4q8r1t`.
 */
export function newPieceId(): string {
  return Array.from(
    randomBytes(PIECE_ID_LENGTH),
    (byte) => PIECE_ID_ALPHABET[byte & CHAR_MASK],
  ).join('');
}

/**
 * Tells if a text is a piece id. A route refuses each other text before it queries (design 10.8).
 *
 * @param text The text of the path.
 * @returns True for a piece id.
 */
export function isPieceId(text: string): boolean {
  return PIECE_ID_PATTERN.test(text);
}
