import { spawn, spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

interface RunResult {
  readonly status: number | null;
  readonly output: string;
}

const FAKE_PNPM = `#!/bin/sh
if [ "$1" = --version ]; then echo 10.8.0; exit 0; fi
echo "$(git rev-parse --short HEAD) $*" >> "$(dirname "$0")/pnpm.log"
if [ "$2" = typecheck ] && [ -f broken ]; then exit 1; fi
if [ "$2" = lint ] && [ -f edit-during-lint ]; then echo 'export const E = 1;' > src/edit.ts; fi
if [ "$2" = lint ] && [ -f slow-lint ]; then echo $$ > "$(dirname "$0")/slow.pid"; exec sleep 30; fi
exit 0
`;

let root = '';

let repo = '';

let bin = '';

function environment(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(process.env)) {
    if (!name.startsWith('GIT_')) {
      env[name] = value;
    }
  }
  env['PATH'] = `${bin}:${process.env['PATH'] ?? ''}`;
  env['TMPDIR'] = root;
  env['GIT_CONFIG_GLOBAL'] = '/dev/null';
  env['GIT_CONFIG_NOSYSTEM'] = '1';
  env['GIT_AUTHOR_NAME'] = 'Test';
  env['GIT_AUTHOR_EMAIL'] = 'test@example.invalid';
  env['GIT_COMMITTER_NAME'] = 'Test';
  env['GIT_COMMITTER_EMAIL'] = 'test@example.invalid';
  return env;
}

