import { spawnSync } from 'node:child_process';
import { mkdir } from 'node:fs/promises';

import { chromium } from '@playwright/test';

import { GALLERY_PROBES } from '@pawchestra/web/gallery/items.ts';
import { chromiumArgs } from '@pawchestra/measure/chromium-args.ts';
import { setHolds } from './hold-sets.ts';
import { ROOT, shortHash } from '@pawchestra/site/ref-tree.ts';
import { startSite } from '@pawchestra/measure/screenshots.ts';
import type { Site } from '@pawchestra/measure/screenshots.ts';
import { CLOSE_ROLES, NO_FILL_FLAG, setFillLux } from './close-views/roles.ts';
import {
  APP_ENTRY,
  SERVER_PORT,
  playPlugins,
  siteVariant,
  startVariantSite,
  variantPlugin,
  withRefSite,
} from './close-views/site.ts';
import type { CommitRender, PlayPlugin, SiteVariant, TreeSite } from './close-views/site.ts';
import { roleViews } from './close-views/role-views.ts';
import { lineupViews } from './close-views/lineup.ts';
import { SPECIES_VIEWS, speciesViews } from './close-views/species.ts';
import {
  PLAY_CAMERAS,
  aimTarget,
  chooseShot,
  playParts,
  playSetDir,
} from './close-views/play-args.ts';
import { playPluginKinds, playViews, stripViews } from './close-views/play.ts';
import { BODY_PARTS, partsViews } from './close-views/parts.ts';
import { batchVariant, closeModeArgs } from './close-views/modes.ts';
import type { CloseMode, SingleMode } from './close-views/modes.ts';

interface ModeRender {
  readonly overlay: readonly string[];
  readonly plugins: readonly PlayPlugin[];
  /**
   * The tool calls the renders of the commit only with `--base`. A strip of `--base` from its cache
   * needs no build of the commit, so it gives `null`.
   */
  readonly tree: (site: TreeSite) => Promise<CommitRender | null>;
}

const CHECK_FLAG = '--check';

function modeRender(mode: SingleMode): ModeRender {
  switch (mode.kind) {
    case 'role':
      return {
        overlay: mode.args.probes ? ['apps/web/src/gallery'] : [],
        plugins: [],
        tree: (site) => roleViews(mode.args, site),
      };
    case 'lineup':
      return {
        overlay: ['apps/web/src/gallery'],
        plugins: [],
        tree: (site) => lineupViews(mode.args, site),
      };
    case 'species':
      return { overlay: [], plugins: [], tree: (site) => speciesViews(mode.args, site) };
    case 'play':
      return {
        overlay: [],
        plugins: playPluginKinds(mode.args),
        tree: (site) =>
          mode.args.strip ? stripViews(mode.args, site) : playViews(mode.args, site),
      };
    case 'parts':
      return {
        overlay: ['apps/web/src/gallery'],
        plugins: [],
        tree: (site) => partsViews(mode.args, site),
      };
  }
}

interface CommitBuild<T> {
  readonly overlay: readonly string[];
  readonly renders: readonly T[];
}

function commitBuilds<T>(
  modes: readonly { readonly overlay: readonly string[]; readonly render: T }[],
  same: (path: string) => boolean,
): CommitBuild<T>[] {
  const builds = new Map<string, { overlay: readonly string[]; renders: T[] }>();
  for (const mode of modes) {
    const overlay = mode.overlay.filter((path) => !same(path));
    const key = overlay.join('\n');
    const build = builds.get(key) ?? { overlay, renders: [] };
    build.renders.push(mode.render);
    builds.set(key, build);
  }
  return [...builds.values()];
}

