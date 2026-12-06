/**
 * The renders of the mode `play` of the close views: the page of the app, the frames, the
 * strips and their cache, and the pairs of a base commit.
 */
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
 * Tells if the frames of a command line of the mode `play` freeze the song time of the page
 * ({@link freezePlugin}): a strip, and each frame of `--time` or `--shot` on a built site. A frame
 * of `--pause` needs the real play, and a site of `--url` has no plugin. Their frames come about
 * 1 to 2 s after the time, when the bar hides.
 *
 * @param args The command line.
 * @returns True for frames at the exact song time.
 */
function freezesTime(args: PlayArgs): boolean {
  return args.strip !== null || (!args.pause && args.url === null);
}

/**
 * Gives the plugins of the builds of a command line of the mode `play`.
 *
 * @param args The command line.
 * @returns The plugins: `aim` with `--at` or a camera in JSON, `freeze` for frames at the exact
 *   song time ({@link freezesTime}), and `recast` with `--recast`.
 */
export function playPluginKinds(args: PlayArgs): PlayPlugin[] {
  const aim = args.at !== null || args.cameras.some((camera) => camera.pose);
  return [
    ...(aim ? ['aim' as const] : []),
    ...(freezesTime(args) ? ['freeze' as const] : []),
    ...(args.recast ? ['recast' as const] : []),
  ];
}

/**
 * Gives the song time of the frames of the mode `play`. For `--shot`, it chooses the shot
 * ({@link chooseShot}) and prints it.
 *
 * @param args The command line.
 * @returns The song time, in seconds.
 */
async function playTimeSec(args: PlayArgs): Promise<number> {
  if (args.time.kind === 'song') {
    return args.time.sec;
  }
  const chosen = await chooseShot(args.demo, args.time.subject, args.midi, args.recast?.recast);
  console.log(chosenShotText(pieceName(args), chosen));
  return chosen.frameSec;
}

/**
 * Moves the seek bar of the app to a song time, as a drag of its thumb does.
 *
 * @param page The page of the app.
 * @param sec The song time, in seconds.
 */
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

/** The longest wait for the seek bar to reach the time of a play frame, in milliseconds. */
const SEEK_WAIT_MS = 60_000;

/** The longest wait for the bar to hide before a play frame, in milliseconds. */
const BAR_WAIT_MS = 10_000;

/**
 * Runs one wait of a play frame. A failure of the wait, such as a timeout of Playwright, then
 * names the frame: the tree, the camera, the demo, and the time.
 *
 * @param what The event of the wait, such as `the bar to hide in 10 s`.
 * @param frame The name of the frame.
 * @param wait The wait.
 * @returns The result of the wait.
 * @throws Error that names the wait and the frame, with the failure of the wait as its cause.
 */
async function playWait<T>(what: string, frame: string, wait: () => Promise<T>): Promise<T> {
  try {
    return await wait();
  } catch (cause) {
    throw new Error(`The wait for ${what} failed on the frame of ${frame}.`, { cause });
  }
}

/** The longest wait for the file of `--midi` to load and to play, in milliseconds. */
const MIDI_WAIT_MS = 60_000;

/**
 * Opens the file of `--midi` with the file input of the page, as a user selects a file, and waits
 * until the file plays: the canvas names a file of the user, the samples are ready, and the seek
 * bar shows at least 1 s. Then a motion of the pointer shows the bar.
 *
 * @param page The page of the app.
 * @param midi The path of the file.
 * @param frame The name of the frame, for the message of a failed wait.
 * @throws Error that names the frame, when the file does not play in {@link MIDI_WAIT_MS}.
 */
