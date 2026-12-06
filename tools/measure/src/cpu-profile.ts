/**
 * Records a CPU profile of the main thread during play and prints the time of each function for
 * each frame (design 9.7): `pnpm cpu-profile [--demo <id>] [--scene <id>] [--cinematic] [--seek <s>]
 * [--sec <n>] [--top <n>] [--out <file>] [--in <file>] [--callers <function>[:<line>]] [--depth <n>]
 * [--port <p>]`.
 *
 * The tool serves the working tree with the Vite dev server on `--port` (default 4196), plays the
 * demo (default `perf-60`) in Google Chrome with the flags of `pnpm frame` at 1440 × 900 and the
 * device scale 2, seeks to the song time (default 32 s, the section shot of the Chrome trace of
 * `pnpm frame`), and samples the main thread every 100 µs for `--sec` seconds (default 10). It
 * writes the profile to `--out` (default `scratch/cpu-profile.cpuprofile`), and prints the self
 * time and the total time of the top functions for each frame at 60 fps. The total time of a
 * function holds the time of the functions that it calls, and counts each sample one time for
 * each function. `--in` reads a saved profile in place of a record. `--callers` prints the paths
 * of the callers of a function by their time, up to `--depth` callers (default 6): for example
 * `update:18279` finds the calls of `Skeleton.update()` of three.js in each render of a frame.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';

import { chromium } from '@playwright/test';
import { createServer } from 'vite';

import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { chromiumArgs } from './chromium-args.ts';
import { startCinematic } from './cinematic-mode.ts';
import { devServerConfig } from '@pawchestra/site/dev-server.ts';
import { ROOT, optionValue } from '@pawchestra/site/ref-tree.ts';

const FRAME_RATE = 60;

export interface ProfileNode {
  readonly id: number;
  readonly callFrame: {
    readonly functionName: string;
    readonly url: string;
    readonly lineNumber: number;
  };
  readonly children?: readonly number[];
}

export interface CpuProfile {
  readonly nodes: readonly ProfileNode[];
  readonly startTime: number;
  readonly endTime: number;
  readonly samples?: readonly number[];
  readonly timeDeltas?: readonly number[];
}

interface CpuProfileArgs {
  readonly demo: string;
  readonly scene: string | null;
  readonly cinematic: boolean;
  readonly seek: number;
  readonly sec: number;
  readonly top: number;
  readonly out: string;
  readonly input: string | null;
  readonly callers: string | null;
  readonly depth: number;
  readonly port: number;
}

const USAGE =
  'Usage: pnpm cpu-profile [--demo <id>] [--scene <id>] [--cinematic] [--seek <s>] [--sec <n>] ' +
  '[--top <n>] [--out <file>] [--in <file>] [--callers <function>[:<line>]] [--depth <n>] ' +
  '[--port <p>]';

function cpuProfileArgs(args: readonly string[]): CpuProfileArgs {
  const text = (name: string): string | null => {
    const value = optionValue(args, name);
    if (value === undefined) {
      throw new Error(USAGE);
    }
    return value;
  };
  const positive = (name: string, fallback: number): number => {
    const value = text(name);
    const number = value === null ? fallback : Number(value);
    if (!(number > 0)) {
      throw new Error(`${name} needs a positive number. ${USAGE}`);
    }
    return number;
  };
  return {
    demo: text('--demo') ?? 'perf-60',
    scene: text('--scene'),
    cinematic: args.includes('--cinematic'),
    seek: positive('--seek', 32),
    sec: positive('--sec', 10),
    top: positive('--top', 30),
    out: resolve(text('--out') ?? join(ROOT, 'scratch', 'cpu-profile.cpuprofile')),
    input: text('--in'),
    callers: text('--callers'),
    depth: positive('--depth', 6),
    port: positive('--port', 4196),
  };
}

function nodeName(node: ProfileNode): string {
  const frame = node.callFrame;
  const file = frame.url.split('/').at(-1)?.split('?')[0] ?? '';
  return `${frame.functionName || '(anonymous)'} ${file}:${frame.lineNumber + 1}`;
}

function parents(profile: CpuProfile): Map<number, number> {
  const parent = new Map<number, number>();
  for (const node of profile.nodes) {
    for (const child of node.children ?? []) {
      parent.set(child, node.id);
    }
  }
  return parent;
}

function profileFrames(profile: CpuProfile): number {
  return ((profile.endTime - profile.startTime) / 1e6) * FRAME_RATE;
}

interface ProfileTimes {
  readonly self: ReadonlyMap<string, number>;
  readonly total: ReadonlyMap<string, number>;
}

function profileTimes(profile: CpuProfile): ProfileTimes {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = parents(profile);
  const self = new Map<string, number>();
  const total = new Map<string, number>();
  for (const [i, id] of (profile.samples ?? []).entries()) {
    const ms = (profile.timeDeltas?.[i] ?? 0) / 1000;
    const node = nodes.get(id);
    if (!node) {
      continue;
    }
    const name = nodeName(node);
    self.set(name, (self.get(name) ?? 0) + ms);
    const seen = new Set<string>();
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const up = nodes.get(at);
      const upName = up ? nodeName(up) : '';
      if (up && !seen.has(upName)) {
        seen.add(upName);
        total.set(upName, (total.get(upName) ?? 0) + ms);
      }
    }
  }
  return { self, total };
}

function isTarget(node: ProfileNode, target: string): boolean {
  const at = target.lastIndexOf(':');
  const line = at > 0 ? Number(target.slice(at + 1)) : Number.NaN;
  const name = Number.isInteger(line) ? target.slice(0, at) : target;
  const frame = node.callFrame;
  return frame.functionName === name && (!Number.isInteger(line) || frame.lineNumber + 1 === line);
}

function callerTimes(profile: CpuProfile, target: string, depth: number): Map<string, number> {
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  const parent = parents(profile);
  const short = (node: ProfileNode): string =>
    `${node.callFrame.functionName || '(anonymous)'}:${node.callFrame.lineNumber + 1}`;
  const times = new Map<string, number>();
  for (const [i, id] of (profile.samples ?? []).entries()) {
    let hit: number | null = null;
    for (let at: number | undefined = id; at !== undefined; at = parent.get(at)) {
      const node = nodes.get(at);
      if (node && isTarget(node, target)) {
        hit = at;
      }
    }
    if (hit === null) {
      continue;
    }
    const path: string[] = [];
    for (let at = parent.get(hit); at !== undefined && path.length < depth; at = parent.get(at)) {
      const node = nodes.get(at);
      if (node) {
        path.push(short(node));
      }
    }
    const key = path.join(' < ');
    times.set(key, (times.get(key) ?? 0) + (profile.timeDeltas?.[i] ?? 0) / 1000);
  }
  return times;
}

function topLines(times: ReadonlyMap<string, number>, frames: number, top: number): string[] {
  return [...times]
    .filter(([, ms]) => ms / frames >= 0.0005)
    .toSorted((a, b) => b[1] - a[1])
    .slice(0, top)
    .map(([name, ms]) => `${(ms / frames).toFixed(3)}  ${name}`);
}

function isProfile(value: unknown): value is CpuProfile {
  return (
    value instanceof Object &&
    'nodes' in value &&
    Array.isArray(value.nodes) &&
    'startTime' in value &&
    Number.isFinite(value.startTime) &&
    'endTime' in value &&
    Number.isFinite(value.endTime)
  );
}

async function record(args: CpuProfileArgs): Promise<CpuProfile> {
  const server = await createServer(devServerConfig(ROOT, args.port));
  await server.listen();
  const browser = await chromium.launch({ channel: 'chrome', args: chromiumArgs('darwin') });
  try {
    const page = await browser.newPage({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 2,
    });
    const venue = args.scene === null ? '' : `&scene=${args.scene}`;
    await page.goto(`${server.resolvedUrls?.local[0] ?? ''}#demo=${args.demo}${venue}`);
    await page.waitForSelector(SAMPLES_READY, { timeout: 120_000 });
    if (args.cinematic) {
      await startCinematic(page);
    }
    await page.click(FIRST_PLAY);
    await page.waitForTimeout(3000);
    await page.$eval(
      '.seek',
      (element, value) => {
        if (element instanceof HTMLInputElement) {
          element.value = String(value);
          element.dispatchEvent(new Event('input', { bubbles: true }));
          element.dispatchEvent(new Event('change', { bubbles: true }));
        }
      },
      args.seek,
    );
    await page.waitForTimeout(1000);
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Profiler.enable');
    await cdp.send('Profiler.setSamplingInterval', { interval: 100 });
    await cdp.send('Profiler.start');
    await page.waitForTimeout(args.sec * 1000);
    const { profile } = await cdp.send('Profiler.stop');
    const song = await page.evaluate(() => window.pawchestra?.songTime ?? Number.NaN);
    console.log(`Recorded ${args.sec} s of ${args.demo} up to the song time ${song.toFixed(1)} s.`);
    return profile;
  } finally {
    await browser.close();
    await server.close();
  }
}

async function main(): Promise<void> {
  const args = cpuProfileArgs(process.argv.slice(2));
  let profile: CpuProfile;
  if (args.input === null) {
    profile = await record(args);
    await mkdir(dirname(args.out), { recursive: true });
    await writeFile(args.out, JSON.stringify(profile));
    console.log(`Wrote ${args.out}.`);
  } else {
    const value: unknown = JSON.parse(await readFile(args.input, 'utf8'));
    if (!isProfile(value)) {
      throw new Error(`${args.input} is no CPU profile.`);
    }
    profile = value;
  }

  const frames = profileFrames(profile);
  if (args.callers !== null) {
    console.log(`\nCallers of ${args.callers}, time for each frame (ms):`);
    console.log(
      topLines(callerTimes(profile, args.callers, args.depth), frames, args.top).join('\n'),
    );
    return;
  }
  const { self, total } = profileTimes(profile);
  console.log(`\nSelf time for each frame (ms), ${frames.toFixed(0)} frames at ${FRAME_RATE} fps:`);
  console.log(topLines(self, frames, args.top).join('\n'));
  console.log('\nTotal time for each frame (ms):');
  console.log(topLines(total, frames, args.top).join('\n'));
}

if (import.meta.main) {
  await main();
}
