import { existsSync, realpathSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';

import type { InlineConfig } from 'vite';

/**
 * The folders of a tree that the Vite dev server does not watch, in `pnpm dev`
 * (`apps/web/vite.config.ts`) and in the browser tools ({@link devServerConfig}). An agent
 * worktree in `.claude/worktrees/` writes a `tsconfig.json` when it starts or when it checks out
 * a commit, and Vite then reloads each page. A reload in the middle of a browser tool stops the
 * tool.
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
 * The filter compares full paths, so that a tree in `.claude/worktrees/` still watches its own
 * files.
 */
export function unwatchedPaths(root: string): (path: string) => boolean {
  const folders = UNWATCHED_FOLDERS.map((folder) => join(resolve(root), folder));
  return (path) => folders.some((folder) => path === folder || path.startsWith(folder + sep));
}

/**
 * The folder `apps/web/` holds `vite.config.ts`, the HTML entries, and `public/`. The tree of an
 * older commit has the app at its root.
 */
export function webRoot(tree: string): string {
  const web = join(tree, 'apps', 'web');
  return existsSync(join(web, 'vite.config.ts')) ? web : tree;
}

/**
 * Gives the path from the root of the app, or `/@fs/` with the real path for a file outside it,
 * such as a file of a package of `packages/`. A page that imports the path gets the module
 * instance of the app.
 */
export function devServerPath(tree: string, file: string): string {
  const real = realpathSync(join(tree, file));
  const inApp = relative(realpathSync(webRoot(tree)), real);
  return inApp.startsWith('..') ? `/@fs${real}` : `/${inApp.split(sep).join('/')}`;
}

export function devServerConfig(root: string, port: number): InlineConfig {
  return {
    root: webRoot(root),
    logLevel: 'error',
    server: { port, strictPort: false, watch: { ignored: unwatchedPaths(root) } },
  };
}
