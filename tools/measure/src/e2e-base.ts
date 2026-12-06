/**
 * Runs the Chromium end-to-end tests on the working tree and on a base commit, and prints the
 * failures of the tree that pass on the base: `pnpm e2e-base <ref> [--no-cache] [-- <args of
 * playwright test>]`. {@link USAGE} gives the options, and `pnpm e2e-base --help` prints it.
 *
 * Some UI tests can fail on `main`, so a failure is a fault of a change only when the same test
 * passes on the base (`docs/agents/workflow.md`). The runs go one after the other, because two
 * runs at the same time give more timeouts on a loaded machine. Each run uses one free port, so
 * it does not stop on the port 4182 of the merge script or of another agent.
 *
 * The whole output of each run goes into a log file in `scratch/e2e-base/`, beside the JSON report
 * of Playwright. The result of the base goes into the cache of the probes in the common git
 * folder, with a copy of its log, so each worktree shares it.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { basename, join, relative } from 'node:path';

import type { JSONReport, JSONReportSuite, JSONReportTest } from '@playwright/test/reporter';

import { e2ePort } from './e2e-port.ts';
import {
  ROOT,
  linkModules,
  probeCacheDir,
  runChildren,
  sha256,
  shortHash,
  storeBase,
  toolPath,
  withRefTree,
} from '@pawchestra/site/ref-tree.ts';

export const USAGE = `Usage: pnpm e2e-base <ref> [--no-cache] [-- <args of playwright test>]

Builds the site and runs the Chromium end-to-end tests on the working tree, then on the commit
<ref> in a temporary folder. It prints the count of each list and the failures of the tree that
pass on the base. A failure of the tree that the base skips or does not have is in that list too.

  <ref>        The base: a commit, a branch, or a tag. Give the start commit of the branch.
  --no-cache   Run the tests on the base again, also when the cache holds its result.
  -- <args>    The arguments of "playwright test", such as test files or --grep <text>.
  --help       Show this text.

Each run uses the port of PAWCHESTRA_E2E_PORT, or a free port of the system. The runs go one
after the other, because two runs at the same time give more timeouts on a loaded machine.

The whole output of each run (the build and the tests) goes into a log file in
scratch/e2e-base/ of the working tree, beside the JSON report of Playwright. The tool prints
the path of the log before each run. The result of the base goes into probe-cache/ of the
common git folder, with a copy of its log. The key is the tree hash of <ref>, the arguments of
the tests, Node, and the lockfile. With a cache hit, the base does not run again.

Exit codes: 0 when no failure of the tree passes on the base, 1 when one does, and 2 for a
usage error or a run that did not finish.`;

const CACHE_VERSION = 'e2e-base 1';

interface E2eBaseArgs {
  readonly ref: string;
  readonly noCache: boolean;
  readonly testArgs: readonly string[];
}

type TestStatus = 'passed' | 'failed' | 'flaky' | 'skipped';

interface TestOutcome {
  /**
   * The key has no line number, so that a test keeps its key when a change moves it in its file.
   */
  readonly key: string;
  readonly place: string;
  readonly title: string;
  readonly status: TestStatus;
}

interface NewFailure {
  readonly test: TestOutcome;
  readonly base: TestStatus | null;
}

interface RunCompare {
  readonly added: readonly NewFailure[];
  readonly both: number;
  readonly fixed: number;
}

interface BaseRecord {
  readonly commit: string;
  readonly date: string;
  readonly log: string;
  readonly outcomes: readonly TestOutcome[];
}

interface RunFiles {
  readonly log: string;
  readonly json: string;
}

const STATUS = {
  expected: 'passed',
  unexpected: 'failed',
  flaky: 'flaky',
  skipped: 'skipped',
} as const satisfies Record<JSONReportTest['status'], TestStatus>;

function e2eBaseArgs(args: readonly string[]): E2eBaseArgs {
  const end = args.indexOf('--');
  const own = end < 0 ? args : args.slice(0, end);
  const testArgs = end < 0 ? [] : args.slice(end + 1);
  let ref: string | null = null;
  let noCache = false;
  for (const word of own) {
    if (word === '--no-cache') {
      noCache = true;
    } else if (word.startsWith('-')) {
      throw new Error(`No option ${word}. Run pnpm e2e-base --help.`);
    } else if (ref === null) {
      ref = word;
    } else {
      throw new Error(`Give one ref, and put the arguments of the tests after --.`);
    }
  }

  if (ref === null) {
    throw new Error('Give the base ref. Run pnpm e2e-base --help.');
  }
  return { ref, noCache, testArgs };
}

