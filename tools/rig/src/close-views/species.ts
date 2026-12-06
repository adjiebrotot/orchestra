/**
 * The mode `species` of the close views: species of the gallery at named views.
 */
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import { speciesItems } from '@pawchestra/web/gallery/items.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { BodyCamera, CloseMoment, CloseViewAngle, RoleViews } from './roles.ts';
import { baseGridLabels, grid, renderViews, writeImage } from './images.ts';
import type { RenderedViews } from './images.ts';
import { elevationOf, modeLine, namedItem, zoomOf } from './options.ts';
import type { CommitRender, TreeSite } from './site.ts';

/**
 * The views of the mode `species`, around the body of the animal (the gallery query `body`). The
 * azimuth turns the camera to the right side of the animal, from its front at 0°. The views from
 * the sides are low (3°), so that the knees, the seat, and the soles show from the side. The views
 * from the front and the back are a little higher (10°), so that the lap shows. `side` and
 * `front35` look from the right side and from 35° to the right of the front. `front60` is the view
 * of the check of the face of a mesh from the front and at 60° (`docs/agents/rigging.md`, "Head and
 * colors"). `above35` looks down 35° from the front, as the default view of the stage looks down at
 * the players that face it. `back150` and `back-150` look from behind and 30° to each side, as the
 * camera of the stage looks at the players from behind and above (`docs/agents/rig-rounds.md`,
 * "Images of a mesh").
 */
export const SPECIES_VIEWS: readonly CloseViewAngle[] = [
  { name: 'front', azimuth: 0, elevation: 10 },
  { name: 'front35', azimuth: 35, elevation: 10 },
  { name: 'front60', azimuth: 60, elevation: 10 },
  { name: 'left', azimuth: -90, elevation: 3 },
  { name: 'side', azimuth: 90, elevation: 3 },
  { name: 'back', azimuth: 180, elevation: 10 },
  { name: 'back150', azimuth: 150, elevation: 10 },
  { name: 'back-150', azimuth: -150, elevation: 10 },
  { name: 'above35', azimuth: 0, elevation: 35 },
];

/** The views of the mode `species` with no `--views`. */
const DEFAULT_SPECIES_VIEWS: readonly string[] = ['side', 'front35'];

/**
 * The moments of the mode `species`: `play`, the playing pose at the time 0 of the default test
 * notes of the gallery, and `rest`, the rest pose of design 5.2 (the gallery query `rest`).
 */
const SPECIES_MOMENTS: readonly CloseMoment[] = [
  { name: 'play', time: 0, rest: false },
  { name: 'rest', time: 0, rest: true },
];

/** The names of the moves of the mode `species` with a share in percent, such as `lift50`. */
const MOVE_MOMENT = /^(lift|lower)(0|[1-9]\d?|100)$/;

/**
 * Reads a moment of the mode `species`: a name of {@link SPECIES_MOMENTS}, or a point of a move
 * of the instruments at the time 0 of the default test notes (design 5.2). `lift<p>` is the lift
 * from the rest pose to the playing pose at the whole percent `p` of its time, from 0 to 100, and
 * `lower<p>` is the lowering back. Thus `lift0` and `lower100` show the rest pose, and `lift100`
 * and `lower0` the playing pose.
 *
 * @param name The name of the moment, such as `play` or `lift33`.
 * @returns The moment.
 * @throws Error that lists the correct names, for a name that is not a moment.
 */
function speciesMoment(name: string): CloseMoment {
  const named = SPECIES_MOMENTS.find((moment) => moment.name === name);
  if (named) {
    return named;
  }
  const match = MOVE_MOMENT.exec(name);
  if (match?.[1] === 'lift' || match?.[1] === 'lower') {
    const share = Number(match[2]) / 100;
    return { name, time: 0, rest: false, move: { kind: match[1], share } };
  }
  const names = SPECIES_MOMENTS.map((moment) => moment.name).join(', ');
  throw new Error(
    `The moment "${name}" is not known. The correct names are: ${names}, lift<p>, and lower<p>, with a whole percent p from 0 to 100, such as lift50.`,
  );
}