function sameInCommit(ref: string, path: string): boolean {
  const diff = spawnSync('git', ['diff', '--quiet', ref, '--', path], { cwd: ROOT });
  const others = spawnSync('git', ['ls-files', '--others', '--', path], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return diff.status === 0 && others.status === 0 && others.stdout.trim() === '';
}

async function renderModes(
  modes: readonly { readonly mode: ModeRender; readonly site: TreeSite }[],
  ref: string | null,
): Promise<void> {
  const commits: { readonly overlay: readonly string[]; readonly render: CommitRender }[] = [];
  for (const { mode, site } of modes) {
    const commitRender = await mode.tree(site);
    if (commitRender) {
      commits.push({ overlay: mode.overlay, render: commitRender });
    }
  }
  if (ref === null || commits.length === 0) {
    return;
  }

  const label = `${ref} (${shortHash(ref)})`;
  const plugins = [...new Set(modes.flatMap(({ mode }) => mode.plugins))];
  const builds = commitBuilds(commits, (path) => sameInCommit(ref, path));
  for (const build of builds) {
    if (build.overlay.length > 0) {
      console.log(
        `The build of ${label} takes ${build.overlay.join(', ')} of the working tree, because the paths differ.`,
      );
    }
    await withRefSite(
      ref,
      label,
      async (other) => {
        for (const commitRender of build.renders) {
          await commitRender(other, label);
        }
      },
      build.overlay,
      plugins,
    );
  }
}

const USAGE = [
  `Usage: pnpm close-views <${CLOSE_ROLES.join('|')}> <output directory> [--no-fill] [--target head] [--views <view|deg,...>] [--moments <moment,...>] [--zoom <n>] [--elevation <deg>] [--aim <x>,<z>,<height>] [--scale <n>] [--probe <${GALLERY_PROBES.join('|')},...>] [--url <url>] [--glb <file>] [--set <changes>] [--lineup [--with <role,...>] [--crop <n>] [--box <x>,<y>,<w>,<h>]] [--base <ref> [--pairs <view|cell,...> [--crop <x>,<y>,<w>,<h>]] [--sheet [--box <x>,<y>,<w>,<h>]]]`,
  '       pnpm close-views lineup <species,...> <output directory> [--url <url>] [--base <ref>]',
  `       pnpm close-views species <species,...> <output directory> [--views <${SPECIES_VIEWS.map((view) => view.name).join('|')},...>] [--moment <play|rest|lift<p>|lower<p>>] [--zoom <n>] [--elevation <deg>] [--url <url>] [--base <ref>]`,
  `       pnpm close-views play <output directory> [--demo <id> | --midi <path>] [--time <s>]... [--strip <from>:<step>:<count>] [--camera <${PLAY_CAMERAS.map((camera) => camera.name).join('|')}|<dx>,<dy>,<wheel>|<JSON>>]... [--camera-file <json>] [--cinematic] [--shot <seat|species>] [--at <seat|species> [--azimuth <deg>]... [--zoom <z>] [--elevation <deg>]] [--url <url>] [--base <ref>] [--set <changes>]... [--size <w>x<h>] [--recast <role>@<species>] [--scene <id>]`,
  '       pnpm close-views batch <output directory> [--species <species,...> [--moments <play|rest|lift<p>|lower<p>,...>] [--views <view,...>] [--zoom <n>]... [--elevation <deg>] [--lineup]] [--role <role | <role>@<species>>]... [--camera <camera>]... [--demo <id>] [--time <s>] [--url <url>] [--base <ref>]',
  '       pnpm close-views audit <output directory> [--roles <role,...>] [--url <url>] [--base <ref>]',
  `       pnpm close-views parts <output directory> [--roles <role,...>] [--parts <${BODY_PARTS.map((part) => part.name).join('|')},...>] [--moments <moment,...>] [--url <url>] [--base <ref>]`,
].join('\n');

/**
 * Renders the close view of a role: `node tools/rig/src/close-views.ts <role> <dir> [--zoom <n>]
 * [--elevation <deg>] [--scale <n>] [--url <url>] [--base <ref>]` (design 7.1), a lineup of
 * species: `node tools/rig/src/close-views.ts lineup <species,...> <dir>` ({@link lineupViews}), or
 * species at named views: `node tools/rig/src/close-views.ts species <species,...> <dir>`
 * ({@link speciesViews}), or play frames of a demo: `node tools/rig/src/close-views.ts play <dir>`
 * ({@link playViews}), or a batch of these modes: `node tools/rig/src/close-views.ts batch <dir>`
 * ({@link batchArgs}), which builds and serves each tree one time for all its parts, or the
 * close-ups of the body parts of roles: `node tools/rig/src/close-views.ts parts <dir>`
 * ({@link partsViews}). It writes the animal of the role at each moment from each view into
 * `<dir>`, and the grid of all cells as `<role>-views.png` and `<role>-views.webp`. `--zoom` and
 * `--elevation` change the camera of the role for each view, `--scale` the size of each cell, and
 * `--probe` renders one grid for each probe of the body ({@link probeViews}). With `--url`, it uses
 * a running site, such as the dev server, in place of the built site. With `--glb <file>` or
 * `--set <changes>`, a role renders a variant of the working tree from a build of its own
 * ({@link startVariantSite}), with no commit and no edit of a file. The play frames take `--set` in
 * the same way. With `--base`, it also builds the commit in a temporary folder, and writes the grid
 * of the commit above the grid of the working tree. With {@link CHECK_FLAG} first, it only checks
 * the command line and the commit, so that the script of `package.json` stops before the build on a
 * wrong command line.
 */
async function main(): Promise<void> {
  const given = process.argv.slice(2);
  if (given.includes(NO_FILL_FLAG)) {
    setFillLux(0);
  }
  const all = given.filter((arg) => arg !== NO_FILL_FLAG);
  const check = all[0] === CHECK_FLAG;
  let mode: CloseMode | null = null;
  try {
    mode = closeModeArgs(check ? all.slice(1) : all);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(1);
  }
  if (!mode) {
    console.error(USAGE);
    process.exit(1);
  }
  if (mode.args.base !== null) {
    try {
      shortHash(mode.args.base);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  let variant: SiteVariant | null = null;
  if (mode.kind === 'role') {
    try {
      variant = await siteVariant(mode.args, check);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  if (mode.kind === 'play') {
    // The hold changes stay in memory, so that the player of --at is the player of the variant.
    const { demo, midi, time, at, holds, recast } = mode.args;
    try {
      const [only] = holds;
      if (holds.length === 1 && only !== undefined) {
        console.log(`The working tree takes the hold changes ${setHolds(only).text}.`);
      } else if (holds.length > 1) {
        for (const [index, changes] of holds.entries()) {
          const applied = setHolds(changes);
          applied.undo();
          console.log(`${playSetDir(mode.args.out, index)}: the hold changes ${applied.text}.`);
        }
      }
      if (holds.length > 0) {
        variant = { body: null, holds, entry: APP_ENTRY };
      }
      const scale = recast
        ? (await import('./recast-scale.ts')).recastChanges([recast.name], '')
        : '';
      if (scale) {
        console.log(`The working tree takes the hold changes ${setHolds(scale).text}.`);
        variant = { body: null, holds: [scale], entry: APP_ENTRY };
      }
      if (time.kind === 'shot') {
        await chooseShot(demo, time.subject, midi, recast?.recast);
      }
      if (at) {
        await aimTarget(demo, at, midi, recast?.recast);
      }
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  if (check) {
    return;
  }

  const { url } = mode.args;
  const modes: readonly SingleMode[] =
    mode.kind === 'batch'
      ? mode.args.parts
      : mode.kind === 'play'
        ? playParts(mode.args).map((args) => ({ kind: 'play', args }))
        : [mode];
  for (const part of modes) {
    await mkdir(part.args.out, { recursive: true });
  }
  const plugins = [
    ...new Set(modes.flatMap((part) => (part.kind === 'play' ? playPluginKinds(part.args) : []))),
  ];
  const site = url
    ? {
        base: url,
        browser: await chromium.launch({ args: chromiumArgs(process.platform) }),
        close: async (): Promise<void> => undefined,
      }
    : variant || plugins.length > 0
      ? await startVariantSite([
          ...(variant ? [variantPlugin(variant)] : []),
          ...playPlugins(ROOT, plugins),
        ])
      : await startSite(buildSite(), SERVER_PORT);
  const recast = mode.kind === 'batch' && !url ? await batchVariant(mode.args.parts) : null;
  let recastSite: Site | null = null;
  try {
    const ownSite = recast ? await startVariantSite([variantPlugin(recast)]) : null;
    recastSite = ownSite;
    const siteOf = (part: SingleMode): TreeSite =>
      ownSite && part.kind === 'role' && part.args.recast ? ownSite : site;
    await renderModes(
      modes.map((part) => ({ mode: modeRender(part), site: siteOf(part) })),
      mode.args.base,
    );
  } finally {
    if (url) {
      await site.browser.close();
    }
    await site.close();
    await recastSite?.close();
  }
}

function buildSite(): string {
  const build = spawnSync('pnpm', ['build'], { cwd: ROOT, stdio: 'inherit' });
  if (build.status !== 0) {
    throw new Error(`pnpm build failed with the exit code ${String(build.status)}.`);
  }
  return ROOT;
}

if (import.meta.main) {
  await main();
}
