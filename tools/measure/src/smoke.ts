/**
 * Runs the smoke test on the Vite dev server in headless Chromium: first paint, song play, the
 * bow arm of the first violin, and the camera modes. The tool prints the measured values and
 * exits with 1 when a check fails.
 *
 * Usage: pnpm smoke [--port <p>]
 *
 * --port <p>  Port of the Vite dev server, 1 to 65535 (also accepts --port=<p>). Default: 4180.
 */
import { join } from 'node:path';

import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { createServer } from 'vite';

import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { chromiumArgs } from './chromium-args.ts';
import { startCinematic } from './cinematic-mode.ts';
import { devServerConfig } from '@pawchestra/site/dev-server.ts';
import { firstPaintFailures, readFirstPaint } from './first-paint.ts';
import type { FirstPaint } from './first-paint.ts';

export const SMOKE = {
  /**
   * It holds the count-in of the default demo (1.617 s for the Boulanger demo, design 5.4) and
   * about 2.4 s of music.
   */
  playSec: 4,
  sampleMs: 100,
  /** The song time must increase by this part of the play time, at least. */
  songShare: 0.8,
  musicSec: 2,
  armTurn: 0.05,
  /**
   * The opening shot holds the default view for the count-in, then it pushes in to 0.92 (design
   * 5.6). In the Boulanger demo, it moves about 0.14 m in the first 2.4 s after the downbeat. The
   * default view at 37 m with a push-in to 0.88 moved about 0.6 m.
   */
  cameraMove: 0.08,
  dragPx: 6,
  /**
   * A drag of 6 px turns the camera by about 2.4°. The drag comes in the opening shot, the default
   * view at about 21 m, so the camera moves by about 0.5 m to 0.9 m. A jump to the orbit limit of
   * the first design moved it by more than 10 m.
   */
  dragMove: 2.5,
} as const;

export interface PlaySample {
  readonly elapsedSec: number;
  readonly songTime: number;
}

export interface SmokeSample extends PlaySample {
  /** The rotations (x, y, z, w) of the upper arm and of the forearm of the first violin. */
  readonly arm: readonly number[];
  readonly camera: readonly number[];
}

interface CameraChecks {
  readonly modeAtLoad: string;
  readonly modeReduced: string;
  readonly dragMove: number;
  readonly modeAfterDrag: string;
  readonly modeAfterButton: string;
  readonly modeAfterKey: string;
}

interface PlayRun {
  readonly samples: readonly PlaySample[];
  readonly canvasDrawn: boolean;
  readonly errors: readonly string[];
}

export interface SmokeRun extends PlayRun {
  readonly songTimeBefore: number;
  readonly cameraBefore: readonly number[];
  readonly samples: readonly SmokeSample[];
  readonly camera: CameraChecks;
  readonly firstPaint: FirstPaint;
}

export function cameraMove(run: Pick<SmokeRun, 'cameraBefore' | 'samples'>): number {
  const first = run.cameraBefore;
  let move = 0;
  for (const sample of run.samples) {
    const [x = 0, y = 0, z = 0] = sample.camera;
    move = Math.max(
      move,
      Math.hypot(x - (first[0] ?? 0), y - (first[1] ?? 0), z - (first[2] ?? 0)),
    );
  }
  return move;
}

function turnBetween(a: readonly number[], b: readonly number[], offset: number): number {
  let dot = 0;
  for (let k = 0; k < 4; k++) {
    dot += (a[offset + k] ?? 0) * (b[offset + k] ?? 0);
  }
  return 2 * Math.acos(Math.min(1, Math.abs(dot)));
}

/** The instruments lift in the count-in (design 5.2), so the lift is over by then. */
export function armTurnAfterDownbeat(samples: readonly SmokeSample[]): number {
  const played = samples.filter((s) => s.songTime >= 0 && s.arm.length === 8);
  const first = played[0];
  let turn = 0;
  for (const sample of played) {
    if (first) {
      turn = Math.max(
        turn,
        turnBetween(first.arm, sample.arm, 0),
        turnBetween(first.arm, sample.arm, 4),
      );
    }
  }
  return turn;
}