async function openMidi(page: Page, midi: string, frame: string): Promise<void> {
  await page.setInputFiles('input[type=file]', midi);
  await playWait(`the file to play in ${MIDI_WAIT_MS / 1000} s`, frame, async () => {
    await page.waitForSelector('#stage[data-demo="file"]', {
      state: 'attached',
      timeout: MIDI_WAIT_MS,
    });
    // The attribute of the samples and the seek bar change in the next frame of the new piece.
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
  // The bar hides while the file loads. A motion of the pointer shows it again, so that the tool
  // can click "Reset view".
  const size = page.viewportSize();
  await page.mouse.move((size?.width ?? 0) / 2, (size?.height ?? 0) / 3);
  await page.waitForSelector('.bar:not(.is-hidden)', { timeout: BAR_WAIT_MS });
}

/**
 * Opens the page of a play frame of a site, and sets its camera: it plays the demo, and closes the
 * drawer. With `--midi`, it then opens the file ({@link openMidi}). Out of Cinematic mode, it
 * moves the camera to the default view with "Reset view", and drags and turns the wheel of the
 * camera. In Cinematic mode, it turns on the cinematic camera before the play
 * ({@link startCinematic}), and then it does not touch the camera, so the shot plan of the app
 * moves it.
 * Then it moves the pointer onto the stage, so that the bar hides {@link BAR_HIDE_SEC} later.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param args The command line.
 * @param camera The camera.
 * @param target The player of `--at`, or `null`. A camera with an {@link AimView} then puts its
 *   camera ({@link aimPose}) into the query `aim` of the page, for a build of {@link aimPlugin}.
 * @param frame The name of the frame, for the message of a failed wait.
 * @returns The page. The caller closes it.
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
  // The page of a file of --midi opens the default demo, and then the file replaces it.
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
    // The open drawer keeps the bar and covers the right side of the stage (design 2.8). A phone
    // layout starts with the drawer closed, so its button does not show.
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
      // The wheel steps go to the element under the pointer, and the pointer is still on the
      // button "Reset view" when the camera has no drag.
      await page.mouse.move(DRAG_START.x, DRAG_START.y);
      for (let i = 0; i < Math.abs(camera.wheel); i++) {
        await page.mouse.wheel(0, camera.wheel > 0 ? -100 : 100);
        await page.waitForTimeout(30);
      }
    }
    // The pointer leaves the bar, so that the bar hides before the frame. A motion with no press
    // keeps the camera mode.
    await page.mouse.move(args.frame.width / 2, args.frame.height / 2);
    return page;
  } catch (error) {
    await page.close();
    throw error;
  }
}

/**
 * Renders one play frame of a site. A frame that freezes the song time ({@link freezesTime}) is a
 * strip of one frame ({@link stripFrames}): it shows the exact song time, and the poses at the
 * wall time {@link FREEZE_WALL} after it. Else it opens the page and sets the camera
 * ({@link openPlay}). A seek keeps the free camera of "Reset view" (design 2.5). Then it seeks to
 * {@link SEEK_LEAD_SEC} before the time, waits until the seek bar reaches the time, and waits
 * until the bar hides. The bar hides {@link BAR_HIDE_SEC} after the last motion of the pointer,
 * so the motion before the seek makes it hide before the frame. That frame comes about 1 to 2 s
 * after the time.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param args The command line.
 * @param camera The camera.
 * @param time The song time of the frame, in seconds.
 * @param tree The name of the tree of the site, such as `the working tree` or `main (cc83899c)`.
 * @param target The player of `--at`, or `null`. A camera with an {@link AimView} then puts its
 *   camera ({@link aimPose}) into the query `aim` of the page, for a build of {@link aimPlugin}.
 * @returns The PNG image, and the song time of the frame: the exact time, such as `39.75 s`, or
 *   the time of the bar, such as `0:41 on the bar`.
 * @throws Error that names the tree, the camera, the demo, and the time, when the seek bar does
 *   not reach the time in {@link SEEK_WAIT_MS}, when the bar does not hide in {@link BAR_WAIT_MS},
 *   or when the camera of a Cinematic frame is not in Cinematic mode.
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
        // The seek bar shows the whole seconds of the song time.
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
    // The bar fades out in 0.2 s.
    await page.waitForTimeout(300);
    if (args.pause) {
      await pauseFrame(page);
    }
    const image = await page.screenshot({ type: 'png' });
    const clock = await page.$eval('.bar .time', (element) => element.textContent ?? '');
    // The toggle "Cinematic camera" is on in Cinematic mode (design 2.5).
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

/**
 * Pauses the play of a page and waits until each player is in the rest pose (design 5.2): the
 * hold of {@link REST_TIMES} and the slowest lowering ({@link LOWER_MAX_SEC}). Then it hides the
 * bar, which shows while the play pauses, so that the frame shows the stage alone.
 *
 * @param page The page of the app, which plays.
 */
async function pauseFrame(page: Page): Promise<void> {
  // The hidden bar takes no pointer, so the click goes to the button itself.
  await page.$eval('.bar .play', (button) => {
    if (button instanceof HTMLButtonElement) {
      button.click();
    }
  });
  await page.waitForTimeout((REST_TIMES.hold + LOWER_MAX_SEC) * 1000 + 500);
  await page.addStyleTag({ content: '.bar { visibility: hidden !important; }' });
  await page.waitForTimeout(100);
}

/**
 * Renders the play frame of each camera on one site, and writes each frame as
 * `<prefix><camera>.png`.
 *
 * @param browser The browser.
 * @param site The URL of the site.
 * @param args The command line.
 * @param time The song time of the frames, in seconds.
 * @param prefix The start of the file names, such as `play-`.
 * @param tree The name of the tree of the site, for the message of a failed wait.
 * @param target The player of `--at`, or `null`.
 * @returns The frames and their labels, one for each camera.
 */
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

/**
 * Finds the player of `--at` of a part of the mode `play` ({@link aimTarget}), and prints it. A
 * part of one of several variants aims at the player with the hold changes of its variant.
 *
 * @param args The command line of the part.
 * @returns The player, or `null` with no `--at`.
 */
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

/** The frames of a strip in each row of its sheets: 4 pairs of the commit and the working tree. */
const STRIP_COLUMNS = 8;

/** The width of a frame in the sheets of a strip, in CSS pixels. */
const STRIP_CELL_WIDTH = 300;

/**
 * Renders the frames of `--strip` of one camera on one site: one page, whose song time each frame
 * freezes at its time ({@link freezePlugin}), with the wall time of the poses at
 * {@link FREEZE_WALL} after it.
 *
 * @param browser The browser.
 * @param site The URL of the site, a build with {@link freezePlugin}.
 * @param args The command line, with a strip.
 * @param camera The camera.
 * @param tree The name of the tree of the site, for the message of a failed wait.
 * @param target The player of `--at`, or `null`.
 * @returns The PNG image of each time of the strip.
 * @throws Error that names the frame, when the bar does not hide in {@link BAR_WAIT_MS}, or when
 *   the camera of a Cinematic strip is not in Cinematic mode.
 */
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
        // The bar fades out in 0.2 s.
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

/**
 * Gives the size of one frame in the sheets of a strip: {@link STRIP_CELL_WIDTH} wide, with the
 * aspect of the frame.
 *
 * @param frame The size of a play frame, in CSS pixels.
 * @returns The size of one cell, in CSS pixels.
 */
function stripCell(frame: CellSize): CellSize {
  return {
    width: STRIP_CELL_WIDTH,
    height: Math.round((STRIP_CELL_WIDTH * frame.height) / frame.width),
  };
}

/**
 * Writes the frames of a strip of one camera of one tree as `<prefix><camera>-<nn>.png`.
 *
 * @param args The command line, with a strip.
 * @param camera The camera.
 * @param prefix The start of the file names, such as `strip-` or `strip-base-`.
 * @param images The frames.
 */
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
 * Gives the folder of the cache of the frames of a strip of one camera on a commit:
 * `probe-cache/strip-<key>/` in the common folder of git. The key holds the tree of the commit,
 * the entry and each module of this tool, `tools/measure/src/screenshots.ts`, the lockfile of `node_modules`,
 * the piece (the bytes of the file of `--midi`, or the demo), the camera with the camera of `--at`,
 * the size of the frames, Cinematic mode, and the times of the strip. A frozen song time makes the
 * frames of one key the same, so a second run reads them.
 *
 * @param args The command line, with a strip and a base.
 * @param camera The camera.
 * @param target The player of `--at`, or `null`.
 * @returns The folder, or `null` with {@link PROBE_NO_CACHE} set to `1`.
 * @throws Error if git does not know the commit.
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

/**
 * Reads the frames of a strip from its cache folder ({@link stripCacheDir}).
 *
 * @param dir The folder, or `null`.
 * @param count The number of frames of the strip.
 * @returns The frames, or `null` when the folder does not hold each frame.
 */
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
 * Writes the frames of a strip into its cache folder. The frames go into a part folder first, so
 * that a stop or a second run at the same time leaves no half folder.
 *
 * @param dir The folder, or `null` for no cache.
 * @param images The frames.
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

/**
 * Writes the frames of the commit of a strip of one camera, and the sheet of pairs: each frame of
 * the commit on the left of the frame of the working tree at the same song time, 4 pairs in each
 * row, as `strip-pairs-<camera>.png` and `.webp`.
 *
 * @param browser The browser that draws the sheet.
 * @param args The command line, with a strip.
 * @param camera The camera.
 * @param before The frames of the commit.
 * @param after The frames of the working tree.
 * @param label The name of the commit, such as `main (cc83899c)`.
 */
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

/**
 * Renders the mode `play` with `--strip` into `<dir>`: for each camera, the frames of the working
 * tree as `strip-<camera>-<nn>.png`, and a sheet of them with the song time of each frame as
 * `strip-<camera>.png` and `.webp`. With `--base`, the frames of the commit come from their cache
 * ({@link stripCacheDir}), or the renders of the commit make them and fill the cache. Then the
 * tool writes them as `strip-base-<camera>-<nn>.png`, with the sheet of pairs
 * ({@link writePairs}). The player of `--at` comes from the working tree, so the cameras of the
 * commit stay the same.
 *
 * @param args The command line, with a strip.
 * @param site The site of the working tree.
 * @returns The renders of the commit, or `null` with no `--base` or with each frame of the commit
 *   in the cache.
 */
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
 * Renders the mode `play` into `<dir>`: the play frame of a demo at each camera, and the grid of
 * the frames with one column for each camera, as `play-views.png` and `.webp`. The renders of the
 * commit write each frame of the commit as `play-base-<camera>.png`, and put the row of the commit
 * above the row of the working tree in `play-base-views.png` and `.webp`. The shot of `--shot`
 * comes from the working tree, and the commit renders the same song time. The player of `--at`
 * also comes from the working tree, so the cameras of the commit stay the same.
 *
 * @param args The command line.
 * @param site The site of the working tree.
 * @returns The renders of the commit.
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
