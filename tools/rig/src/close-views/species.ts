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
 * The azimuth turns the camera to the right side of the animal, from its front at 0°. The views
 * from the sides are low (3°), so that the knees, the seat, and the soles show from the side. The
 * views from the front and the back are a little higher (10°), so that the lap shows. `front60` is
 * the view of the check of the face of a mesh from the front and at 60° (`docs/agents/rigging.md`,
 * "Head and colors"). `above35` looks down 35° from the front, as the default view of the stage
 * looks down at the players that face it. `back150` and `back-150` look from behind and 30° to each
 * side, as the camera of the stage looks at the players from behind and above
 * (`docs/agents/rig-rounds.md`, "Images of a mesh").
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

const DEFAULT_SPECIES_VIEWS: readonly string[] = ['side', 'front35'];

const SPECIES_MOMENTS: readonly CloseMoment[] = [
  { name: 'play', time: 0, rest: false },
  { name: 'rest', time: 0, rest: true },
];

const MOVE_MOMENT = /^(lift|lower)(0|[1-9]\d?|100)$/;

/**
 * `lift<p>` is the lift from the rest pose to the playing pose at the whole percent `p` of its
 * time, from 0 to 100, and `lower<p>` is the lowering back (design 5.2). Thus `lift0` and
 * `lower100` show the rest pose, and `lift100` and `lower0` the playing pose.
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

const SPECIES_CAMERA: BodyCamera = { kind: 'body', zoom: 1, elevation: 10 };

export interface SpeciesArgs {
  readonly species: readonly SpeciesId[];
  readonly views: readonly CloseViewAngle[];
  readonly moment: CloseMoment;
  /**
   * The zoom of the camera around the body (`--zoom`), 1 or more: 1 shows the whole body, and 3
   * shows the middle third of its box, such as the armpits and the lap of a seated player.
   */
  readonly zoom: number;
  /** The angle of the camera above the floor of all views (`--elevation`), in degrees. */
  readonly elevation: number | null;
  readonly out: string;
  readonly url: string | null;
  readonly base: string | null;
}

function gallerySpecies(): SpeciesId[] {
  return [...new Set(speciesItems().map((item) => item.species))];
}

/**
 * Reads the command line of the mode `species`:
 * `species <species,...> <dir> [--views <view,...>] [--moment <play|rest|lift<p>|lower<p>>] [--zoom <n>] [--elevation <deg>] [--url <url>] [--base <ref>]`.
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
 * A species with several instruments, as the badger of the percussion, shows with the first of
 * them.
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

function speciesCameraText(args: Pick<SpeciesArgs, 'zoom' | 'elevation'>): string {
  const zoom = args.zoom === 1 ? '' : `, zoom ${args.zoom}`;
  const elevation = args.elevation === null ? '' : `, ${args.elevation}°`;
  return `${zoom}${elevation}`;
}

function rowsInTurns<T>(before: readonly T[], after: readonly T[], columns: number): T[] {
  const cells: T[] = [];
  for (let start = 0; start < after.length; start += columns) {
    cells.push(...before.slice(start, start + columns), ...after.slice(start, start + columns));
  }
  return cells;
}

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
