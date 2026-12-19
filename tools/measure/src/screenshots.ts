import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { preview } from 'vite';

import { DEFAULT_DEMO, SITE_DEMO_IDS } from '@pawchestra/core/contract/demos.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { SHOT_SEED, prepareShots } from '@pawchestra/core/shots/prepare.ts';
import type { ShotKind, ShotPlan } from '@pawchestra/core/shots/types.ts';
import { demoLayout } from './demo-layout.ts';
import { startCinematic } from './cinematic-mode.ts';
import { chromiumArgs } from './chromium-args.ts';
import { webRoot } from '@pawchestra/site/dev-server.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';

export interface Shot {
  readonly file: string;
  readonly path: string;
  readonly width: number;
  readonly height: number;
  readonly ready: string;
}

export const MAX_WEBP_BYTES = 300_000;

const SHEET = { scale: 3, cellWidth: 140, cellHeight: 175, columns: 6 } as const;

/**
 * The default view of each demo at 1440 × 900, the default demo at 390 × 844, the two gallery pages
 * at 1440 × 900, and the animal views at 1024 × 1024 (design 7.1, 9.8).
 */
export function reviewShots(): Shot[] {
  const demo = (id: string, width: number, height: number): Shot => ({
    file: `${id}-${width}x${height}.webp`,
    path: `/#demo=${id}`,
    width,
    height,
    ready: `canvas[data-demo="${id}"]`,
  });
  const gallery = (page: string): Shot => ({
    file: `gallery-${page}-1440x900.webp`,
    path: `/gallery.html?page=${page}`,
    width: 1440,
    height: 900,
    ready: `canvas[data-ready="${page}"]`,
  });
  return [
    ...SITE_DEMO_IDS.map((id) => demo(id, 1440, 900)),
    demo(DEFAULT_DEMO ?? '', 390, 844),
    gallery('species'),
    gallery('instruments'),
    {
      file: 'animals-views.webp',
      path: '/views.html',
      width: 1024,
      height: 1024,
      ready: 'canvas[data-ready="views"]',
    },
  ];
}

interface PlayShot extends Shot {
  readonly playSec: number;
}

/**
 * The page is ready when the `Player` has loaded the samples. The bar hides 3 s after the click on
 * play (design 2.3, 9.8).
 */
export function playShots(): PlayShot[] {
  const shot = (id: string, width: number, height: number): PlayShot => ({
    file: `${id}-play-${width}x${height}.webp`,
    path: `/#demo=${id}`,
    width,
    height,
    ready: SAMPLES_READY,
    playSec: 6,
  });
  return [
    shot(DEFAULT_DEMO ?? '', 1440, 900),
    shot('beethoven-9', 1440, 900),
    shot(DEFAULT_DEMO ?? '', 390, 844),
  ];
}

interface UiShot extends Shot {
  readonly scale: number;
  /**
   * `first`: the first screen with the samples ready. `playing`: after 4 s of play, with the drawer
   * open, as the state "Playing, drawer open" of `docs/prototype/ui.html`.
   */
  readonly state: 'first' | 'playing';
}

/** They have the sizes of the prototype screenshots in `docs/prototype/` (design 9.5, 9.8). */
export function uiShots(): UiShot[] {
  const shot = (state: UiShot['state'], width: number, height: number): UiShot => ({
    file: `ui-${state}-${width}x${height}.webp`,
    path: '/',
    width,
    height,
    ready: SAMPLES_READY,
    scale: width < 700 ? 2 : 1,
    state,
  });
  return [
    shot('first', 1440, 900),
    shot('playing', 1440, 900),
    shot('first', 390, 844),
    shot('playing', 390, 844),
  ];
}

interface CameraShot extends Shot {
  readonly kind: ShotKind;
  readonly seekSec: number;
}

const SHOT_KINDS: readonly ShotKind[] = ['conductor', 'side', 'section', 'solo', 'wide', 'high'];

const SHOT_WAIT_SEC = 1.5;