function run(command: string, args: readonly string[]): RunResult {
  const result = spawnSync(command, args, { cwd: repo, env: environment(), encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

function commitFile(path: string, text: string): string {
  mkdirSync(join(repo, path, '..'), { recursive: true });
  writeFileSync(join(repo, path), text);
  run('git', ['add', path]);
  run('git', ['commit', '-q', '-m', `add ${path}`]);
  return run('git', ['rev-parse', '--short', 'HEAD']).output.trim();
}

function checkCommits(...args: readonly string[]): RunResult {
  return run('bash', ['tools/measure/check-commits.sh', ...args, 'base']);
}

function entries(): string[] {
  const cache = join(repo, '.git', 'check-cache');
  return existsSync(cache) ? readdirSync(cache) : [];
}

function pnpmCalls(short: string): string[] {
  const log = join(bin, 'pnpm.log');
  const lines = existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : [];
  return lines
    .filter((line) => line.startsWith(`${short} `))
    .map((line) => line.slice(short.length + 1));
}

/**
 * A stopped process can stay for a short time until its parent waits for it, so the function tries
 * for at most 2 s.
 */
function isRunning(pid: number): boolean {
  const end = Date.now() + 2000;
  while (Date.now() < end) {
    try {
      process.kill(pid, 0);
    } catch {
      return false;
    }
    spawnSync('sleep', ['0.1']);
  }
  return true;
}

const commits = { code: '', docs: '' };

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'check-commits-test-'));
  repo = join(root, 'repo');
  bin = join(root, 'bin');
  mkdirSync(join(repo, 'tools', 'measure', 'src'), { recursive: true });
  mkdirSync(bin);
  writeFileSync(join(bin, 'pnpm'), FAKE_PNPM);
  chmodSync(join(bin, 'pnpm'), 0o755);
  for (const file of ['check-commits.sh', join('src', 'check-cache.ts')]) {
    copyFileSync(join(import.meta.dirname, '..', file), join(repo, 'tools', 'measure', file));
  }

  run('git', ['init', '-q', '-b', 'main']);
  run('git', ['add', 'tools']);
  commitFile('src/reads-docs.test.ts', "readFileSync('docs/a.md');\n");
  run('git', ['branch', 'base']);
  commits.code = commitFile('src/a.ts', 'export const A = 1;\n');
  commits.docs = commitFile('docs/a.md', '# A\n');
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('tools/measure/check-commits.sh', () => {
  it('checks each commit, and keeps an entry for each passed commit', () => {
    const result = checkCommits();

    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(new RegExp(`${commits.code} lint [\\d.]+s, typecheck`));
    expect(entries()).toHaveLength(2);
    expect(pnpmCalls(commits.code)).toEqual([
      '-s lint',
      '-s typecheck',
      '-s test --changed HEAD~1 --passWithNoTests',
      '-s format:check',
    ]);
  });

  it('runs only the format check and the tests that read docs on a commit of docs', () => {
    expect(pnpmCalls(commits.docs)).toEqual(['-s test src/reads-docs.test.ts', '-s format:check']);
  });

  it('runs no check of a commit with an entry', () => {
    const before = pnpmCalls(commits.code).length;
    const result = checkCommits();

    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain(`${commits.code} hit`);
    expect(result.output).toContain(`${commits.docs} hit`);
    expect(pnpmCalls(commits.code)).toHaveLength(before);
  });

  it('runs each check again with --no-cache', () => {
    const before = pnpmCalls(commits.code).length;
    const result = checkCommits('--no-cache');

    expect(result.status, result.output).toBe(0);
    expect(pnpmCalls(commits.code)).toHaveLength(before + 4);
  });

  it('runs the full suite on the last commit with --tip', () => {
    const result = checkCommits('--tip');

    expect(result.status, result.output).toBe(0);
    expect(result.output).toMatch(new RegExp(`tip ${commits.docs} full suite [\\d.]+s`));
    expect(pnpmCalls(commits.docs)).toContain('-s test');
    expect(entries()).toHaveLength(3);
  });

  it('stops at a failed check, writes no entry, and keeps the branch', () => {
    const broken = commitFile('broken', 'x\n');
    const head = run('git', ['rev-parse', 'HEAD']).output;
    const result = checkCommits();

    expect(result.status, result.output).toBe(3);
    expect(result.output).toContain(`RED ${broken} typecheck failed`);
    expect(entries()).toHaveLength(3);
    expect(run('git', ['rev-parse', 'HEAD']).output).toBe(head);
    expect(run('git', ['status', '--porcelain']).output).toBe('');
    expect(existsSync(join(repo, '.git', 'rebase-merge'))).toBe(false);
  });

  it('writes no entry when a check changes the tree', () => {
    run('git', ['reset', '-q', '--hard', 'HEAD~1']);
    const edit = commitFile('edit-during-lint', 'x\n');
    const result = checkCommits();
    rmSync(join(repo, 'src', 'edit.ts'), { force: true });

    expect(result.status, result.output).toBe(3);
    expect(result.output).toContain(`RED ${edit} a check changed the temporary worktree`);
    expect(entries()).toHaveLength(3);
    run('git', ['reset', '-q', '--hard', 'HEAD~1']);
  });

  it('stops when the plan does not hold each commit', () => {
    commitFile('tools/measure/src/check-cache.ts', "process.stdout.write('');\n");
    const result = checkCommits();
    run('git', ['reset', '-q', '--hard', 'HEAD~1']);

    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('The plan has 0 commits, and base..HEAD has 3.');
  });

  it('refuses a range with a merge commit', () => {
    const head = run('git', ['rev-parse', 'HEAD']).output.trim();
    run('git', ['checkout', '-q', '-b', 'side']);
    commitFile('src/side.ts', 'export const S = 1;\n');
    run('git', ['checkout', '-q', 'main']);
    commitFile('src/c.ts', 'export const C = 1;\n');
    run('git', ['merge', '-q', '--no-ff', '-m', 'merge side', 'side']);
    const result = checkCommits();
    run('git', ['reset', '-q', '--hard', head]);
    run('git', ['branch', '-q', '-D', 'side']);

    expect(result.status, result.output).toBe(1);
    expect(result.output).toContain('base..HEAD has a merge commit.');
  });

  it('stops its checks and removes the temporary worktree when the script stops', async () => {
    commitFile('slow-lint', 'x\n');
    const branch = run('git', ['symbolic-ref', 'HEAD']).output;
    const pidFile = join(bin, 'slow.pid');
    const script = spawn('bash', ['tools/measure/check-commits.sh', 'base'], {
      cwd: repo,
      env: environment(),
    });
    const exit = new Promise<number | null>((resolve) => {
      script.on('exit', (code) => resolve(code));
    });
    while (!existsSync(pidFile) || readFileSync(pidFile, 'utf8') === '') {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const lint = Number(readFileSync(pidFile, 'utf8'));

    script.kill('SIGTERM');

    expect(await exit).toBe(130);
    expect(
      run('git', ['worktree', 'list', '--porcelain']).output.match(/^worktree /gm),
    ).toHaveLength(1);
    expect(run('git', ['symbolic-ref', 'HEAD']).output).toBe(branch);
    expect(run('git', ['status', '--porcelain']).output).toBe('');
    expect(isRunning(lint)).toBe(false);
    run('git', ['reset', '-q', '--hard', 'HEAD~1']);
  });
});
