import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser, Page } from '@playwright/test';

import type { BoneName } from '@pawchestra/core/models/rig.ts';
import { openShot } from '@pawchestra/measure/screenshots.ts';
import { CLOSE_ROLES, ROLE_VIEWS, fillLux } from './roles.ts';
import type { CloseMoment, CloseRole, CloseViewAngle, RoleViews } from './roles.ts';
import { grid } from './images.ts';
import type { CellSize } from './images.ts';
import { modeLine, namedItem, onceEach, roleMoment } from './options.ts';
import type { CommitRender, TreeSite } from './site.ts';

type BodyPartName = 'arm-L' | 'arm-R' | 'paw-L' | 'paw-R' | 'seat' | 'ankle-L' | 'ankle-R';

interface PartViewAngle extends CloseViewAngle {
  readonly elevation: number;
  readonly cut?: true;
}

interface BodyPart {
  readonly name: BodyPartName;
  readonly bones: readonly BoneName[];
  readonly margin: number;
  readonly views: readonly PartViewAngle[];
}

/**
 * The parts of one side of the body: the arm (from the front, the outer side, the back, and 30° to
 * the outer side of the back, each at the elevations 20° and 40°), the paw (from the front, the
 * outer side, the back, and above at 60°), and the ankle (from the front, the outer side, and the
 * back, at the elevation 10°). Two more views of the paw look from the sides that the body, the
 * seat, or the instrument hides: below at 45°, which shows a palm that faces down, and the inner
 * side. These two views cut away all that is nearer to the camera than the paw (`-cut`), so a cut
 * body or prop in them is no fault of the mesh. The back has no cut, because a cut removes the
 * forearm of an arm that points forward, and the open wrist then hides the paw.
 */
function sideParts(side: 'L' | 'R'): [arm: BodyPart, paw: BodyPart, ankle: BodyPart] {
  const outer = side === 'R' ? 90 : -90;
  const behind = side === 'R' ? 150 : -150;
  const around = (elevation: number): PartViewAngle[] => [
    { name: `front-e${elevation}`, azimuth: 0, elevation },
    { name: `side-e${elevation}`, azimuth: outer, elevation },
    { name: `back-e${elevation}`, azimuth: 180, elevation },
  ];
  const armViews = [20, 40].flatMap((elevation): PartViewAngle[] =>
    around(elevation).concat({ name: `az${behind}-e${elevation}`, azimuth: behind, elevation }),
  );
  return [
    {
      name: `arm-${side}`,
      bones: [`upperArm${side}`, `forearm${side}`, `hand${side}`],
      margin: 0.2,
      views: armViews,
    },
    {
      name: `paw-${side}`,
      bones: [`hand${side}`, `fingers${side}`],
      margin: 0.25,
      views: [
        ...around(20),
        { name: 'above-e60', azimuth: 0, elevation: 60 },
        { name: 'under-cut', azimuth: 0, elevation: -45, cut: true },
        { name: 'inner-cut', azimuth: -outer, elevation: 20, cut: true },
      ],
    },
    {
      name: `ankle-${side}`,
      bones: [`foot${side}`],
      margin: 0.4,
      views: around(10),
    },
  ];
}

export const BODY_PARTS: readonly BodyPart[] = ((): BodyPart[] => {
  const [armL, pawL, ankleL] = sideParts('L');
  const [armR, pawR, ankleR] = sideParts('R');
  const seat: BodyPart = {
    name: 'seat',
    bones: ['hips', 'thighL', 'thighR', 'tail1'],
    margin: 0.1,
    views: [
      { name: 'back-e20', azimuth: 180, elevation: 20 },
      { name: 'left-e20', azimuth: -90, elevation: 20 },
      { name: 'right-e20', azimuth: 90, elevation: 20 },
      { name: 'az150-e10', azimuth: 150, elevation: 10 },
      { name: 'az-150-e10', azimuth: -150, elevation: 10 },
    ],
  };
  return [armL, armR, pawL, pawR, seat, ankleL, ankleR];
})();

const PART_CELL: CellSize = { width: 720, height: 720 };

const PART_SHEET_CELL: CellSize = { width: 360, height: 360 };

const PART_WALL_SEC = 10;

const PART_PAGES = 6;

const ARM_BONES: readonly BoneName[] = ['forearmL', 'handL', 'forearmR', 'handR'];

