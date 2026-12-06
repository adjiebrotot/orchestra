/**
 * Runs the paused tests of the project `paused` of `vitest.config.ts` (design 9.3). With no
 * `--base`, it runs Vitest with the output of Vitest, and exits with its exit code. With
 * `--base <ref>`, it runs the paused tests on a temporary copy of a commit, a branch, or a tag
 * (`withRefTree()` of `tools/site/src/ref-tree.ts`) and on the working tree at the same time, and
 * prints only the tests that fail on the working tree alone. The copy goes away at the end, also
 * after a failure and after Ctrl-C.
 *
 * Usage: pnpm test:paused [--base <ref>] [<path>]...
 */
import { spawnSync } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  ROOT,
  linkModules,
  runChildren,
  shortHash,
  withRefTree,
} from '@pawchestra/site/ref-tree.ts';
import type { ChildEnd } from '@pawchestra/site/ref-tree.ts';
import type { PausedReport } from './paused-reporter.ts';

const USAGE = 'Usage: pnpm test:paused [--base <ref>] [<path>]...';

const VITEST = join(ROOT, 'node_modules', 'vitest', 'vitest.mjs');

const REPORTER = join(import.meta.dirname, 'paused-reporter.ts');

/**
 * A paused test that reads another path fails on the copy of the commit, so its failure on the
 * working tree does not show. Add such a path here.
 */
export const PAUSED_PATHS: readonly string[] = [
  'src',
  'tools',
  'demos',
  'docs/design',
  'package.json',
  'tsconfig.json',
  'tsconfig.base.json',
  'packages',
  'apps',
  'pnpm-workspace.yaml',
  'vite.config.ts',
  'vitest.config.ts',
];

interface PausedArgs {
  readonly base: string | null;
  readonly paths: readonly string[];
}

export function parsePausedArgs(args: readonly string[]): PausedArgs {
  let base: string | null = null;
  const paths: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] ?? '';
    if (arg === '--base') {
      const value = args[i + 1];
      if (value === undefined || value.startsWith('--') || base !== null) {
        throw new Error(`The option --base takes one commit, branch, or tag.\n${USAGE}`);
      }
      base = value;
      i++;
    } else if (arg.startsWith('--')) {
      throw new Error(`The option "${arg}" is not known.\n${USAGE}`);
    } else {
      paths.push(arg);
    }
  }
  return { base, paths };
}

const BASE_CONFIG = 'paused-base.config.ts';

/**
 * The copy reads the packages of the working tree through a link, so the default cache folder,
 * `node_modules/.vite`, is the cache of the working tree.
 */
export function baseConfig(cacheDir: string, configFile = 'vite.config.ts'): string {
  return [
    "import { mergeConfig } from 'vitest/config';",
    `import config from './${configFile}';`,
    `export default mergeConfig(config, { cacheDir: ${JSON.stringify(cacheDir)} });`,
    '',
  ].join('\n');
}

/**
 * A path that the tree does not have runs no file, and the run passes with no test
 * (`--passWithNoTests`).
 */
export function vitestArgs(
  json: string,
  paths: readonly string[],
  config: string | null = null,
): string[] {
  return [
    'run',
    '--project',
    'paused',
    ...(config === null ? [] : [`--config=${config}`]),
    `--reporter=${REPORTER}`,
    `--outputFile=${json}`,
    '--passWithNoTests',
    ...paths,
  ];
}

export function readReport(text: string): PausedReport {
  // SAFETY: the reporter of the tool wrote the text, and the check below reads its lists.
  const report = JSON.parse(text) as Partial<PausedReport>;
  if (
    !Array.isArray(report.failed) ||
    !Array.isArray(report.errors) ||
    !Array.isArray(report.unhandled)
  ) {
    throw new Error('The report of the paused tests has no list of failed tests or of errors.');
  }
  return {
    reason: report.reason ?? '',
    failed: report.failed,
    errors: report.errors,
    unhandled: report.unhandled,
  };
}

/** The parts stay apart, so that two paths whose names join to the same text stay two issues. */
type Issue = readonly string[];

