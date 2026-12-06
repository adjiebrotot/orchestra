import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ConfigEnv, Connect, Plugin, ProxyOptions, UserConfig } from 'vite';
import { LICENSES_FILE } from './src/app/credits.ts';
import { DEFAULT_DEMO, DEMOS } from '@pawchestra/core/contract/demos.ts';
import { demoUrl } from './src/app/demos.ts';
import { FLAGS_KEY } from '@pawchestra/core/contract/api.ts';
import {
  APP_NAME,
  SHARE_IMAGE,
  SITE_DESCRIPTION,
  SITE_TITLE,
  SITE_URL,
} from '@pawchestra/core/contract/page-title.ts';
import { unwatchedPaths } from './tools/dev-server.ts';
import { gzipSiteAudio } from './tools/gzip-site.ts';
import { licenseDocument, licenseEntries } from './tools/licenses.ts';
import { sitePages } from './tools/site-pages.ts';
import { escapeHtml } from '@pawchestra/core/contract/html.ts';
import { configDefaults, defineConfig } from 'vitest/config';

/** The speed tests: each one compares the time of a work with a reference work (design 9.3). */
const SPEED_TESTS = '**/*-speed.test.ts';

/**
 * The paused test files (design 9.3). A change of a model can change the look of the animals, and
 * these tests check the look, the fit, or the clearance of the bodies. `pnpm test` skips them, and
 * `pnpm test:paused` runs them for information. The typecheck and the lint still read them. Remove
 * a file from the list to bring it back.
 */
const PAUSED_TESTS = [
  // The clearance of the bodies: the sweeps of the roles and the other clearance tests.
  'packages/core/src/pose/*-clearance-*.test.ts',
  'packages/core/src/pose/violinist-standing-clearance.test.ts',
  'src/gallery/rest-clearance.test.ts',
  // The fit of a pose to a body: the bow on the strings, the reach, the holds, the paws on the
  // keys, the feet on the floor, and the poses of the sheet pages and of the gallery.
  'packages/core/src/pose/bowed.test.ts',
  'packages/core/src/pose/bow-hold.test.ts',
  'packages/core/src/pose/hands.test.ts',
  'packages/core/src/pose/winds.test.ts',
  'packages/core/src/pose/percussion.test.ts',
  'packages/core/src/pose/choir.test.ts',
  'src/gallery/seated-feet.test.ts',
  'packages/core/src/models/player.test.ts',
  'src/gallery/sheet-poses.test.ts',
  'src/gallery/view-poses.test.ts',
  // The look and the geometry of a body and of its seat: the forms, the sizes, the colors, the
  // faces, the eyes, and the triangle budgets.
  'packages/core/src/models/species.test.ts',
  'packages/core/src/models/budget.test.ts',
  'packages/core/src/models/legs.test.ts',
  'packages/core/src/models/props.test.ts',
  // The layout from the footprints of the bodies: the growth of the stages, the gaps between
  // the players, and a shot plan that the layout of one demo decides.
  'packages/core/src/models/layout-scene.test.ts',
  'packages/core/src/shots/choir-theme.test.ts',
  'packages/core/src/shots/plan-counts.test.ts',
  'packages/core/src/shots/opening-drawer.test.ts',
];

/**
 * The switch of the pause of all tests (design 9.3). While it is true, each unit test file is a
 * paused test: `pnpm test` runs no test and passes, and `pnpm test:paused` runs each unit test for
 * information. Set it to false to end the pause. Then `PAUSED_TESTS` gives the paused files again.
 */
const ALL_TESTS_PAUSED: boolean = true;

/** The test files of the project `paused`: each unit test file, or the files of `PAUSED_TESTS`. */
const PAUSED_FILES = ALL_TESTS_PAUSED ? ['**/*.test.ts'] : PAUSED_TESTS;

/**
 * The base path of the site. `PAWCHESTRA_BASE` sets it for the build and for `vite preview` (design
 * 9.2). Without it, the site is at `/`.
 */
const BASE = process.env['PAWCHESTRA_BASE'] ?? '/';

/**
 * True in the build of `pnpm deploy:vercel`, which sets `PAWCHESTRA_ANALYTICS=1`. Only that build
 * loads Vercel Web Analytics (design 2.7), so that the local servers of the probes get no request
 * for its script.
 */
const ANALYTICS = process.env['PAWCHESTRA_ANALYTICS'] === '1';

/**
 * The URL of the local server of the accounts (design 10.11), or `undefined`. `pnpm dev`
 * (`tools/dev.ts`) sets `PAWCHESTRA_API`. Then the dev server and the preview server send `/api/`
 * and `/m/` to the server, so the browser sees one origin, and the cookie and the origin check
 * work as in production.
 */
