import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';

import type { Manifest } from 'vite';

import { castBodies } from '@pawchestra/web/app/body-loads.ts';
import { DEFAULT_DEMO } from '@pawchestra/core/contract/demos.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import { isGzip } from '@pawchestra/site/gzip-site.ts';
import { ROOT, optionValue, shortHash, withRefBuild } from '@pawchestra/site/ref-tree.ts';

const SIZE_LIMIT_BYTES = 1_000_000;

interface DownloadPart {
  readonly path: string;
  readonly gzipBytes: number;
}

export interface SizeReport {
  readonly lines: readonly string[];
  readonly pass: boolean;
}

/** Each file appears once. */
export function staticChunkFiles(manifest: Manifest, entry: string): string[] {
  const files = new Set<string>();
  const visited = new Set<string>();
  const visit = (key: string): void => {
    if (visited.has(key)) {
      return;
    }
    visited.add(key);
    const chunk = manifest[key];
    if (!chunk) {
      throw new Error(`The Vite manifest has no chunk "${key}".`);
    }
    files.add(chunk.file);
    for (const css of chunk.css ?? []) {
      files.add(css);
    }
    for (const asset of chunk.assets ?? []) {
      files.add(asset);
    }
    for (const imported of chunk.imports ?? []) {
      visit(imported);
    }
  };
  visit(entry);
  return [...files];
}

/**
 * In a build with several entries, Vite puts the module preload polyfill into a shared chunk. The
 * HTML loads this chunk, but the manifest entry of the HTML file does not import it.
 */
export function htmlAssetFiles(html: string): string[] {
  const files: string[] = [];
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g)) {
    const url = match[1] ?? '';
    const at = url.indexOf('assets/');
    if (at >= 0 && !/^[a-z]+:/i.test(url)) {
      files.push(url.slice(at));
    }
  }
  return files;
}

export function sizeReport(parts: readonly DownloadPart[], limitBytes: number): SizeReport {
  const bytes = (value: number): string => `${value.toLocaleString('en-US')} B`.padStart(12);
  const total = parts.reduce((sum, part) => sum + part.gzipBytes, 0);
  const pass = total <= limitBytes;
  const lines = [
    'First download after gzip (design 7.2):',
    ...parts.map((part) => `${bytes(part.gzipBytes)}  ${part.path}`),
    `${bytes(total)}  total`,
    `${bytes(limitBytes)}  limit: ${pass ? 'pass' : 'FAIL'}`,
  ];
  return { lines, pass };
}

/**
 * The build writes the changed file to `dist/demos/` as gzip data. With no such file, the check
 * counts the source (design 7.2).
 */
export function defaultDemoFile(
  dist: string,
  demosDir: string,
  exists: (path: string) => boolean = existsSync,
): string {
  const built = join(dist, 'demos', `${DEFAULT_DEMO}.mid`);
  return exists(built) ? built : join(demosDir, 'src', `${DEFAULT_DEMO}.mid`);
}

/**
 * The app loads these chunks before the layout of the first piece, so they count as a part of the
 * first download (design 7.2). A build that has the bodies in a static chunk has no chunk for a
 * body, and gives none.
 */
function castBodyFiles(manifest: Manifest, demo: Uint8Array): string[] {
  const result = buildScore(isGzip(demo) ? gunzipSync(demo) : demo, 'auto');
  if (!result.ok) {
    throw new Error(`The default demo ${DEFAULT_DEMO} is not valid: ${result.error}.`);
  }
  // A key of the manifest is the path from the root of the app, which is `apps/web/` or, in an
  // older commit, the root of the repository.
  const keys = Object.keys(manifest);
  return castBodies(result.score)
    .flatMap((name) => keys.filter((key) => key.endsWith(`src/models/bodies/${name}.ts`)))
    .flatMap((key) => staticChunkFiles(manifest, key));
}

export function baseLines(
  label: string,
  base: readonly DownloadPart[],
  parts: readonly DownloadPart[],
): string[] {
  const total = (list: readonly DownloadPart[]): number =>
    list.reduce((sum, part) => sum + part.gzipBytes, 0);
  const change = total(parts) - total(base);
  const sign = change > 0 ? '+' : change < 0 ? '-' : '';
  const bytes = (text: string): string => `${text} B`.padStart(12);
  return [
    `Base ${label}, built in a temporary folder:`,
    `${bytes(total(base).toLocaleString('en-US'))}  total of the base`,
    `${bytes(total(parts).toLocaleString('en-US'))}  total of the working tree`,
    `${bytes(`${sign}${Math.abs(change).toLocaleString('en-US')}`)}  difference`,
  ];
}

/**
 * The build gzips the demo files (`tools/site/src/gzip-site.ts`), and Vercel sends them with no
 * second gzip. Thus a file that is gzip data counts with its own size, and each other file
 * counts with the size of its gzip.
 */
async function measure(root: string, path: string): Promise<DownloadPart> {
  const data = await readFile(path);
  return {
    path: relative(root, path),
    gzipBytes: isGzip(data) ? data.byteLength : gzipSync(data).byteLength,
  };
}

async function measureBuild(root: string): Promise<DownloadPart[]> {
  const dist = join(root, 'dist');
  const manifestText = await readFile(join(dist, '.vite', 'manifest.json'), 'utf8');
  // SAFETY: Vite writes this file in the format of its Manifest type (build.manifest).
  const manifest = JSON.parse(manifestText) as Manifest;
  const demo = defaultDemoFile(dist, join(root, 'demos'));
  const html = await readFile(join(dist, 'index.html'), 'utf8');
  // The build puts the CSS of index.html inline (design 7.2), so the check counts only the CSS
  // files that the page links.
  const linked = htmlAssetFiles(html);
  const chunks = staticChunkFiles(manifest, 'index.html').filter(
    (file) => !file.endsWith('.css') || linked.includes(file),
  );
  const bodies = castBodyFiles(manifest, await readFile(demo));
  const files = new Set([...chunks, ...linked, ...bodies]);
  const paths = [join(dist, 'index.html'), ...[...files].map((file) => join(dist, file)), demo];
  return Promise.all(paths.map((path) => measure(root, path)));
}

async function main(): Promise<void> {
  const ref = optionValue(process.argv.slice(2), '--base');
  if (ref === undefined) {
    console.error('Usage: pnpm size [--base <ref>]');
    process.exitCode = 1;
    return;
  }

  let label = '';
  if (ref !== null) {
    try {
      label = `${ref} (${shortHash(ref)})`;
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exitCode = 1;
      return;
    }
  }

  const parts = await measureBuild(ROOT);
  const report = sizeReport(parts, SIZE_LIMIT_BYTES);
  console.log(report.lines.join('\n'));
  if (ref !== null) {
    const base = await withRefBuild(ref, measureBuild);
    console.log(baseLines(label, base, parts).join('\n'));
  }
  if (!report.pass) {
    process.exitCode = 1;
  }
}

if (import.meta.main) {
  await main();
}
