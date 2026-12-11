/**
 * Splits `assets/soundfont/Pawchestra.sf3` into content-hashed preset `.sf3` files under
 * `apps/web/public/sf/` and writes `apps/web/public/sf/index.json` (design 6.2). The tool logs
 * the preset count and total byte size. `pnpm prepare-site` runs it.
 *
 * Usage: node tools/site/src/split-soundfont.ts
 */
import { createHash } from 'node:crypto';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { INDEX_FILE } from '@pawchestra/audio/preset-index.ts';
import type { PresetFileEntry } from '@pawchestra/audio/preset-index.ts';
import { presetFilePath, presetTarget, splitPreset } from '@pawchestra/audio/preset-split.ts';
import { SOUNDFONT_PATH, loadSoundBank } from '@pawchestra/audio/test-soundfont.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';

import { webRoot } from './dev-server.ts';

/**
 * A new SoundFont thus gives new names, and a host can keep each preset file in the cache with no
 * new check (design 6.2).
 */
function hashedPresetFilePath(target: ScorePreset, data: ArrayBuffer): string {
  const hash = createHash('sha256').update(new Uint8Array(data)).digest('hex').slice(0, 10);
  return presetFilePath(target).replace(/\.sf3$/u, `.${hash}.sf3`);
}

export function sortIndex(entries: readonly PresetFileEntry[]): PresetFileEntry[] {
  const sorted = entries.toSorted((a, b) => a.bank - b.bank || a.program - b.program);
  for (let i = 1; i < sorted.length; i++) {
    const previous = sorted[i - 1];
    const current = sorted[i];
    if (previous && current && previous.bank === current.bank) {
      if (previous.program === current.program) {
        throw new Error(`Two presets use bank ${current.bank}, program ${current.program}.`);
      }
    }
  }
  return sorted;
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..', '..', '..');
  const site = join(webRoot(root), 'public');
  const source = await loadSoundBank(SOUNDFONT_PATH);
  await rm(join(site, 'sf'), { recursive: true, force: true });
  const entries: PresetFileEntry[] = [];
  for (const preset of source.presets) {
    const target = presetTarget(preset);
    if (!target) {
      continue;
    }
    const data = splitPreset(source, preset);
    const file = hashedPresetFilePath(target, data);
    await mkdir(dirname(join(site, file)), { recursive: true });
    await writeFile(join(site, file), new Uint8Array(data));
    entries.push({ ...target, file, size: data.byteLength });
  }
  const index = sortIndex(entries);
  await writeFile(join(site, INDEX_FILE), `${JSON.stringify(index)}\n`);
  const total = index.reduce((sum, entry) => sum + entry.size, 0);
  console.log(
    `Wrote ${index.length} preset files (${total.toLocaleString('en-US')} B) and sf/index.json.`,
  );
}

if (import.meta.main) {
  await main();
}
