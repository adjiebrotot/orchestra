/**
 * The sites of the close views: the server port, the variant site of a run, the Vite plugins
 * of the variant and of the play mode, and the site of a base commit.
 */
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Browser } from '@playwright/test';
import { build as viteBuild, preview } from 'vite';
import type { Plugin } from 'vite';

import { bodyUvsPath } from '../body-module.ts';
import { glbModule, speciesAnimal } from '../glb-swap.ts';
import { setHolds } from '../hold-sets.ts';
import { webRoot } from '@pawchestra/site/dev-server.ts';
import { ROOT, withRefBuild } from '@pawchestra/site/ref-tree.ts';
import { startSite } from '@pawchestra/measure/screenshots.ts';
import type { Site } from '@pawchestra/measure/screenshots.ts';
import { roleName, viewsOf } from './role-args.ts';
import type { CloseViewsArgs } from './role-args.ts';

/**
 * The first port of the servers of the tool. Vite takes the next free port above it, so a server
 * never takes 4182, the port of the end-to-end tests of the merge script.
 */
export const SERVER_PORT = 4300;

/**
 * A variant of the site of the working tree for the close views of a role (`--glb`, `--set`), or
 * for the play frames (`--set`).
 */
export interface SiteVariant {
  /**
   * The module of the body of the GLB file: its path, its text, and the text of the module of its
   * texture points (`bodyUvsPath()`), or `null`.
   */
  readonly body: {
    readonly path: string;
    readonly text: string;
    readonly uvsText: string | null;
  } | null;
  /**
   * The hold changes of each `--set`, or `null` for none. With more than one, the page applies
   * the changes of the query `holds`, an index in the list ({@link HOLDS_QUERY}).
   */
  readonly holds: readonly string[] | null;
  /** The entry module of the page that applies the hold changes first. */
  readonly entry: string;
}

/** The query of the page that chooses a variant of a build of more than one `--set` of `play`. */
export const HOLDS_QUERY = 'holds';

/** The id of the module that applies the hold changes of a variant in its build. */
const HOLDS_MODULE = 'virtual:close-views-holds';

/** The entry module of the gallery page, which the close views of a role render. */
export const GALLERY_ENTRY = join(webRoot(ROOT), 'src', 'gallery', 'main.ts');

/** The entry module of the app page, which the play frames render. */
export const APP_ENTRY = join(webRoot(ROOT), 'src', 'main.ts');

/**
 * Checks the variant of `--glb` and `--set` of the close views of a role, and makes it: the
 * module of the body of the GLB file, as `pnpm fold-probe --glb` makes it. A recast role
 * also takes the scale of the size rule of its instrument, as the cast matrix gives it
 * (`recastChanges()` of `tools/rig/src/recast-scale.ts`). The build of `--base` keeps the scale of its
 * commit.
 *
 * @param args The command line.
 * @param check True to only check the variant, with no export of the GLB file.
 * @returns The variant, or `null` with no change or with `check`.
 * @throws Error if a hold change does not fit, if the species of the role has no body, or
 *   if the GLB file does not exist.
 */
export async function siteVariant(
  args: CloseViewsArgs,
  check: boolean,
): Promise<SiteVariant | null> {
  const holds = args.recast
    ? (await import('../recast-scale.ts')).recastChanges([roleName(args)], args.holds ?? '') || null
    : args.holds;
  if (!args.glb && holds === null) {
    return null;
  }
  const changes = holds === null ? null : setHolds(holds);
  changes?.undo();
  const { species } = viewsOf(args);
  const animal = speciesAnimal(species);
  if (args.glb && !animal) {
    throw new Error(`The ${species} of the role ${roleName(args)} has no body for --glb.`);
  }
  if (args.glb && !existsSync(args.glb)) {
    throw new Error(`The GLB file ${args.glb} does not exist.`);
  }
  if (check) {
    return null;
  }

  if (changes) {
    console.log(`The working tree takes the hold changes ${changes.text}.`);
  }
  if (!args.glb || !animal) {
    return { body: null, holds: holds === null ? null : [holds], entry: GALLERY_ENTRY };
  }
  const { text, uvsText } = glbModule(animal, args.glb, new Uint8Array(await readFile(args.glb)));
  console.log(`The ${species} of the working tree takes the body of ${args.glb}.`);
  return {
    body: {
      path: join(ROOT, 'packages', 'core', 'src', 'models', 'bodies', `${animal}.ts`),
      text,
      uvsText,
    },
    holds: holds === null ? null : [holds],
    entry: GALLERY_ENTRY,
  };
}

