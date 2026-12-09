/**
 * Makes the pictures of the venues (design 2.8). Each venue gets two WebP pictures:
 *
 * - The picture for the setting "Scene" in `apps/web/public/scenes/`: 192 × 120 px, a frame with no
 *   stage, no props, no players, and no light effects, cropped to the part above the stage.
 * - The picture for the back of the postcard of a scene change in
 *   `apps/web/public/scenes/postcards/`: the live view of the venue with the stage and the light
 *   effects, and with no props and no players, because they depend on the piece. Its crop is the
 *   box that the card copies at the capture window, so the card ends on the place of the live
 *   canvas.
 *
 * The tool opens the dev server of `--base` in Google Chrome with the GPU, because the software
 * renderer of a headless browser builds a venue too slowly. In the page, it wraps
 * `StageScene.show()`, so that each new layout shows the layers of the picture that the tool takes,
 * and it wraps `Postcard.cover()`, so that the tool reads the box of the app. Start the dev server
 * first (`pnpm dev`), and give its URL with `--base`. `--out` sets the folder of the pictures (the
 * postcards go into its `postcards/`), and `--settle` the wait for each venue in milliseconds.
 *
 * Usage: pnpm scene-pictures [--base <url>] [--out <dir>] [--settle <ms>]
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

import { devServerPath } from './dev-server.ts';
import { ROOT } from './ref-tree.ts';

/** The capture window. The drawer is open on the tab "Settings", where a user changes the scene. */
const PAGE = { width: 1440, height: 900 } as const;

/** So that a crop has enough pixels, also for a screen of two device pixels for each CSS pixel. */
const SCREEN_SCALE = 2;

const PICTURE = { width: 192, height: 120 } as const;

const WEBP_QUALITY = 80;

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

/** The parts of a venue that a frame shows. `stage` adds the stage and the light effects. */
type Layers = 'empty' | 'stage';

/** The parts of the shown venue that a frame hides (`StageScene.show()`). */
interface LayerView {
  readonly stageGroup: { visible: boolean };
  readonly props: { visible: boolean };
  readonly players: readonly { readonly parent: { visible: boolean } | null }[];
  readonly effects: readonly { visible: boolean }[];
}

/** The tool puts this object on the window of the page, as `sceneShot`. */
interface ShotState {
  setLayers: (layers: Layers) => void;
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
  { id: 'hall', label: 'Concert hall', crop: [832, 520, 129, 0] },
  { id: 'wood-hall', label: 'Wood hall', crop: [832, 520, 129, 0] },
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

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: PAGE, deviceScaleFactor: SCREEN_SCALE });
  await page.goto(values.base);
  await page.waitForTimeout(4000);
  await page.evaluate(
    async (paths) => {
      const scene = await import(/* @vite-ignore */ paths.scene);
      const card = await import(/* @vite-ignore */ paths.postcard);
      let shown: LayerView | null = null;
      let layers: Layers = 'empty';
      const apply = (view: LayerView) => {
        const stage = layers === 'stage';
        view.stageGroup.visible = stage;
        view.props.visible = false;
        for (const player of view.players) {
          if (player.parent) {
            player.parent.visible = false;
          }
        }
        for (const effect of view.effects) {
          effect.visible = stage;
        }
      };
      const proto = scene.StageScene.prototype;
      const show = proto.show;
      proto.show = function (prepared: { view: LayerView }) {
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
        setLayers: (value) => {
          layers = value;
          if (shown) {
            apply(shown);
          }
        },
        boxes,
      };
      window.sceneShot = shot;
    },
    {
      scene: devServerPath(ROOT, 'packages/render/src/stage-scene.ts'),
      postcard: devServerPath(ROOT, 'apps/web/src/ui/postcard.ts'),
    },
  );
  if (!(await page.$('.drawer:not([hidden])'))) {
    await page.click('.drawer-button');
  }
  await page.click('#tab-settings');
  for (const venue of VENUES) {
    const calls = await page.evaluate(() => window.sceneShot?.boxes.length ?? 0);
    await page.locator('.settings').getByRole('button', { name: venue.label, exact: true }).click();
    await page.waitForFunction((count) => window.sceneShot?.boxes.length ?? 0 > count, calls, {
      timeout: 30_000,
    });
    await page.waitForTimeout(800);
    await page.waitForFunction(() => !document.body.classList.contains('is-building'), null, {
      timeout: 120_000,
    });
    await page.waitForTimeout(settleMs);
    const box = await page.evaluate(() => window.sceneShot?.boxes.at(-1));
    if (!box) {
      throw new Error(`The app gave no postcard box for ${venue.id}.`);
    }
    const hide = await page.addStyleTag({ content: HIDE_UI });
    for (const layers of ['empty', 'stage'] as const) {
      await page.evaluate((value) => {
        window.sceneShot?.setLayers(value);
      }, layers);
      await page.waitForTimeout(1200);
      const frame = join(frames, `${venue.id}-${layers}.png`);
      await page.screenshot({ path: frame });
      if (layers === 'empty') {
        const crop = venue.crop.map((value) => value * SCREEN_SCALE).join(':');
        writePicture(
          venue.id,
          frame,
          `crop=${crop},scale=${PICTURE.width}:${PICTURE.height}:flags=lanczos`,
          values.out,
        );
      } else {
        const left = Math.round(box.left * SCREEN_SCALE);
        const top = Math.round(box.top * SCREEN_SCALE);
        const width = Math.round(box.right * SCREEN_SCALE) - left;
        const height = Math.round(box.bottom * SCREEN_SCALE) - top;
        console.log(`${venue.id}: box ${left}:${top} ${width} × ${height} device px`);
        writePicture(
          venue.id,
          frame,
          `crop=${width}:${height}:${left}:${top}`,
          join(values.out, 'postcards'),
        );
      }
    }
    await hide.evaluate((element) => {
      element.parentNode?.removeChild(element);
    });
    await page.evaluate(() => {
      window.sceneShot?.setLayers('empty');
    });
  }
} finally {
  await browser.close();
  rmSync(frames, { recursive: true, force: true });
}
