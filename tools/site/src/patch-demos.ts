// Writes the demo files of the site into apps/web/public/demos/ (design 8.3): each demo input after
// the checks and the program changes of `patchedDemos()` of `packages/core/src/test-demos.ts`.
// Usage: node tools/site/src/patch-demos.ts (`pnpm prepare-site` runs it)
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { buildScore } from '@pawchestra/core/score/score.ts';
import { DEMOS_DIR, patchedDemos } from '@pawchestra/core/test-demos.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { wholeSeconds } from '@pawchestra/web/app/time-text.ts';

import { webRoot } from './dev-server.ts';

/** One entry of `demos/demos.json`. */
interface ManifestEntry {
  id: string;
  title?: string;
  composer?: string;
  credit?: string;
  lengthSec?: number;
  links?: readonly { readonly text: string; readonly href: string }[];
}

/**
 * Brings `demos/demos.json` up to date with the files of `demos/src/`: a file with no entry gets
 * one at the end, with its file name as the title, and each entry with no `lengthSec` gets the
 * length of its score. An entry whose file is missing is an error.
 *
 * @param demos The demo files.
 */
async function updateManifest(demos: readonly DemoFile[]): Promise<void> {
  const path = join(DEMOS_DIR, 'demos.json');
  // SAFETY: the loop below checks the id of each entry.
  const entries = JSON.parse(await readFile(path, 'utf8')) as ManifestEntry[];
  let changed = false;
  for (const entry of entries) {
    if (!demos.some((demo) => demo.id === entry.id)) {
      throw new Error(`demos/demos.json names ${String(entry.id)}, which is not in demos/src/.`);
    }
  }
  for (const demo of demos) {
    if (!entries.some((entry) => entry.id === demo.id)) {
      entries.push({ id: demo.id, title: demo.id, composer: '', credit: '' });
      console.log(`Added ${demo.id} to demos/demos.json. Edit its title and composer there.`);
      changed = true;
    }
  }
  for (const entry of entries) {
    if (!Number.isFinite(entry.lengthSec)) {
      const demo = demos.find((d) => d.id === entry.id);
      if (demo) {
        const score = buildScore(demo.bytes, 'auto');
        if (score.ok) {
          entry.lengthSec = wholeSeconds(score.score.durationSec);
          changed = true;
        }
      }
    }
  }
  if (changed) {
    await writeFile(path, `${JSON.stringify(entries, null, 2)}\n`);
  }
}

async function main(): Promise<void> {
  const out = join(webRoot(join(import.meta.dirname, '..', '..', '..')), 'public', 'demos');
  const demos = await patchedDemos();
  await updateManifest(demos);
  await rm(out, { recursive: true, force: true });
  await mkdir(out, { recursive: true });
  for (const demo of demos) {
    await writeFile(join(out, demo.file), demo.bytes);
  }
  console.log(`Wrote ${demos.length} demo files to apps/web/public/demos/.`);
}

await main();