const API = process.env['PAWCHESTRA_API'] || undefined;

/**
 * True in a build with the account controls (design 10.1, 10.11): with the local server, or with
 * `PAWCHESTRA_ACCOUNTS=1` for a host with the function. A build with no server shows no account
 * control, and each feature of sections 1 to 9 works as before.
 */
const ACCOUNTS = API !== undefined || process.env['PAWCHESTRA_ACCOUNTS'] === '1';

/**
 * Makes the proxy of the dev server and of the preview server to the server of {@link API}.
 *
 * @returns The proxy rules, or no rule with no server.
 */
function apiProxy() {
  return API === undefined
    ? {}
    : ({ '/api/': { target: API }, '/m/': { target: API } } satisfies Record<string, ProxyOptions>);
}

/**
 * The plugin that gives the production build an empty module in place of the look override of
 * the dev server (`src/app/look-override.ts`, design 9.3). The override is the first import of
 * `src/main.ts`, so that it acts before the other modules load. Its code is dead in the build, but
 * its imports moved the modules of the look to the front of the chunk, and the new order grew
 * the first download by about 400 B after gzip (design 7.2). The stub keeps the old order.
 */
const DEV_LOOK_OVERRIDE: Plugin = {
  name: 'pawchestra:dev-look-override',
  apply: 'build',
  load(id) {
    return id.endsWith('/src/app/look-override.ts') ? 'export function soloFromQuery() {}' : null;
  },
};

/**
 * The plugin that gives the browser code empty records in place of `packages/core/src/models/bodies.ts`
 * (design 7.2), in the dev server and in the build. Thus no page holds a body or its texture
 * points in its first download: the app loads the bodies of a piece, and the gallery loads all
 * bodies, each module as a chunk of its own (`loadBodies()` of `src/app/body-loads.ts`). The
 * scene loads the texture points of a body after the first frame (`loadBodyUvs()` of
 * `packages/render/src/body-uvs.ts`). The tests of Vitest keep the module, as the tools in Node do.
 */
const BROWSER_BODIES: Plugin = {
  name: 'pawchestra:browser-bodies',
  apply: (_config, { mode }) => mode !== 'test',
  load(id) {
    return id.endsWith('/packages/core/src/models/bodies.ts')
      ? 'export const BODIES = {}; export const BODY_UVS = {};'
      : null;
  },
};

/**
 * Gives the structured data of the start page (design 7.4): a schema.org `WebApplication` with the
 * texts of the meta tags, a free offer, and the need for WebGL2. It holds no personal data.
 *
 * @returns The JSON text for a script element. Each `<` is escaped, so the text cannot end the
 *   element.
 */
function webApplication(): string {
  const data = {
    '@context': 'https://schema.org',
    '@type': 'WebApplication',
    name: APP_NAME,
    url: SITE_URL,
    description: SITE_DESCRIPTION,
    image: `${SITE_URL}${SHARE_IMAGE.path}`,
    applicationCategory: 'MultimediaApplication',
    operatingSystem: 'Any',
    browserRequirements: 'Requires WebGL2',
    isAccessibleForFree: true,
    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  };
  return JSON.stringify(data).replaceAll('<', String.raw`\u003c`);
}

/**
 * Gives the inline script that adds the class `has-nav` to the body while the stored launch flag
 * is on (design 10.11). With no stored value, `JSON.parse()` gives `null`, and the read of the
 * field throws, so the body keeps no class.
 *
 * @returns The script element.
 */
function navScript(): string {
  const key = JSON.stringify(FLAGS_KEY);
  return (
    `<script>try{if(JSON.parse(localStorage.getItem(${key})).serverFeatures===true)` +
    `document.body.classList.add('has-nav')}catch{}</script>`
  );
}

/**
 * Gives the value of each placeholder `%NAME%` of `index.html`, ready for its place in the HTML:
 * the URL of the default demo for the preload script, the title lines of the default demo for the
 * static title (design 2.8, 7.2), the texts of search and share (7.4), and the script that gives
 * the body the class of the top nav (2.3, 10.11). Each value comes from a constant of the app, so
 * that the page and the app cannot differ.
 *
 * @param base The base path of the site.
 * @returns The values by name.
 */
