/**
 * Times the shot planner (`prepareShots()`, design 5.6) on each demo after the changes of
 * `demos/patches.json`, on the working tree and on each commit of `--base`.
 *
 * The tool takes the measure lock (`tools/measure/measure-lock.sh run --owner plan-time --gate
 * <load>`, default 12), so do not run it inside the lock. In the lock, each tree runs in a child
 * process of its own, the trees in turns (`--turns`, default 5), so that a slow change of the
 * machine reaches each tree. A child plans each demo one time to warm up, then `--runs` times
 * (default 5), and gives the median. The table gives, for each demo, the median of the turns of
 * each tree, and the ratio of the last tree (the working tree) to the first tree. The total is
 * the sum of the demos. The load average shows at the start and at the end, because a load above
 * about 10 makes one run invalid.
 *
 * A commit gets the script of the working tree, so each tree runs the same measure. Each turn
 * reads the working tree again, so an edit during a run goes into the measure. `--no-tree` times
 * only the commits of `--base`, with the ratio of the last commit to the first commit.
 *
 * Usage: pnpm plan-time [--base <ref>]... [--no-tree] [--demo <id>]... [--runs <n>] [--turns <n>]
 *        [--gate <load>]
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';

import { preparePoses } from '@pawchestra/core/pose/plan.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import { SHOT_SEED, prepareShots } from '@pawchestra/core/shots/prepare.ts';
import type { ShotPlan } from '@pawchestra/core/shots/types.ts';
import { demoLayout } from './demo-layout.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import { ROOT, runChild, shortHash, toolPath, withProbeTree } from '@pawchestra/site/ref-tree.ts';

const OWNER = 'plan-time';

const LOCKED = 'PLAN_TIME_LOCKED';

const LOCK_MAX_SEC = 1800;

const USAGE =
  'Usage: pnpm plan-time [--base <ref>]... [--no-tree] [--demo <id>]... [--runs <n>] [--turns <n>] [--gate <load>]';

interface PlanTimeArgs {
  readonly bases: readonly string[];
  readonly demos: readonly string[];
  readonly runs: number;
  readonly turns: number;
  /** The load average of 1 minute below which the lock starts the tool. */
  readonly gate: number;
  readonly child: string | null;
  readonly noTree: boolean;
}

/**
 * A literal keeps the script valid on an older commit of `--base`, which has no `POSE_SEED` export
 * (`packages/core/src/pose/plan.ts`).
 */
const TIMED_POSE_SEED = 1;

/**
 * A commit of `--base` from before the removal of the detail inserts reads the pose plan, and with
 * no pose plan it makes one in the timed run. The planner of the working tree does not read the
 * argument.
 */
const planShots =
  // SAFETY: JavaScript ignores an extra argument, and each tree reads the first four arguments.
  prepareShots as (...args: [...Parameters<typeof prepareShots>, PosePlan]) => ShotPlan;

function parsePlanTimeArgs(args: readonly string[]): PlanTimeArgs {
  const bases: string[] = [];
  const demos: string[] = [];
  let runs = 5;
  let turns = 5;
  let gate = 12;
  let child: string | null = null;
  let noTree = false;
  for (let i = 0; i < args.length; i++) {
    const flag = args[i] ?? '';
    if (flag === '--no-tree') {
      noTree = true;
      continue;
    }
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`The option "${flag}" has no value.\n${USAGE}`);
    }
    i++;
    const count = (): number => {
      const n = Number(value);
      if (!Number.isInteger(n) || n < 1) {
        throw new Error(`The option ${flag} takes a whole number above 0, not "${value}".`);
      }
      return n;
    };
    if (flag === '--base') {
      bases.push(value);
    } else if (flag === '--demo') {
      demos.push(value.replace(/\.mid$/, ''));
    } else if (flag === '--runs') {
      runs = count();
    } else if (flag === '--turns') {
      turns = count();
    } else if (flag === '--gate') {
      gate = Number(value);
    } else if (flag === '--child') {
      child = value;
    } else {
      throw new Error(`The option "${flag}" is not known.\n${USAGE}`);
    }
  }
  if (noTree && bases.length === 0) {
    throw new Error(`The option --no-tree needs at least one --base.\n${USAGE}`);
  }
  return { bases, demos, runs, turns, gate, child, noTree };
}

/** The times are in milliseconds. */
async function timeDemos(demos: readonly string[], runs: number): Promise<Record<string, number>> {
  const times: Record<string, number> = {};
  for (const demo of await patchedDemos()) {
    const name = demo.file.replace(/\.mid$/, '');
    if (demos.length > 0 && !demos.includes(name)) {
      continue;
    }
    const { score, layout, models } = demoLayout(
      demo.bytes,
      `buildScore() refused the demo ${name}`,
    );
    const poses = preparePoses(score, layout, TIMED_POSE_SEED, models);
    planShots(score, layout, SHOT_SEED, models, poses);
    const each: number[] = [];
    for (let i = 0; i < runs; i++) {
      const start = performance.now();
      planShots(score, layout, SHOT_SEED, models, poses);
      each.push(performance.now() - start);
    }
    times[name] = median(each);
  }
  return times;
}

