/**
 * Makes the pictures of the venues (design 2.8). Each venue gets two WebP pictures. Both show the
 * stage and the light effects of the venue, with no props and no players, because they depend on
 * the piece, and with no baked shadows of them. A hidden stage would leave a black floor.
 *
 * - The picture for the setting "Scene" in `apps/web/public/scenes/`: 192 × 120 px, a crop of a
 *   frame of a window of 1440 × 900 px with the open drawer.
 * - The picture for the back of the postcard of a scene change in
 *   `apps/web/public/scenes/postcards/`: the box that the card copies, in the window of
 *   `POSTCARD_CAPTURE` with the open drawer, so that the card has room around the view middle for
 *   each window size. The tool fails when the geometry of the app differs from
 *   `POSTCARD_CAPTURE`.
 *
 * The tool opens the dev server of `--base` in Google Chrome with the GPU, because the software
 * renderer of a headless browser builds a venue too slowly. In the page, it wraps
 * `StageScene.show()`, so that each new layout hides its props and players, and it wraps
 * `Postcard.cover()`, so that the tool reads the box of the app. Then it bakes the light on the
 * stage again with no props and no body proxies. Start the dev server first (`pnpm dev`), and give
 * its URL with `--base`. `--out` sets the folder of the pictures (the postcards go into its
 * `postcards/`), `--settle` the wait for each venue in milliseconds, and `--only small` or
 * `--only postcard` makes one kind of picture.
 *
 * Usage: pnpm scene-pictures [--base <url>] [--out <dir>] [--settle <ms>] [--only small|postcard]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';

import { devServerPath } from './dev-server.ts';
import { ROOT } from './ref-tree.ts';

/** The window of the small pictures. The drawer is open on the tab "Settings". */
const PAGE = { width: 1440, height: 900 } as const;

/** So that a crop has enough pixels, also for a screen of two device pixels for each CSS pixel. */
const SCREEN_SCALE = 2;

const PICTURE = { width: 192, height: 120 } as const;

/** The wait for the first piece in a cold page: a large window builds it slowly. */
const LOAD_MS = 12_000;

const WEBP_QUALITY = 80;

/** How far the geometry of the app may differ from `POSTCARD_CAPTURE`, in CSS pixels or in scale. */
const GEOMETRY_TOLERANCE = { place: 0.5, scale: 0.002 } as const;

interface VenueShot {
  readonly id: string;
  readonly label: string;
  /** The crop of the small picture: width, height, left, and top, in CSS pixels. */
  readonly crop: readonly [number, number, number, number];
}

/** A box of the page in CSS pixels, as `copiedBox()` of the postcard gives it. */
interface PageBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

interface ViewGeometry {
  readonly scale: number;
  readonly x: number;
  readonly y: number;
}

/** `POSTCARD_CAPTURE` of `ui/postcard.ts`. */
interface CaptureGeometry {
  readonly window: { readonly width: number; readonly height: number };
  readonly view: ViewGeometry;
  readonly picture: { readonly width: number; readonly height: number };
}

/** The geometry that the app gives at the capture of a venue. */
interface AppGeometry {
  readonly view: ViewGeometry | null;
  readonly box: PageBox | undefined;
}

/** The parts of the shown venue that a frame hides (`StageScene.show()`). */
interface LayerView {
  /** The bake of the light of the props on the stage, or `null` for a GPU that cannot make it. */
  readonly bake: { bodies: unknown } | null;
  readonly props: {
    visible: boolean;
    readonly geometry: {
      readonly drawRange: { readonly start: number; readonly count: number };
      setDrawRange: (start: number, count: number) => void;
    };
  };
  readonly players: readonly { readonly parent: { visible: boolean } | null }[];
}

/** The scene of the page that the tool reads and rebakes. */
interface SceneHandle {
  scene: {
    readonly frame: ViewGeometry | null;
    restoreSteps: () => Generator<unknown, unknown, undefined>;
  } | null;
}

/** The tool puts this object on the window of the page, as `sceneShot`. */
interface ShotState {
  /** Bakes the light on the stage again with no props, so that the stage has no shadow of them. */
  bareStage: () => Promise<void>;
  geometry: () => AppGeometry;
  capture: CaptureGeometry;
  /** The boxes of the calls of `Postcard.cover()`, one for each change of the venue. */
  boxes: PageBox[];
}

declare global {
  interface Window {
    sceneShot?: ShotState;
  }
}

/**
 * The hall comes after the town, because the first layout of the page shows before the tool wraps
 * `show()`, so the hall needs a second build.
 */
