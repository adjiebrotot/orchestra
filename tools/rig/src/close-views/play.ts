import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { Browser, Page } from '@playwright/test';

import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { LOWER_MAX_SEC, REST_TIMES } from '@pawchestra/core/pose/rest.ts';
import { startCinematic } from '@pawchestra/measure/cinematic-mode.ts';
import { setHolds } from '../hold-sets.ts';
import {
  PROBE_NO_CACHE,
  ROOT,
  probeCacheDir,
  sha256,
  shortHash,
} from '@pawchestra/site/ref-tree.ts';
import { openShot } from '@pawchestra/measure/screenshots.ts';
import { baseGridLabels, grid, writeImage } from './images.ts';
import type { CellSize, RenderedViews } from './images.ts';
import { FREEZE_KEY, FREEZE_WALL, HOLDS_QUERY, RECAST_QUERY } from './site.ts';
import type { CommitRender, PlayPlugin, TreeSite } from './site.ts';
import {
  DRAG_START,
  SEEK_LEAD_SEC,
  aimPose,
  aimTarget,
  aimTargetText,
  chooseShot,
  chosenShotText,
  pieceName,
  pieceText,
  pinQuality,
  playCell,
  resetView,
  shotAtText,
} from './play-args.ts';
import type { AimTarget, PlayArgs, PlayCamera } from './play-args.ts';

/**
 * A frame of `--pause` needs the real play, and a site of `--url` has no plugin. Their frames come
 * about 1 to 2 s after the time, when the bar hides.
 */
function freezesTime(args: PlayArgs): boolean {
  return args.strip !== null || (!args.pause && args.url === null);
}

export function playPluginKinds(args: PlayArgs): PlayPlugin[] {
  const aim = args.at !== null || args.cameras.some((camera) => camera.pose);
  return [
    ...(aim ? ['aim' as const] : []),
    ...(freezesTime(args) ? ['freeze' as const] : []),
    ...(args.recast ? ['recast' as const] : []),
  ];
}

async function playTimeSec(args: PlayArgs): Promise<number> {
  if (args.time.kind === 'song') {
    return args.time.sec;
  }
  const chosen = await chooseShot(args.demo, args.time.subject, args.midi, args.recast?.recast);
  console.log(chosenShotText(pieceName(args), chosen));
  return chosen.frameSec;
}