/**
 * Gives the plugin of the build of a variant: the module of the body of the GLB file in
 * place of the module of the tree, and a first import of the entry of the page that applies the
 * hold changes with `setHolds()` before the other modules of the page run, as the hold tools
 * change the holds in memory. A build of more than one variant of `--set` applies the changes
 * that the query {@link HOLDS_QUERY} of the page chooses, so one build renders each variant.
 *
 * @param variant The variant.
 * @returns The plugin.
 */
export function variantPlugin(variant: SiteVariant): Plugin {
  const resolved = `\0${HOLDS_MODULE}`;
  const holdSets = join(import.meta.dirname, '..', 'hold-sets.ts');
  const holds = variant.holds ?? [];
  const apply =
    holds.length > 1
      ? `const holds = ${JSON.stringify(holds)};\nsetHolds(holds[Number(new URLSearchParams(location.search).get(${JSON.stringify(HOLDS_QUERY)}) ?? 0)] ?? holds[0]);\n`
      : `setHolds(${JSON.stringify(holds[0] ?? '')});\n`;
  return {
    name: 'pawchestra:close-views-variant',
    apply: 'build',
    resolveId(id) {
      return id === HOLDS_MODULE ? resolved : null;
    },
    load(id) {
      if (id === resolved) {
        return `import { setHolds } from ${JSON.stringify(holdSets)};\n${apply}`;
      }
      const uvsText = variant.body?.uvsText ?? null;
      if (variant.body && uvsText !== null && id === bodyUvsPath(variant.body.path)) {
        return uvsText;
      }
      return variant.body && id === variant.body.path ? variant.body.text : null;
    },
    transform(code, id) {
      return variant.holds !== null && id === variant.entry
        ? `import ${JSON.stringify(HOLDS_MODULE)};\n${code}`
        : null;
    },
  };
}

/**
 * Builds the site of the working tree with the plugins of a variant ({@link variantPlugin}) and of
 * `--at` ({@link aimPlugin}) into a temporary folder, and serves it ({@link startSite}). The
 * folder goes away when the site closes. `pnpm share-image` also builds its site with it.
 *
 * @param plugins The plugins.
 * @returns The site.
 * @throws Error if the build fails.
 */
export async function startVariantSite(plugins: readonly Plugin[]): Promise<Site> {
  const dir = await mkdtemp(join(tmpdir(), 'close-views-variant-'));
  const remove = (): Promise<void> => rm(dir, { recursive: true, force: true });
  try {
    await viteBuild({
      root: webRoot(ROOT),
      logLevel: 'warn',
      build: { outDir: dir, emptyOutDir: true },
      plugins: [...plugins],
    });
    const site = await startSite(ROOT, SERVER_PORT, dir);
    return {
      ...site,
      close: async () => {
        await site.close();
        await remove();
      },
    };
  } catch (error) {
    await remove();
    throw error;
  }
}

/**
 * Builds a commit in a temporary folder (`withRefBuild()`), serves its site with `vite preview`
 * from {@link SERVER_PORT} up, and gives the URL of the site to a function. The server stops at
 * the end, also after a failure of the function.
 *
 * @param ref The commit, the branch, or the tag.
 * @param label The name of the commit in the messages, such as `main (cc83899c)`.
 * @param use The function that reads the site.
 * @param overlay The paths of the working tree that replace the paths of the commit, such as
 *   `apps/web/src/gallery`.
 * @param plugins The plugins of the mode `play` ({@link playPlugins}). With one or more, the tool
 *   serves a second build of the commit with them, in `dist-tool/`.
 * @returns The result of the function.
 * @throws Error if the build fails, the server has no URL, or the function fails.
 */
export function withRefSite<T>(
  ref: string,
  label: string,
  use: (site: string) => Promise<T>,
  overlay: readonly string[] = [],
  plugins: readonly PlayPlugin[] = [],
): Promise<T> {
  return withRefBuild(
    ref,
    async (dir) => {
      const outDir = join(dir, plugins.length > 0 ? 'dist-tool' : 'dist');
      if (plugins.length > 0) {
        await viteBuild({
          root: webRoot(dir),
          logLevel: 'warn',
          build: { outDir, emptyOutDir: true },
          plugins: playPlugins(dir, plugins),
        });
      }
      const server = await preview({
        root: webRoot(dir),
        build: { outDir },
        preview: { port: SERVER_PORT, strictPort: false, open: false },
      });
      try {
        const site = server.resolvedUrls?.local[0];
        if (!site) {
          throw new Error(`The preview server of ${label} has no URL.`);
        }
        return await use(site);
      } finally {
        await server.close();
      }
    },
    undefined,
    overlay,
  );
}

