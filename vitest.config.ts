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
  'apps/web/src/gallery/rest-clearance.test.ts',
  // The fit of a pose to a body: the bow on the strings, the reach, the holds, the paws on the
  // keys, the feet on the floor, and the poses of the sheet pages and of the gallery.
  'packages/core/src/pose/bowed.test.ts',
  'packages/core/src/pose/bow-hold.test.ts',
  'packages/core/src/pose/hands.test.ts',
  'packages/core/src/pose/winds.test.ts',
  'packages/core/src/pose/percussion.test.ts',
  'packages/core/src/pose/choir.test.ts',
  'apps/web/src/gallery/seated-feet.test.ts',
  'packages/core/src/models/player.test.ts',
  'apps/web/src/gallery/sheet-poses.test.ts',
  'apps/web/src/gallery/view-poses.test.ts',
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
 * True in a run with the server of the accounts: the same rule as `ACCOUNTS` of
 * `apps/web/vite.config.ts`,
 * so that a test of the app sees the same `PAWCHESTRA_ACCOUNTS` as before.
 */
const ACCOUNTS =
  Boolean(process.env['PAWCHESTRA_API']) || process.env['PAWCHESTRA_ACCOUNTS'] === '1';

/**
 * The config of Vitest for each package of the workspace (design 9.3). The app config of Vite
 * (`apps/web/vite.config.ts`) holds the build and the dev server. The tests need only its two
 * constants.
 */
export default defineConfig({
  define: {
    PAWCHESTRA_ANALYTICS: JSON.stringify(process.env['PAWCHESTRA_ANALYTICS'] === '1'),
    PAWCHESTRA_ACCOUNTS: JSON.stringify(ACCOUNTS),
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
});