const VENUES: readonly VenueShot[] = [
  { id: 'christmas-town', label: 'Town', crop: [640, 400, 230, 0] },
  { id: 'hall', label: 'Concert hall', crop: [1088, 680, 0, 0] },
  { id: 'wood-hall', label: 'Wood hall', crop: [1088, 680, 0, 0] },
  { id: 'sunny-island', label: 'Island', crop: [608, 380, 600, 0] },
];

const HIDE_UI =
  'body > :not(canvas), body > :not(canvas) * { opacity: 0 !important; } ' +
  '.drawer { display: none !important; }';

const { values } = parseArgs({
  options: {
    base: { type: 'string', default: 'http://localhost:5173/' },
    out: { type: 'string', default: 'apps/web/public/scenes' },
    settle: { type: 'string', default: '9000' },
    only: { type: 'string' },
  },
});
const settleMs = Number(values.settle);
const frames = mkdtempSync(join(tmpdir(), 'scene-pictures-'));

function writePicture(id: string, frame: string, filter: string, folder: string): void {
  const picture = join(frames, `${id}-${basename(folder)}.png`);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', '-i', frame, '-vf', filter, picture]);
  mkdirSync(folder, { recursive: true });
  const out = join(folder, `${id}.webp`);
  execFileSync('cwebp', ['-quiet', '-q', String(WEBP_QUALITY), '-m', '6', picture, '-o', out]);
  console.log(`${id}: ${out}`);
}

/** Opens the app in a window, and wraps the scene and the postcard of the page. */
async function openApp(
  browser: Browser,
  viewport: { width: number; height: number },
  deviceScaleFactor: number,
): Promise<Page> {
  const page = await browser.newPage({ viewport, deviceScaleFactor });
  await page.addInitScript(() => {
    performance.setResourceTimingBufferSize(5000);
  });
  await page.goto(values.base);
  await page.waitForTimeout(LOAD_MS);
  await page.evaluate(
    async (paths) => {
      // The dev server adds `?t=` to the URL of a module that changed after its start. A path
      // with no query would give a second instance of the module, so the page gives the URL.
      const loaded = new Map(
        performance
          .getEntriesByType('resource')
          .map((entry) => [new URL(entry.name).pathname, entry.name]),
      );
      const load = (path: string) => import(/* @vite-ignore */ loaded.get(path) ?? path);
      const scene = await load(paths.scene);
      const card = await load(paths.postcard);
      const slices = await load(paths.slices);
      const target: SceneHandle = { scene: null };
      let shown: LayerView | null = null;
      const apply = (view: LayerView) => {
        view.props.visible = false;
        for (const player of view.players) {
          if (player.parent) {
            player.parent.visible = false;
          }
        }
      };
      const proto = scene.StageScene.prototype;
      const show = proto.show;
      proto.show = function (prepared: { view: LayerView }) {
        target.scene = this;
        shown = prepared.view;
        apply(prepared.view);
        return show.call(this, prepared);
      };
      const boxes: PageBox[] = [];
      const cover = card.Postcard.prototype.cover;
      card.Postcard.prototype.cover = function (change: { view: unknown }, free: PageBox) {
        boxes.push(card.copiedBox(free, change.view));
        return cover.call(this, change, free);
      };
      const shot: ShotState = {
        // The bake of a restored context takes its casters from the layout: the props, and the
        // proxies of the bodies that shade the sky. An empty draw range and no proxies leave the
        // stage with no shadow of the players and their chairs.
        bareStage: async () => {
          if (!target.scene || !shown?.bake) {
            return;
          }
          const bake = shown.bake;
          const geometry = shown.props.geometry;
          const { start, count } = geometry.drawRange;
          const bodies = bake.bodies;
          geometry.setDrawRange(0, 0);
          bake.bodies = null;
          try {
            await slices.runSliced(target.scene.restoreSteps(), () => true);
          } finally {
            geometry.setDrawRange(start, count);
            bake.bodies = bodies;
          }
        },
        geometry: () => ({ view: target.scene?.frame ?? null, box: boxes.at(-1) }),
        capture: card.POSTCARD_CAPTURE,
        boxes,
      };
      window.sceneShot = shot;
    },
    {
      scene: devServerPath(ROOT, 'packages/render/src/stage-scene.ts'),
      slices: devServerPath(ROOT, 'packages/render/src/slices.ts'),
      postcard: devServerPath(ROOT, 'apps/web/src/ui/postcard.ts'),
    },
  );
  if (!(await page.$('.drawer:not([hidden])'))) {
    await page.click('.drawer-button');
  }
  await page.click('#tab-settings');
  return page;
}