/** The site of the working tree, with the browser of the tool. */
export interface TreeSite {
  /** The URL of the site. */
  readonly base: string;
  /** The browser. */
  readonly browser: Browser;
}

/**
 * The renders of a mode on the site of a commit, after the renders of the working tree. It gets
 * the URL of the site of the commit and the name of the commit, such as `main (cc83899c)`, and
 * writes the images of the commit and the grids of both trees.
 */
export type CommitRender = (site: string, label: string) => Promise<void>;

/**
 * A plugin of a build of the mode `play`: `aim` for the camera of `--at` ({@link aimPlugin}),
 * `freeze` for a frozen song time ({@link freezePlugin}, {@link freezesTime}), and `recast` for
 * the recast of `--recast` ({@link recastPlugin}).
 */
export type PlayPlugin = 'aim' | 'freeze' | 'recast';

/**
 * Makes the plugins of a build of the mode `play`.
 *
 * @param root The root of the tree to build.
 * @param kinds The plugins.
 * @returns The plugins of Vite.
 */
export function playPlugins(root: string, kinds: readonly PlayPlugin[]): Plugin[] {
  return [
    ...(kinds.includes('aim') ? [aimPlugin(root)] : []),
    ...(kinds.includes('freeze') ? [freezePlugin(root)] : []),
    ...(kinds.includes('recast') ? [recastPlugin(root)] : []),
  ];
}

/** The query of the page that gives the recast of `--recast` as JSON ({@link recastPlugin}). */
export const RECAST_QUERY = 'recast';

/**
 * The code of `planSceneSteps()` of `apps/web/src/app/scene-plan.ts` that {@link recastPlugin}
 * changes.
 */
const RECAST_ANCHOR = 'const layout = yield* layoutSceneSteps(score, models);';

/**
 * Gives the plugin of a build of the app whose layout takes the recast of the query
 * {@link RECAST_QUERY}: JSON of a `Recast`. The plugin changes the source of
 * `apps/web/src/app/scene-plan.ts` before the compile, so that each player with the instrument of
 * the recast and a species of the role gets the new species and keeps its place, as
 * {@link recastLayout} does in the tool. The pose plan and the shot plan then take the new cast. A
 * page with no query is the page of the app.
 *
 * @param root The root of the tree to build.
 * @returns The plugin.
 * @throws Error in the build, when the app of the tree has no {@link RECAST_ANCHOR}. Then the
 *   commit of `--base` is too old for `--recast`.
 */
function recastPlugin(root: string): Plugin {
  const plan = join(webRoot(realpathSync(root)), 'src', 'app', 'scene-plan.ts');
  const recast = [
    'function closeViewsRecast(layout) {',
    `  const text = new URLSearchParams(globalThis.location?.search ?? '').get(${JSON.stringify(RECAST_QUERY)});`,
    '  if (!text) {',
    '    return layout;',
    '  }',
    '  const { instrument, from, species } = JSON.parse(text);',
    '  const players = layout.players.map((place) =>',
    '    place.cast.instrument === instrument && from.includes(place.cast.species)',
    '      ? { ...place, cast: { ...place.cast, species } }',
    '      : place,',
    '  );',
    '  return { ...layout, players };',
    '}',
  ].join('\n');
  return {
    name: 'pawchestra:close-views-recast',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (id !== plan) {
        return null;
      }
      if (!code.includes(RECAST_ANCHOR)) {
        throw new Error(
          `The app ${plan} has no code "${RECAST_ANCHOR}", so the frames of the mode play cannot take --recast.`,
        );
      }
      const layout = RECAST_ANCHOR.replace('yield*', 'closeViewsRecast(yield*').replace(
        ');',
        '));',
      );
      return `${code.replace(RECAST_ANCHOR, layout)}\n${recast}\n`;
    },
  };
}

/** The property of `window` that freezes the song time of a build of {@link freezePlugin}. */
export const FREEZE_KEY = '__closeViewsFreeze';

/**
 * The wall time of the poses of a strip frame at the song time 0, in seconds. It is long after
 * each lift of the page, so the instruments are up, and the idle motion of each tree is the same
 * at the same song time.
 */
export const FREEZE_WALL = 1000;

/**
 * The code of `frame()` of `apps/web/src/app/app.ts` that {@link freezePlugin} changes: the read of
 * the song time from the `Player`, and the call of `poseAt()`. The call has two forms: the call of
 * each frame before the cull of the poses (design 9.7), and the call in the `FramePoser` of the
 * frame. A tree with no such code stops the build.
 */
