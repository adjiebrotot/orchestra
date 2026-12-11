import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import type { GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import { MAX_WEBP_BYTES, openShot, toWebp } from '@pawchestra/measure/screenshots.ts';
import { closeViewPath } from './roles.ts';
import type { CloseMoment, CloseViewAngle, RoleViews } from './roles.ts';

export const CELL = { width: 360, height: 450 } as const;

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
    await page.waitForTimeout(300);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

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

export function baseGridLabels(labels: readonly string[], base: string): string[] {
  return [
    ...labels.map((label) => `${base}: ${label}`),
    ...labels.map((label) => `working tree: ${label}`),
  ];
}

export interface RenderedViews {
  readonly cells: readonly Buffer[];
  readonly labels: readonly string[];
}

/** A probe ends each label. */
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

export interface CellSize {
  readonly width: number;
  readonly height: number;
}
