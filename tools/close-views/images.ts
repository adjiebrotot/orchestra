/**
 * The images of the close views: the render of a set of cells, the image grids, and the
 * labels of the grids of a base commit.
 */
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import type { GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import { MAX_WEBP_BYTES, openShot, toWebp } from '@pawchestra/measure/screenshots.ts';
import { closeViewPath } from './roles.ts';
import type { CloseMoment, CloseViewAngle, RoleViews } from './roles.ts';

/** The size of one cell of the close view, in CSS pixels. */
export const CELL = { width: 360, height: 450 } as const;

/**
 * Renders one cell: the gallery page of a view at the time of a moment, with no panel and no
 * labels.
 *
 * @param browser The browser.
 * @param base The URL of the site.
 * @param role The role.
 * @param view The view.
 * @param moment The moment.
 * @param size The size of the cell, in CSS pixels.
 * @param probe The probe of the body, or `null` for none.
 * @returns The PNG image.
 */
async function render(
  browser: Browser,
  base: string,
  role: RoleViews,
  view: CloseViewAngle,
  moment: CloseMoment,
  size: CellSize = CELL,
  probe: GalleryProbe | null = null,
): Promise<Buffer> {
  const path = closeViewPath(role, view, moment, probe);
  const page = await openShot(browser, new URL(path.slice(1), base).href, {
    file: '',
    path,
    ...size,
    ready: 'canvas[data-ready="species"]',
  });
  try {
    await page.addStyleTag({ content: '#controls, #labels { display: none; }' });
    await page.evaluate(
      ({ time, notes }) => {
        const input = document.querySelector('#notes');
        if (notes !== null && input instanceof HTMLTextAreaElement) {
          input.value = notes;
          input.dispatchEvent(new Event('input'));
        }
        const slider = document.querySelector('#time');
        if (slider instanceof HTMLInputElement) {
          slider.value = String(time);
          slider.dispatchEvent(new Event('input'));
        }
      },
      { time: moment.time, notes: role.notes },
    );
    // The idle motion needs a few frames at the new time.
    await page.waitForTimeout(300);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

/**
 * Puts the cells in a grid: one row for each moment, one column for each view, with the name of
 * the moment and of the view in each cell, in white on a dark box.
 *
 * @param browser The browser.
 * @param cells The image of each cell, row by row.
 * @param labels The label of each cell.
 * @param columns The number of columns.
 * @param cellSize The size of one cell, in CSS pixels.
 * @returns The PNG image.
 */
export async function grid(
  browser: Browser,
  cells: readonly Buffer[],
  labels: readonly string[],
  columns: number,
  cellSize: { readonly width: number; readonly height: number } = CELL,
): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const dataUrl = await page.evaluate(
      async ({ images, names, size, across }) => {
        const loaded = await Promise.all(
          images.map(async (source) => {
            const image = new Image();
            image.src = source;
            await image.decode();
            return image;
          }),
        );
        const canvas = document.createElement('canvas');
        canvas.width = size.width * across;
        canvas.height = size.height * Math.ceil(images.length / across);
        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('The canvas has no 2D context.');
        }
        context.font = '16px sans-serif';
        for (const [i, image] of loaded.entries()) {
          const x = (i % across) * size.width;
          const y = Math.floor(i / across) * size.height;
          context.drawImage(image, x, y, size.width, size.height);
          // A dark box keeps the label legible over a light scene or the text of the app.
          const name = names[i] ?? '';
          context.fillStyle = 'rgba(0, 0, 0, 0.65)';
          context.fillRect(x, y, context.measureText(name).width + 20, 34);
          context.fillStyle = '#ffffff';
          context.fillText(name, x + 10, y + 24);
        }
        return canvas.toDataURL('image/png');
      },
      {
        images: cells.map((cell) => `data:image/png;base64,${cell.toString('base64')}`),
        names: [...labels],
        size: cellSize,
        across: columns,
      },
    );
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  } finally {
    await page.close();
  }
}

/**
 * Gives the labels of the grid of a commit above the grid of the working tree: each label of a
 * cell starts with the name of its tree.
 *
 * @param labels The labels of the cells of one grid.
 * @param base The name of the commit, such as `main (cc83899c)`.
 * @returns The labels of the cells of the commit, then of the working tree.
 */
export function baseGridLabels(labels: readonly string[], base: string): string[] {
  return [
    ...labels.map((label) => `${base}: ${label}`),
    ...labels.map((label) => `working tree: ${label}`),
  ];
}

/** The cells of the close view of a role, row by row, with their labels. */
export interface RenderedViews {
  /** The PNG image of each cell. */
  readonly cells: readonly Buffer[];
  /** The label of each cell: the moment and the view. */
  readonly labels: readonly string[];
}

/**
 * Renders each cell of the close view of a role, and writes each cell as a PNG file.
 *
 * @param browser The browser.
 * @param base The URL of the site.
 * @param role The views, the moments, and the camera of the role.
 * @param out The output directory.
 * @param prefix The start of the file names, such as `violinist-`.
 * @param size The size of one cell, in CSS pixels.
 * @param probe The probe of the body, or `null` for none. A probe ends each label.
 * @returns The cells and their labels.
 */
export async function renderViews(
  browser: Browser,
  base: string,
  role: RoleViews,
  out: string,
  prefix: string,
  size: CellSize = CELL,
  probe: GalleryProbe | null = null,
): Promise<RenderedViews> {
  const cells: Buffer[] = [];
  const labels: string[] = [];
  for (const moment of role.moments) {
    for (const view of role.views) {
      const cell = await render(browser, base, role, view, moment, size, probe);
      await writeFile(join(out, `${prefix}${moment.name}-${view.name}.png`), cell);
      cells.push(cell);
      labels.push(`${moment.name}, ${view.name}${probe ? `, ${probe}` : ''}`);
    }
  }
  return { cells, labels };
}

/**
 * Writes a PNG image and its WebP image, and warns when the WebP image is larger than
 * {@link MAX_WEBP_BYTES} at the lowest quality of `toWebp()`.
 *
 * @param browser The browser that encodes the WebP image.
 * @param image The PNG image.
 * @param file The path with no extension.
 */
export async function writeImage(browser: Browser, image: Buffer, file: string): Promise<void> {
  await writeFile(`${file}.png`, image);
  const webp = await toWebp(browser, image);
  await writeFile(`${file}.webp`, webp);
  console.log(`${file}.png`);
  if (webp.byteLength > MAX_WEBP_BYTES) {
    console.warn(
      `${file}.webp has ${webp.byteLength} B, more than ${MAX_WEBP_BYTES} B at the lowest quality.`,
    );
  }
}

/** The size of one cell of a grid, in CSS pixels. */
export interface CellSize {
  /** The width. */
  readonly width: number;
  /** The height. */
  readonly height: number;
}