function indexValues(base: string): ReadonlyMap<string, string> {
  const demo = DEMOS[DEFAULT_DEMO];
  return new Map([
    ['DEFAULT_DEMO_URL', demoUrl(DEFAULT_DEMO, base)],
    ['DEFAULT_DEMO_TITLE', escapeHtml(demo.title)],
    ['DEFAULT_DEMO_COMPOSER', escapeHtml(demo.composer)],
    ['APP_NAME', escapeHtml(APP_NAME)],
    ['SITE_URL', escapeHtml(SITE_URL)],
    ['SITE_TITLE', escapeHtml(SITE_TITLE)],
    ['SITE_DESCRIPTION', escapeHtml(SITE_DESCRIPTION)],
    ['SHARE_IMAGE_URL', escapeHtml(`${SITE_URL}${SHARE_IMAGE.path}`)],
    ['SHARE_IMAGE_WIDTH', String(SHARE_IMAGE.width)],
    ['SHARE_IMAGE_HEIGHT', String(SHARE_IMAGE.height)],
    ['SHARE_IMAGE_ALT', escapeHtml(SHARE_IMAGE.alt)],
    ['WEB_APPLICATION', webApplication()],
    // A build with the server has the top nav while the launch flag of the browser is on, so the
    // title stands below the nav at the first paint (design 10.11). The script reads the flag
    // that `checkFeatureFlags()` stored, as `ACCOUNTS` of `src/app/accounts.ts` does.
    ['NAV_SCRIPT', ACCOUNTS ? navScript() : ''],
  ]);
}

/**
 * Gives the bodies that the default demo casts, separated by spaces, for the attribute
 * `data-cast` of the canvas (design 7.2). The demo file is the one that the site serves: the copy
 * of `pnpm prepare-site` in `public/demos/`, or the source. The modules of the cast load all
 * bodies in Node (about 0.3 s), so the plugin imports them only for `index.html`, at run time and
 * not in the bundle of this config, and not for each start of Vitest.
 *
 * @returns The names of the bodies.
 * @throws Error if the default demo is not a valid file.
 */
async function defaultCast(): Promise<string> {
  const moduleUrl = (path: string): string =>
    pathToFileURL(resolve(import.meta.dirname, path)).href;
  // SAFETY: the URLs name these two modules of the repository.
  const [loads, score] = (await Promise.all([
    import(/* @vite-ignore */ moduleUrl('src/app/body-loads.ts')),
    import(/* @vite-ignore */ moduleUrl('packages/core/src/score/score.ts')),
  ])) as [
    typeof import('./src/app/body-loads.ts'),
    typeof import('@pawchestra/core/score/score.ts'),
  ];
  const file = `${DEFAULT_DEMO}.mid`;
  const bytes = await readFile(resolve(import.meta.dirname, 'public', 'demos', file)).catch(() =>
    readFile(resolve(import.meta.dirname, 'demos', 'src', file)),
  );
  const result = score.buildScore(new Uint8Array(bytes), 'auto');
  if (!result.ok) {
    throw new Error(`The default demo ${DEFAULT_DEMO} is not valid: ${result.error}.`);
  }
  return loads.castBodies(result.score).join(' ');
}

/** The value of {@link defaultCast}, made at the first `index.html` of the process. */
let castOnce: Promise<string> | null = null;

/**
 * The plugin that writes the values of {@link indexValues} and the cast of the default demo
 * ({@link defaultCast}) into the placeholders of `index.html`, in the dev server and in the build.
 * It keeps a placeholder with no value.
 */
const INDEX_VALUES: Plugin = {
  name: 'pawchestra:index-values',
  async transformIndexHtml(html) {
    const values = new Map(indexValues(BASE));
    if (html.includes('%DEFAULT_CAST%')) {
      castOnce ??= defaultCast();
      values.set('DEFAULT_CAST', await castOnce);
    }
    return html.replaceAll(/%([A-Z_]+)%/gu, (text, name: string) => values.get(name) ?? text);
  },
};

/**
 * The mode of the second pass of `pnpm build`, which builds the test page (design 7.1, 7.2). The
 * page shares modules with the start page, such as the stage scene. In one build, Rolldown put
 * these modules into common chunks, and the first download grew by about 1 kB. A build of its own
 * keeps the chunks of the start page as they are.
 */
const SIDE_PAGES_MODE = 'side-pages';

/**
 * Tells if a plugin applies: in the first pass of the build, and not in the pass of the side
 * pages.
 *
 * @param _config The user config.
 * @param env The command and the mode.
 * @returns True in the first pass of the build.
 */
function mainBuild(_config: UserConfig, env: ConfigEnv): boolean {
  return env.command === 'build' && env.mode !== SIDE_PAGES_MODE;
}

/**
 * The plugin of the pass of the side pages (`vite build --mode side-pages`, design 7.1). The pass
 * builds only `test.html`, and it adds its files to the `dist/` of the first
 * pass. It keeps the manifest of the first pass for `pnpm size`, and it copies no file of
 * `public/` again, because the first pass gzipped the audio files in place.
 */
