/**
 * Generates the 60-chord benchmark MIDI file and writes it to `apps/web/perf/perf-60.mid` for
 * the Vite dev server (design 9.7). The tool logs the output path and byte size. `pnpm dev`,
 * `pnpm dev:static`, `pnpm frame`, `pnpm frozen`, and `pnpm cpu-profile` run it.
 *
 * Usage: node tools/site/src/write-perf-60.ts
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { writeSmf } from '@pawchestra/core/midi/smf.ts';
import { perf60File } from '@pawchestra/core/models/test-perf-60.ts';

import { webRoot } from './dev-server.ts';

const PERF_60_CHORDS = 60;

/**
 * Only the Vite dev server serves it, at `/perf/perf-60.mid`. The build does not copy it into
 * `dist/` (design 9.5).
 */
const PERF_60_DIR = join(webRoot(join(import.meta.dirname, '..', '..', '..')), 'perf');

/** The tests and the file have one source (design 9.5). */
export function perf60Bytes(): Uint8Array<ArrayBuffer> {
  return writeSmf(perf60File(PERF_60_CHORDS));
}

async function main(): Promise<void> {
  await mkdir(PERF_60_DIR, { recursive: true });
  const bytes = perf60Bytes();
  await writeFile(join(PERF_60_DIR, 'perf-60.mid'), bytes);
  console.log(`apps/web/perf/perf-60.mid: ${bytes.byteLength} B`);
}

if (import.meta.main) {
  await main();
}
