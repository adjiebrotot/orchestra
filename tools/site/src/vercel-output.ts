// Usage: node tools/site/src/vercel-output.ts   (pnpm vercel-output, after a build with PAWCHESTRA_ACCOUNTS=1)
//
// Writes .vercel/output/ in the Build Output API of Vercel, version 3 (design 10.11): static/ holds
// dist/, functions/api.func/ holds one bundle of apps/server/src/vercel.ts with dist/index.html
// as the template of a link page, and config.json holds the routes of vercel.json and three routes
// that send /api/, /m/, and the flag discovery of the Vercel Toolbar to the function. Vite bundles the function with each package of the
// server, and leaves out PGlite, which only the local server opens. The tool deploys nothing:
// tools/site/deploy-vercel.sh --accounts deploys the folder, and tools/site/src/serve-output.ts serves it here.
import { cp, mkdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { build } from 'vite';

import { DISCOVERY_PATH } from '@pawchestra/server/flags.ts';
import { TEMPLATE_FILE } from '@pawchestra/server/page/template.ts';
import { AI_LIMITS } from '@pawchestra/core/contract/api.ts';

/** The root of the repository. */
const ROOT = join(import.meta.dirname, '..', '..', '..');

/** The built site of `pnpm build`. */
const DIST = join(ROOT, 'dist');

/** The folder of the Build Output API. Git ignores `.vercel/`. */
export const OUTPUT_DIR = join(ROOT, '.vercel', 'output');

/** The path of the function in the site. */
export const FUNCTION_PATH = '/api';

/** The folder of the function in the output. */
export const FUNCTION_DIR = join(OUTPUT_DIR, 'functions', `${FUNCTION_PATH.slice(1)}.func`);

/** The file of the bundle of the function. */
export const FUNCTION_FILE = 'index.mjs';

/** The entry of the function. */
const ENTRY = join(ROOT, 'apps', 'server', 'src', 'vercel.ts');

/**
 * The longest run of the function, in seconds: the limit of each plan of Vercel with fluid
 * compute. An AI task ends at `AI_LIMITS.taskSeconds`, below this value, so its stream ends with
 * an event (design 10.11).
 */
const MAX_DURATION_SEC = 300;

/**
 * The modules that the bundle leaves out: PGlite and its Drizzle driver, which only the local
 * server loads (`openDatabase()`), and the native driver that `pg` loads only on request.
 */
const EXTERNAL = [
  '@electric-sql/pglite',
  'drizzle-orm/pglite',
  'drizzle-orm/pglite/migrator',
  'pg-native',
];

/** One route of the Build Output API. */
interface OutputRoute {
  /** The pattern of the path. */
  readonly src?: string;
  /** The new path. */
  readonly dest?: string;
  /** A phase, such as `filesystem`. */
  readonly handle?: string;
}

/**
 * The routes that send the requests of the server to the function: the API, the pages of the
 * links, and the flag discovery of the Vercel Toolbar (design 10.11).
 */
const FUNCTION_ROUTES: readonly OutputRoute[] = [
  { src: '^/api/(.*)$', dest: FUNCTION_PATH },
  { src: '^/m/(.*)$', dest: FUNCTION_PATH },
  { src: `^${DISCOVERY_PATH.replaceAll('.', '\\.')}$`, dest: FUNCTION_PATH },
];

/**
 * Gives the routes of the output: the routes of `vercel.json`, with the routes of the function
 * before the phase `filesystem`, so that no file and no Markdown route of the site takes `/m/`.
 *
 * @param routes The routes of `vercel.json`.
 * @returns The routes of `config.json`.
 */
function outputRoutes(routes: readonly OutputRoute[]): OutputRoute[] {
  const phase = routes.findIndex((route) => route.handle === 'filesystem');
  const at = phase < 0 ? routes.length : phase;
  return [...routes.slice(0, at), ...FUNCTION_ROUTES, ...routes.slice(at)];
}

/** Bundles the function with Vite into one ES module file, with no config file of the site. */
async function bundleFunction(): Promise<void> {
  await build({
    configFile: false,
    root: ROOT,
    logLevel: 'warn',
    ssr: { noExternal: true, target: 'node' },
    build: {
      ssr: ENTRY,
      outDir: FUNCTION_DIR,
      emptyOutDir: false,
      target: 'node24',
      minify: false,
      copyPublicDir: false,
      rolldownOptions: {
        external: EXTERNAL,
        output: { entryFileNames: FUNCTION_FILE, format: 'es', codeSplitting: false },
      },
    },
  });
}

async function main(): Promise<void> {
  try {
    await stat(join(DIST, 'index.html'));
  } catch {
    console.error('dist/index.html is missing. Run PAWCHESTRA_ACCOUNTS=1 pnpm build first.');
    process.exit(1);
  }
  if (AI_LIMITS.taskSeconds >= MAX_DURATION_SEC) {
    console.error('AI_LIMITS.taskSeconds must be below the function limit MAX_DURATION_SEC.');
    process.exit(1);
  }

  await rm(OUTPUT_DIR, { recursive: true, force: true });
  await mkdir(FUNCTION_DIR, { recursive: true });
  await cp(DIST, join(OUTPUT_DIR, 'static'), { recursive: true });
  await bundleFunction();
  await cp(join(DIST, 'index.html'), join(FUNCTION_DIR, TEMPLATE_FILE));
  const functionConfig = {
    runtime: 'nodejs24.x',
    handler: FUNCTION_FILE,
    launcherType: 'Nodejs',
    shouldAddHelpers: false,
    supportsResponseStreaming: true,
    maxDuration: MAX_DURATION_SEC,
  };
  await writeFile(
    join(FUNCTION_DIR, '.vc-config.json'),
    `${JSON.stringify(functionConfig, null, 2)}\n`,
  );

  // SAFETY: vercel.json is a file of the repository with the routes of the site.
  const site = JSON.parse(await readFile(join(ROOT, 'vercel.json'), 'utf8')) as {
    routes: OutputRoute[];
  };
  const config = { version: 3, routes: outputRoutes(site.routes) };
  await writeFile(join(OUTPUT_DIR, 'config.json'), `${JSON.stringify(config, null, 2)}\n`);

  const bundle = await stat(join(FUNCTION_DIR, FUNCTION_FILE));
  console.log(
    `Wrote .vercel/output/: the static site, and the function ${FUNCTION_PATH} ` +
      `(${(bundle.size / 1e6).toFixed(1)} MB before gzip).`,
  );
}

if (import.meta.main) {
  await main();
}
