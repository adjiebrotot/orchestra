// Usage: node tools/site/src/dev.ts [<vite option>...]   (pnpm dev runs it after prepare-site)
//
// Starts the local server of the accounts (apps/server/src/dev.ts) and the Vite dev server
// with PAWCHESTRA_API, the URL of the server (design 10.11). Vite then proxies /api/ and /m/ to
// the server. The script reads .env of the root when it exists. Vite takes the port of
// BETTER_AUTH_URL (default 5173) with --strictPort, because the origin check of the sign-in needs
// that origin. The other arguments go to Vite. When one of the two processes ends, or at SIGINT
// or SIGTERM, the script stops the other one and exits with the status of the first.
import type { ChildProcess } from 'node:child_process';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { DEFAULT_PORT, DEFAULT_SITE_URL, DEV_HOST } from '@pawchestra/server/env.ts';

import { webRoot } from './dev-server.ts';

/** The root of the repository. */
const ROOT = join(import.meta.dirname, '..', '..', '..');

/**
 * Gives the port of the Vite dev server: the port of the origin of the site.
 *
 * @param site The origin of the site.
 * @returns The port.
 */
function vitePort(site: string): string {
  const url = new URL(site);
  return url.port || (url.protocol === 'https:' ? '443' : '80');
}

/**
 * Starts a Node script with the output of this process.
 *
 * @param args The arguments of Node.
 * @param env The environment of the process.
 * @param cwd The folder of the process.
 * @returns The process.
 */
function startNode(
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  cwd: string = ROOT,
): ChildProcess {
  return spawn(process.execPath, args, { cwd, env, stdio: 'inherit' });
}

function main(): void {
  const envFile = join(ROOT, '.env');
  if (existsSync(envFile)) {
    process.loadEnvFile(envFile);
  }
  const port = process.env['PAWCHESTRA_PORT'] || String(DEFAULT_PORT);
  const site = process.env['BETTER_AUTH_URL'] || DEFAULT_SITE_URL;
  const api = `http://${DEV_HOST}:${port}`;

  const server = startNode([join('apps', 'server', 'src', 'dev.ts')], process.env);
  const vite = startNode(
    [
      join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'),
      '--port',
      vitePort(site),
      '--strictPort',
      ...process.argv.slice(2),
    ],
    { ...process.env, PAWCHESTRA_API: api },
    webRoot(ROOT),
  );
  const children = [server, vite];

  let status: number | null = null;
  const stop = (code: number): void => {
    status ??= code;
    for (const child of children) {
      if (child.exitCode === null && child.signalCode === null) {
        child.kill('SIGTERM');
      }
    }
  };
  for (const child of children) {
    child.on('exit', (code) => {
      stop(code ?? 1);
      if (children.every((other) => other.exitCode !== null || other.signalCode !== null)) {
        process.exit(status ?? 0);
      }
    });
  }
  process.once('SIGINT', () => stop(0));
  process.once('SIGTERM', () => stop(0));
}

if (import.meta.main) {
  main();
}
