/**
 * Captures a play frame of the default demo and a close-view sheet of each gallery model from the
 * built site in headless Chromium. The tool writes WebP images and a `README.md` index into
 * `scratch/snapshots/<date>-<hash>/`, and prints each written path.
 *
 * Usage: pnpm snapshot
 */
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';

import { DEFAULT_DEMO } from '@pawchestra/core/contract/demos.ts';
import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { openShot, speciesSheet, startSite, toWebp } from './screenshots.ts';
import type { Shot } from './screenshots.ts';

export interface SnapshotCommit {
  readonly hash: string;
  /** As `YYYY-MM-DD`, in its own time zone. */
  readonly date: string;
  readonly subject: string;
  readonly dirty: boolean;
}

interface SnapshotImage {
  readonly file: string;
  readonly caption: string;
}

const SNAPSHOT_SEEK_SEC = 30;

/**
 * The bar hides 3 s after the last pointer event (design 2.3), so the frame shows the scene only.
 */
const SNAPSHOT_WAIT_SEC = 3.5;

const PLAY_SHOT: Shot = {
  file: 'play-1440x900.webp',
  path: `/#demo=${DEFAULT_DEMO}`,
  width: 1440,
  height: 900,
  ready: SAMPLES_READY,
};

export const SNAPSHOT_IMAGES: readonly SnapshotImage[] = [
  {
    file: PLAY_SHOT.file,
    caption: `The default demo during play, with the drawer closed, in the default view of "Reset view", ${SNAPSHOT_WAIT_SEC} s after a seek to ${SNAPSHOT_SEEK_SEC} s.`,
  },
  { file: 'species-sheet.webp', caption: 'A close view of each model of the gallery.' },
];

/**
 * The folder depends only on the commit, so a second run on the same commit writes the same files
 * again.
 */
export function snapshotFolder(commit: SnapshotCommit): string {
  return join('scratch', 'snapshots', `${commit.date}-${commit.hash}`);
}

export function snapshotIndex(commit: SnapshotCommit, images: readonly SnapshotImage[]): string {
  const lines = [
    `# Snapshot of ${commit.date}`,
    '',
    `Commit \`${commit.hash}\`: ${commit.subject}. \`pnpm snapshot\` made these images.`,
  ];
  if (commit.dirty) {
    lines.push('', 'The working tree had changes that were not committed.');
  }
  lines.push('', '| File | View |', '|---|---|');
  for (const image of images) {
    lines.push(`| [\`${image.file}\`](${image.file}) | ${image.caption} |`);
  }
  return `${lines.join('\n')}\n`;
}

function readCommit(root: string): SnapshotCommit {
  const git = (...args: string[]): string =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
  return {
    hash: git('rev-parse', '--short', 'HEAD'),
    date: git('log', '-1', '--format=%cd', '--date=format:%Y-%m-%d'),
    subject: git('log', '-1', '--format=%s'),
    dirty: git('status', '--porcelain') !== '',
  };
}

async function playFrame(browser: Browser, base: string): Promise<Buffer> {
  const page = await openShot(browser, base + PLAY_SHOT.path.slice(1), PLAY_SHOT);
  try {
    await page.click(FIRST_PLAY);
    await page.waitForTimeout(1500);
    await page.click('.close-drawer');
    await page
      .locator('.reset-view:not([hidden])')
      .click({ timeout: 1000 })
      .catch(() => undefined);
    await page.mouse.move(PLAY_SHOT.width / 2, PLAY_SHOT.height / 2);
    await page.$eval(
      '.seek',
      (element, value) => {
        if (element instanceof HTMLInputElement) {
          element.value = String(value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      SNAPSHOT_SEEK_SEC,
    );
    await page.waitForTimeout(SNAPSHOT_WAIT_SEC * 1000);
    return await page.screenshot({ type: 'png' });
  } finally {
    await page.close();
  }
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..', '..', '..');
  const commit = readCommit(root);
  const folder = snapshotFolder(commit);
  await mkdir(join(root, folder), { recursive: true });

  const site = await startSite(root);
  try {
    const pngs = [
      await playFrame(site.browser, site.base),
      await speciesSheet(site.browser, site.base),
    ];
    for (const [i, image] of SNAPSHOT_IMAGES.entries()) {
      const png = pngs[i];
      if (!png) {
        throw new Error(`No image for ${image.file}.`);
      }
      const webp = await toWebp(site.browser, png);
      await writeFile(join(root, folder, image.file), webp);
      console.log(`${join(folder, image.file)}: ${webp.byteLength} B`);
    }
  } finally {
    await site.close();
  }

  await writeFile(join(root, folder, 'README.md'), snapshotIndex(commit, SNAPSHOT_IMAGES));
  console.log(join(folder, 'README.md'));
}

if (import.meta.main) {
  await main();
}
