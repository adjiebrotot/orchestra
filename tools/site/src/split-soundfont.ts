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
 * Calculates the site path of the file of a preset with a hash of its bytes in the name, such as
 * `sf/0/40.3f2a9c1b7e.sf3`. A new SoundFont thus gives new names, and a host can keep each preset
 * file in the cache with no new check (design 6.2).
 *
 * @param target The bank and program of the preset.
 * @param data The bytes of the file.
 * @returns The path.
 */
function hashedPresetFilePath(target: ScorePreset, data: ArrayBuffer): string {
  const hash = createHash('sha256').update(new Uint8Array(data)).digest('hex').slice(0, 10);
  return presetFilePath(target).replace(/\.sf3$/u, `.${hash}.sf3`);
}

/**
 * Sorts the index entries by bank, then by program.
 *
 * @param entries The entries in any order.
 * @returns A new sorted array.
 * @throws Error if two entries have the same bank and program.
 */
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
