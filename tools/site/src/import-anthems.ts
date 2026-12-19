// Writes demos/anthems.json, the anthem list of the tab "Music" (design 8.2), from a checkout of
// the repository adjiebrotot/anthem (Anthem Madness). The app loads each MIDI file from the
// published site of that repository, so this repository holds no anthem MIDI file (design 8.1).
// Usage: node tools/site/src/import-anthems.ts <anthem checkout>
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { argv } from 'node:process';

import type { AnthemEntry } from '@pawchestra/core/contract/anthems.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import { wholeSeconds } from '@pawchestra/web/app/time-text.ts';

/** One entry of `build/manifest.json` of the anthem repository. */
interface ManifestEntry {
  readonly country: string;
  readonly country_slug: string;
  readonly english: string | null;
  readonly title: string;
  readonly native: readonly string[];
}

/** The codes of `FLAGS` of `build/pages.py` that differ from the codes of `country-flags.ts`. */
const FLAG_CODES: ReadonlyMap<string, string> = new Map([
  ['gb-sct', 'gbsct'],
  ['gb-wls', 'gbwls'],
  ['es-ct', 'esct'],
  ['olympic', 'olymp'],
  ['red-flag', 'red'],
]);

/**
 * Reads a Python dictionary of string keys and string values, such as `FLAGS` of `pages.py`.
 *
 * @param source The Python source.
 * @param name The name of the dictionary.
 * @returns The keys and the values.
 */
function pythonStrings(source: string, name: string): Map<string, string> {
  const start = source.indexOf(`${name} = {`);
  const end = source.indexOf('\n}', start);
  if (start < 0 || end < 0) {
    throw new Error(`No ${name} in the source.`);
  }
  const body = source.slice(start, end).replaceAll(/#[^\n]*/gu, '');
  return new Map([...body.matchAll(/'([^']+)': '([^']+)'/gu)].map(([, k = '', v = '']) => [k, v]));
}

/**
 * Reads the status of each melody in `RIGHTS` of `rights.py`: `pd` for the public domain, else
 * `copyright`.
 *
 * @param source The Python source.
 * @returns The status by the slug of the arrangement.
 */
function rights(source: string): Map<string, boolean> {
  return new Map(
    [...source.matchAll(/'([a-z-]+)': \((PD|CR),/gu)].map(([, slug = '', status]) => [
      slug,
      status === 'PD',
    ]),
  );
}

/**
 * Gives the name of a country as a list shows it: "the United States" becomes "United States".
 *
 * @param country The country of the manifest.
 * @returns The name.
 */
function listName(country: string): string {
  const name = country.replace(/^the /u, '');
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * Gives the length of a MIDI file in whole seconds.
 *
 * @param path The file.
 * @returns The length.
 */
async function lengthOf(path: string): Promise<number> {
  const score = buildScore(new Uint8Array(await readFile(path)), 'auto');
  if (!score.ok) {
    throw new Error(`${path}: the score build fails.`);
  }
  return wholeSeconds(score.score.durationSec);
}

async function main(): Promise<void> {
  const checkout = argv[2];
  if (!checkout) {
    throw new Error('Usage: node tools/site/src/import-anthems.ts <anthem checkout>');
  }
  const build = join(checkout, 'build');
  // SAFETY: the manifest is the registry of the anthem site, which its own build writes.
  const manifest = JSON.parse(await readFile(join(build, 'manifest.json'), 'utf8')) as Record<
    string,
    ManifestEntry
  >;
  const flags = pythonStrings(await readFile(join(build, 'pages.py'), 'utf8'), 'FLAGS');
  const free = rights(await readFile(join(build, 'rights.py'), 'utf8'));

  const entries: AnthemEntry[] = [];
  for (const [key, meta] of Object.entries(manifest)) {
    const folder = join(checkout, 'docs', meta.country_slug);
    const full = (await readdir(folder)).find((name) => name.endsWith('-orchestra.mid'));
    const code = flags.get(meta.country_slug);
    const publicDomain = free.get(key);
    if (!full || !code || publicDomain === undefined) {
      throw new Error(`${key}: no orchestra MIDI file, no flag, or no row in rights.py.`);
    }
    const file = full.replace(/-orchestra\.mid$/u, '');
    const keywords = [meta.english ?? '', ...meta.native].filter(
      (word) => word !== '' && word !== meta.title,
    );
    entries.push({
      slug: meta.country_slug,
      country: listName(meta.country),
      title: meta.title,
      keywords: [...new Set(keywords)].join(' '),
      flag: FLAG_CODES.get(code) ?? code,
      file,
      fullSec: await lengthOf(join(folder, full)),
      chorusSec: await lengthOf(join(folder, `${file}-orchestra-chorus.mid`)),
      publicDomain,
    });
  }
  const sorted = entries.toSorted(
    (a, b) => a.country.localeCompare(b.country) || a.title.localeCompare(b.title),
  );
  const out = join(import.meta.dirname, '..', '..', '..', 'demos', 'anthems.json');
  await writeFile(out, `${JSON.stringify(sorted, null, 1)}\n`);
  console.log(`Wrote ${sorted.length} anthems to demos/anthems.json.`);
}

await main();
