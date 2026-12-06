import { existsSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import type { InlineConfig } from 'vite';

/**
 * The folders of a tree that the Vite dev server does not watch, in `pnpm dev`
 * (`apps/web/vite.config.ts`) and in the browser tools ({@link devServerConfig}). They change
 * during a round, but they hold no source of the app. An agent worktree in `.claude/worktrees/`
 * writes a `tsconfig.json` when it starts or when it checks out a commit, and Vite then reloads
 * each page. A reload in the middle of a browser tool stops the tool. Vite itself ignores `.git/`,
 * `node_modules/`, `test-results/`, its cache folder, and `dist/`.
 */
export const UNWATCHED_FOLDERS = [
  '.claude',
  'scratch',
  'reports',
  'playwright-report',
  '.vercel',
  'apps/server/.data',
] as const;

/**
 * Gives the watch filter of the dev server of a tree: true for a path in one of the
 * `UNWATCHED_FOLDERS` of that tree. The filter compares full paths, so that a tree in
 * `.claude/worktrees/` still watches its own files.
 *
 * @param root The root of the tree.
 * @returns The filter, for `server.watch.ignored`.
 */
export function unwatchedPaths(root: string): (path: string) => boolean {
  const folders = UNWATCHED_FOLDERS.map((folder) => join(resolve(root), folder));
  return (path) => folders.some((folder) => path === folder || path.startsWith(folder + sep));
}

/**
 * Gives the root of the Vite app of a tree: `apps/web/`, which holds `vite.config.ts`, the HTML
 * entries, and `public/`. The tree of an older commit has the app at its root.
 *
 * @param tree The root of the tree.
 * @returns The folder of the app.
 */
export function webRoot(tree: string): string {
  const web = join(tree, 'apps', 'web');
  return existsSync(join(web, 'vite.config.ts')) ? web : tree;
}

/**
 * Gives the URL path of a file of a tree on the Vite dev server of that tree: the path from the
 * root of the app, or `/@fs/` with the real path for a file outside it, such as a file of a
 * package of `packages/`. A page that imports the path gets the module instance of the app.
 *
 * @param tree The root of the tree.
 * @param file The file, relative to the root of the tree.
 * @returns The URL path.
 */
export function devServerPath(tree: string, file: string): string {
  const real = realpathSync(join(tree, file));
  const inApp = relative(realpathSync(webRoot(tree)), real);
  return inApp.startsWith('..') ? `/@fs${real}` : `/${inApp.split(sep).join('/')}`;
}

/**
 * Gives the config of the Vite dev server of a browser tool: the root of the app of the tree
 * ({@link webRoot}), only the errors in the log, the first free port from `port`, and no watch of
 * the `UNWATCHED_FOLDERS`.
 *
 * @param root The root of the tree to serve.
 * @param port The first port to try.
 * @returns The config for `createServer()`.
 */
export function devServerConfig(root: string, port: number): InlineConfig {
  return {
    root: webRoot(root),
    logLevel: 'error',
    server: { port, strictPort: false, watch: { ignored: unwatchedPaths(root) } },
  };
}