function reportOutcomes(report: JSONReport): TestOutcome[] {
  const folder = basename(report.config.rootDir);
  const outcomes: TestOutcome[] = [];
  const visit = (suite: JSONReportSuite, titles: readonly string[]): void => {
    for (const spec of suite.specs) {
      const title = [...titles, spec.title].join(' › ');
      for (const test of spec.tests) {
        outcomes.push({
          key: `${test.projectName} › ${spec.file} › ${title}`,
          place: `${folder}/${spec.file}:${spec.line}`,
          title,
          status: STATUS[test.status],
        });
      }
    }
    for (const child of suite.suites ?? []) {
      visit(child, [...titles, child.title]);
    }
  };

  for (const file of report.suites) {
    visit(file, []);
  }
  return outcomes;
}

function compareRuns(tree: readonly TestOutcome[], base: readonly TestOutcome[]): RunCompare {
  const onBase = new Map(base.map((test) => [test.key, test.status]));
  const onTree = new Map(tree.map((test) => [test.key, test.status]));
  const added: NewFailure[] = [];
  let both = 0;
  for (const test of tree) {
    if (test.status !== 'failed') {
      continue;
    }
    const status = onBase.get(test.key) ?? null;
    if (status === 'failed') {
      both += 1;
    } else {
      added.push({ test, base: status });
    }
  }

  let fixed = 0;
  for (const test of base) {
    if (test.status === 'failed' && onTree.get(test.key) !== 'failed') {
      fixed += 1;
    }
  }
  return { added, both, fixed };
}

function countLine(label: string, outcomes: readonly TestOutcome[]): string {
  const count = (status: TestStatus): number =>
    outcomes.filter((test) => test.status === status).length;
  return (
    `${label}: ${outcomes.length} tests, ${count('passed')} passed, ${count('failed')} failed, ` +
    `${count('flaky')} flaky, ${count('skipped')} skipped.`
  );
}

export function compareLines(compare: RunCompare): string[] {
  const lines = [`Failures of the tree that pass on the base: ${compare.added.length}`];
  for (const { test, base } of compare.added) {
    const note =
      base === null ? ' (not on the base)' : base === 'skipped' ? ' (skipped on the base)' : '';
    lines.push(`  ${test.place} › ${test.title}${note}`);
  }
  lines.push(
    `Failures of the tree that fail on the base too: ${compare.both}`,
    `Failures of the base that do not fail on the tree: ${compare.fixed}`,
  );
  return lines;
}

