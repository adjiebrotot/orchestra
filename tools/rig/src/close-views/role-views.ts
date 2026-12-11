import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import type { GalleryProbe } from '@pawchestra/web/gallery/items.ts';
import { toWebp } from '@pawchestra/measure/screenshots.ts';
import { ROLE_VIEWS, headViews } from './roles.ts';
import type { BodyCamera, CloseViewAngle, LineAim, LineCamera, RoleViews } from './roles.ts';
import { CELL, baseGridLabels, grid, renderViews, writeImage } from './images.ts';
import type { CellSize } from './images.ts';
import { roleMoment } from './options.ts';
import { WHOLE_CELL, partnerMoment, roleName, viewsOf } from './role-args.ts';
import type { CloseViewsArgs, CropBox, RoleLineup } from './role-args.ts';
import type { CommitRender, TreeSite } from './site.ts';

async function pairImage(
  browser: Browser,
  cells: readonly [Buffer, Buffer],
  labels: readonly [string, string],
  crop: CropBox | null,
): Promise<Buffer> {
  const page = await browser.newPage();
  try {
    const dataUrl = await page.evaluate(
      async ({ images, names, box }) => {
        const loaded = await Promise.all(
          images.map(async (source) => {
            const image = new Image();
            image.src = source;
            await image.decode();
            return image;
          }),
        );
        const [first] = loaded;
        if (!first) {
          throw new Error('The pair has no image.');
        }
        const sx = Math.round(box.x * first.naturalWidth);
        const sy = Math.round(box.y * first.naturalHeight);
        const width = Math.round(box.width * first.naturalWidth);
        const height = Math.round(box.height * first.naturalHeight);
        const band = 34;
        const gap = 8;
        const canvas = document.createElement('canvas');
        canvas.width = width * loaded.length + gap * (loaded.length - 1);
        canvas.height = height + band;
        const context = canvas.getContext('2d');
        if (!context) {
          throw new Error('The canvas has no 2D context.');
        }
        context.fillStyle = '#1b1b1f';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.font = '16px sans-serif';
        for (const [i, image] of loaded.entries()) {
          const x = i * (width + gap);
          context.drawImage(image, sx, sy, width, height, x, band, width, height);
          context.fillStyle = '#ffffff';
          context.fillText(names[i] ?? '', x + 10, 24);
        }
        return canvas.toDataURL('image/png');
      },
      {
        images: cells.map((cell) => `data:image/png;base64,${cell.toString('base64')}`),
        names: [...labels],
        box: crop ?? WHOLE_CELL,
      },
    );
    return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
  } finally {
    await page.close();
  }
}

function roleCamera(
  role: RoleViews,
  args: Pick<CloseViewsArgs, 'zoom' | 'elevation' | 'target'> &
    Partial<Pick<CloseViewsArgs, 'views' | 'moments' | 'aim'>>,
): RoleViews {
  const { zoom, elevation } = args;
  const aim = args.aim ?? null;
  const aimed = args.target === 'head' ? headViews(role) : role;
  const views = args.views ?? aimed.views;
  const names = args.moments;
  return {
    ...aimed,
    views:
      elevation === null
        ? views
        : views.map((view): CloseViewAngle => ({
            name: view.name,
            azimuth: view.azimuth,
            elevation,
          })),
    moments: names ? names.map((name) => roleMoment(aimed, name)) : aimed.moments,
    camera: aimCamera(zoom === null ? aimed.camera : { ...aimed.camera, zoom }, aim),
  };
}

/**
 * A body camera becomes a line camera with its zoom and its elevation, so that a close view can
 * look at a part of a small body, such as the paws of the mouse.
 */
function aimCamera(camera: BodyCamera | LineCamera, aim: LineAim | null): BodyCamera | LineCamera {
  if (aim === null) {
    return camera;
  }
  return { kind: 'line', zoom: camera.zoom, elevation: camera.elevation, ...aim };
}

function roleCell(scale: number): CellSize {
  return { width: Math.round(CELL.width * scale), height: Math.round(CELL.height * scale) };
}

export async function roleViews(args: CloseViewsArgs, site: TreeSite): Promise<CommitRender> {
  const renders: CommitRender[] = [];
  for (const probe of args.probes ?? [null]) {
    renders.push(await probeViews(args, site, probe));
  }
  return async (other, label) => {
    for (const commitRender of renders) {
      await commitRender(other, label);
    }
  };
}

