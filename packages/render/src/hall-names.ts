import { CanvasTexture, DataTexture, LinearMipmapLinearFilter, Vector4 } from 'three';
import type { Texture } from 'three';

import type { HallRoom } from './hall-room.ts';

/**
 * The names of the composers in the frieze of the hall (design 4.5, hall), in the order of the
 * bays: the slat walls take the first names, then the two side walls take a name each in turn from
 * the stage to the audience end, and the wall at the audience end takes the last names. In Boston,
 * the name of Beethoven stands over the stage, so his name comes first, nearest to the stage.
 */
export const COMPOSERS = [
  'BEETHOVEN',
  'MOZART',
  'BACH',
  'HAYDN',
  'HANDEL',
  'SCHUBERT',
  'BRAHMS',
  'MENDELSSOHN',
  'SCHUMANN',
  'CHOPIN',
  'LISZT',
  'WAGNER',
  'VERDI',
  'TCHAIKOVSKY',
  'DVOŘÁK',
  'BERLIOZ',
  'GLUCK',
  'WEBER',
  'ROSSINI',
  'BRUCKNER',
] as const;

/**
 * The atlas of the names: one cell for each name, in one column. The app draws the glyphs into a
 * canvas at run time with the fonts of the platform, so the download does not grow.
 */
export const NAME_ATLAS = {
  /** The width and the height of a cell, in pixels. Their ratio is the ratio of a tablet. */
  cell: [512, 64],
  /** The height of the capitals, as a part of the height of a cell. */
  size: 0.62,
  /** The space between two letters, as a part of the size. */
  spacing: 0.14,
  /** The most width of a name, as a part of the width of a cell. A longer name is narrowed. */
  fill: 0.9,
  /**
   * The fonts, from the first choice: classical serif capitals, as the letters cut in stone, and
   * the common serif fonts of each platform after them.
   */
  fonts: [
    'Cinzel',
    'Trajan Pro',
    'Trajan',
    'Big Caslon',
    'Baskerville',
    'Palatino Linotype',
    'Palatino',
    'Book Antiqua',
    'Times New Roman',
    'Georgia',
    'serif',
  ],
} as const;

/** The uniforms of the shell shader for the names in the frieze. */
export interface NameUniforms {
  /** The atlas of the names: the letters are in the alpha channel. */
  readonly uNames: { value: Texture };
  /**
   * The number of names, the ratio of the width to the height of a cell, the number of bays of a
   * side wall, and 1 when the atlas holds the names (0 for the empty atlas without a canvas).
   */
  readonly uNameGrid: { value: Vector4 };
}

/** The atlas, drawn once and kept, because it does not depend on the room. */
let atlas: Texture | undefined;

/**
 * Draws the names into a canvas: white capitals on a clear ground, one name in the middle of each
 * cell.
 *
 * @returns The texture, or undefined where the platform has no canvas.
 */
function drawNames(): Texture | undefined {
  const [width, height] = NAME_ATLAS.cell;
  const rows = COMPOSERS.length;
  const canvas =
    typeof document === 'undefined'
      ? typeof OffscreenCanvas === 'undefined'
        ? undefined
        : new OffscreenCanvas(width, height * rows)
      : Object.assign(document.createElement('canvas'), { width, height: height * rows });
  const context = canvas?.getContext('2d');
  if (!canvas || !context) {
    return undefined;
  }
  const size = Math.round(height * NAME_ATLAS.size);
  const family = NAME_ATLAS.fonts.map((font) => (font === 'serif' ? font : `"${font}"`)).join(', ');
  context.font = `600 ${size}px ${family}`;
  context.letterSpacing = `${Math.round(size * NAME_ATLAS.spacing)}px`;
  context.textAlign = 'center';
  context.textBaseline = 'middle';
  context.fillStyle = '#ffffff';
  for (const [row, name] of COMPOSERS.entries()) {
    const wide = context.measureText(name).width;
    const squeeze = Math.min(1, (width * NAME_ATLAS.fill) / Math.max(wide, 1));
    context.setTransform(squeeze, 0, 0, 1, width / 2, (row + 0.5) * height);
    context.fillText(name, 0, 0);
  }
  const texture = new CanvasTexture(canvas);
  texture.minFilter = LinearMipmapLinearFilter;
  texture.anisotropy = 4;
  return texture;
}

/**
 * Gives the uniforms of the shell shader for the names in the frieze.
 *
 * @param room The plan.
 * @returns The uniforms.
 */
export function nameUniforms(room: HallRoom): NameUniforms {
  atlas ??= drawNames();
  const [width, height] = NAME_ATLAS.cell;
  const sideBays = Math.round((room.z1 - room.z0) / room.bayWidth[0]);
  const texture = atlas ?? new DataTexture(new Uint8Array(4), 1, 1);
  texture.needsUpdate = true;
  return {
    uNames: { value: texture },
    uNameGrid: { value: new Vector4(COMPOSERS.length, width / height, sideBays, atlas ? 1 : 0) },
  };
}
