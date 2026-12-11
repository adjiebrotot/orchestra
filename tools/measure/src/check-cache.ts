/**
 * The plans and the cache keys of `tools/measure/check-commits.sh`. The result of a check is a
 * fact of the tree, so the script keeps each passed check under its key, and skips a commit with
 * a known key.
 *
 * Run: `node tools/measure/src/check-cache.ts plan <commit|tip> <rev>...`. For each revision, it
 * prints a line `commit<TAB><hash><TAB><key>`, then a line `check<TAB><name><TAB><command>` for
 * each check. The module reads git and the files of the repository, and it runs no check.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

type CheckKind = 'commit' | 'tip';

export interface Check {
  readonly name: string;
  readonly command: string;
}

interface RunParts {
  readonly scriptHash: string;
  readonly node: string;
  readonly pnpm: string;
  readonly siteBase: string;
  readonly modulesHash: string;
}

export interface CheckKeyParts extends RunParts {
  readonly kind: CheckKind;
  readonly tree: string;
  /**
   * The reached tests depend on the diff. It is empty for the full suite, which does not read the
   * diff.
   */
  readonly parentTree: string;
  readonly checks: readonly Check[];
}

interface GrepLine {
  readonly path: string;
  readonly text: string;
}

interface CheckPlan {
  readonly commit: string;
  readonly key: string;
  readonly checks: readonly Check[];
}

const LINT: Check = { name: 'lint', command: 'pnpm -s lint' };

const TYPECHECK: Check = { name: 'typecheck', command: 'pnpm -s typecheck' };

const REACHED_TESTS: Check = {
  name: 'reached tests',
  command: 'pnpm -s test --changed HEAD~1 --passWithNoTests',
};

const FORMAT: Check = { name: 'format', command: 'pnpm -s format:check' };

const FULL_SUITE: Check = { name: 'full suite', command: 'pnpm -s test' };

const DOCS_PATH_TEXT = /docs\/|['"`]docs['"`]|\.md['"`]/;

export function isDocsPath(path: string): boolean {
  return path.startsWith('docs/') || path.endsWith('.md');
}

/**
 * Vitest finds no change of a file that a test reads with no import, so `--changed` does not run
 * these tests. A comment line does not count.
 */
export function docsReadingTests(lines: readonly GrepLine[]): string[] {
  const paths = new Set<string>();
  for (const { path, text } of lines) {
    const trimmed = text.trimStart();
    const comment = trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*');
    if (!comment && DOCS_PATH_TEXT.test(text)) {
      paths.add(path);
    }
  }
  return [...paths].toSorted();
}

export function commitChecks(
  changedPaths: readonly string[],
  docsTests: readonly string[],
): Check[] {
  const checks: Check[] = [];
  if (!changedPaths.every(isDocsPath)) {
    checks.push(LINT, TYPECHECK, REACHED_TESTS);
  }
  if (changedPaths.some(isDocsPath) && docsTests.length > 0) {
    checks.push({ name: 'docs tests', command: `pnpm -s test ${docsTests.join(' ')}` });
  }
  checks.push(FORMAT);
  return checks;
}

export function tipChecks(): Check[] {
  return [FULL_SUITE];
}

export function checkKey(parts: CheckKeyParts): string {
  const fields = [
    'check-cache 1',
    parts.kind,
    parts.tree,
    parts.parentTree,
    parts.checks.map((check) => [check.name, check.command]),
    parts.scriptHash,
    parts.node,
    parts.pnpm,
    parts.siteBase,
    parts.modulesHash,
  ];
  return createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

export function parseGrepOutput(output: string, rev: string): GrepLine[] {
  const lines: GrepLine[] = [];
  for (const line of output.split('\n')) {
    const match = line.startsWith(`${rev}:`)
      ? /^([^:]+):\d+:(.*)$/.exec(line.slice(rev.length + 1))
      : null;
    if (match?.[1] !== undefined && match[2] !== undefined) {
      lines.push({ path: match[1], text: match[2] });
    }
  }
  return lines;
}

function git(args: readonly string[]): string {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }).trimEnd();
}

function docsTestsOf(commit: string): string[] {
  const result = spawnSync(
    'git',
    ['grep', '-n', '-I', '-F', '-e', 'docs', '-e', '.md', commit, '--', '*.test.ts'],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (result.status !== 0 && result.status !== 1) {
    throw new Error(`git grep failed in ${commit}: ${result.stderr}`);
  }
  return docsReadingTests(parseGrepOutput(result.stdout, commit));
}

function planOf(kind: CheckKind, rev: string, run: RunParts): CheckPlan {
  const commit = git(['rev-parse', '--verify', `${rev}^{commit}`]);
  const tree = git(['rev-parse', `${commit}^{tree}`]);
  if (kind === 'tip') {
    const checks = tipChecks();
    const key = checkKey({ ...run, kind, tree, parentTree: '', checks });
    return { commit, key, checks };
  }

  const parentTree = git(['rev-parse', '--verify', `${commit}^^{tree}`]);
  const changed = git(['diff', '--name-only', '--no-renames', parentTree, tree]);
  const changedPaths = changed === '' ? [] : changed.split('\n');
  const docsTests = changedPaths.some(isDocsPath) ? docsTestsOf(commit) : [];
  const checks = commitChecks(changedPaths, docsTests);
  const key = checkKey({ ...run, kind, tree, parentTree, checks });
  return { commit, key, checks };
}

function scriptHashOf(): string {
  return createHash('sha256')
    .update(readFileSync(new URL('../check-commits.sh', import.meta.url)))
    .update(readFileSync(new URL(import.meta.url)))
    .digest('hex');
}

function modulesHashOf(): string {
  const lock = join(git(['rev-parse', '--show-toplevel']), 'node_modules', '.pnpm', 'lock.yaml');
  if (!existsSync(lock)) {
    return 'none';
  }
  return createHash('sha256').update(readFileSync(lock)).digest('hex');
}

function main(args: readonly string[]): void {
  const [command, kind, ...revs] = args;
  if (command !== 'plan' || (kind !== 'commit' && kind !== 'tip') || revs.length === 0) {
    throw new Error('Usage: node tools/measure/src/check-cache.ts plan <commit|tip> <rev>...');
  }

  const run: RunParts = {
    scriptHash: scriptHashOf(),
    node: `${process.version} ${process.platform}-${process.arch}`,
    pnpm: execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim(),
    siteBase: process.env['PAWCHESTRA_BASE'] ?? '',
    modulesHash: modulesHashOf(),
  };
  const lines: string[] = [];
  for (const rev of revs) {
    const plan = planOf(kind, rev, run);
    lines.push(`commit\t${plan.commit}\t${plan.key}`);
    for (const check of plan.checks) {
      lines.push(`check\t${check.name}\t${check.command}`);
    }
  }
  process.stdout.write(`${lines.join('\n')}\n`);
}

if (import.meta.main) {
  main(process.argv.slice(2));
}