interface LineupRow {
  readonly label: string;
  readonly cells: readonly Buffer[];
}

async function cropCells(
  browser: Browser,
  cells: readonly Buffer[],
  box: CropBox,
): Promise<Buffer[]> {
  const page = await browser.newPage();
  try {
    const urls = await page.evaluate(
      async ({ images, crop }) =>
        Promise.all(
          images.map(async (source) => {
            const image = new Image();
            image.src = source;
            await image.decode();
            const sx = Math.round(crop.x * image.naturalWidth);
            const sy = Math.round(crop.y * image.naturalHeight);
            const width = Math.round(crop.width * image.naturalWidth);
            const height = Math.round(crop.height * image.naturalHeight);
            const canvas = document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            canvas.getContext('2d')?.drawImage(image, sx, sy, width, height, 0, 0, width, height);
            return canvas.toDataURL('image/png');
          }),
        ),
      {
        images: cells.map((cell) => `data:image/png;base64,${cell.toString('base64')}`),
        crop: box,
      },
    );
    return urls.map((url) => Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  } finally {
    await page.close();
  }
}

async function writeLineups(
  browser: Browser,
  role: RoleViews,
  rows: readonly LineupRow[],
  lineup: RoleLineup,
  size: CellSize,
  prefix: string,
): Promise<void> {
  const columns = role.views.length;
  const sheetCells: Buffer[] = [];
  const sheetLabels: string[] = [];
  const cropSize = {
    width: Math.round(lineup.box.width * size.width),
    height: Math.round(lineup.box.height * size.height),
  };
  for (const [m, moment] of role.moments.entries()) {
    const cells = rows.flatMap((row) => row.cells.slice(m * columns, (m + 1) * columns));
    const labels = rows.flatMap((row) =>
      role.views.map((view) => `${row.label}: ${moment.name}, ${view.name}`),
    );
    const sheet = await grid(browser, cells, labels, columns, size);
    await writeFile(`${prefix}-${moment.name}.png`, sheet);
    await writeFile(
      `${prefix}-${moment.name}.webp`,
      await toWebp(browser, await grid(browser, cells, labels, columns)),
    );
    console.log(`${prefix}-${moment.name}.png`);
    if (lineup.crop > 1) {
      const crops = await cropCells(browser, cells, lineup.box);
      const cropLabels = labels.map((text) => `${text}, ${lineup.crop}x`);
      const cropSheet = await grid(browser, crops, cropLabels, columns, cropSize);
      const file = `${prefix}-${moment.name}-crop${lineup.crop}`;
      await writeFile(`${file}.png`, cropSheet);
      await writeFile(`${file}.webp`, await toWebp(browser, cropSheet));
      console.log(`${file}.png`);
      sheetCells.push(...crops);
      sheetLabels.push(...cropLabels);
    }
  }
  if (lineup.sheet && sheetCells.length > 0) {
    const sheet = await grid(browser, sheetCells, sheetLabels, columns, cropSize);
    await writeFile(`${lineup.sheet}.png`, sheet);
    console.log(`${lineup.sheet}.png`);
  }
}

async function writeSheets(
  browser: Browser,
  role: RoleViews,
  rows: readonly [base: readonly Buffer[], round: readonly Buffer[]],
  box: CropBox,
  size: CellSize,
  prefix: string,
): Promise<void> {
  const across = role.views.length;
  const cropSize = {
    width: Math.round(box.width * size.width),
    height: Math.round(box.height * size.height),
  };
  const named = [
    ['base', rows[0]],
    ['round', rows[1]],
  ] as const;
  for (const [v, view] of role.views.entries()) {
    const cells: Buffer[] = [];
    const labels: string[] = [];
    for (const [name, own] of named) {
      for (const [m, moment] of role.moments.entries()) {
        const cell = own[m * across + v];
        if (!cell) {
          throw new Error(`The ${name} row has no cell ${moment.name}-${view.name}.`);
        }
        cells.push(cell);
        labels.push(`${name}: ${moment.name}, ${view.name}`);
      }
    }
    const crops = box === WHOLE_CELL ? cells : await cropCells(browser, cells, box);
    const sheet = await grid(browser, crops, labels, role.moments.length, cropSize);
    await writeImage(browser, sheet, `${prefix}-${view.name}`);
  }
}

/**
 * Each WebP grid has the cells of {@link CELL}, so that it keeps its byte limit at each scale. A
 * probe of `--probe` puts the probe after the role in each file name, such as
 * `timpanist-normals-views.png`. The face crops of `--target head` ({@link headViews}) put `head`
 * after the role, such as `clarinetist-head-views.png`.
 */
async function probeViews(
  args: CloseViewsArgs,
  site: TreeSite,
  probe: GalleryProbe | null,
): Promise<CommitRender> {
  const { browser } = site;
  const { out } = args;
  const target = args.target ? `${roleName(args)}-${args.target}` : roleName(args);
  const name = probe ? `${target}-${probe}` : target;
  const role = roleCamera(viewsOf(args), args);
  const scale = args.lineup ? Math.max(args.scale, args.lineup.crop) : args.scale;
  const size = roleCell(scale);
  if (args.zoom !== null || args.elevation !== null || scale !== 1) {
    console.log(
      `Camera: zoom ${role.camera.zoom}, ${args.elevation === null ? 'the elevation of each view' : `${args.elevation}°`}, cells of ${size.width} × ${size.height} px.`,
    );
  }
  // The WebP grid keeps the cell size of the factor 1, so that it stays within its byte limit.
  const webp = async (
    png: Buffer,
    cells: readonly Buffer[],
    labels: readonly string[],
  ): Promise<Buffer> =>
    toWebp(browser, scale === 1 ? png : await grid(browser, cells, labels, role.views.length));
  const views = await renderViews(browser, site.base, role, out, `${name}-`, size, probe);
  const sheet = await grid(browser, views.cells, views.labels, role.views.length, size);
  await writeFile(join(out, `${name}-views.png`), sheet);
  await writeFile(join(out, `${name}-views.webp`), await webp(sheet, views.cells, views.labels));
  console.log(join(out, `${name}-views.png`));

  const lineup = args.lineup;
  const rows: LineupRow[] = [{ label: 'working tree', cells: views.cells }];
  for (const other of lineup?.roles ?? []) {
    const own = roleCamera(ROLE_VIEWS[other], { ...args, target: null, moments: null, aim: null });
    const partner = { ...own, moments: role.moments.map((m) => partnerMoment(own, m)) };
    const cells = await renderViews(browser, site.base, partner, out, `${other}-`, size);
    rows.push({ label: `${other}, working tree`, cells: cells.cells });
  }
  if (lineup && args.base === null) {
    await writeLineups(browser, role, rows, lineup, size, join(out, `${name}-lineup`));
  }

  return async (other, label) => {
    const before = await renderViews(browser, other, role, out, `${name}-base-`, size, probe);
    if (args.sheet) {
      const sheetRows = [before.cells, views.cells] as const;
      await writeSheets(browser, role, sheetRows, args.sheet, size, join(out, `${name}-sheet`));
    }
    if (lineup) {
      const all = [{ label, cells: before.cells }, ...rows];
      await writeLineups(browser, role, all, lineup, size, join(out, `${name}-lineup`));
    }
    const cells = [...before.cells, ...views.cells];
    const labels = baseGridLabels(views.labels, label);
    const both = await grid(browser, cells, labels, role.views.length, size);
    await writeFile(join(out, `${name}-base-views.png`), both);
    await writeFile(join(out, `${name}-base-views.webp`), await webp(both, cells, labels));
    console.log(join(out, `${name}-base-views.png`));

    const names = role.moments.flatMap((moment) =>
      role.views.map((view) => `${moment.name}-${view.name}`),
    );
    for (const cell of args.pairs ?? []) {
      const at = names.indexOf(cell);
      const pair = [before.cells[at], views.cells[at]] as const;
      if (!pair[0] || !pair[1]) {
        continue;
      }
      const image = await pairImage(
        browser,
        [pair[0], pair[1]],
        [`${label}: ${cell}`, `working tree: ${cell}`],
        args.crop,
      );
      const file = join(out, `${name}-pair-${cell}.webp`);
      await writeFile(file, await toWebp(browser, image));
      console.log(file);
    }
  };
}