const SIDE_PAGES_BUILD: Plugin = {
  name: 'pawchestra:side-pages-build',
  apply: (_config, env) => env.command === 'build' && env.mode === SIDE_PAGES_MODE,
  config(config) {
    // The deep merge of a returned config would keep the other entries, so the hook sets them.
    config.publicDir = false;
    config.build = {
      ...config.build,
      emptyOutDir: false,
      manifest: false,
      // The chunk of the page holds three.js and the scene code, about 1.1 MB.
      chunkSizeWarningLimit: 1200,
      rolldownOptions: {
        ...config.build?.rolldownOptions,
        input: { test: 'test.html' },
      },
    };
  },
};

/**
 * The plugin that writes the files of `sitePages()` into the build (design 7.4): the Markdown copy
 * of the start page, `llms.txt`, and the other pages for agents and for visitors.
 */
const SITE_PAGES: Plugin = {
  name: 'pawchestra:site-pages',
  apply: mainBuild,
  generateBundle() {
    for (const [fileName, source] of sitePages(BASE)) {
      this.emitFile({ type: 'asset', fileName, source });
    }
  },
};

/**
 * The plugin that puts the style sheets of `index.html` inline in its head, in the build (design
 * 7.2). A linked style sheet blocks the first paint for one more request, and the CSS is about
 * 6 kB after compression. It removes a CSS file of the bundle that no other page links. The dev
 * server keeps the links of `index.html`.
 */
const INLINE_CSS: Plugin = {
  name: 'pawchestra:inline-css',
  apply: 'build',
  enforce: 'post',
  generateBundle(_options, bundle) {
    const page = bundle['index.html'];
    if (page?.type !== 'asset') {
      return;
    }

    const decode = (source: string | Uint8Array): string =>
      source instanceof Uint8Array ? new TextDecoder().decode(source) : source;
    const otherPages = Object.values(bundle)
      .filter((file) => file.type === 'asset' && file.fileName.endsWith('.html') && file !== page)
      .map((file) => (file.type === 'asset' ? decode(file.source) : ''));
    page.source = decode(page.source).replaceAll(
      /<link rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/gu,
      (link, href: string) => {
        const fileName = href.slice(BASE.length);
        const css = bundle[fileName];
        if (css?.type !== 'asset') {
          return link;
        }
        if (!otherPages.some((html) => html.includes(href))) {
          delete bundle[fileName];
        }
        return `<style>${decode(css.source).trim()}</style>`;
      },
    );
  },
};

/**
 * The plugin that gzips the preset files and the demo files of the build in place, after Vite
 * writes `dist/` (design 6.2, 7.2, `tools/gzip-site.ts`). GitHub Pages sends these types with no
 * gzip. The dev server and the Node tools keep the plain files of `public/`.
 */
const GZIP_AUDIO: Plugin = {
  name: 'pawchestra:gzip-audio',
  apply: mainBuild,
  async writeBundle() {
    const { root, build } = this.environment.config;
    const summary = await gzipSiteAudio(resolve(root, build.outDir));
    const bytes = (value: number): string => `${value.toLocaleString('en-US')} B`;
    this.environment.logger.info(
      `Gzipped ${summary.files} preset and demo files: ${bytes(summary.plainBytes)} to ${bytes(summary.gzipBytes)}.`,
    );
  },
};

/**
 * The plugin that serves the third-party license file in the dev server (design 7.3). The build
 * writes the file into `dist/` after Vite (`tools/licenses.ts`), so the dev server has no file at
 * its path, and its HTML fallback sent the app for the link "Third-party licenses" of the credits.
 * The plugin makes the same text for each request.
 */
const DEV_LICENSES: Plugin = {
  name: 'pawchestra:dev-licenses',
  apply: 'serve',
  configureServer(server) {
    const path = `${server.config.base}${LICENSES_FILE}`;
    server.middlewares.use((request, response, next) => {
      if (request.url?.split('?')[0] !== path) {
        next();
        return;
      }
      licenseEntries(server.config.root).then((entries) => {
        response.setHeader('Content-Type', 'text/plain; charset=utf-8');
        response.end(licenseDocument(entries));
      }, next);
    });
  },
};

/**
 * Makes the handler that serves the local clip files at `clips/<name>.glb` (design 4.4, 8.1). The
 * folder is `PAWCHESTRA_CLIPS`, or `scratch/clips/` of the root. Git ignores `scratch/`, so a
 * Mixamo file there stays out of git. A name holds only letters, digits, `.`, `_`, and `-`.
 *
 * @param base The base path of the site.
 * @param root The root of the project.
 * @returns The handler of the server.
 */