/** The increase starts at the first sample of the count-in. */
export function playFailures(run: PlayRun): string[] {
  const failures: string[] = [];
  // A slow renderer, such as SwiftShader in CI, can show the song time of 0 from before the click
  // for a few frames.
  const countIn = run.samples.find((s) => s.songTime < 0);
  const first = countIn ?? run.samples[0];
  const last = run.samples.at(-1);
  if (!countIn) {
    failures.push('The song time did not read below 0 in the count-in.');
  }
  const advance = (last?.songTime ?? 0) - (first?.songTime ?? 0);
  const span = (last?.elapsedSec ?? 0) - (first?.elapsedSec ?? 0);
  if (!(advance >= SMOKE.songShare * span)) {
    failures.push(`The song time increased by ${advance.toFixed(3)} s in ${span.toFixed(3)} s.`);
  }
  if (!((last?.songTime ?? 0) >= SMOKE.musicSec)) {
    failures.push(`The song time reached ${(last?.songTime ?? 0).toFixed(3)} s only.`);
  }
  if (!run.canvasDrawn) {
    failures.push('The canvas is empty.');
  }
  for (const error of run.errors) {
    failures.push(`Page error: ${error}`);
  }
  return failures;
}

export function smokeFailures(run: SmokeRun): string[] {
  const failures = playFailures(run);
  const turn = armTurnAfterDownbeat(run.samples);
  if (!(turn >= SMOKE.armTurn)) {
    failures.push(`The bow arm of the first violin turned by ${turn.toFixed(3)} rad only.`);
  }
  const camera = run.camera;
  if (camera.modeAtLoad !== 'free' || camera.modeReduced !== 'free') {
    failures.push(
      `The camera mode at the load was ${camera.modeAtLoad}, and ${camera.modeReduced} with reduced motion.`,
    );
  }
  const moved = cameraMove(run);
  if (!(moved >= SMOKE.cameraMove)) {
    failures.push(`The camera moved by ${moved.toFixed(3)} m only in Cinematic mode.`);
  }
  if (camera.modeAfterDrag !== 'free' || !(camera.dragMove <= SMOKE.dragMove)) {
    failures.push(
      `A drag gave the mode ${camera.modeAfterDrag}, and moved the camera by ${camera.dragMove.toFixed(3)} m.`,
    );
  }
  if (camera.modeAfterButton !== 'cinematic' || camera.modeAfterKey !== 'free') {
    failures.push(
      `The button gave the mode ${camera.modeAfterButton}, and the key C ${camera.modeAfterKey}.`,
    );
  }
  failures.push(...firstPaintFailures(run.firstPaint));
  return failures;
}

async function readSample(page: Page, violin: number, clickMs: number): Promise<SmokeSample> {
  const elapsedSec = (Date.now() - clickMs) / 1000;
  return page.evaluate(
    ({ player, elapsed }) => {
      const hook = window.pawchestra;
      return {
        elapsedSec: elapsed,
        songTime: hook?.songTime ?? Number.NaN,
        arm: [
          ...(hook?.rotation(player, 'upperArmR') ?? []),
          ...(hook?.rotation(player, 'forearmR') ?? []),
        ],
        camera: [...(hook?.cameraPosition ?? [])],
      };
    },
    { player: violin, elapsed: elapsedSec },
  );
}

async function modeOf(page: Page): Promise<string> {
  return page.evaluate(() => window.pawchestra?.cameraMode ?? '');
}

async function checkCameraControls(
  page: Page,
): Promise<Omit<CameraChecks, 'modeAtLoad' | 'modeReduced'>> {
  await page.keyboard.press('Space');
  await page.waitForTimeout(300);
  const before = await page.evaluate(() => [...(window.pawchestra?.cameraPosition ?? [])]);
  const viewport = page.viewportSize() ?? { width: 1440, height: 900 };
  const x = viewport.width / 2;
  const y = viewport.height / 3;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + SMOKE.dragPx, y, { steps: 3 });
  await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => [...(window.pawchestra?.cameraPosition ?? [])]);
  const modeAfterDrag = await modeOf(page);
  await page.getByRole('button', { name: 'Cinematic camera' }).click();
  const modeAfterButton = await modeOf(page);
  await page.locator('#stage').focus();
  await page.keyboard.press('c');
  const modeAfterKey = await modeOf(page);
  return {
    dragMove: Math.hypot(
      (after[0] ?? 0) - (before[0] ?? 0),
      (after[1] ?? 0) - (before[1] ?? 0),
      (after[2] ?? 0) - (before[2] ?? 0),
    ),
    modeAfterDrag,
    modeAfterButton,
    modeAfterKey,
  };
}

