import { createElement } from '../ui/dom.ts';
import type { LibraryTools } from './host.ts';

/**
 * The pairs of hues of the cover tiles, in degrees: the light corner and the dark corner. Each
 * pair stays near the warm colors of the hall, so that a list of tiles reads as one set.
 */
const COVER_HUES: readonly (readonly [number, number])[] = [
  [38, 18],
  [22, 352],
  [350, 312],
  [318, 268],
  [262, 222],
  [205, 172],
  [165, 96],
  [78, 40],
];

/**
 * Gives a small number from a text, the same number for the same text.
 *
 * @param text The text.
 * @returns A whole number from 0.
 */
function textHash(text: string): number {
  // FNV-1a mixes each character into all bits, so that near ids get far numbers.
  let hash = 0x811c9dc5;
  for (const char of text) {
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 0x01000193) >>> 0;
  }
  return hash >>> 8;
}

/**
 * Creates the cover tile of a row of the library or of "Discover" (design 10.2): a small square
 * with two colors that come from the id of the piece, so that each piece keeps its look. The
 * tile shows a note, and a play mark while the pointer is on its row. The row of the piece on
 * the stage puts the level meter into its tile. A screen reader skips the tile.
 *
 * @param id The id of the piece, or a fixed word for a row with no piece.
 * @param tools The functions of the first download.
 * @returns The tile.
 */
export function coverTile(id: string, tools: LibraryTools): HTMLElement {
  const tile = createElement('span', 'cover');
  tile.setAttribute('aria-hidden', 'true');
  const [light, dark] = COVER_HUES[textHash(id) % COVER_HUES.length] ?? [38, 18];
  tile.style.setProperty('--cover-light', String(light));
  tile.style.setProperty('--cover-dark', String(dark));
  tile.append(tools.icon('music', 'note'), tools.icon('play', 'go'));
  return tile;
}

/**
 * Creates an emblem (design 10.2): an icon in a gold disc with a soft light, at the top of a
 * dialog or of an empty list.
 *
 * @param icon The icon.
 * @returns The emblem.
 */
export function emblem(icon: SVGSVGElement): HTMLElement {
  const disc = createElement('span', 'emblem');
  disc.setAttribute('aria-hidden', 'true');
  disc.append(icon);
  return disc;
}