export interface PartsArgs {
  readonly roles: readonly CloseRole[];
  readonly parts: readonly BodyPart[];
  readonly moments: readonly string[] | null;
  readonly out: string;
  readonly url: string | null;
  readonly base: string | null;
}

export function partsArgs(args: readonly string[]): PartsArgs | null {
  if (args[0] !== 'parts') {
    return null;
  }
  const line = modeLine(args.slice(1), ['--roles', '--parts', '--moments', '--url', '--base']);
  const [out, ...extra] = line.words;
  if (!out || extra.length > 0) {
    throw new Error(
      'The mode parts takes one output directory, such as: parts scratch/parts --roles violinist,oboist --parts paw-L,paw-R',
    );
  }
  const one = (name: string): string | null => line.options.get(name)?.[0] ?? null;
  const roleItems = CLOSE_ROLES.map((name) => ({ name }));
  const roles = onceEach(one('--roles')?.split(',') ?? CLOSE_ROLES, 'role').map(
    (name) => namedItem(name, roleItems, 'role').name,
  );
  const parts = onceEach(
    one('--parts')?.split(',') ?? BODY_PARTS.map((part) => part.name),
    'part',
  ).map((name) => namedItem(name, BODY_PARTS, 'part'));
  const moments = one('--moments')?.split(',') ?? null;
  for (const name of onceEach(moments ?? [], 'moment')) {
    if (!roles.some((role) => momentOf(ROLE_VIEWS[role], name))) {
      const names = [
        ...new Set(roles.flatMap((role) => ROLE_VIEWS[role].moments.map((moment) => moment.name))),
      ];
      throw new Error(
        `No role of the command line has the moment "${name}". The moments are: ${names.join(', ')}, and lift<n> or lower<n> for a role with a lift.`,
      );
    }
  }
  return { roles, parts, moments, out, url: one('--url'), base: one('--base') };
}

function momentOf(role: RoleViews, name: string): CloseMoment | null {
  try {
    return roleMoment(role, name);
  } catch {
    return null;
  }
}

function isPlayMoment(moment: CloseMoment): boolean {
  return !moment.rest && !moment.move && !moment.stand;
}

function defaultPartMoments(role: RoleViews, far: CloseMoment | null): CloseMoment[] {
  const first = role.moments.find(isPlayMoment);
  const rest = role.moments.find((moment) => moment.rest);
  const lift = role.moments.find((moment) => moment.move?.kind === 'lift');
  const stand = role.moments.find((moment) => moment.stand);
  return [first, far, rest, lift, stand].flatMap((moment) => moment ?? []);
}

function partQuery(
  role: RoleViews,
  moment: CloseMoment,
  part: Pick<BodyPart, 'bones' | 'margin'>,
  view: PartViewAngle,
): string {
  const query = new URLSearchParams({
    page: 'species',
    only: role.instrument ?? role.species,
    part: part.bones.join(','),
    margin: String(part.margin),
    azimuth: String(view.azimuth),
    elevation: String(view.elevation),
    wall: String(PART_WALL_SEC),
    fill: String(fillLux),
  });
  if (view.cut) {
    query.set('cut', '');
  }
  if (moment.rest) {
    query.set('rest', '');
  }
  if (moment.stand) {
    query.set('stand', '');
  }
  if (moment.move) {
    query.set(moment.move.kind, String(moment.move.share));
  }
  return query.toString();
}

const PART_BACKDROP_ID = 'part-backdrop';

interface ShownPart {
  readonly numbers: readonly number[];
  readonly image: Buffer | null;
}

/**
 * A screenshot of the page gives the same pixels, but it took about 105 ms for each cell, and the
 * pages of one browser took their screenshots in turn. So the image is the canvas of the second
 * frame over the page background ({@link PART_BACKDROP_ID}), read in the page in the frame callback
 * after the render of the gallery, while the canvas still holds the frame.
 */
