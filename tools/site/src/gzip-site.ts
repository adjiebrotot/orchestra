import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';

import { INDEX_FILE } from '@pawchestra/audio/preset-index.ts';
import type { PresetFileEntry } from '@pawchestra/audio/preset-index.ts';

const DEMOS_DIR = 'demos';

/** The smallest output. The output is the same on each run. */
const GZIP_LEVEL = 9;

const gzipAsync = promisify(gzip);

interface FileSizes {
  readonly plain: number;
  readonly gzip: number;
}

interface GzipSummary {
  readonly files: number;
  readonly plainBytes: number;
  readonly gzipBytes: number;
}

/** An SF3 file starts with `RIFF`, and a MIDI file with `MThd`. */
export function isGzip(data: Uint8Array): boolean {
  return data[0] === 0x1f && data[1] === 0x8b;
}

/** A file that is gzip data already stays as it is, so a second run changes nothing. */
async function gzipInPlace(path: string): Promise<FileSizes> {
  const data = await readFile(path);
  if (isGzip(data)) {
    return { plain: data.byteLength, gzip: data.byteLength };
  }
  const packed = await gzipAsync(data, { level: GZIP_LEVEL });
  await writeFile(path, packed);
  return { plain: data.byteLength, gzip: packed.byteLength };
}

/**
 * GitHub Pages sends these types with no gzip, and the client removes the gzip layer
 * (`packages/audio/src/plain-bytes.ts`). The function also writes the gzip size of each preset
 * into `sf/index.json`. Thus the load ring counts the bytes that arrive against the sizes of the
 * files that the host sends (design 6.2, 7.2).
 */
export async function gzipSiteAudio(outDir: string): Promise<GzipSummary> {
  const indexPath = join(outDir, INDEX_FILE);
  // SAFETY: tools/site/src/split-soundfont.ts writes this file as an array of PresetFileEntry.
  const index = JSON.parse(await readFile(indexPath, 'utf8')) as PresetFileEntry[];
  const demos = (await readdir(join(outDir, DEMOS_DIR)))
    .filter((name) => name.endsWith('.mid'))
    .map((name) => join(outDir, DEMOS_DIR, name));

  const presetSizes = await Promise.all(
    index.map((entry) => gzipInPlace(join(outDir, entry.file))),
  );
  const demoSizes = await Promise.all(demos.map((path) => gzipInPlace(path)));
  const entries: PresetFileEntry[] = [];
  for (const [i, entry] of index.entries()) {
    entries.push({ ...entry, size: presetSizes[i]?.gzip ?? entry.size });
  }
  await writeFile(indexPath, `${JSON.stringify(entries)}\n`);

  const sizes = [...presetSizes, ...demoSizes];
  return {
    files: sizes.length,
    plainBytes: sizes.reduce((sum, size) => sum + size.plain, 0),
    gzipBytes: sizes.reduce((sum, size) => sum + size.gzip, 0),
  };
}