function git(args: readonly string[]): string {
  const result = spawnSync('git', args, { cwd: ROOT, encoding: 'utf8' });
  if (result.status !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.trim()}`);
  }
  return result.stdout.trimEnd();
}

function cacheFile(ref: string, testArgs: readonly string[]): string {
  const lock = join(ROOT, 'node_modules', '.pnpm', 'lock.yaml');
  const key = sha256(
    JSON.stringify([
      CACHE_VERSION,
      git(['rev-parse', `${ref}^{tree}`]),
      testArgs,
      `${process.version} ${process.platform} ${process.arch}`,
      existsSync(lock) ? sha256(readFileSync(lock)) : 'none',
    ]),
  );
  return join(probeCacheDir(), `e2e-${key}.json`);
}

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, () => {
      const address = server.address();
      const port = address instanceof Object ? address.port : 0;
      server.close(() => {
        resolve(port);
      });
    });
  });
}

async function runLogged(
  command: readonly string[],
  cwd: string,
  log: string,
  env: readonly string[],
): Promise<number | null> {
  appendFileSync(log, `\n$ ${[...env, ...command].join(' ')}\n`);
  const script = 'log=$1; shift; exec env "$@" >>"$log" 2>&1';
  const [end] = await runChildren([
    { command: 'sh', args: ['-c', script, 'sh', log, ...env, ...command], cwd },
  ]);
  return end?.status ?? null;
}

async function runTests(
  root: string,
  port: number,
  files: RunFiles,
  testArgs: readonly string[],
): Promise<TestOutcome[]> {
  appendFileSync(files.log, `${new Date().toISOString()} in ${root}\n`);
  const built = await runLogged(['pnpm', 'run', 'build'], root, files.log, []);
  if (built !== 0) {
    throw new Error(`The build failed (exit code ${built}). Log: ${files.log}`);
  }

  const command = ['pnpm', 'run', 'test:e2e', '--project=chromium'];
  const status = await runLogged(
    [...command, '--reporter=list,json', ...testArgs],
    root,
    files.log,
    [`PAWCHESTRA_E2E_PORT=${port}`, `PLAYWRIGHT_JSON_OUTPUT_FILE=${files.json}`],
  );
  if (!existsSync(files.json)) {
    throw new Error(`The tests wrote no report (exit code ${status}). Log: ${files.log}`);
  }

  // SAFETY: the JSON reporter of Playwright writes this file with the fields of JSONReport.
  const report = JSON.parse(readFileSync(files.json, 'utf8')) as JSONReport;
  if (report.errors.length > 0) {
    const messages = report.errors.map((error) => error.message ?? 'no message').join('\n');
    throw new Error(`The run has errors outside the tests:\n${messages}\nLog: ${files.log}`);
  }
  return reportOutcomes(report);
}

function shown(path: string): string {
  return relative(ROOT, path);
}

async function baseOutcomes(args: E2eBaseArgs, port: number, stamp: string): Promise<BaseRecord> {
  const file = cacheFile(args.ref, args.testArgs);
  const label = `${args.ref} (${shortHash(args.ref)})`;
  if (!args.noCache && existsSync(file)) {
    // SAFETY: the tool writes this file with the fields of BaseRecord, under a versioned key.
    const record = JSON.parse(readFileSync(file, 'utf8')) as BaseRecord;
    console.log(`Base ${label}: the cache holds the run of ${record.date}. Log: ${record.log}`);
    return record;
  }

  const name = join(ROOT, 'scratch', 'e2e-base', `${stamp}-base-${shortHash(args.ref)}`);
  const run = { log: `${name}.log`, json: `${name}.json` };
  console.log(`Base ${label}: build and test in a temporary folder. Log: ${shown(run.log)}`);
  const outcomes = await withRefTree(
    args.ref,
    async (dir) => {
      if (!existsSync(join(dir, toolPath(dir, 'e2e-port.ts')))) {
        throw new Error(
          `${label} has no tools/measure/src/e2e-port.ts, so its tests use the port 4182.`,
        );
      }
      linkModules(dir);
      return runTests(dir, port, run, args.testArgs);
    },
    { prefix: 'e2e-base-' },
  );

  const log = file.replace(/\.json$/u, '.log');
  const record: BaseRecord = {
    commit: git(['rev-parse', `${args.ref}^{commit}`]),
    date: new Date().toISOString(),
    log,
    outcomes,
  };
  storeBase(file, JSON.stringify(record));
  copyFileSync(run.log, log);
  return record;
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const end = argv.indexOf('--');
  if ((end < 0 ? argv : argv.slice(0, end)).includes('--help')) {
    console.log(USAGE);
    return;
  }
  const args = e2eBaseArgs(argv);
  // The ref must exist before the long run of the tree.
  shortHash(args.ref);

  const set = process.env['PAWCHESTRA_E2E_PORT'];
  const port = set ? e2ePort(set) : await freePort();
  const out = join(ROOT, 'scratch', 'e2e-base');
  mkdirSync(out, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/gu, '-');
  const tree = { log: join(out, `${stamp}-tree.log`), json: join(out, `${stamp}-tree.json`) };
  console.log(`Tree: build and test on port ${port}. Log: ${shown(tree.log)}`);
  const treeOutcomes = await runTests(ROOT, port, tree, args.testArgs);
  console.log(countLine('Tree', treeOutcomes));

  const base = await baseOutcomes(args, port, stamp);
  console.log(countLine(`Base ${args.ref} (${base.commit.slice(0, 8)})`, base.outcomes));
  const compare = compareRuns(treeOutcomes, base.outcomes);
  console.log(['', ...compareLines(compare)].join('\n'));
  process.exitCode = compare.added.length > 0 ? 1 : 0;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 2;
  }
}