/**
 * The camera of the mode `species` with no `--zoom`: around the body of the animal, which shows
 * whole. Each view gives its own elevation.
 */
const SPECIES_CAMERA: BodyCamera = { kind: 'body', zoom: 1, elevation: 10 };

/** The command line of the mode `species`. */
export interface SpeciesArgs {
  /** The species, one row of the grid each. */
  readonly species: readonly SpeciesId[];
  /** The views, one column of the grid each. */
  readonly views: readonly CloseViewAngle[];
  /** The moment of all cells. */
  readonly moment: CloseMoment;
  /**
   * The zoom of the camera around the body (`--zoom`), 1 or more: 1 shows the whole body, and 3
   * shows the middle third of its box, such as the armpits and the lap of a seated player.
   */
  readonly zoom: number;
  /**
   * The angle of the camera above the floor of all views (`--elevation`), in degrees, or `null`
   * for the elevation of each view of {@link SPECIES_VIEWS}.
   */
  readonly elevation: number | null;
  /** The output directory. */
  readonly out: string;
  /** The URL of a running site of the working tree, or `null` for the built site. */
  readonly url: string | null;
  /** The commit, the branch, or the tag to compare with the working tree, or `null`. */
  readonly base: string | null;
}

/**
 * Gives the species of the species page of the gallery, in the order of the page.
 *
 * @returns The species, each one time.
 */
function gallerySpecies(): SpeciesId[] {
  return [...new Set(speciesItems().map((item) => item.species))];
}

/**
 * Reads the command line of the mode `species`:
 * `species <species,...> <dir> [--views <view,...>] [--moment <play|rest|lift<p>|lower<p>>] [--zoom <n>] [--elevation <deg>] [--url <url>] [--base <ref>]`.
 *
 * @param args The arguments after the script.
 * @returns The command line, or `null` when the first argument is not `species`.
 * @throws Error that lists the correct names, for an unknown species, view, or moment, and an
 *   error for a wrong option, a zoom or an elevation that does not fit, or a missing word.
 */
export function speciesArgs(args: readonly string[]): SpeciesArgs | null {
  if (args[0] !== 'species') {
    return null;
  }
  const line = modeLine(args.slice(1), [
    '--views',
    '--moment',
    '--zoom',
    '--elevation',
    '--url',
    '--base',
  ]);
  const [names, out, ...extra] = line.words;
  if (!names || !out || extra.length > 0) {
    throw new Error(
      'The mode species takes a list of species and an output directory, such as: species fox-red,rabbit scratch/views',
    );
  }

  const known = gallerySpecies().map((name) => ({ name }));
  const species = names.split(',').map((name) => namedItem(name, known, 'species').name);
  const viewNames = line.options.get('--views')?.[0]?.split(',') ?? DEFAULT_SPECIES_VIEWS;
  const views = viewNames.map((name) => namedItem(name, SPECIES_VIEWS, 'view'));
  const moment = speciesMoment(line.options.get('--moment')?.[0] ?? 'play');
  const zoom = zoomOf(line.options.get('--zoom')?.[0]);
  const elevation = elevationOf(line.options.get('--elevation')?.[0]);
  const url = line.options.get('--url')?.[0] ?? null;
  const base = line.options.get('--base')?.[0] ?? null;
  return { species, views, moment, zoom, elevation, out, url, base };
}

/**
 * Gives the close view of one species of the mode `species`: the species on the support of its
 * instrument, alone, at the views and the moment of the command line, with the default test notes
 * of the gallery. The camera turns around the middle of the box of the body. `--zoom` takes it
 * nearer to that middle, and `--elevation` gives each view one angle above the floor. A species
 * with several instruments, as the badger of the percussion, shows with the first of them.
 *
 * @param species The species.
 * @param args The command line.
 * @returns The views, the moment, and the camera.
 */