/** Changes the venue, and waits for the build and the settle of the light. */
async function changeVenue(page: Page, venue: VenueShot): Promise<void> {
  const calls = await page.evaluate(() => window.sceneShot?.boxes.length ?? 0);
  await page.locator('.settings').getByRole('button', { name: venue.label, exact: true }).click();
  await page.waitForFunction((count) => (window.sceneShot?.boxes.length ?? 0) > count, calls, {
    timeout: 30_000,
  });
  await page.waitForTimeout(800);
  await page.waitForFunction(() => !document.body.classList.contains('is-building'), null, {
    timeout: 120_000,
  });
  await page.waitForTimeout(settleMs);
}

/** Bakes the light on the stage again with no props, and waits for the light to settle. */
async function bareVenue(page: Page): Promise<void> {
  await page.evaluate(() => window.sceneShot?.bareStage());
  await page.waitForTimeout(settleMs / 3);
}

/** Takes a frame of the venue with the UI hidden. */
async function frameOf(page: Page, venue: VenueShot): Promise<string> {
  const hide = await page.addStyleTag({ content: HIDE_UI });
  await page.waitForTimeout(1200);
  const frame = join(frames, `${venue.id}.png`);
  await page.screenshot({ path: frame });
  await hide.evaluate((element) => {
    element.parentNode?.removeChild(element);
  });
  return frame;
}

function near(a: number, b: number, tolerance: number): boolean {
  return Math.abs(a - b) <= tolerance;
}

/** Stops with the values of the app when they differ from `POSTCARD_CAPTURE`. */
function checkGeometry(venue: VenueShot, capture: CaptureGeometry, app: AppGeometry): void {
  const { view, box } = app;
  const { place, scale } = GEOMETRY_TOLERANCE;
  const expected = capture.view;
  const ok =
    view !== null &&
    box !== undefined &&
    near(view.scale, expected.scale, scale) &&
    near(view.x, expected.x, place) &&
    near(view.y, expected.y, place) &&
    near(box.left, 0, place) &&
    near(box.top, 0, place) &&
    near(box.right - box.left, capture.picture.width, 1) &&
    near(box.bottom - box.top, capture.picture.height, 1);
  if (ok) {
    return;
  }
  const given =
    view && box
      ? { view, picture: { width: box.right - box.left, height: box.bottom - box.top }, box }
      : app;
  throw new Error(
    `The app geometry for ${venue.id} differs from POSTCARD_CAPTURE in apps/web/src/ui/postcard.ts.\n` +
      `Window: ${capture.window.width} x ${capture.window.height} px with the open drawer.\n` +
      `Expected: ${JSON.stringify({ view: capture.view, picture: capture.picture })}\n` +
      `Given by the app: ${JSON.stringify(given)}\n` +
      'Set the values of the app in POSTCARD_CAPTURE, and run the tool again.',
  );
}

/** Reads `POSTCARD_CAPTURE` from the app. */
async function readCapture(browser: Browser): Promise<CaptureGeometry> {
  const page = await openApp(browser, PAGE, 1);
  const capture = await page.evaluate(() => window.sceneShot?.capture);
  await page.close();
  if (!capture) {
    throw new Error('The page gave no capture geometry.');
  }
  return capture;
}

/** The small pictures, in a window of 1440 × 900 px at two device pixels for each CSS pixel. */
async function smallPictures(browser: Browser): Promise<void> {
  const page = await openApp(browser, PAGE, SCREEN_SCALE);
  for (const venue of VENUES) {
    await changeVenue(page, venue);
    await bareVenue(page);
    const frame = await frameOf(page, venue);
    const crop = venue.crop.map((value) => value * SCREEN_SCALE).join(':');
    writePicture(
      venue.id,
      frame,
      `crop=${crop},scale=${PICTURE.width}:${PICTURE.height}:flags=lanczos`,
      values.out,
    );
  }
  await page.close();
}

/** The postcard pictures, in the window of `capture` at one device pixel for each CSS pixel. */
async function postcardPictures(browser: Browser, capture: CaptureGeometry): Promise<void> {
  const page = await openApp(browser, capture.window, 1);
  for (const venue of VENUES) {
    await changeVenue(page, venue);
    const app = await page.evaluate(() => window.sceneShot?.geometry());
    if (!app) {
      throw new Error('The page gave no geometry.');
    }
    checkGeometry(venue, capture, app);
    await bareVenue(page);
    const frame = await frameOf(page, venue);
    const { width, height } = capture.picture;
    writePicture(venue.id, frame, `crop=${width}:${height}:0:0`, join(values.out, 'postcards'));
  }
  await page.close();
}

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  if (values.only === 'small' || values.only === undefined) {
    await smallPictures(browser);
  }
  if (values.only === 'postcard' || values.only === undefined) {
    await postcardPictures(browser, await readCapture(browser));
  }
} finally {
  await browser.close();
  rmSync(frames, { recursive: true, force: true });
}