async function showPart(
  page: Page,
  query: string,
  time: number,
  shot: boolean,
): Promise<ShownPart> {
  const shown = await page.evaluate(
    ({ search, at, take, backdropId }) => {
      history.replaceState(null, '', `${location.pathname}?${search}`);
      window.dispatchEvent(new PopStateEvent('popstate'));
      const slider = document.querySelector('#time');
      if (slider instanceof HTMLInputElement) {
        slider.value = String(at);
        slider.dispatchEvent(new Event('input'));
      }
      return new Promise<{ part: string; image: string }>((done) => {
        requestAnimationFrame(() =>
          requestAnimationFrame(() => {
            const gallery = document.querySelector('#gallery');
            const backdrop = document.getElementById(backdropId);
            let image = '';
            if (
              take &&
              gallery instanceof HTMLCanvasElement &&
              backdrop instanceof HTMLImageElement
            ) {
              const cell = document.createElement('canvas');
              cell.width = gallery.width;
              cell.height = gallery.height;
              const context = cell.getContext('2d');
              context?.drawImage(backdrop, 0, 0, cell.width, cell.height);
              context?.drawImage(gallery, 0, 0);
              image = cell.toDataURL('image/png');
            }
            const part = gallery instanceof HTMLElement ? (gallery.dataset['part'] ?? '') : '';
            done({ part, image });
          }),
        );
      });
    },
    { search: query, at: time, take: shot, backdropId: PART_BACKDROP_ID },
  );
  if (shown.part === '') {
    throw new Error(
      `The gallery page shows no body part for the query "${query}". The page needs the query part of the gallery of this tree.`,
    );
  }
  if (shot && shown.image === '') {
    throw new Error(`The gallery page gives no image for the query "${query}".`);
  }
  return {
    numbers: shown.part.split(' ').map(Number),
    image: shot ? Buffer.from(shown.image.slice(shown.image.indexOf(',') + 1), 'base64') : null,
  };
}

async function openPartPage(
  browser: Browser,
  base: string,
  role: RoleViews,
  query: string,
): Promise<Page> {
  const path = `/gallery.html?${query}`;
  const page = await openShot(browser, new URL(path.slice(1), base).href, {
    file: '',
    path,
    ...PART_CELL,
    ready: 'canvas[data-ready="species"]',
  });
  await page.addStyleTag({ content: '#controls, #labels { display: none; }' });
  const canvas = page.locator('#gallery');
  await canvas.evaluate((gallery: HTMLElement) => {
    gallery.style.visibility = 'hidden';
  });
  const backdrop = await page.screenshot({ type: 'png' });
  await canvas.evaluate((gallery: HTMLElement) => {
    gallery.style.visibility = '';
  });
  await page.evaluate(
    async ({ notes, source, backdropId }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      image.id = backdropId;
      image.hidden = true;
      document.body.append(image);
      const input = document.querySelector('#notes');
      if (notes !== null && input instanceof HTMLTextAreaElement) {
        input.value = notes;
        input.dispatchEvent(new Event('input'));
      }
    },
    {
      notes: role.notes,
      source: `data:image/png;base64,${backdrop.toString('base64')}`,
      backdropId: PART_BACKDROP_ID,
    },
  );
  return page;
}

async function farPlayMoment(page: Page, role: RoleViews): Promise<CloseMoment | null> {
  const part = { bones: ARM_BONES, margin: 0 };
  const view: PartViewAngle = { name: 'front', azimuth: 0, elevation: 20 };
  const heads: number[][] = [];
  const plays = role.moments.filter(isPlayMoment);
  for (const moment of plays) {
    const query = partQuery(role, moment, part, view);
    const { numbers } = await showPart(page, query, moment.time, false);
    heads.push(numbers.slice(4));
  }

  const [first] = heads;
  let far: CloseMoment | null = null;
  let most = 0;
  for (const [i, moment] of plays.entries()) {
    const own = heads[i] ?? [];
    let sum = 0;
    for (let k = 0; k + 2 < own.length; k += 3) {
      sum += Math.hypot(
        (own[k] ?? 0) - (first?.[k] ?? 0),
        (own[k + 1] ?? 0) - (first?.[k + 1] ?? 0),
        (own[k + 2] ?? 0) - (first?.[k + 2] ?? 0),
      );
    }
    if (i > 0 && sum > most) {
      most = sum;
      far = moment;
    }
  }
  return far;
}

function partCellPath(
  out: string,
  role: CloseRole,
  tree: '' | 'base-',
  moment: string,
  part: BodyPartName,
  view: string,
): string {
  return join(out, role, part, `${role}-${tree}${moment}-${part}-${view}.png`);
}

/**
 * One page shows each moment on the seat, and a second page each moment of the standing soloist,
 * because the gallery builds a standing body at its load.
 */