const FREEZE_ANCHORS = {
  song: "this.#songTime = audio && piece.samples !== 'loading' ? audio.player.now() : 0;",
  pose: [
    'poseAt(plan, songTime, wallTime, transport, audibility, poses, needed)',
    'poseAt(plan, this.#songTime, wallTime, transport, audibility, poses)',
  ],
} as const;

/**
 * Gives the plugin of a build of the app whose song time and pose wall time follow the property
 * {@link FREEZE_KEY} of `window`: `{ song, wall }` in seconds. The plugin changes the source of
 * `apps/web/src/app/app.ts` before the compile: each frame then takes the song time of the property
 * in place of the time of the `Player`, and poses the players at its wall time. The audio, the UI,
 * and the camera keep the real clock. A page with no property is the page of the app.
 *
 * @param root The root of the tree to build.
 * @returns The plugin.
 * @throws Error in the build, when the app of the tree has no anchor of {@link FREEZE_ANCHORS}.
 */
function freezePlugin(root: string): Plugin {
  const app = join(webRoot(realpathSync(root)), 'src', 'app', 'app.ts');
  const freeze = `globalThis.${FREEZE_KEY}`;
  return {
    name: 'pawchestra:close-views-freeze',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (id !== app) {
        return null;
      }
      const anchor = FREEZE_ANCHORS.pose.find((call) => code.includes(call));
      const missing = [
        ...(code.includes(FREEZE_ANCHORS.song) ? [] : [FREEZE_ANCHORS.song]),
        ...(anchor ? [] : [FREEZE_ANCHORS.pose.join('" or "')]),
      ];
      if (!anchor || missing.length > 0) {
        throw new Error(
          `The app ${app} has no code "${missing.join('" and no "')}", so the frames of the mode play cannot freeze its song time.`,
        );
      }
      const pose = anchor.replace('wallTime', `(${freeze}?.wall ?? wallTime)`);
      return code
        .replace(
          FREEZE_ANCHORS.song,
          `${FREEZE_ANCHORS.song}\n      this.#songTime = ${freeze}?.song ?? this.#songTime;`,
        )
        .replace(anchor, pose);
    },
  };
}

/** The id of the module that aims the stage camera of a build at the camera of the query `aim`. */
const AIM_MODULE = 'virtual:close-views-aim';

/**
 * Gives the plugin of a build of the app whose stage camera follows the camera of the query `aim`:
 * JSON of a `CameraPose` ({@link aimPose}). The last import of `apps/web/src/main.ts` replaces
 * `follow()` and `update()` of `StageCamera` with a call of the original `follow()` with that
 * camera. Thus each frame takes that camera, in Free mode and in Cinematic mode. A page with no
 * query `aim` is the page of the app. `pnpm share-image` sets the camera of the share image with
 * it.
 *
 * @param root The root of the tree to build.
 * @returns The plugin.
 * @throws Error if the tree has no module of the stage camera.
 */
export function aimPlugin(root: string): Plugin {
  // Vite gives the real path of each module, and a temporary folder can sit under a link.
  const top = realpathSync(root);
  const entry = join(webRoot(top), 'src', 'main.ts');
  // The tree of an older commit has the scene code in src/scene/.
  const camera = [
    join(top, 'packages', 'render', 'src', 'camera.ts'),
    join(top, 'src', 'scene', 'camera.ts'),
  ].find((path) => existsSync(path));
  if (!camera) {
    throw new Error(`The tree ${root} has no module of the stage camera.`);
  }
  const resolved = `\0${AIM_MODULE}`;
  const code = [
    `import { StageCamera } from ${JSON.stringify(camera)};`,
    "const text = new URLSearchParams(location.search).get('aim');",
    'if (text) {',
    '  const pose = JSON.parse(text);',
    '  const follow = StageCamera.prototype.follow;',
    '  StageCamera.prototype.follow = function () { follow.call(this, pose); };',
    '  StageCamera.prototype.update = function () { follow.call(this, pose); };',
    '}',
  ].join('\n');
  return {
    name: 'pawchestra:close-views-aim',
    apply: 'build',
    resolveId(id) {
      return id === AIM_MODULE ? resolved : null;
    },
    load(id) {
      return id === resolved ? code : null;
    },
    transform(text, id) {
      return id === entry ? `${text}\nimport ${JSON.stringify(AIM_MODULE)};\n` : null;
    },
  };
}