/**
 * The exit code counts when the run ends with a code other than 0 and the report gives no failed
 * test and no error, so a crash of a run shows too. A test that fails two times gives two issues.
 */
export function runIssues(report: PausedReport, status: number | null): Issue[] {
  const issues: Issue[] = [
    ...report.failed,
    ...report.errors,
    ...report.unhandled.map((error) => ['(unhandled error)', error]),
  ];
  if (issues.length === 0 && status !== 0) {
    issues.push([`(exit code ${String(status)} with no failed test and no error)`]);
  }
  return issues;
}

export function issueText(issue: Issue): string {
  return issue.join(' > ');
}

/**
 * Each issue counts: a test of the working tree that fails one time more than on the commit, such
 * as a name that repeats in its file, gives one issue.
 */
export function newFailures(base: readonly Issue[], tree: readonly Issue[]): Issue[] {
  const left = new Map<string, number>();
  for (const issue of base) {
    const key = JSON.stringify(issue);
    left.set(key, (left.get(key) ?? 0) + 1);
  }
  return tree.filter((issue) => {
    const key = JSON.stringify(issue);
    const count = left.get(key) ?? 0;
    left.set(key, count - 1);
    return count <= 0;
  });
}

async function runFailures(name: string, end: ChildEnd, json: string): Promise<Issue[]> {
  if (!existsSync(json)) {
    const cause = end.errors.trim().split('\n').slice(-20).join('\n');
    throw new Error(
      `The paused tests of ${name} wrote no report (exit code ${String(end.status)}):\n${cause}`,
    );
  }
  return runIssues(readReport(await readFile(json, 'utf8')), end.status);
}

/**
 * The copy holds {@link PAUSED_PATHS} of the commit, a link to the `node_modules` of the working
 * tree, and a config file with a cache folder of its own ({@link baseConfig}). A stop (INT or TERM)
 * ends both runs first.
 */
async function compareBase(ref: string, paths: readonly string[]): Promise<number> {
  const label = `${ref} (${shortHash(ref)})`;
  const started = performance.now();
  console.log(`Paused tests on ${label} and on the working tree, at the same time:`);
  return withRefTree(
    ref,
    async (dir) => {
      linkModules(dir);
      const configFile = existsSync(join(dir, 'vitest.config.ts'))
        ? 'vitest.config.ts'
        : 'vite.config.ts';
      writeFileSync(join(dir, BASE_CONFIG), baseConfig(join(dir, '.vite-cache'), configFile));
      const files = { base: join(dir, 'base.json'), tree: join(dir, 'tree.json') };
      const [baseEnd, treeEnd] = await runChildren([
        {
          command: process.execPath,
          args: [VITEST, ...vitestArgs(files.base, paths, BASE_CONFIG)],
          cwd: dir,
        },
        { command: process.execPath, args: [VITEST, ...vitestArgs(files.tree, paths)], cwd: ROOT },
      ]);
      if (!baseEnd || !treeEnd) {
        throw new Error('A run of the paused tests gave no end.');
      }
      const base = await runFailures(label, baseEnd, files.base);
      const tree = await runFailures('the working tree', treeEnd, files.tree);
      const fresh = newFailures(base, tree);
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(
        [
          `${label}: ${base.length} failed tests and errors. The working tree: ${tree.length} failed tests and errors. ${seconds} s.`,
          fresh.length > 0
            ? `Tests that fail and errors on the working tree alone (${fresh.length}):`
            : 'No test fails and no error comes on the working tree alone.',
          ...fresh.map((issue) => `  ${issueText(issue)}`),
        ].join('\n'),
      );
      return fresh.length > 0 ? 1 : 0;
    },
    { prefix: 'test-paused-', paths: PAUSED_PATHS },
  );
}

async function main(): Promise<void> {
  const { base, paths } = parsePausedArgs(process.argv.slice(2));
  if (base !== null) {
    process.exitCode = await compareBase(base, paths);
    return;
  }
  const result = spawnSync(process.execPath, [VITEST, 'run', '--project', 'paused', ...paths], {
    cwd: ROOT,
    stdio: 'inherit',
  });
  process.exitCode = result.status ?? 1;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