function speciesRole(species: SpeciesId, args: SpeciesArgs): RoleViews {
  const { elevation } = args;
  const items = speciesItems().filter((item) => item.species === species);
  const role: RoleViews = {
    species,
    views: elevation === null ? args.views : args.views.map((view) => ({ ...view, elevation })),
    moments: [args.moment],
    camera: { ...SPECIES_CAMERA, zoom: args.zoom },
    notes: null,
  };
  const [first] = items;
  return items.length > 1 && first ? { ...role, instrument: first.instrument } : role;
}

/**
 * Writes the camera of the mode `species` for the labels, when the command line changes it.
 *
 * @param args The command line.
 * @returns The text, such as `, zoom 3, 20°`, or empty with no `--zoom` and no `--elevation`.
 */
function speciesCameraText(args: Pick<SpeciesArgs, 'zoom' | 'elevation'>): string {
  const zoom = args.zoom === 1 ? '' : `, zoom ${args.zoom}`;
  const elevation = args.elevation === null ? '' : `, ${args.elevation}°`;
  return `${zoom}${elevation}`;
}

/**
 * Puts the rows of a grid of a commit and of a grid of the working tree in turns: each row of the
 * commit comes directly above the same row of the working tree.
 *
 * @param before The cells of the commit, row by row.
 * @param after The cells of the working tree, row by row, as many as `before`.
 * @param columns The number of columns.
 * @returns The cells of both grids, row by row.
 */
function rowsInTurns<T>(before: readonly T[], after: readonly T[], columns: number): T[] {
  const cells: T[] = [];
  for (let start = 0; start < after.length; start += columns) {
    cells.push(...before.slice(start, start + columns), ...after.slice(start, start + columns));
  }
  return cells;
}

/**
 * Renders the cells of the mode `species` on one site: one row for each species, one column for
 * each view. It writes each cell as `<prefix><species>-<moment>-<view>.png`.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param args The command line.
 * @param prefix The start of the file names, such as `species-`.
 * @returns The cells and their labels, row by row.
 */
async function renderSpecies(
  browser: Browser,
  site: string,
  args: SpeciesArgs,
  prefix: string,
): Promise<RenderedViews> {
  const cells: Buffer[] = [];
  const labels: string[] = [];
  for (const species of args.species) {
    const views = await renderViews(
      browser,
      site,
      speciesRole(species, args),
      args.out,
      `${prefix}${species}-`,
    );
    cells.push(...views.cells);
    labels.push(...views.labels.map((label) => `${species}, ${label}${speciesCameraText(args)}`));
  }
  return { cells, labels };
}

/**
 * Renders the mode `species` into `<dir>`: each species of the gallery alone on its support, at
 * each view, as `species-views.png` and `.webp`. The renders of the commit write each cell of the
 * commit as `species-base-<species>-<moment>-<view>.png`. The grid `species-base-views.png` and
 * `.webp` then puts the row of the commit above the row of the working tree for each species.
 *
 * @param args The command line.
 * @param site The site of the working tree.
 * @returns The renders of the commit.
 */
export async function speciesViews(args: SpeciesArgs, site: TreeSite): Promise<CommitRender> {
  const { browser } = site;
  const columns = args.views.length;
  const after = await renderSpecies(browser, site.base, args, 'species-');
  const sheet = await grid(browser, after.cells, after.labels, columns);
  await writeImage(browser, sheet, join(args.out, 'species-views'));

  return async (other, label) => {
    const before = await renderSpecies(browser, other, args, 'species-base-');
    const labels = baseGridLabels(after.labels, label);
    const cells = rowsInTurns(before.cells, after.cells, columns);
    const turns = rowsInTurns(
      labels.slice(0, after.labels.length),
      labels.slice(after.labels.length),
      columns,
    );
    const both = await grid(browser, cells, turns, columns);
    await writeImage(browser, both, join(args.out, 'species-base-views'));
  };
}