function median(values: readonly number[]): number {
  const sorted = values.toSorted((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2 === 1
    ? (sorted[middle] ?? 0)
    : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

interface TimedTree {
  readonly label: string;
  readonly dir: string;
  readonly turns: Record<string, number>[];
}

function withTrees<T>(
  refs: readonly string[],
  use: (dirs: readonly string[]) => Promise<T>,
  dirs: readonly string[] = [],
): Promise<T> {
  const [first, ...rest] = refs;
  if (first === undefined) {
    return use(dirs);
  }
  return withProbeTree(first, (dir) => withTrees(rest, use, [...dirs, dir]), {
    parent: tmpdir(),
    prefix: 'plan-time-',
    scripts: ['plan-time.ts'],
  });
}

async function timeTrees(args: PlanTimeArgs): Promise<string[]> {
  const out = await mkdtemp(join(tmpdir(), 'plan-time-out-'));
  try {
    return await withTrees(args.bases, async (dirs) => {
      const trees: TimedTree[] = [
        ...args.bases.map((ref, i) => ({ label: shortHash(ref), dir: dirs[i] ?? ROOT, turns: [] })),
        ...(args.noTree ? [] : [{ label: 'tree', dir: ROOT, turns: [] }]),
      ];
      const childArgs = [
        '--runs',
        String(args.runs),
        ...args.demos.flatMap((demo) => ['--demo', demo]),
      ];
      for (let turn = 0; turn < args.turns; turn++) {
        for (const [i, tree] of trees.entries()) {
          const file = join(out, `${turn}-${i}.json`);
          await runChild(
            process.execPath,
            [toolPath(tree.dir, 'plan-time.ts'), ...childArgs, '--child', file],
            tree.dir,
          );
          // SAFETY: the child of this script writes its times as a JSON object of numbers.
          tree.turns.push(JSON.parse(await readFile(file, 'utf8')) as Record<string, number>);
        }
      }
      return tableLines(trees);
    });
  } finally {
    await rm(out, { recursive: true, force: true });
  }
}

function tableLines(trees: readonly TimedTree[]): string[] {
  const first = trees[0];
  const last = trees.at(-1);
  const names = Object.keys(last?.turns[0] ?? {});
  const totals = trees.map(() => 0);
  const lines = [
    `| Demo | ${trees.map((t) => `${t.label} ms`).join(' | ')} | Ratio |`,
    `|---|${trees.map(() => '---:').join('|')}|---:|`,
  ];
  const ratio = (a: number, b: number): string => (a > 0 ? (b / a).toFixed(2) : '-');
  for (const name of names) {
    const values = trees.map((tree, i) => {
      const value = median(tree.turns.map((turn) => turn[name] ?? 0));
      totals[i] = (totals[i] ?? 0) + value;
      return value;
    });
    lines.push(
      `| ${name} | ${values.map((v) => v.toFixed(1)).join(' | ')} | ${ratio(values[0] ?? 0, values.at(-1) ?? 0)} |`,
    );
  }
  lines.push(
    `| total | ${totals.map((v) => v.toFixed(1)).join(' | ')} | ${ratio(totals[0] ?? 0, totals.at(-1) ?? 0)} |`,
  );
  if (first && last && first !== last) {
    lines.push('', `Ratio: ${last.label} / ${first.label}, from the median of each demo.`);
  }
  return lines;
}

function runLocked(args: readonly string[], gate: number): number {
  const result = spawnSync(
    join(import.meta.dirname, '..', 'measure-lock.sh'),
    [
      'run',
      '--owner',
      OWNER,
      '--gate',
      String(gate),
      '--max',
      String(LOCK_MAX_SEC),
      '--',
      process.execPath,
      import.meta.filename,
      ...args,
    ],
    { cwd: ROOT, stdio: 'inherit', env: { ...process.env, [LOCKED]: '1' } },
  );
  return result.status ?? 1;
}

function loadText(): string {
  return loadavg()
    .map((v) => v.toFixed(1))
    .join(' ');
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  try {
    const args = parsePlanTimeArgs(argv);
    if (args.child !== null) {
      await writeFile(args.child, JSON.stringify(await timeDemos(args.demos, args.runs)));
    } else if (process.env[LOCKED] !== '1') {
      process.exit(runLocked(argv, args.gate));
    } else {
      console.log(`Load average at the start: ${loadText()}.`);
      const lines = await timeTrees(args);
      console.log(
        [
          ...lines,
          `${args.turns} turns, ${args.runs} runs of each demo in each turn.`,
          `Load average at the end: ${loadText()}.`,
        ].join('\n'),
      );
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
