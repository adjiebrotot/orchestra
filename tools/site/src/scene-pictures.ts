/**
 * Makes the pictures of the venues (design 2.8): a frame of each venue with no stage, no props, no
 * players, and no light effects, cropped to the part above the stage. Each venue gets a picture of
 * 192 × 120 px for the setting "Scene" in `apps/web/public/scenes/`, and a picture of 1280 × 800 px
 * for the back of the postcard of a scene change in `apps/web/public/scenes/postcards/`. Both are
 * WebP.
 *
 * The tool opens the dev server of `--base` in Google Chrome with the GPU, because the software
 * renderer of a headless browser builds a venue too slowly. In the page, it wraps
 * `StageScene.show()`, so that each new layout hides the groups above. Then it selects each venue
 * in the tab "Settings", hides the UI, and takes a screenshot of the default view of Free mode.
 * `ffmpeg` crops and scales each frame, and `cwebp` encodes it.
 *
 * Start the dev server first (`pnpm dev`), and give its URL with `--base`.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from '@playwright/test';

import { devServerPath } from './dev-server.ts';
import { ROOT } from './ref-tree.ts';

/** The size of the page in CSS pixels, which the crops of {@link VENUES} use. */
const PAGE = { width: 1440, height: 900 } as const;

/**
 * The device pixels for each CSS pixel of the screenshots, so that a crop has enough pixels for
 * the postcard picture.
 */
const SCREEN_SCALE = 2;

/** The size of a picture in pixels: two times the size of a card in the tab "Settings". */
const PICTURE = { width: 192, height: 120 } as const;

/**
 * The size of a postcard picture in pixels. The card fills about 60% of the window (design 2.8),
 * so the picture is sharp on a large screen.
 */
const POSTCARD = { width: 1280, height: 800 } as const;

/** The quality of `cwebp`, from 0 to 100. */
const WEBP_QUALITY = 80;

/** A venue, the name of its button, and the crop of its frame above the stage, in CSS pixels. */
interface VenueShot {
  /** The scene id, which is also the name of the file. */
  readonly id: string;
  /** The text of the button of the setting "Scene". */
  readonly label: string;
  /** The crop: the width, the height, the left edge, and the top edge, at 16:10. */
  readonly crop: readonly [number, number, number, number];
}

/**
 * The venues in the order of the tool. The hall comes after the town, because the first layout
 * of the page shows before the tool wraps `show()`, so the hall needs a second build.
 */
const VENUES: readonly VenueShot[] = [
  { id: 'christmas-town', label: 'Town', crop: [640, 400, 230, 0] },
  { id: 'hall', label: 'Concert hall', crop: [832, 520, 129, 0] },
  { id: 'sunny-island', label: 'Island', crop: [608, 380, 600, 0] },
];

/** The CSS that hides each part of the page but the canvas, for the screenshot. */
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

const browser = await chromium.launch({
  channel: 'chrome',
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist'],
});
try {
  const page = await browser.newPage({ viewport: PAGE, deviceScaleFactor: SCREEN_SCALE });
  await page.goto(values.base);
  await page.waitForTimeout(4000);
  await page.evaluate(
    async (path) => {
      // The page imports the module from the dev server, so it gets the class of the app.
      const module = await import(/* @vite-ignore */ path);
      const proto = module.StageScene.prototype;
      const show = proto.show;
      proto.show = function (prepared: {
        view: {
          stageGroup: { visible: boolean };
          props: { visible: boolean };
          players: { parent: { visible: boolean } | null }[];
          effects: { visible: boolean }[];
        };
      }) {
        const { view } = prepared;
        view.stageGroup.visible = false;
        view.props.visible = false;
        for (const player of view.players) {
          if (player.parent) {
            player.parent.visible = false;
          }
        }
        for (const effect of view.effects) {
          effect.visible = false;
        }
        return show.call(this, prepared);
      };
    },
    devServerPath(ROOT, 'packages/render/src/stage-scene.ts'),
  );
  if (!(await page.$('.drawer:not([hidden])'))) {
    await page.click('.drawer-button');
  }
  await page.click('#tab-settings');
  for (const venue of VENUES) {
    await page.locator('.settings').getByRole('button', { name: venue.label, exact: true }).click();
    await page.waitForTimeout(800);
    await page.waitForFunction(() => !document.body.classList.contains('is-building'), null, {
      timeout: 120_000,
    });
    await page.waitForTimeout(settleMs);
    const hide = await page.addStyleTag({ content: HIDE_UI });
    await page.waitForTimeout(1200);
    const frame = join(frames, `${venue.id}.png`);
    await page.screenshot({ path: frame });
    await hide.evaluate((element) => {
      element.parentNode?.removeChild(element);
    });
    const crop = venue.crop.map((value) => value * SCREEN_SCALE).join(':');
    for (const [size, folder] of [
      [PICTURE, values.out],
      [POSTCARD, join(values.out, 'postcards')],
    ] as const) {
      const picture = join(frames, `${venue.id}-${size.width}.png`);
      execFileSync('ffmpeg', [
        '-loglevel',
        'error',
        '-y',
        '-i',
        frame,
        '-vf',
        `crop=${crop},scale=${size.width}:${size.height}:flags=lanczos`,
        picture,
      ]);
      mkdirSync(folder, { recursive: true });
      const out = join(folder, `${venue.id}.webp`);
      execFileSync('cwebp', ['-quiet', '-q', String(WEBP_QUALITY), '-m', '6', picture, '-o', out]);
      console.log(`${venue.id}: ${out}`);
    }
  }
} finally {
  await browser.close();
  rmSync(frames, { recursive: true, force: true });
}