async function seekTo(page: Page, sec: number): Promise<void> {
  await page.$eval(
    '.seek',
    (element, value) => {
      if (element instanceof HTMLInputElement) {
        element.value = String(value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    sec,
  );
}

const SEEK_WAIT_MS = 60_000;

const BAR_WAIT_MS = 10_000;

async function playWait<T>(what: string, frame: string, wait: () => Promise<T>): Promise<T> {
  try {
    return await wait();
  } catch (cause) {
    throw new Error(`The wait for ${what} failed on the frame of ${frame}.`, { cause });
  }
}

const MIDI_WAIT_MS = 60_000;

async function openMidi(page: Page, midi: string, frame: string): Promise<void> {
  await page.setInputFiles('input[type=file]', midi);
  await playWait(`the file to play in ${MIDI_WAIT_MS / 1000} s`, frame, async () => {
    await page.waitForSelector('#stage[data-demo="file"]', {
      state: 'attached',
      timeout: MIDI_WAIT_MS,
    });
    await page.evaluate(
      () =>
        new Promise<void>((done) => {
          requestAnimationFrame(() => requestAnimationFrame(() => done()));
        }),
    );
    await page.waitForFunction(
      () => {
        const seek = document.querySelector('.seek');
        return (
          document.body.dataset['samples'] === 'ready' &&
          seek instanceof HTMLInputElement &&
          Number(seek.value) >= 1
        );
      },
      undefined,
      { polling: 50, timeout: MIDI_WAIT_MS },
    );
  });
  const size = page.viewportSize();
  await page.mouse.move((size?.width ?? 0) / 2, (size?.height ?? 0) / 3);
  await page.waitForSelector('.bar:not(.is-hidden)', { timeout: BAR_WAIT_MS });
}

/**
 * In Cinematic mode, it turns on the cinematic camera before the play ({@link startCinematic}), and
 * then it does not touch the camera, so the shot plan of the app moves it. A camera with an {@link
 * AimView} puts its camera ({@link aimPose}) into the query `aim` of the page, for a build of
 * {@link aimPlugin}.
 */
async function openPlay(
  browser: Browser,
  site: string,
  args: PlayArgs,
  camera: PlayCamera,
  target: AimTarget | null,
  frame: string,
): Promise<Page> {
  const aim =
    camera.pose ?? (camera.aim && target ? aimPose(target.place, target.box, camera.aim) : null);
  const params = [
    ...(aim ? [`aim=${encodeURIComponent(JSON.stringify(aim))}`] : []),
    ...(args.holdsIndex === null ? [] : [`${HOLDS_QUERY}=${args.holdsIndex}`]),
    ...(args.recast
      ? [`${RECAST_QUERY}=${encodeURIComponent(JSON.stringify(args.recast.recast))}`]
      : []),
  ];
  const query = params.length > 0 ? `?${params.join('&')}` : '';
  const venue = args.scene === DEFAULT_SCENE ? '' : `scene=${args.scene}`;
  const path =
    args.midi === null
      ? `/${query}#demo=${args.demo}${venue ? `&${venue}` : ''}`
      : `/${query}${venue ? `#${venue}` : ''}`;
  const page = await openShot(browser, new URL(path.slice(1), site).href, {
    file: '',
    path,
    ...args.frame,
    ready: SAMPLES_READY,
  });
  try {
    if (args.cinematic) {
      await startCinematic(page);
    }
    await page.click(FIRST_PLAY);
    await page.waitForTimeout(1500);
    if (args.quality !== null) {
      await pinQuality(page, args.quality);
    }
    await page.click('.close-drawer', { timeout: 2000 }).catch(() => undefined);
    if (args.midi !== null) {
      await openMidi(page, args.midi, frame);
    }
    if (!args.cinematic) {
      await resetView(page);
      if (camera.dx !== 0 || camera.dy !== 0) {
        await page.mouse.move(DRAG_START.x, DRAG_START.y);
        await page.mouse.down();
        await page.mouse.move(DRAG_START.x + camera.dx, DRAG_START.y + camera.dy, {
          steps: 20,
        });
        await page.mouse.up();
      }
      await page.mouse.move(DRAG_START.x, DRAG_START.y);
      for (let i = 0; i < Math.abs(camera.wheel); i++) {
        await page.mouse.wheel(0, camera.wheel > 0 ? -100 : 100);
        await page.waitForTimeout(30);
      }
    }
    await page.mouse.move(args.frame.width / 2, args.frame.height / 2);
    return page;
  } catch (error) {
    await page.close();
    throw error;
  }
}

/**
 * A frame that freezes the song time ({@link freezesTime}) is a strip of one frame ({@link
 * stripFrames}): it shows the exact song time, and the poses at the wall time {@link FREEZE_WALL}
 * after it. A seek keeps the free camera of "Reset view" (design 2.5). The bar hides {@link
 * BAR_HIDE_SEC} after the last motion of the pointer, so the motion before the seek makes it hide
 * before the frame. That frame comes about 1 to 2 s after the time.
 */
async function playFrame(
  browser: Browser,
  site: string,
  args: PlayArgs,
  camera: PlayCamera,
  time: number,
  tree: string,
  target: AimTarget | null,
): Promise<{ readonly image: Buffer; readonly clock: string }> {
  if (freezesTime(args)) {
    const [image] = await stripFrames(
      browser,
      site,
      { ...args, strip: [time] },
      camera,
      tree,
      target,
    );
    if (!image) {
      throw new Error(`The frame of ${tree} at ${time} s has no image.`);
    }
    return { image, clock: `${time.toFixed(2)} s` };
  }
  const frame = `${tree}, camera ${camera.name}, ${pieceText(args.demo, args.midi)}, time ${time} s`;
  const page = await openPlay(browser, site, args, camera, target, frame);
  try {
    const whole = Math.floor(time);
    await playWait(
      `the seek bar to reach ${whole} s in ${SEEK_WAIT_MS / 1000} s`,
      frame,
      async () => {
        await seekTo(page, Math.max(0, whole - SEEK_LEAD_SEC));
        await page.waitForFunction(
          (sec) => {
            const seek = document.querySelector('.seek');
            return seek instanceof HTMLInputElement && Number(seek.value) >= sec;
          },
          whole,
          { polling: 20, timeout: SEEK_WAIT_MS },
        );
      },
    );
    await page.waitForTimeout((time - whole) * 1000);
    await playWait(`the bar to hide in ${BAR_WAIT_MS / 1000} s`, frame, () =>
      page.waitForSelector('.bar.is-hidden', { state: 'attached', timeout: BAR_WAIT_MS }),
    );
    await page.waitForTimeout(300);
    if (args.pause) {
      await pauseFrame(page);
    }
    const image = await page.screenshot({ type: 'png' });
    const clock = await page.$eval('.bar .time', (element) => element.textContent ?? '');
    const automatic = await page.$eval('button.camera', (element) =>
      element.getAttribute('aria-pressed'),
    );
    if (args.cinematic && automatic !== 'true') {
      throw new Error(`The camera of the frame of ${frame} is not in Cinematic mode.`);
    }
    return { image, clock: `${clock} on the bar` };
  } finally {
    await page.close();
  }
}

async function pauseFrame(page: Page): Promise<void> {
  await page.$eval('.bar .play', (button) => {
    if (button instanceof HTMLButtonElement) {
      button.click();
    }
  });
  await page.waitForTimeout((REST_TIMES.hold + LOWER_MAX_SEC) * 1000 + 500);
  await page.addStyleTag({ content: '.bar { visibility: hidden !important; }' });
  await page.waitForTimeout(100);
}

async function renderPlay(
  browser: Browser,
  site: string,
  args: PlayArgs,
  time: number,
  prefix: string,
  tree: string,
  target: AimTarget | null,
): Promise<RenderedViews> {
  const cells: Buffer[] = [];
  const labels: string[] = [];
  for (const camera of args.cameras) {
    const frame = await playFrame(browser, site, args, camera, time, tree, target);
    const file = join(args.out, `${prefix}${camera.name}.png`);
    await writeFile(file, frame.image);
    console.log(`${file}: song time ${frame.clock}`);
    cells.push(frame.image);
    labels.push(`${camera.name}, ${pieceName(args)} at ${time} s`);
  }
  return { cells, labels };
}

async function partTarget(args: PlayArgs): Promise<AimTarget | null> {
  const changes = args.holdsIndex === null ? null : setHolds(args.holds[args.holdsIndex] ?? '');
  let target: AimTarget | null = null;
  try {
    target = args.at ? await aimTarget(args.demo, args.at, args.midi, args.recast?.recast) : null;
  } finally {
    changes?.undo();
  }
  if (changes) {
    console.log(`${args.out}: the hold changes ${changes.text}.`);
  }
  if (target) {
    console.log(aimTargetText(pieceName(args), target));
  }
  return target;
}

const STRIP_COLUMNS = 8;

const STRIP_CELL_WIDTH = 300;

async function stripFrames(
  browser: Browser,
  site: string,
  args: PlayArgs,
  camera: PlayCamera,
  tree: string,
  target: AimTarget | null,
): Promise<Buffer[]> {
  const times = args.strip ?? [];
  const frame = `${tree}, camera ${camera.name}, ${pieceText(args.demo, args.midi)}, strip`;
  const page = await openPlay(browser, site, args, camera, target, frame);
  try {
    const images: Buffer[] = [];
    for (const [i, song] of times.entries()) {
      await page.evaluate(
        ({ key, frozen }) => {
          Reflect.set(window, key, frozen);
          return new Promise<void>((done) => {
            requestAnimationFrame(() => requestAnimationFrame(() => done()));
          });
        },
        { key: FREEZE_KEY, frozen: { song, wall: FREEZE_WALL + song } },
      );
      if (i === 0) {
        await playWait(`the bar to hide in ${BAR_WAIT_MS / 1000} s`, frame, () =>
          page.waitForSelector('.bar.is-hidden', { state: 'attached', timeout: BAR_WAIT_MS }),
        );
        await page.waitForTimeout(300);
      }
      images.push(await page.screenshot({ type: 'png' }));
    }
    const automatic = await page.$eval('button.camera', (element) =>
      element.getAttribute('aria-pressed'),
    );
    if (args.cinematic && automatic !== 'true') {
      throw new Error(`The camera of the frames of ${frame} is not in Cinematic mode.`);
    }
    return images;
  } finally {
    await page.close();
  }
}

function stripCell(frame: CellSize): CellSize {
  return {
    width: STRIP_CELL_WIDTH,
    height: Math.round((STRIP_CELL_WIDTH * frame.height) / frame.width),
  };
}

async function writeStrip(
  args: PlayArgs,
  camera: PlayCamera,
  prefix: string,
  images: readonly Buffer[],
): Promise<void> {
  for (const [i, image] of images.entries()) {
    await writeFile(
      join(args.out, `${prefix}${camera.name}-${String(i).padStart(2, '0')}.png`),
      image,
    );
  }
}

/**
 * The key holds the tree of the commit, the entry and each module of this tool,
 * `tools/measure/src/screenshots.ts`, the lockfile of `node_modules`, the piece (the bytes of the
 * file of `--midi`, or the demo), the camera with the camera of `--at`, the size of the frames,
 * Cinematic mode, and the times of the strip. A frozen song time makes the frames of one key the
 * same, so a second run reads them.
 */
function stripCacheDir(
  args: PlayArgs,
  camera: PlayCamera,
  target: AimTarget | null,
): string | null {
  if (process.env[PROBE_NO_CACHE] === '1' || args.base === null) {
    return null;
  }
  const tree = spawnSync('git', ['rev-parse', '--verify', `${args.base}^{tree}`], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  if (tree.status !== 0) {
    throw new Error(`git does not know the commit "${args.base}".`);
  }
  const file = (path: string): string => (existsSync(path) ? sha256(readFileSync(path)) : 'none');
  const aim = camera.aim && target ? aimPose(target.place, target.box, camera.aim) : null;
  const fields = [
    'close-views strip 1',
    tree.stdout.trim(),
    file(join(import.meta.dirname, '..', 'close-views.ts')),
    ...readdirSync(import.meta.dirname)
      .toSorted()
      .map((name) => file(join(import.meta.dirname, name))),
    file(fileURLToPath(import.meta.resolve('@pawchestra/measure/screenshots.ts'))),
    file(join(ROOT, 'node_modules', '.pnpm', 'lock.yaml')),
    args.midi === null ? `demo ${args.demo}` : `midi ${file(args.midi)}`,
    camera,
    aim,
    args.frame,
    args.cinematic,
    args.strip,
  ];
  return join(probeCacheDir(), `strip-${sha256(JSON.stringify(fields))}`);
}

async function cachedStrip(dir: string | null, count: number): Promise<Buffer[] | null> {
  if (dir === null || !existsSync(dir) || readdirSync(dir).length !== count) {
    return null;
  }
  return Promise.all(
    Array.from({ length: count }, (_, i) =>
      readFile(join(dir, `${String(i).padStart(2, '0')}.png`)),
    ),
  );
}

/**
 * The frames go into a part folder first, so that a stop or a second run at the same time leaves no
 * half folder.
 */
async function storeStrip(dir: string | null, images: readonly Buffer[]): Promise<void> {
  if (dir === null) {
    return;
  }
  const part = `${dir}.${process.pid}.part`;
  await mkdir(part, { recursive: true });
  for (const [i, image] of images.entries()) {
    await writeFile(join(part, `${String(i).padStart(2, '0')}.png`), image);
  }
  await rm(dir, { recursive: true, force: true });
  await rename(part, dir);
}

async function writePairs(
  browser: Browser,
  args: PlayArgs,
  camera: PlayCamera,
  before: readonly Buffer[],
  after: readonly Buffer[],
  label: string,
): Promise<void> {
  await writeStrip(args, camera, 'strip-base-', before);
  const name = label.split(' ')[0] ?? label;
  const cells = before.flatMap((image, i) => [image, after[i] ?? image]);
  const labels = (args.strip ?? []).flatMap((song) => [
    `${song.toFixed(2)} s ${name}`,
    `${song.toFixed(2)} s tree`,
  ]);
  const sheet = await grid(browser, cells, labels, STRIP_COLUMNS, stripCell(args.frame));
  await writeImage(browser, sheet, join(args.out, `strip-pairs-${camera.name}`));
}

/** The player of `--at` comes from the working tree, so the cameras of the commit stay the same. */
export async function stripViews(args: PlayArgs, site: TreeSite): Promise<CommitRender | null> {
  const { browser } = site;
  const times = args.strip ?? [];
  const target = await partTarget(args);
  const after = new Map<PlayCamera, Buffer[]>();
  for (const camera of args.cameras) {
    const images = await stripFrames(browser, site.base, args, camera, 'the working tree', target);
    after.set(camera, images);
    await writeStrip(args, camera, 'strip-', images);
    const labels = times.map((song) => `${song.toFixed(2)} s`);
    const sheet = await grid(browser, images, labels, STRIP_COLUMNS, stripCell(args.frame));
    await writeImage(browser, sheet, join(args.out, `strip-${camera.name}`));
  }
  if (args.base === null) {
    return null;
  }

  const dirs = new Map(args.cameras.map((camera) => [camera, stripCacheDir(args, camera, target)]));
  const cached = await Promise.all(
    args.cameras.map((camera) => cachedStrip(dirs.get(camera) ?? null, times.length)),
  );
  if (cached.every((images) => images !== null)) {
    const label = `${args.base} (${shortHash(args.base)})`;
    for (const [i, camera] of args.cameras.entries()) {
      const dir = dirs.get(camera) ?? '';
      console.log(`base: cached (${label}, ${camera.name}, ${dir.slice(-64, -52)})`);
      await writePairs(browser, args, camera, cached[i] ?? [], after.get(camera) ?? [], label);
    }
    return null;
  }
  return async (other, label) => {
    for (const camera of args.cameras) {
      const before = await stripFrames(browser, other, args, camera, label, target);
      await storeStrip(dirs.get(camera) ?? null, before);
      await writePairs(browser, args, camera, before, after.get(camera) ?? [], label);
    }
  };
}

/**
 * The shot of `--shot` comes from the working tree, and the commit renders the same song time. The
 * player of `--at` also comes from the working tree, so the cameras of the commit stay the same.
 */
export async function playViews(args: PlayArgs, site: TreeSite): Promise<CommitRender> {
  const { browser } = site;
  const columns = args.cameras.length;
  const time = await playTimeSec(args);
  const target = await partTarget(args);
  if (args.cinematic) {
    console.log(await shotAtText(args, time));
  }
  const after = await renderPlay(
    browser,
    site.base,
    args,
    time,
    'play-',
    'the working tree',
    target,
  );
  const sheet = await grid(
    browser,
    after.cells,
    after.labels,
    columns,
    playCell(columns, args.frame),
  );
  await writeImage(browser, sheet, join(args.out, 'play-views'));

  return async (other, label) => {
    if (args.time.kind === 'shot') {
      console.log(
        `${label} renders the same song time, ${time} s. Its shot plan can give another shot there.`,
      );
    }
    const before = await renderPlay(browser, other, args, time, 'play-base-', label, target);
    const labels = baseGridLabels(after.labels, label);
    const cells = [...before.cells, ...after.cells];
    const both = await grid(browser, cells, labels, columns, playCell(columns, args.frame));
    await writeImage(browser, both, join(args.out, 'play-base-views'));
  };
}
