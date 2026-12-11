import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import { GALLERY_FOV_DEG } from '@pawchestra/web/gallery/items.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { optionValue } from '@pawchestra/site/ref-tree.ts';
import { openShot } from '@pawchestra/measure/screenshots.ts';
import { baseGridLabels, grid, writeImage } from './images.ts';
import type { CommitRender, TreeSite } from './site.ts';

export const LINEUP = { width: 1440, height: 720 } as const;

export const LINEUP_ELEVATION = 4;

const LABEL_FLOOR = 0.3;

export interface RowBox {
  readonly halfWidth: number;
  readonly halfDepth: number;
  readonly height: number;
}

interface LineupCamera {
  readonly target: number;
  readonly distance: number;
}

/**
 * The camera shows the tallest model of all trees whole, with 5% of its height above it and the
 * labels on the floor in front of the models. It also shows the widest row whole, with a margin of
 * 5%. The front of the row is nearer to the camera than the target, so the distance grows by the
 * half depth of the row.
 */
export function lineupCamera(boxes: readonly RowBox[], aspect: number): LineupCamera {
  const height = Math.max(...boxes.map((box) => box.height));
  const halfWidth = Math.max(...boxes.map((box) => box.halfWidth));
  const halfDepth = Math.max(...boxes.map((box) => box.halfDepth));
  const top = height * 1.05;
  const bottom = -LABEL_FLOOR;
  const tan = Math.tan((GALLERY_FOV_DEG * Math.PI) / 360);
  const tall = (top - bottom) / 2 / tan + halfDepth;
  const wide = (halfWidth * 1.05) / (tan * aspect) + halfDepth;
  return {
    target: Math.round(((top + bottom) / 2) * 1000) / 1000,
    distance: Math.ceil(Math.max(tall, wide) * 100) / 100,
  };
}

/** The page keeps the order of the sections of the species. */
export function lineupPath(species: readonly SpeciesId[], camera: LineupCamera | null): string {
  const query = new URLSearchParams({
    page: 'species',
    only: species.join(','),
    stand: '',
    rest: '',
    elevation: String(LINEUP_ELEVATION),
  });
  if (camera) {
    query.set('target', String(camera.target));
    query.set('distance', String(camera.distance));
  }
  return `/gallery.html?${query.toString()}`;
}

export interface LineupArgs {
  readonly species: readonly SpeciesId[];
  readonly out: string;
  readonly url: string | null;
  readonly base: string | null;
}

function isSpecies(name: string): name is SpeciesId {
  return Object.keys(SPECIES).includes(name);
}

export function lineupArgs(args: readonly string[]): LineupArgs | null {
  const names = args[1]?.split(',') ?? [];
  const species = names.filter(isSpecies);
  const out = args[2];
  const url = optionValue(args, '--url');
  const base = optionValue(args, '--base');
  if (
    args[0] !== 'lineup' ||
    species.length === 0 ||
    species.length !== names.length ||
    !out ||
    out.startsWith('--') ||
    url === undefined ||
    base === undefined
  ) {
    return null;
  }
  return { species, out, url, base };
}

async function rowBox(
  browser: Browser,
  site: string,
  species: readonly SpeciesId[],
): Promise<RowBox> {
  const path = lineupPath(species, null);
  const page = await openShot(browser, new URL(path.slice(1), site).href, {
    file: '',
    path,
    ...LINEUP,
    ready: 'canvas[data-ready="species"]',
  });
  try {
    const row = await page.evaluate(() => {
      const canvas = document.querySelector('#gallery');
      return canvas instanceof HTMLElement ? (canvas.dataset['row'] ?? '') : '';
    });
    const [halfWidth = 0, halfDepth = 0, height = 0] = row.split(' ').map(Number);
    if (!(height > 0)) {
      throw new Error(`The gallery of ${site} writes no box of its models (data-row).`);
    }
    return { halfWidth, halfDepth, height };
  } finally {
    await page.close();
  }
}

async function renderLineup(
  browser: Browser,
  site: string,
  species: readonly SpeciesId[],
  camera: LineupCamera,
): Promise<Buffer> {
  const path = lineupPath(species, camera);
  const page = await openShot(browser, new URL(path.slice(1), site).href, {
    file: '',
    path,
    ...LINEUP,
    ready: 'canvas[data-ready="species"]',
  });
  try {
    await page.addStyleTag({ content: '#controls { display: none; }' });
    // The idle motion needs a few frames.
    await page.waitForTimeout(300);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

/**
 * With `--base`, the working tree only gives the box of its models, and the renders of the commit
 * write both lineups. The build of the commit takes the gallery of the working tree when the two
 * galleries differ (the overlay `apps/web/src/gallery` of {@link modeRender}). One camera ({@link
 * lineupCamera}) shows the tallest model of both whole.
 */
export async function lineupViews(args: LineupArgs, site: TreeSite): Promise<CommitRender> {
  const { browser } = site;
  const aspect = LINEUP.width / LINEUP.height;
  const tree = await rowBox(browser, site.base, args.species);
  const say = (camera: LineupCamera): void => {
    console.log(
      `Lineup camera: target ${camera.target} m, distance ${camera.distance} m, elevation ${LINEUP_ELEVATION} degrees.`,
    );
  };
  if (args.base === null) {
    const camera = lineupCamera([tree], aspect);
    say(camera);
    const image = await renderLineup(browser, site.base, args.species, camera);
    await writeImage(browser, image, join(args.out, 'lineup'));
  }

  return async (other, label) => {
    const camera = lineupCamera([tree, await rowBox(browser, other, args.species)], aspect);
    say(camera);
    const after = await renderLineup(browser, site.base, args.species, camera);
    const before = await renderLineup(browser, other, args.species, camera);
    await writeImage(browser, after, join(args.out, 'lineup'));
    await writeFile(join(args.out, 'lineup-base.png'), before);
    const labels = baseGridLabels(['lineup'], label);
    const sheet = await grid(browser, [before, after], labels, 1, LINEUP);
    await writeImage(browser, sheet, join(args.out, 'lineup-base-views'));
  };
}
