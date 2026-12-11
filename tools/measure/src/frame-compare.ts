/**
 * Measures the frame target of design 9.7 on several commits and patches, and compares their
 * frozen shots: `pnpm frame-compare <ref|patch>... [--runs <n>] [--gate <load>] [--out <dir>]
 * [--no-frozen] [-- <flags of pnpm frame>]`.
 *
 * Each item gets a temporary tree: a commit, a branch, or a tag gives its tree, and a file that
 * ends in `.patch` gives the tree of `HEAD` with the patch. Each tree links the `node_modules` of
 * the repository. The tool runs `pnpm frame` in each tree `--runs` times (default 3), the items in
 * turns, so that a slow change of the machine reaches each item. Each run goes through
 * `tools/measure/measure-lock.sh run --owner frame-compare --gate <load>` (default 12). A refusal
 * of `pnpm frame` (exit code 2: the CPU gate or the guard of the GPU phase) waits 60 s outside the
 * lock and runs again, at most 3 times. Then `pnpm frozen --tree` renders the frozen shots of each
 * tree through the lock, on the port of the flag `--port=<p>` of `pnpm frame` when it is set, and
 * the tool compares each item with the first item.
 *
 * It prints one table: the median of the runs for each item, with the main thread, the GPU row
 * of the Metal trace, and the frame rate with no frame cap, and then the pixel difference of each
 * shot. The output of each run is in `<out>` (default `scratch/frame-compare/`).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { chromium } from '@playwright/test';

import { chromiumArgs } from './chromium-args.ts';
import { SHOT_NAMES, comparePngs, diffLine } from './frozen.ts';
import { ROOT, linkModules, run, shortHash, withRefTree } from '@pawchestra/site/ref-tree.ts';

const OWNER = 'frame-compare';

const REFUSED = 2;

const TRIES = 3;

const RETRY_WAIT_MS = 60_000;

const RUN_MAX_SEC = 900;

interface CompareItem {
  readonly label: string;
  readonly ref: string;
  readonly patch: string | null;
}

interface CompareArgs {
  readonly items: readonly CompareItem[];
  readonly runs: number;
  readonly gate: number;
  readonly out: string;
  readonly frozen: boolean;
  readonly frameFlags: readonly string[];
}

const USAGE =
  'Usage: pnpm frame-compare <ref|patch>... [--runs <n>] [--gate <load>] [--out <dir>] ' +
  '[--no-frozen] [-- <flags of pnpm frame>]';

/**
 * A word that ends in `.patch` is a patch on `HEAD`, and each other word that is no option is a
 * ref.
 */
function compareArgs(args: readonly string[]): CompareArgs {
  const end = args.indexOf('--');
  const own = end < 0 ? args : args.slice(0, end);
  const frameFlags = end < 0 ? [] : args.slice(end + 1);
  const items: CompareItem[] = [];
  let runs = 3;
  let gate = 12;
  let out = join(ROOT, 'scratch', 'frame-compare');
  let frozen = true;
  for (let i = 0; i < own.length; i++) {
    const word = own[i] ?? '';
    const value = own[i + 1];
    if (word === '--runs' || word === '--gate') {
      const number = Number(value);
      if (!(number > 0)) {
        throw new Error(`${word} needs a positive number. ${USAGE}`);
      }
      if (word === '--runs') {
        runs = Math.round(number);
      } else {
        gate = number;
      }
      i += 1;
    } else if (word === '--out') {
      if (!value) {
        throw new Error(USAGE);
      }
      out = resolve(value);
      i += 1;
    } else if (word === '--no-frozen') {
      frozen = false;
    } else if (word.startsWith('--')) {
      throw new Error(`No option ${word}. ${USAGE}`);
    } else if (word.endsWith('.patch')) {
      const patch = resolve(word);
      if (!existsSync(patch)) {
        throw new Error(`No patch ${patch}.`);
      }
      items.push({ label: `HEAD + ${basename(patch)}`, ref: 'HEAD', patch });
    } else {
      items.push({ label: word, ref: word, patch: null });
    }
  }
  if (items.length === 0) {
    throw new Error(USAGE);
  }
  return { items, runs, gate, out, frozen, frameFlags };
}

interface FrameRun {
  readonly main: readonly [number, number] | null;
  readonly gpu: readonly [number, number] | null;
  readonly uncapped: number | null;
}

function rowValues(output: string, start: string): readonly [number, number] | null {
  const line = output.split('\n').find((row) => row.startsWith(start));
  const cells = line?.split('|').map((cell) => cell.trim());
  const p50 = Number(cells?.[3]);
  const p95 = Number(cells?.[4]);
  return Number.isFinite(p50) && Number.isFinite(p95) && cells ? [p50, p95] : null;
}

function frameRun(output: string): FrameRun {
  const rate = /([\d.]+) fps with no cap/.exec(output)?.[1];
  return {
    main: rowValues(output, '| Main thread'),
    gpu: rowValues(output, '| GPU: WebGL frames in the Metal trace'),
    uncapped: rate === undefined ? null : Number(rate),
  };
}

export function median(values: readonly number[]): number | null {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length === 0) {
    return null;
  }
  return sorted.length % 2 === 1
    ? (sorted[mid] ?? null)
    : ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

function pairCell(
  runs: readonly FrameRun[],
  pick: (run: FrameRun) => readonly [number, number] | null,
): string {
  const pairs = runs.map(pick).filter((pair) => pair !== null);
  const p50 = median(pairs.map((pair) => pair[0]));
  const p95 = median(pairs.map((pair) => pair[1]));
  return p50 === null || p95 === null ? '-' : `${p50.toFixed(2)} / ${p95.toFixed(2)}`;
}