async function runSmoke(
  page: Page,
  base: string,
  modeReduced: string,
  firstPaint: FirstPaint,
): Promise<SmokeRun> {
  const errors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') {
      errors.push(message.text());
    }
  });
  page.on('pageerror', (error) => {
    errors.push(error.message);
  });
  await page.goto(base);
  await page.waitForSelector(SAMPLES_READY, { timeout: 60_000 });
  const violin = await page.evaluate(() => window.pawchestra?.instruments.indexOf('violin') ?? -1);
  const modeAtLoad = await modeOf(page);
  await startCinematic(page);
  const before = await readSample(page, violin, Date.now());
  const songTimeBefore = before.songTime;
  await page.click(FIRST_PLAY);
  const clickMs = Date.now();
  const samples: SmokeSample[] = [];
  while (Date.now() < clickMs + SMOKE.playSec * 1000) {
    await page.waitForTimeout(SMOKE.sampleMs);
    samples.push(await readSample(page, violin, clickMs));
  }
  const shown = await page.screenshot({ type: 'png' });
  const controls = await checkCameraControls(page);
  await page.addStyleTag({ content: '#stage { visibility: hidden; }' });
  const hidden = await page.screenshot({ type: 'png' });
  return {
    songTimeBefore,
    cameraBefore: before.camera,
    samples,
    canvasDrawn: !shown.equals(hidden),
    errors,
    camera: { modeAtLoad, modeReduced, ...controls },
    firstPaint,
  };
}

async function reducedMode(browser: Browser, base: string): Promise<string> {
  const context = await browser.newContext({ reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.waitForFunction(() => window.pawchestra !== undefined);
    return await modeOf(page);
  } finally {
    await context.close();
  }
}

const DEFAULT_PORT = 4180;

export function smokePort(args: readonly string[]): number {
  const at = args.findIndex((arg) => arg === '--port' || arg.startsWith('--port='));
  if (at < 0) {
    return DEFAULT_PORT;
  }
  const flag = args[at] ?? '';
  const text = flag === '--port' ? args[at + 1] : flag.slice('--port='.length);
  const port = Number(text);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`The flag --port needs a port number, not "${text ?? ''}".`);
  }
  return port;
}

async function main(): Promise<void> {
  const port = smokePort(process.argv.slice(2));
  const server = await createServer(
    devServerConfig(join(import.meta.dirname, '..', '..', '..'), port),
  );
  await server.listen();
  const base = server.resolvedUrls?.local[0] ?? `http://localhost:${port}/`;
  const browser = await chromium.launch({ args: chromiumArgs(process.platform) });
  try {
    const modeReduced = await reducedMode(browser, base);
    const paintPage = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const firstPaint = await readFirstPaint(paintPage, base);
    await paintPage.close();
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    const run = await runSmoke(page, base, modeReduced, firstPaint);
    const last = run.samples.at(-1);
    const lowest = Math.min(...run.samples.map((s) => s.songTime));
    console.log(
      `Song time ${run.songTimeBefore.toFixed(3)} s before play, ${lowest.toFixed(3)} s in the count-in, ${last?.songTime.toFixed(3)} s after ${SMOKE.playSec} s.`,
    );
    console.log(
      `Turn of the bow arm after the downbeat: ${armTurnAfterDownbeat(run.samples).toFixed(3)} rad.`,
    );
    const { camera } = run;
    console.log(
      `Camera: ${camera.modeAtLoad} at the load (${camera.modeReduced} with reduced motion), moved ${cameraMove(run).toFixed(2)} m in play, ${camera.modeAfterDrag} after a drag of ${SMOKE.dragPx} px (moved ${camera.dragMove.toFixed(3)} m), ${camera.modeAfterButton} after the button, ${camera.modeAfterKey} after the key C.`,
    );
    console.log(
      `First paint: ${(firstPaint.whiteShare * 100).toFixed(1)}% white pixels, ring fill ${firstPaint.ringFill}.`,
    );
    const failures = smokeFailures(run);
    for (const failure of failures) {
      console.error(failure);
    }
    console.log(failures.length === 0 ? 'Smoke test: pass' : 'Smoke test: fail');
    process.exitCode = failures.length === 0 ? 0 : 1;
  } finally {
    await browser.close();
    await server.close();
  }
}

if (import.meta.main) {
  await main();
}
