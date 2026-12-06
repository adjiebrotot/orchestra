/**
 * The mode `lineup` of the close views: species side by side in one row.
 */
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

/** The size of the lineup image of one tree, in CSS pixels. */
export const LINEUP = { width: 1440, height: 720 } as const;

/** The angle of the camera of a lineup above the floor, in degrees: low, so the heights compare. */
export const LINEUP_ELEVATION = 4;

/** The floor in front of the models that the camera of a lineup shows for the labels, in meters. */
const LABEL_FLOOR = 0.3;

/** The box of the models of a gallery page on the floor: the attribute `data-row` of its canvas. */
export interface RowBox {
  /** The half width of the models, in meters. */
  readonly halfWidth: number;
  /** The half depth of the models, in meters. */
  readonly halfDepth: number;
  /** The height of the tallest model, in meters. */
  readonly height: number;
}

/** The camera of a lineup, from the front at {@link LINEUP_ELEVATION}. */
interface LineupCamera {
  /** The height of the point that the camera looks at, in meters. */
  readonly target: number;
  /** The distance of the camera from that point, in meters. */
  readonly distance: number;
}

/**
 * Chooses one camera for the lineups of some trees, so that their images compare. The camera
 * shows the tallest model of all trees whole, with 5% of its height above it and the labels on
 * the floor in front of the models. It also shows the widest row whole, with a margin of 5%. It
 * looks at the middle of that height. The front of the row is nearer to the camera than the
 * target, so the distance grows by the half depth of the row.
 *
 * @param boxes The box of the models of each tree, at least one.
 * @param aspect The width of the image divided by its height.
 * @returns The camera, with the distance rounded up to centimeters.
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

/**
 * Gives the path of the gallery page of a lineup: the species standing side by side in the rest
 * pose, low from the front.
 *
 * @param species The species, in any order. The page keeps the order of its sections.
 * @param camera The camera, or `null` for the camera that fits the models.
 * @returns The path and the query, from the root of the site.
 */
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

/** The command line of a lineup. */
export interface LineupArgs {
  /** The species of the lineup. */
  readonly species: readonly SpeciesId[];
  /** The output directory. */
  readonly out: string;
  /** The URL of a running site of the working tree, or `null` for the built site. */
  readonly url: string | null;
  /** The commit, the branch, or the tag to compare with the working tree, or `null`. */
  readonly base: string | null;
}

/**
 * Tells if a name is a species.
 *
 * @param name The name.
 * @returns True for a species.
 */
function isSpecies(name: string): name is SpeciesId {
  return Object.keys(SPECIES).includes(name);
}

/**
 * Reads the command line of a lineup: `lineup <species,...> <dir> [--url <url>] [--base <ref>]`.
 *
 * @param args The arguments after the script.
 * @returns The command line, or `null` when it is not a correct lineup.
 */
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

/**
 * Reads the box of the models of the lineup page of a site, with the camera that fits them.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param species The species.
 * @returns The box.
 * @throws Error if the page writes no box, as a gallery before the query `distance`.
 */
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

/**
 * Renders the lineup page of a site at a camera, with no panel.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param species The species.
 * @param camera The camera.
 * @returns The PNG image.
 */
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
 * Renders a lineup of species of the working tree into `<dir>/lineup.png` and `.webp`. With
 * `--base`, the working tree only gives the box of its models, and the renders of the commit
 * write both lineups. The build of the commit takes the gallery of the working tree when the two
 * galleries differ (the overlay `apps/web/src/gallery` of {@link modeRender}). The renders of the
 * commit read the box of the models of the commit. One camera ({@link lineupCamera}) then shows the
 * tallest model of both whole. They write the lineup of the working tree, the lineup of the commit
 * as `lineup-base.png`, and the lineup of the commit above the lineup of the working tree as
 * `lineup-base-views.png` and `.webp`.
 *
 * @param args The command line.
 * @param site The site of the working tree.
 * @returns The renders of the commit.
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