function clipFiles(base: string, root: string): Connect.NextHandleFunction {
  const dir = process.env['PAWCHESTRA_CLIPS'] ?? resolve(root, 'scratch', 'clips');
  return (request, response, next) => {
    const match = /^clips\/([\w.-]+\.glb)$/u.exec(
      (request.url ?? '').split('?')[0]?.slice(base.length) ?? '',
    );
    if (!match?.[1]) {
      next();
      return;
    }
    readFile(resolve(dir, match[1])).then(
      (bytes) => {
        response.setHeader('Content-Type', 'model/gltf-binary');
        response.end(bytes);
      },
      () => {
        response.statusCode = 404;
        response.end();
      },
    );
  };
}

/**
 * The plugin that serves the local clip files of the gallery query `clip` in the dev server and
 * in the preview server (design 4.4). The build gets no clip file, because the license of a
 * Mixamo file permits no stand-alone copy (design 8.1).
 */
const LOCAL_CLIPS: Plugin = {
  name: 'pawchestra:local-clips',
  configureServer(server) {
    server.middlewares.use(clipFiles(server.config.base, server.config.root));
  },
  configurePreviewServer(server) {
    server.middlewares.use(clipFiles(server.config.base, server.config.root));
  },
};

export default defineConfig({
  base: BASE,
  // `src/main.ts` reads the constant. A build with no analytics drops the code of the package.
  // `src/app/accounts.ts` reads `PAWCHESTRA_ACCOUNTS`, so a build with no server drops the code
  // of the account controls.
  define: {
    PAWCHESTRA_ANALYTICS: JSON.stringify(ANALYTICS),
    PAWCHESTRA_ACCOUNTS: JSON.stringify(ACCOUNTS),
  },
  // An agent worktree in `.claude/worktrees/` writes a `tsconfig.json`, and Vite then reloads each
  // page. The dev server does not watch the folders of `UNWATCHED_FOLDERS`.
  server: { proxy: apiProxy(), watch: { ignored: unwatchedPaths(import.meta.dirname) } },
  preview: { proxy: apiProxy() },
  plugins: [
    DEV_LOOK_OVERRIDE,
    BROWSER_BODIES,
    INDEX_VALUES,
    SITE_PAGES,
    INLINE_CSS,
    GZIP_AUDIO,
    DEV_LICENSES,
    LOCAL_CLIPS,
    SIDE_PAGES_BUILD,
  ],
  build: {
    // tools/size.ts reads the manifest to find the static imports of the entry chunk.
    manifest: true,
    // The largest chunk, `renderer`, holds three.js and the scene code: about 941 kB, or 275 kB
    // after gzip. Each body is a chunk of its own (`BROWSER_BODIES`). The limit of
    // the warning of Vite is in kB before gzip, a little above that chunk. The size check of
    // design 7.2 (`pnpm size`, 1 MB after gzip) is the real limit.
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      // The gallery and the animal views are separate entries, so they do not add to the first
      // download (7.1, 7.2). The test page has a pass of its own
      // (`SIDE_PAGES_MODE`).
      input: {
        index: 'index.html',
        gallery: 'gallery.html',
        views: 'views.html',
      },
    },
  },
  test: {
    // Agent worktrees under .claude/ hold copies of the tests. Run only the tests of this checkout.
    // The probe scripts of an agent in scratch/ are no tests.
    exclude: [...configDefaults.exclude, '.claude/**', 'scratch/**'],
    // The slowest tests take 0.5 to 3.5 s with a low load, and 5 to 13 s at a load average of
    // 300. The default limit of 5 s failed a test under load. A test that does not end fails
    // after 60 s.
    testTimeout: 60_000,
    // While all tests are paused, the project `unit` has no file, and `pnpm test` passes.
    passWithNoTests: ALL_TESTS_PAUSED,
    projects: [
      {
        extends: true,
        test: { name: 'unit', exclude: [SPEED_TESTS, ...PAUSED_FILES] },
      },
      {
        // The speed tests compare times, so load on the machine can make them fail. They run
        // one file at a time with `pnpm test:perf`, and `pnpm test` skips them (design 9.3).
        extends: true,
        test: { name: 'perf', include: [SPEED_TESTS], fileParallelism: false },
      },
      {
        extends: true,
        test: { name: 'paused', include: PAUSED_FILES, exclude: [SPEED_TESTS] },
      },
    ],
  },
  worker: {
    // The decode Worker is a module Worker, and the worklet processor is a module script.
    format: 'es',
  },
});
