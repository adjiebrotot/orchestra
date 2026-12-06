/**
 * Checks that `BUNDLED_PACKAGES` and `SERVER_PACKAGES` list every third-party dependency, then
 * writes `dist/third-party-licenses.txt` with all software and asset licenses (design 7.3). The
 * tool logs the written path and entry titles. `pnpm build` runs it after the web build.
 *
 * Usage: node tools/site/src/licenses.ts
 */
import { existsSync, readdirSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { LICENSES_FILE } from '@pawchestra/web/app/credits.ts';
import { HALL_CREDIT, KONZERTHAUS_CREDIT } from '@pawchestra/audio/hall-credit.ts';
import type { AssetCredit } from '@pawchestra/audio/hall-credit.ts';

const BUNDLED_PACKAGES: readonly string[] = [
  'three',
  'spessasynth_core',
  'stb-vorbis',
  '@vercel/analytics',
  'abcjs',
];

/**
 * The function of the site runs them, so the license file lists them in the group {@link
 * SERVER_GROUP}.
 */
const SERVER_PACKAGES: readonly string[] = [
  'hono',
  '@hono/node-server',
  'better-auth',
  'drizzle-orm',
  'pg',
  'zod',
  'ai',
  '@openrouter/ai-sdk-provider',
  'flags',
  '@vercel/flags-core',
];

const SERVER_GROUP = 'Server';

const SERVER_DIR = join('apps', 'server');

/** The packages of the workspace whose code the site bundles (design 10.12). */
const SITE_DIRS: readonly string[] = [
  join('apps', 'web'),
  join('packages', 'core'),
  join('packages', 'render'),
  join('packages', 'audio'),
];

const WORKSPACE_SCOPE = '@pawchestra/';

/**
 * The package `drizzle-orm` names Apache-2.0 in its package.json, and `LICENSE` of the root holds
 * that text.
 */
const NO_LICENSE_FILE: ReadonlyMap<string, 'Apache-2.0'> = new Map([['drizzle-orm', 'Apache-2.0']]);

const CC0_LINK = 'CC0 1.0 Universal: https://creativecommons.org/publicdomain/zero/1.0/legalcode';

interface LicenseEntry {
  readonly title: string;
  readonly license: string;
  readonly source: string;
  readonly text: string;
  /** The file prints a heading before each new group. */
  readonly group?: string;
}

interface PackageManifest {
  readonly name: string;
  readonly version: string;
  readonly license?: string;
  readonly homepage?: string;
  readonly dependencies?: Readonly<Record<string, string>>;
}

export function licenseDocument(entries: readonly LicenseEntry[]): string {
  const rule = '='.repeat(72);
  const sections = entries.map((entry, index) => {
    const section = [
      rule,
      `${entry.title} (${entry.license})`,
      entry.source,
      rule,
      '',
      entry.text.trimEnd(),
    ].join('\n');
    const group = entry.group;
    return group !== undefined && entries[index - 1]?.group !== group
      ? `${group}\n${'-'.repeat(group.length)}\n\n${section}`
      : section;
  });
  const header =
    'Pawchestra includes the third-party software and data below, under these licenses.';
  return `${[header, ...sections].join('\n\n')}\n`;
}

async function readManifest(path: string): Promise<PackageManifest> {
  // SAFETY: npm and pnpm require the name and version fields, and the other fields are optional.
  return JSON.parse(await readFile(path, 'utf8')) as PackageManifest;
}

function packageDir(root: string, name: string, packageRoot: string): string | undefined {
  for (const dir of [packageRoot, root, ...SITE_DIRS.map((site) => join(root, site))]) {
    const direct = join(dir, 'node_modules', name);
    if (existsSync(direct)) {
      return direct;
    }
  }
  // A transitive dependency is only in the pnpm store, in a folder such as `stb-vorbis@1.0.0`.
  const store = join(root, 'node_modules', '.pnpm');
  const folders = readdirSync(store).filter((folder) => folder.startsWith(`${name}@`));
  if (folders.length > 1) {
    throw new Error(`More than one version of ${name} is installed: ${folders.join(', ')}.`);
  }
  const folder = folders[0];
  return folder ? join(store, folder, 'node_modules', name) : undefined;
}

async function packageEntry(dir: string, licenseRoot: string): Promise<LicenseEntry> {
  const manifest = await readManifest(join(dir, 'package.json'));
  const file = readdirSync(dir).find((name) => /^(licen[cs]e|copying)(\.|$)/i.test(name));
  const title = `${manifest.name} ${manifest.version}`;
  const source = manifest.homepage ?? `https://www.npmjs.com/package/${manifest.name}`;
  if (file) {
    return {
      title,
      license: manifest.license ?? 'see the text',
      source,
      text: await readFile(join(dir, file), 'utf8'),
    };
  }

  const license = NO_LICENSE_FILE.get(manifest.name);
  if (!license || manifest.license !== license) {
    throw new Error(`${manifest.name} has no license file in ${dir}.`);
  }
  const standard = await readFile(join(licenseRoot, 'LICENSE'), 'utf8');
  return {
    title,
    license,
    source,
    text: [
      `The package holds no license file. Its package.json names ${license}, and this is the text of that license.`,
      '',
      standard,
    ].join('\n'),
  };
}

/**
 * Throws if a package is not installed, or if it has no license file and no entry in
 * `NO_LICENSE_FILE`.
 */
export async function packageEntries(
  root: string,
  names: readonly string[],
  packageRoot: string = root,
): Promise<LicenseEntry[]> {
  const entries: LicenseEntry[] = [];
  for (const name of names) {
    const dir = packageDir(root, name, packageRoot);
    if (!dir) {
      throw new Error(`${name} is not installed, so the license file cannot include it.`);
    }
    entries.push(await packageEntry(dir, root));
  }
  return entries;
}

/**
 * A package of the workspace (`@pawchestra/*`) is code of this repository, so the result skips it.
 */
async function unlistedDependencies(
  manifestPath: string,
  listed: readonly string[],
): Promise<string[]> {
  const manifest = await readManifest(manifestPath);
  return Object.keys(manifest.dependencies ?? {}).filter(
    (name) => !name.startsWith(WORKSPACE_SCOPE) && !listed.includes(name),
  );
}

/**
 * CC BY 4.0 asks for the credit, a link to the license, and a note of the changes, so the text is
 * the credit line and the two links. Section 3(a)(1)(C) accepts the link in place of the license
 * text (design 6.8, 7.3).
 */
export function hallEntry(title: string, credit: AssetCredit): LicenseEntry {
  return {
    title,
    license: credit.license,
    source: credit.sourceUrl,
    text: [credit.text, `Source: ${credit.sourceUrl}`, `License: ${credit.licenseUrl}`].join('\n'),
  };
}

/**
 * The path comes from Primer Octicons, under the MIT license, so the text is the license of
 * `assets/github-mark/LICENSE.txt` (design 2.8, 7.3).
 */
export async function githubMarkEntry(root: string): Promise<LicenseEntry> {
  const license = await readFile(join(root, 'assets', 'github-mark', 'LICENSE.txt'), 'utf8');
  return {
    title: 'GitHub mark, icons/mark-github-24.svg of Primer Octicons',
    license: 'MIT',
    source: 'https://github.com/primer/octicons',
    text: [
      'The link to the repository shows this mark. The mark is a trademark of GitHub, Inc.',
      '',
      license,
    ].join('\n'),
  };
}

/**
 * The logo holds the outlines of the word in Fraunces as an SVG path, so the text is the license
 * of `assets/fraunces/LICENSE.txt` (design 2.8, 7.3).
 */
async function frauncesEntry(root: string): Promise<LicenseEntry> {
  const license = await readFile(join(root, 'assets', 'fraunces', 'LICENSE.txt'), 'utf8');
  return {
    title: 'Fraunces 1.0, by Undercase Type',
    license: 'OFL-1.1',
    source: 'https://github.com/undercasetype/Fraunces',
    text: [
      'The logo shows the name of the app as the outlines of this font. The app holds no font file.',
      '',
      license,
    ].join('\n'),
  };
}

/** The entries come in the order of the README of `assets/soundfont/` (design 6.2, 7.3). */
export async function soundFontEntries(root: string): Promise<LicenseEntry[]> {
  const folder = join(root, 'assets', 'soundfont');
  return [
    {
      title: 'GeneralUser GS 2.0.3, by S. Christian Collins',
      license: 'GeneralUser GS License v2.0',
      source: 'https://github.com/mrbumpy409/GeneralUser-GS',
      text: await readFile(join(folder, 'LICENSE.txt'), 'utf8'),
    },
    {
      title:
        'VS Chamber Orchestra 2: Community Edition 1.1.0, by Versilian Studios (Sam Gossner) and Ivy Audio (Simon Dalzell)',
      license: 'CC0 1.0',
      source: 'https://github.com/sgossner/VSCO-2-CE',
      text: `Pawchestra.sf3 holds changed samples of this library: cut, mixed to mono, looped, and encoded as Ogg Vorbis.\n\n${CC0_LINK}`,
    },
    {
      title: 'Versilian Community Sample Library, by Versilian Studios',
      license: 'CC0 1.0',
      source: 'https://github.com/sgossner/VCSL',
      text: `Pawchestra.sf3 holds changed samples of this library: cut, mixed to mono, looped, and encoded as Ogg Vorbis.\n\n${CC0_LINK}`,
    },
  ];
}

/**
 * Throws if a dependency of a package of {@link SITE_DIRS} or of the server is not in its list
 * (design 7.3, 10.12).
 */
export async function licenseEntries(root: string): Promise<LicenseEntry[]> {
  const unlisted = new Set<string>();
  for (const site of SITE_DIRS) {
    for (const name of await unlistedDependencies(
      join(root, site, 'package.json'),
      BUNDLED_PACKAGES,
    )) {
      unlisted.add(name);
    }
  }
  if (unlisted.size > 0) {
    throw new Error(
      `Add these dependencies to BUNDLED_PACKAGES in tools/site/src/licenses.ts: ${[...unlisted].join(', ')}.`,
    );
  }
  const serverRoot = join(root, SERVER_DIR);
  const unlistedServer = await unlistedDependencies(
    join(serverRoot, 'package.json'),
    SERVER_PACKAGES,
  );
  if (unlistedServer.length > 0) {
    throw new Error(
      `Add these dependencies to SERVER_PACKAGES in tools/site/src/licenses.ts: ${unlistedServer.join(', ')}.`,
    );
  }

  const entries = await packageEntries(root, BUNDLED_PACKAGES);
  entries.push(...(await soundFontEntries(root)));
  entries.push(
    hallEntry("Hall impulse response, St Paul's Hall (360° BRIR and FOA database)", HALL_CREDIT),
    hallEntry(
      'Hall impulse response, Konzerthaus Detmold (Open Database of Spatial Room Impulse ' +
        'Responses at Detmold University of Music)',
      KONZERTHAUS_CREDIT,
    ),
  );
  entries.push(await githubMarkEntry(root));
  entries.push(await frauncesEntry(root));
  const serverEntries = await packageEntries(root, SERVER_PACKAGES, serverRoot);
  for (const entry of serverEntries) {
    entries.push({ ...entry, group: SERVER_GROUP });
  }
  return entries;
}

async function main(): Promise<void> {
  const root = join(import.meta.dirname, '..', '..', '..');
  const entries = await licenseEntries(root);
  const out = join(root, 'dist', LICENSES_FILE);
  await writeFile(out, licenseDocument(entries));
  console.log(`Wrote ${out}: ${entries.map((entry) => entry.title).join(', ')}.`);
}

if (import.meta.main) {
  await main();
}