export function shotSeeks(plan: ShotPlan): { kind: ShotKind; seekSec: number }[] {
  const middle = plan.shots.slice(1, -1);
  return SHOT_KINDS.flatMap((kind) => {
    const shot = middle.find((s) => s.kind === kind && s.endSec - s.startSec >= 4);
    if (!shot) {
      return [];
    }
    return [{ kind, seekSec: Math.ceil(shot.startSec + 0.5) }];
  });
}

export function cameraShots(id: DemoId, plan: ShotPlan): CameraShot[] {
  return shotSeeks(plan).flatMap(({ kind, seekSec }) =>
    (
      [
        [1440, 900],
        [390, 844],
      ] as const
    ).map(([width, height]) => ({
      file: `shot-${id}-${kind}-${width}x${height}.webp`,
      path: `/#demo=${id}`,
      width,
      height,
      ready: SAMPLES_READY,
      kind,
      seekSec,
    })),
  );
}

function demoShotPlan(bytes: Uint8Array): ShotPlan {
  const { score, layout, models } = demoLayout(bytes, 'The demo is not valid');
  return prepareShots(score, layout, SHOT_SEED, models);
}

/** The bar hides 3 s after the click on play, so the screenshot shows the scene only. */
async function cameraScreenshot(browser: Browser, base: string, shot: CameraShot): Promise<Buffer> {
  const page = await openShot(browser, base + shot.path.slice(1), shot);
  try {
    await startCinematic(page);
    await page.click(FIRST_PLAY);
    const clicked = Date.now();
    await page.waitForTimeout(1500);
    await page.$eval(
      '.seek',
      (element, value) => {
        if (element instanceof HTMLInputElement) {
          element.value = String(value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      shot.seekSec,
    );
    const wait = Math.max(SHOT_WAIT_SEC * 1000, 3500 - (Date.now() - clicked));
    await page.waitForTimeout(wait);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

const UI_PLAY_SEC = 4;

interface DrawerShot extends Shot {
  readonly scale: number;
  readonly state: 'seats' | 'settings' | 'credits' | 'drop';
}

export function drawerShots(): DrawerShot[] {
  const shot = (state: DrawerShot['state'], width: number, height: number): DrawerShot => ({
    file: `ui-${state}-${width}x${height}.webp`,
    path: '/',
    width,
    height,
    ready: SAMPLES_READY,
    scale: width < 700 ? 2 : 1,
    state,
  });
  return (['seats', 'settings', 'credits', 'drop'] as const).flatMap((state) => [
    shot(state, 1440, 900),
    shot(state, 390, 844),
  ]);
}

interface LoadShot extends Shot {
  readonly scale: number;
  readonly state: 'loading' | 'error' | 'no-webgl2';
}

/** The index and six presets. */
const LOADING_REQUESTS = 7;

export function loadShots(): LoadShot[] {
  const ready = {
    // The load text shows at once, so the shot waits for the first preset that is ready.
    loading: '.first-screen .status:text-matches("instruments: [1-9]")',
    error: '.message:not([hidden])',
    'no-webgl2': '.full-page',
  } as const;
  const shot = (state: LoadShot['state'], width: number, height: number): LoadShot => ({
    file: `ui-${state}-${width}x${height}.webp`,
    path: '/',
    width,
    height,
    ready: ready[state],
    scale: width < 700 ? 2 : 1,
    state,
  });
  return (['loading', 'error', 'no-webgl2'] as const).flatMap((state) => [
    shot(state, 1440, 900),
    shot(state, 390, 844),
  ]);
}

/**
 * The context of the page routes the requests of the SF3 files, also those of the decode Worker.
 * For `loading`, it holds each request after the first seven, so that the progress stops at 6
 * presets.
 */
async function loadScreenshot(browser: Browser, base: string, shot: LoadShot): Promise<Buffer> {
  const context = await browser.newContext({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: shot.scale,
  });
  let release = (): void => undefined;
  const held = new Promise<void>((done) => {
    release = done;
  });
  let requests = 0;
  try {
    if (shot.state === 'error') {
      await context.route('**/sf/**', (route) => route.abort());
    }
    if (shot.state === 'loading') {
      await context.route('**/sf/**', async (route) => {
        requests++;
        if (requests > LOADING_REQUESTS) {
          await held;
          await route.abort().catch(() => undefined);
          return;
        }
        await route.continue();
      });
    }
    const page = await context.newPage();
    await page.goto(base + shot.path.slice(1));
    await page.waitForSelector(shot.ready, { timeout: 60_000 });
    if (shot.state === 'error') {
      await openDrawer(page);
      await page.mouse.move(0, 0);
    }
    // The decode of the presets that went through ends, and the ring stops.
    await page.waitForTimeout(shot.state === 'loading' ? 3000 : 300);
    return await page.screenshot({ type: 'png' });
  } finally {
    release();
    await context.close();
  }
}

/**
 * The pointer first moves over the bar, as the pointer of a person does, because the controls of a
 * hidden bar ignore the pointer (design 2.3).
 */
export async function openDrawer(page: Page): Promise<void> {
  if (await page.locator('.drawer').isVisible()) {
    return;
  }
  await page.hover('.bar');
  // The bar shows in the next frame.
  await page.waitForTimeout(100);
  await page.click('.bar button[aria-expanded]');
}

async function showDrawerState(page: Page, state: DrawerShot['state']): Promise<void> {
  if (state === 'drop') {
    // A drag of a file over the page shows the overlay. The shot needs no drop.
    await page.evaluate(() => {
      const transfer = new DataTransfer();
      transfer.items.add(new File([new Uint8Array(4)], 'piece.mid', { type: 'audio/midi' }));
      window.dispatchEvent(
        new DragEvent('dragenter', { dataTransfer: transfer, cancelable: true }),
      );
    });
  } else {
    await openDrawer(page);
    await page.click(state === 'seats' ? '#tab-seats' : '#tab-settings');
    if (state === 'seats') {
      await page.click('button[aria-label="Mute Cellos"]');
    }
    if (state === 'credits') {
      // The link "Credits" at the end of the tab "Settings" opens the credits dialog (design 2.8).
      await page.locator('.credits-line button').scrollIntoViewIfNeeded();
      await page.click('.credits-line button');
    }
  }
  await page.mouse.move(0, 0);
  // The bar hid 3 s after the click on play. It fades in again in 0.2 s.
  await page.waitForTimeout(500);
}

export async function openShot(
  browser: Browser,
  url: string,
  shot: Shot,
  scale = 1,
): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: shot.width, height: shot.height },
    deviceScaleFactor: scale,
  });
  page.on('pageerror', (error) => {
    console.error(`${shot.path}: ${error.message}`);
  });
  await page.goto(url);
  await page.waitForSelector(shot.ready, { timeout: 60_000 });
  await page.evaluate(
    () =>
      new Promise<void>((done) => {
        requestAnimationFrame(() => requestAnimationFrame(() => done()));
      }),
  );
  return page;
}

export async function toWebp(browser: Browser, png: Buffer): Promise<Buffer> {
  const page = await browser.newPage();
  const dataUrl = await page.evaluate(
    async ({ source, limit }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d')?.drawImage(image, 0, 0);
      let encoded = '';
      for (let quality = 0.92; quality > 0.3; quality -= 0.08) {
        encoded = canvas.toDataURL('image/webp', quality);
        // A base64 character holds 6 bits.
        if (((encoded.length - encoded.indexOf(',') - 1) * 3) / 4 <= limit) {
          break;
        }
      }
      return encoded;
    },
    { source: `data:image/png;base64,${png.toString('base64')}`, limit: MAX_WEBP_BYTES },
  );
  await page.close();
  return Buffer.from(dataUrl.slice(dataUrl.indexOf(',') + 1), 'base64');
}

/**
 * The screenshot has no labels, and each cell gets only the text of its own label. A crop of the
 * page with its labels shows parts of the labels of the next models.
 */
export async function speciesSheet(browser: Browser, base: string): Promise<Buffer> {
  const shot: Shot = {
    file: 'species-sheet.webp',
    path: '/gallery.html?page=species',
    width: 1440,
    height: 900,
    ready: 'canvas[data-ready="species"]',
  };
  const page = await openShot(browser, base + shot.path.slice(1), shot, SHEET.scale);
  // The panel covers the top left corner. The sheet does not need it.
  await page.addStyleTag({ content: '#controls { display: none; }' });
  const cells = await page.$$eval('#labels > span', (labels) =>
    labels.map((label) => {
      const box = label.getBoundingClientRect();
      return {
        x: box.x + box.width / 2,
        top: box.top,
        bottom: box.bottom,
        lines: (label.textContent ?? '').split('\n'),
      };
    }),
  );
  await page.addStyleTag({ content: '#labels { visibility: hidden; }' });
  const png = await page.screenshot({ type: 'png' });
  await page.close();
  const sheet = await browser.newPage();
  const result = await sheet.evaluate(
    async ({ source, places, size }) => {
      const image = new Image();
      image.src = source;
      await image.decode();
      const cellWidth = size.cellWidth * size.scale;
      const cellHeight = size.cellHeight * size.scale;
      const rows = Math.ceil(places.length / size.columns);
      const canvas = document.createElement('canvas');
      canvas.width = cellWidth * size.columns;
      canvas.height = cellHeight * rows;
      const context = canvas.getContext('2d');
      if (!context) {
        throw new Error('No 2D context.');
      }
      context.fillStyle = '#201c19';
      context.fillRect(0, 0, canvas.width, canvas.height);
      // The label text of the gallery: 12 px, centered, with a dark shadow.
      context.font = `${12 * size.scale}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'top';
      context.shadowColor = '#000';
      context.shadowOffsetY = size.scale;
      context.shadowBlur = 2 * size.scale;
      places.forEach((place, i) => {
        const left = place.x * size.scale - cellWidth / 2;
        const top = (place.bottom + 4) * size.scale - cellHeight;
        const x = (i % size.columns) * cellWidth;
        const y = Math.floor(i / size.columns) * cellHeight;
        context.drawImage(image, left, top, cellWidth, cellHeight, x, y, cellWidth, cellHeight);
        const lineHeight = ((place.bottom - place.top) * size.scale) / place.lines.length;
        context.fillStyle = '#ece6d6';
        place.lines.forEach((line, k) => {
          context.fillText(
            line,
            x + cellWidth / 2,
            y + place.top * size.scale - top + k * lineHeight,
          );
        });
      });
      return canvas.toDataURL('image/png');
    },
    {
      source: `data:image/png;base64,${png.toString('base64')}`,
      places: cells,
      size: SHEET,
    },
  );
  await sheet.close();
  return Buffer.from(result.slice(result.indexOf(',') + 1), 'base64');
}

export interface Site {
  readonly base: string;
  readonly browser: Browser;
  close(): Promise<void>;
}

/** The autoplay policy lets the click of a play shot start the audio. */
export async function startSite(root: string, port = 4179, outDir = 'dist'): Promise<Site> {
  const server = await preview({
    root: webRoot(root),
    build: { outDir: resolve(root, outDir) },
    preview: { port, strictPort: false, open: false },
  });
  const base = server.resolvedUrls?.local[0] ?? `http://localhost:${port}/`;
  const browser = await chromium.launch({ args: chromiumArgs(process.platform) });
  return {
    base,
    browser,
    close: async () => {
      await browser.close();
      await server.close();
    },
  };
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..', '..', '..');
  const [outArgument, ...flags] = process.argv.slice(2);
  if (!outArgument) {
    console.error(
      'Usage: pnpm screenshots <output directory> [--sheet] [--play] [--ui] [--drawer] [--load] [--shots]',
    );
    process.exitCode = 1;
    return;
  }
  if (!existsSync(join(root, 'dist', 'index.html'))) {
    console.error('No build in dist/. Run pnpm build first.');
    process.exitCode = 1;
    return;
  }
  const out = resolve(outArgument);
  await mkdir(out, { recursive: true });
  const site = await startSite(root);
  const { base, browser } = site;
  try {
    for (const shot of reviewShots()) {
      const page = await openShot(browser, base + shot.path.slice(1), shot);
      const png = await page.screenshot({ type: 'png' });
      await page.close();
      const webp = await toWebp(browser, png);
      await writeFile(join(out, shot.file), webp);
      console.log(`${shot.file}: ${webp.byteLength} B`);
    }
    if (flags.includes('--sheet')) {
      const webp = await toWebp(browser, await speciesSheet(browser, base));
      await writeFile(join(out, 'species-sheet.webp'), webp);
      console.log(`species-sheet.webp: ${webp.byteLength} B`);
    }
    if (flags.includes('--play')) {
      for (const shot of playShots()) {
        const page = await openShot(browser, base + shot.path.slice(1), shot);
        await page.click(FIRST_PLAY);
        await page.waitForTimeout(shot.playSec * 1000);
        const webp = await toWebp(browser, await page.screenshot({ type: 'png' }));
        await page.close();
        await writeFile(join(out, shot.file), webp);
        console.log(`${shot.file}: ${webp.byteLength} B`);
      }
    }
    if (flags.includes('--ui')) {
      for (const shot of uiShots()) {
        const page = await openShot(browser, base + shot.path.slice(1), shot, shot.scale);
        if (shot.state === 'playing') {
          await page.click(FIRST_PLAY);
          await page.waitForTimeout(UI_PLAY_SEC * 1000);
          // The open drawer keeps the bar (design 2.8).
          await openDrawer(page);
          await page.mouse.move(0, 0);
          // The bar hid 3 s after the click on play. It fades in again in 0.2 s.
          await page.waitForTimeout(500);
        }
        const webp = await toWebp(browser, await page.screenshot({ type: 'png' }));
        await page.close();
        await writeFile(join(out, shot.file), webp);
        console.log(`${shot.file}: ${webp.byteLength} B`);
      }
    }
    if (flags.includes('--load')) {
      // The full-page message needs a browser with WebGL2 off.
      const noWebgl2 = await chromium.launch({ args: ['--disable-webgl2', '--disable-es3-apis'] });
      try {
        for (const shot of loadShots()) {
          const png = await loadScreenshot(
            shot.state === 'no-webgl2' ? noWebgl2 : browser,
            base,
            shot,
          );
          const webp = await toWebp(browser, png);
          await writeFile(join(out, shot.file), webp);
          console.log(`${shot.file}: ${webp.byteLength} B`);
        }
      } finally {
        await noWebgl2.close();
      }
    }
    if (flags.includes('--shots')) {
      const demos = await patchedDemos();
      for (const id of SITE_DEMO_IDS) {
        const demo = demos.find((d) => d.file === `${id}.mid`);
        if (!demo) {
          continue;
        }
        for (const shot of cameraShots(id, demoShotPlan(demo.bytes))) {
          const webp = await toWebp(browser, await cameraScreenshot(browser, base, shot));
          await writeFile(join(out, shot.file), webp);
          console.log(`${shot.file}: ${webp.byteLength} B (seek ${shot.seekSec} s)`);
        }
      }
    }
    if (flags.includes('--drawer')) {
      for (const shot of drawerShots()) {
        const page = await openShot(browser, base + shot.path.slice(1), shot, shot.scale);
        await page.click(FIRST_PLAY);
        await page.waitForTimeout(UI_PLAY_SEC * 1000);
        await showDrawerState(page, shot.state);
        const webp = await toWebp(browser, await page.screenshot({ type: 'png' }));
        await page.close();
        await writeFile(join(out, shot.file), webp);
        console.log(`${shot.file}: ${webp.byteLength} B`);
      }
    }
  } finally {
    await site.close();
  }
}

if (import.meta.main) {
  await main();
}