async function rolePartCells(
  browser: Browser,
  base: string,
  args: PartsArgs,
  name: CloseRole,
  tree: '' | 'base-',
  chosen: readonly CloseMoment[] | null,
): Promise<readonly CloseMoment[]> {
  const role = ROLE_VIEWS[name];
  const [firstPart] = args.parts;
  const [firstView] = firstPart?.views ?? [];
  const firstPlay = role.moments.find(isPlayMoment) ?? role.moments[0];
  if (!firstPart || !firstView || !firstPlay) {
    throw new Error(`The role ${name} has no part, no view, or no moment.`);
  }
  for (const part of args.parts) {
    await mkdir(join(args.out, name, part.name), { recursive: true });
  }

  let moments = chosen ?? args.moments?.flatMap((moment) => momentOf(role, moment) ?? []) ?? null;
  for (const stand of [false, true]) {
    if (moments && !moments.some((moment) => Boolean(moment.stand) === stand)) {
      continue;
    }
    const opened = stand ? { ...firstPlay, stand } : firstPlay;
    const page = await openPartPage(
      browser,
      base,
      role,
      partQuery(role, opened, firstPart, firstView),
    );
    try {
      moments ??= defaultPartMoments(role, await farPlayMoment(page, role));
      for (const moment of moments) {
        if (Boolean(moment.stand) !== stand) {
          continue;
        }
        for (const part of args.parts) {
          for (const view of part.views) {
            const query = partQuery(role, moment, part, view);
            const { image } = await showPart(page, query, moment.time, true);
            if (image) {
              const file = partCellPath(args.out, name, tree, moment.name, part.name, view.name);
              await writeFile(file, image);
            }
          }
        }
      }
    } finally {
      await page.close();
    }
  }
  return moments ?? [];
}

async function writePartSheets(
  browser: Browser,
  args: PartsArgs,
  role: CloseRole,
  moments: readonly CloseMoment[],
  withBase: boolean,
): Promise<void> {
  if (moments.length === 0) {
    console.log(`The role ${role} has no moment of --moments, so it gets no sheet.`);
    return;
  }
  const trees = withBase ? (['base-', ''] as const) : ([''] as const);
  for (const part of args.parts) {
    const files: string[] = [];
    const labels: string[] = [];
    for (const moment of moments) {
      for (const tree of trees) {
        for (const view of part.views) {
          const label = `${role}, ${moment.name}, ${part.name}, ${view.name}`;
          files.push(partCellPath(args.out, role, tree, moment.name, part.name, view.name));
          labels.push(withBase ? `${tree === '' ? 'round' : 'base'}: ${label}` : label);
        }
      }
    }
    const cells = await Promise.all(files.map((file) => readFile(file)));
    const sheet = await grid(browser, cells, labels, part.views.length, PART_SHEET_CELL);
    const file = join(args.out, `${role}-${part.name}.png`);
    await writeFile(file, sheet);
    console.log(file);
  }
}

async function inPool<T, R>(
  items: readonly T[],
  size: number,
  run: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Map<number, R>();
  let next = 0;
  const worker = async (): Promise<void> => {
    while (next < items.length) {
      const index = next;
      next += 1;
      const item = items[index];
      if (item !== undefined) {
        results.set(index, await run(item));
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return items.flatMap((_, index) => results.get(index) ?? []);
}

/**
 * The build of the commit takes the gallery of the working tree when the two galleries differ, so
 * that an older commit gets the query `part` ({@link modeRender}).
 */
export async function partsViews(args: PartsArgs, site: TreeSite): Promise<CommitRender> {
  const { browser } = site;
  const start = performance.now();
  const cells = (moments: readonly CloseMoment[]): number =>
    moments.length * args.parts.reduce((sum, part) => sum + part.views.length, 0);
  const done = (count: number, tree: string): void => {
    const seconds = ((performance.now() - start) / 1000).toFixed(0);
    console.log(
      `The mode parts wrote ${count} cells of ${args.roles.length} roles of ${tree} in ${seconds} s.`,
    );
  };
  const rendered = await inPool(args.roles, PART_PAGES, async (role) => {
    const moments = await rolePartCells(browser, site.base, args, role, '', null);
    if (args.base === null) {
      await writePartSheets(browser, args, role, moments, false);
    }
    return { role, moments };
  });
  const count = rendered.reduce((sum, { moments }) => sum + cells(moments), 0);
  done(count, 'the working tree');

  return async (other, label) => {
    await inPool(rendered, PART_PAGES, async ({ role, moments }) => {
      await rolePartCells(browser, other, args, role, 'base-', moments);
      await writePartSheets(browser, args, role, moments, true);
    });
    done(2 * count, `the working tree and ${label}`);
  };
}