async function runLogged(
  command: string,
  args: readonly string[],
  log: string,
  prefix: string,
): Promise<number> {
  const child = spawn(command, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] });
  let output = '';
  const read = (chunk: Buffer): void => {
    const text = chunk.toString();
    output += text;
    for (const line of text.split('\n')) {
      if (/^(\| |CPU use|Frame rate|measure-lock|The frame target)/.test(line)) {
        console.log(`${prefix} ${line}`);
      }
    }
  };
  child.stdout.on('data', read);
  child.stderr.on('data', read);
  const code = await new Promise<number>((done) => {
    child.on('close', (status) => {
      done(status ?? 1);
    });
  });
  await writeFile(log, output);
  return code;
}

async function frameIn(
  tree: string,
  args: CompareArgs,
  log: string,
  prefix: string,
): Promise<FrameRun | null> {
  for (let attempt = 1; attempt <= TRIES; attempt++) {
    const lock = ['run', '--owner', OWNER, '--gate', String(args.gate), '--max'];
    const frame = ['pnpm', '-C', tree, 'frame', ...args.frameFlags];
    const code = await runLogged(
      join(import.meta.dirname, '..', 'measure-lock.sh'),
      [...lock, String(RUN_MAX_SEC), '--', ...frame],
      log,
      prefix,
    );
    if (code === 0 || code === 1) {
      return frameRun(await readFile(log, 'utf8'));
    }
    if (code !== REFUSED || attempt === TRIES) {
      console.log(`${prefix} pnpm frame ended with ${code}. See ${log}.`);
      return null;
    }
    console.log(`${prefix} refused (try ${attempt} of ${TRIES}): a new try in 60 s.`);
    await delay(RETRY_WAIT_MS);
  }
  return null;
}

async function withTrees<T>(
  items: readonly CompareItem[],
  use: (roots: readonly string[]) => Promise<T>,
  roots: readonly string[] = [],
): Promise<T> {
  const [item, ...rest] = items;
  if (!item) {
    return use(roots);
  }
  return withRefTree(
    item.ref,
    async (dir) => {
      if (item.patch !== null) {
        run('git', ['apply', item.patch], dir);
      }
      linkModules(dir);
      return withTrees(rest, use, [...roots, dir]);
    },
    { prefix: 'frame-compare-' },
  );
}

async function main(): Promise<void> {
  const args = compareArgs(process.argv.slice(2));
  const items = args.items.map((item) =>
    item.patch === null ? { ...item, label: `${item.label} (${shortHash(item.ref)})` } : item,
  );
  await mkdir(args.out, { recursive: true });

  await withTrees(items, async (roots) => {
    const runs: FrameRun[][] = items.map(() => []);
    for (let r = 1; r <= args.runs; r++) {
      for (const [i, item] of items.entries()) {
        const prefix = `[${item.label}, run ${r}]`;
        const log = join(args.out, `item${i + 1}-run${r}.txt`);
        const result = await frameIn(roots[i] ?? ROOT, args, log, prefix);
        if (result) {
          runs[i]?.push(result);
        }
      }
    }

    const lines = [
      '| Item | Runs | Main thread p50 / p95 | GPU p50 / p95 | Frame rate with no cap |',
      '|---|---|---|---|---|',
    ];
    for (const [i, item] of items.entries()) {
      const done = runs[i] ?? [];
      const rates = done.map((one) => one.uncapped).filter((rate) => rate !== null);
      const rate = median(rates);
      const thread = pairCell(done, (one) => one.main);
      const gpu = pairCell(done, (one) => one.gpu);
      const fps = rate === null ? '-' : `${rate.toFixed(1)} fps`;
      lines.push(
        `| ${item.label} | ${done.length} of ${args.runs} | ${thread} | ${gpu} | ${fps} |`,
      );
    }
    const command = ['pnpm frame', ...args.frameFlags].join(' ');
    console.log(`\nMedian of the runs (ms), ${command}:\n`);
    console.log(lines.join('\n'));
    await writeFile(join(args.out, 'table.md'), `${lines.join('\n')}\n`);
    if (!args.frozen || items.length < 2) {
      return;
    }

    for (const [i, item] of items.entries()) {
      const folder = join(args.out, `frozen-item${i + 1}`);
      const frozen = [
        'node',
        'tools/measure/src/frozen.ts',
        '--tree',
        roots[i] ?? ROOT,
        '--out',
        folder,
      ];
      const port = args.frameFlags.find((flag) => flag.startsWith('--port='));
      if (port) {
        frozen.push('--port', port.slice('--port='.length));
      }
      const code = await runLogged(
        join(import.meta.dirname, '..', 'measure-lock.sh'),
        ['run', '--owner', OWNER, '--', ...frozen],
        join(args.out, `frozen-item${i + 1}.txt`),
        `[${item.label}, frozen]`,
      );
      if (code !== 0) {
        throw new Error(`pnpm frozen --tree failed for ${item.label} with ${code}.`);
      }
    }
    const browser = await chromium.launch({ channel: 'chrome', args: chromiumArgs('darwin') });
    try {
      for (const [i, item] of items.entries()) {
        if (i === 0) {
          continue;
        }
        console.log(`\n${item.label} against ${items[0]?.label ?? ''}:`);
        for (const shot of SHOT_NAMES) {
          const [a, b] = await Promise.all([
            readFile(join(args.out, 'frozen-item1', 'tree', `${shot}.png`)),
            readFile(join(args.out, `frozen-item${i + 1}`, 'tree', `${shot}.png`)),
          ]);
          console.log(diffLine(shot, await comparePngs(browser, a, b)));
        }
      }
    } finally {
      await browser.close();
    }
  });
}

if (import.meta.main) {
  await main();
}
