/**
 * Renders the close views of the animals (`pnpm close-views`, `docs/agents/commands.md`). The
 * role views show the gallery, with no hall and no post effects. The modes: `batch` writes the
 * image set of a round, `play` shows a demo from a chosen camera or seat, and `audit` writes 2x
 * crops of the arm seams. With `play`, `--quality <tier>` pins the setting "Quality", because the
 * automatic tier can drop during a capture.
 *
 * The mode `parts` frames the posed mesh of each part of `BODY_PARTS`. Its default moments are two
 * play moments, the rest, `lift50`, and `stand`. A view with the name `-cut` cuts away all that is
 * nearer to the camera than the paw. A run of all 23 roles takes about 3 minutes and 2.5 GB.
 *
 * The modules of `tools/rig/src/close-views/` hold the modes. This file holds the dispatch of the modes and
 * `main()`.
 */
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

/** The renders of one mode of the tool: first on the working tree, then on a commit. */
interface ModeRender {
  /**
   * The paths of the working tree that the build of the commit takes in place of the paths of the
   * commit, such as `apps/web/src/gallery` (`withRefBuild()`).
   */
  readonly overlay: readonly string[];
  /** The plugins of the mode `play` that the build of the commit takes ({@link playPlugins}). */
  readonly plugins: readonly PlayPlugin[];
  /**
   * Renders the mode on the site of the working tree, and writes its images.
   *
   * @param site The site of the working tree.
   * @returns The renders of the commit, or `null` when the commit needs no build, such as a strip
   *   of `--base` from its cache. The tool calls them only with `--base`.
   */
  readonly tree: (site: TreeSite) => Promise<CommitRender | null>;
}

/** The first argument that only checks the command line: the tool then builds and renders nothing. */
const CHECK_FLAG = '--check';

/**
 * Gives the renders of a mode. The lineup takes the gallery of the working tree into the build of
 * the commit, so that an older gallery gets the camera code of the query `distance`. A role with
 * `--probe` takes it for the query `probe`, and the mode `parts` for the query `part`.
 *
 * @param mode The command line of the mode.
 * @returns The renders of the mode.
 */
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

/** The renders of the modes that one build of a commit serves. */
interface CommitBuild<T> {
  /** The paths of the working tree that the build takes in place of the paths of the commit. */
  readonly overlay: readonly string[];
  /** The renders, in the order of the modes. */
  readonly renders: readonly T[];
}

/**
 * Groups the renders of the modes by the build of the commit that they need: one build for each
 * list of overlay paths, in the order of the first mode of each list. An overlay path that is the
 * same in the working tree and in the commit changes no file of the build, so it does not count.
 * Thus the modes of a branch that does not change `apps/web/src/gallery` share one build of the
 * commit, also with a lineup.
 *
 * @param modes The overlay paths and the renders of the commit of each mode.
 * @param same Tells if a path is the same in the working tree and in the commit.
 * @returns The builds, each with its renders and the overlay paths that differ.
 */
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

/**
 * Tells if a path is the same in the working tree and in a commit: git finds no change of a
 * tracked file against the commit, and no file that git does not track, ignored files included.
 * A failed git command counts as a change, so that the tool then builds with the overlay.
 *
 * @param ref The commit, the branch, or the tag.
 * @param path The path, relative to the root of the repository, such as `apps/web/src/gallery`.
 * @returns True when the overlay of the path changes no file of the build of the commit.
 */
function sameInCommit(ref: string, path: string): boolean {
  const diff = spawnSync('git', ['diff', '--quiet', ref, '--', path], { cwd: ROOT });
  const others = spawnSync('git', ['ls-files', '--others', '--', path], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return diff.status === 0 && others.status === 0 && others.stdout.trim() === '';
}

/**
 * Renders modes on the site of the working tree, in their order. With a commit, it then builds
 * the commit one time for each list of overlay paths that differ ({@link commitBuilds}), serves it
 * ({@link withRefSite}), and runs the renders of the commit of each mode there. The site of the
 * working tree stays open, because the lineup renders the working tree again at its common
 * camera.
 *
 * @param modes The renders of each mode, each with its site of the working tree.
 * @param ref The commit, the branch, or the tag of `--base`, or `null`.
 */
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

/** The usage text of the tool. */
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
 * ({@link partsViews}). It writes
 * the animal of the role at each moment from each view into `<dir>`, and the grid of all cells as
 * `<role>-views.png` and `<role>-views.webp`. `--zoom` and `--elevation` change the camera of the
 * role for each view, `--scale` the size of each cell, and `--probe` renders one grid for each
 * probe of the body ({@link probeViews}). With `--url`, it uses a running site,
 * such as the dev server, in place of the built site. With `--glb <file>` or `--set <changes>`, a
 * role renders a variant of the working tree from a build of its own ({@link startVariantSite}),
 * with no commit and no edit of a file. The play frames take `--set` in the same way. With `--base`, it also builds the commit in
 * a temporary folder, and writes the grid of the commit above the grid of the working tree. With
 * {@link CHECK_FLAG} first, it only checks the command line and the commit, so that the script of
 * `package.json` stops before the build on a wrong command line.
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
    // An unknown commit stops the tool before the first render.
    try {
      shortHash(mode.args.base);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  let variant: SiteVariant | null = null;
  if (mode.kind === 'role') {
    // A wrong variant stops the tool before the build.
    try {
      variant = await siteVariant(mode.args, check);
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }
  }
  if (mode.kind === 'play') {
    // A subject with no shot or no player, or a wrong hold change, stops the tool before the
    // build. The hold changes stay in memory, so that the player of --at is the player of the
    // variant.
    const { demo, midi, time, at, holds, recast } = mode.args;
    try {
      const [only] = holds;
      if (holds.length === 1 && only !== undefined) {
        console.log(`The working tree takes the hold changes ${setHolds(only).text}.`);
      } else if (holds.length > 1) {
        // Each variant must fit before the build. The parts apply their own changes in turn.
        for (const [index, changes] of holds.entries()) {
          const applied = setHolds(changes);
          applied.undo();
          console.log(`${playSetDir(mode.args.out, index)}: the hold changes ${applied.text}.`);
        }
      }
      if (holds.length > 0) {
        variant = { body: null, holds, entry: APP_ENTRY };
      }
      // The recast player of the working tree takes the scale of the size rule, as in the gate.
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

/**
 * Builds the site of the working tree into `dist/` with `pnpm build`. Only a run that serves the
 * plain build calls it: a run with `--url`, a variant, or a play plugin builds its own site.
 *
 * @returns The root of the tree.
 * @throws Error if the build fails.
 */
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
