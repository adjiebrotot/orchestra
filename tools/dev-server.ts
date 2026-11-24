import { join, resolve, sep } from 'node:path';

import type { InlineConfig } from 'vite';

/**
 * The folders of a tree that the Vite dev server does not watch, in `pnpm dev` (`vite.config.ts`)
 * and in the browser tools ({@link devServerConfig}). They change during a
 * round, but they hold no source of the app. An agent worktree in `.claude/worktrees/` writes a
 * `tsconfig.json` when it starts or when it checks out a commit, and Vite then reloads each page.
 * A reload in the middle of a browser tool stops the tool. Vite itself ignores `.git/`,
 * `node_modules/`, `test-results/`, its cache folder, and `dist/`.
 */
export const UNWATCHED_FOLDERS = [
  '.claude',
  'scratch',
  'reports',
  'playwright-report',
  '.vercel',
  'packages/server/.data',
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
 * Gives the config of the Vite dev server of a browser tool: the root, only the errors in the
 * log, the first free port from `port`, and no watch of the `UNWATCHED_FOLDERS`.
 *
 * @param root The root of the tree to serve.
 * @param port The first port to try.
 * @returns The config for `createServer()`.
 */
export function devServerConfig(root: string, port: number): InlineConfig {
  return {
    root,
    logLevel: 'error',
    server: { port, strictPort: false, watch: { ignored: unwatchedPaths(root) } },
  };
}
