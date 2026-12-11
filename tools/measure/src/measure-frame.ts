/**
 * Measures the frame target of design 9.7 in Google Chrome with a Chrome trace and a Metal System
 * Trace, with "Quality" pinned to "High". The tool prints a Markdown table of frame times. It
 * exits with 1 on a target failure, or 2 when the GPU guard fails.
 *
 * Usage: pnpm frame [--demo=<id>] [--scene=<id>] [--scale=<n>] [--size=<w>x<h>] [--max-cpu=<n>]
 *        [--wait=<sec>] [--keep=<dir>] [--port=<p>] [--headed] [--free] [--no-metal] [--gpu-only]
 *
 * --demo=<id>     Demo id to play. Default: perf-60.
 * --scene=<id>    Venue id to open in the URL hash. Default: the app default venue.
 * --scale=<n>     Positive device scale factor of the viewport. Default: 2.
 * --size=<w>x<h>  Viewport size in CSS pixels. Default: 1440x900.
 * --max-cpu=<n>   Maximum host CPU use in percent before the main-thread phase. Default: 40.
 * --wait=<sec>    Maximum wait in seconds for host CPU use to fall to --max-cpu. Default: 300.
 * --keep=<dir>    Folder for main-trace.json, Metal XML tables, and run.json. Default: none.
 * --port=<p>      Port of the Vite dev server. Default: 4191.
 * --headed        Opens a visible Google Chrome window in place of headless mode.
 * --free          Measures Free camera mode with reduced motion in place of Cinematic mode.
 * --no-metal      Skips the xctrace Metal System Trace.
 * --gpu-only      Skips the CPU wait and the main-thread phase. Requires xctrace.
 */
import { execFileSync, spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { cpus, loadavg, tmpdir } from 'node:os';
import type { CpuInfo } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';

import { chromium } from '@playwright/test';
import type { Browser, Page } from '@playwright/test';
import { createServer } from 'vite';

import { FIRST_PLAY, SAMPLES_READY } from '@pawchestra/web/app/dev-hook.ts';
import { chromiumArgs } from './chromium-args.ts';
import { startCinematic } from './cinematic-mode.ts';
import { devServerConfig } from '@pawchestra/site/dev-server.ts';
import {
  busyMs,
  canvasWriteFrames,
  checkFrames,
  droppedPerFrame,
  frameCheckFaults,
  gpuIntervals,
  otherGpuShare,
  parseTraceTable,
  webglFrames,
} from './gpu-trace.ts';
import type { DroppedBuffers, FrameCheck, TraceTable } from './gpu-trace.ts';

const FRAME_LIMIT_MS = 6;

const FRAME_SHARE = 0.99;

const FRAME_MAX_MS = 1000 / 120;

const MEASURE_SEC = 10;

const WARM_SEC = 3;

/**
 * With no frame cap, it holds more than 500 frames. Xcode takes about 2 minutes to save a trace of
 * this length on the development Mac.
 */
const METAL_SEC = 3;

const OTHER_GPU_LIMIT = 0.1;

/**
 * Each trace starts and ends with a row of the state "Minimum" of about 0.3 ms, which is the
 * change of the state and no time at a low clock.
 */
const LOW_STATE_ROW_MS = 5;

const MAX_LOW_STATE_MS = 5;

/**
 * The trace of 10 s then covers the section shot from 32 s to 44 s of `perf-60.mid`, with the depth
 * of field.
 */
export const CHROME_SEEK_SEC = 32;

/**
 * The start of `xctrace` took 2.2 s after the settle, and the record 4.4 s of song time, so the
 * trace covers about 19 s to 24 s, in the section shot from 16 s to 26 s of `perf-60.mid`, with
 * the depth of field.
 */
export const METAL_SEEK_SEC = 16;

const SEEK_SETTLE_MS = 1000;

const METAL_LIMIT_SEC = 360;

const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'gpu',
  'toplevel',
];

interface FrameStats {
  readonly count: number;
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly max: number;
  readonly within: number;
}

/** A percentile is the value at the nearest rank (`ceil(q * n)`) of the sorted times. */
export function frameStats(times: readonly number[]): FrameStats {
  const sorted = times.toSorted((a, b) => a - b);
  const rank = (q: number): number => sorted[Math.max(0, Math.ceil(q * sorted.length) - 1)] ?? 0;
  const within = times.filter((time) => time <= FRAME_LIMIT_MS).length;
  return {
    count: times.length,
    p50: rank(0.5),
    p95: rank(0.95),
    p99: rank(0.99),
    max: sorted.at(-1) ?? 0,
    within: times.length > 0 ? within / times.length : 0,
  };
}

interface TraceSlice {
  readonly ts: number;
  readonly dur: number;
}

/**
 * Frame `i` starts at `starts[i]` and ends at the next start. The last start only closes the frame
 * before it.
 */
export function sumByFrame(starts: readonly number[], slices: readonly TraceSlice[]): number[] {
  const sums: number[] = Array.from({ length: Math.max(0, starts.length - 1) }, () => 0);
  for (const slice of slices) {
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if ((starts[middle] ?? 0) <= slice.ts) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }
    if (low < sums.length && (starts[low] ?? Infinity) <= slice.ts) {
      sums[low] = (sums[low] ?? 0) + slice.dur / 1000;
    }
  }
  return sums;
}

interface TraceEvent {
  readonly name: string;
  readonly ph: string;
  readonly pid: number;
  readonly tid: number;
  readonly ts: number;
  readonly dur?: number;
  readonly args?: { readonly name?: string };
}

interface TraceFrames {
  readonly callback: readonly number[];
  readonly main: readonly number[];
  readonly gpuTask: readonly number[];
  readonly spanSec: number;
}

function threadsNamed(events: readonly TraceEvent[], name: string): Set<string> {
  const keys = new Set<string>();
  for (const event of events) {
    if (event.ph === 'M' && event.name === 'thread_name' && event.args?.name === name) {
      keys.add(`${event.pid}:${event.tid}`);
    }
  }
  return keys;
}

/**
 * A trace can hold more than one renderer, so the main thread of the page is the renderer main
 * thread with the most frames.
 */
export function traceFrames(events: readonly TraceEvent[]): TraceFrames {
  const key = (event: TraceEvent): string => `${event.pid}:${event.tid}`;
  const counts = new Map<string, number>();
  for (const event of events) {
    if (event.ph === 'X' && event.name === 'FireAnimationFrame') {
      counts.set(key(event), (counts.get(key(event)) ?? 0) + 1);
    }
  }
  const pageThread = [...threadsNamed(events, 'CrRendererMain')]
    .toSorted((a, b) => (counts.get(b) ?? 0) - (counts.get(a) ?? 0))
    .at(0);
  const gpus = threadsNamed(events, 'CrGpuMain');
  const slices = (keep: (event: TraceEvent) => boolean): TraceSlice[] =>
    events
      .filter((event) => event.ph === 'X' && event.dur !== undefined && keep(event))
      .map((event) => ({ ts: event.ts, dur: event.dur ?? 0 }));
  const callbacks = slices(
    (e) => e.name === 'FireAnimationFrame' && key(e) === pageThread,
  ).toSorted((a, b) => a.ts - b.ts);
  const starts = callbacks.map((c) => c.ts);
  const tasks = slices((e) => e.name === 'ThreadControllerImpl::RunTask' && key(e) === pageThread);
  const gpuTasks = slices((e) => e.name === 'GPUTask' && gpus.has(key(e)));
  return {
    callback: callbacks.slice(0, -1).map((c) => c.dur / 1000),
    main: sumByFrame(starts, tasks),
    gpuTask: sumByFrame(starts, gpuTasks),
    spanSec: ((starts.at(-1) ?? 0) - (starts[0] ?? 0)) / 1e6,
  };
}

interface ProbeValues {
  readonly cpu: number[];
  readonly gpu: number[];
  readonly stamps: number[];
  readonly marks: number[];
  readonly disjoint: number;
  readonly timer: boolean;
  readonly renderer: string;
}

/** The page reads the result of a query some frames later. */
const FRAME_PROBE = `(() => {
  const values = { cpu: [], gpu: [], stamps: [], marks: [], disjoint: 0, timer: false, renderer: '' };
  const probe = { on: false, mark: false, values, gl: null, ext: null };
  window.frameProbe = probe;
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, ...rest) {
    const context = getContext.call(this, type, ...rest);
    // The WebGL2 check of the app makes a context on a canvas of its own first (design 2.6).
    if (type === 'webgl2' && context && this.id === 'stage') {
      probe.gl = context;
      probe.ext = context.getExtension('EXT_disjoint_timer_query_webgl2');
      values.timer = Boolean(probe.ext);
      const info = context.getExtension('WEBGL_debug_renderer_info');
      values.renderer = info ? context.getParameter(info.UNMASKED_RENDERER_WEBGL) : '';
    }
    return context;
  };
  const pending = [];
  const request = window.requestAnimationFrame.bind(window);
  window.requestAnimationFrame = (callback) => request((stamp) => {
    if (probe.mark) {
      values.marks.push(stamp);
    }
    const { gl, ext } = probe;
    while (gl && ext && pending.length > 0) {
      const [query, counted] = pending[0];
      if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) {
        break;
      }
      pending.shift();
      const disjoint = gl.getParameter(ext.GPU_DISJOINT_EXT);
      const nanoseconds = gl.getQueryParameter(query, gl.QUERY_RESULT);
      gl.deleteQuery(query);
      if (counted && disjoint) {
        values.disjoint += 1;
      } else if (counted) {
        values.gpu.push(nanoseconds / 1e6);
      }
    }
    let query = null;
    if (gl && ext && probe.on) {
      query = gl.createQuery();
      gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
    }
    const start = performance.now();
    try {
      callback(stamp);
    } finally {
      const end = performance.now();
      if (query) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        pending.push([query, probe.on]);
      }
      if (probe.on) {
        values.cpu.push(end - start);
        values.stamps.push(stamp);
      }
    }
  });
})();`;

async function probeFor(page: Page, seconds: number): Promise<ProbeValues> {
  await page.evaluate(`(() => {
    Object.assign(window.frameProbe.values, { cpu: [], gpu: [], stamps: [], disjoint: 0 });
    window.frameProbe.on = true;
  })()`);
  await page.waitForTimeout(seconds * 1000);
  await page.evaluate('window.frameProbe.on = false');
  await page.waitForTimeout(200);
  // SAFETY: FRAME_PROBE fills these values with the fields of ProbeValues.
  return (await page.evaluate('window.frameProbe.values')) as ProbeValues;
}

interface FrameRow {
  readonly name: string;
  readonly times: readonly number[];
  readonly target: boolean;
  readonly note?: string;
}

/** A measure with no frames fails. */
export function meetsTarget(times: readonly number[]): boolean {
  const stats = frameStats(times);
  return stats.count > 0 && stats.within >= FRAME_SHARE && stats.max <= FRAME_MAX_MS;
}

export function frameTable(rows: readonly FrameRow[]): string[] {
  const lines = [
    `| Measure | Frames | p50 (ms) | p95 (ms) | p99 (ms) | Max (ms) | Within ${FRAME_LIMIT_MS} ms | Target |`,
    '|---|---|---|---|---|---|---|---|',
  ];
  for (const row of rows) {
    const s = frameStats(row.times);
    let verdict = 'information';
    if (row.target && row.note !== undefined) {
      verdict = `fail (${row.note})`;
    } else if (row.target) {
      verdict = meetsTarget(row.times) ? 'pass' : 'fail';
    }
    const cells = [
      row.name,
      String(s.count),
      s.p50.toFixed(2),
      s.p95.toFixed(2),
      s.p99.toFixed(2),
      s.max.toFixed(2),
      `${(s.within * 100).toFixed(1)}%`,
      verdict,
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

/** At the 1-minute load averages 4.1 to 5.8, the CPU use over 5 s is 15% to 38% (design 9.7). */
export const MAX_CPU = 40;

const CPU_WINDOW_SEC = 5;

const CPU_WAIT_SEC = 300;

const VALUE_FLAGS = new Set(['demo', 'scene', 'scale', 'size', 'max-cpu', 'wait', 'keep', 'port']);

const SWITCH_FLAGS = new Set(['headed', 'free', 'no-metal', 'gpu-only']);

interface FrameOptions {
  readonly demo: string;
  readonly scene: string | undefined;
  readonly scale: number;
  readonly size: readonly [number, number];
  readonly headed: boolean;
  readonly free: boolean;
  readonly maxCpu: number;
  readonly waitSec: number;
  readonly metal: boolean;
  readonly gpuOnly: boolean;
  readonly keep: string | undefined;
  readonly port: number;
}

const DEFAULT_SIZE = [1440, 900] as const;

function sizeOf(text: string | undefined): readonly [number, number] {
  if (text === undefined) {
    return DEFAULT_SIZE;
  }
  const match = /^(\d+)x(\d+)$/.exec(text);
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  if (!(width > 0 && height > 0)) {
    throw new Error(`The flag --size needs <width>x<height>, not "${text}".`);
  }
  return [width, height];
}

/** With no `xctrace`, the tool records no Metal trace. */
export function frameOptions(flags: readonly string[], xctraceFound: boolean): FrameOptions {
  const values = new Map<string, string>();
  const switches = new Set<string>();
  for (const flag of flags) {
    const match = /^--([a-z-]+)(?:=(.*))?$/.exec(flag);
    const name = match?.[1];
    if (!match || !name) {
      throw new Error(`Unknown argument "${flag}".`);
    }
    const value = match[2];
    if (VALUE_FLAGS.has(name)) {
      if (!value) {
        throw new Error(`The flag --${name} needs a value: --${name}=<value>.`);
      }
      values.set(name, value);
    } else if (SWITCH_FLAGS.has(name)) {
      if (value !== undefined) {
        throw new Error(`The flag --${name} takes no value.`);
      }
      switches.add(name);
    } else {
      throw new Error(`Unknown flag "--${name}".`);
    }
  }
  if (switches.has('gpu-only') && switches.has('no-metal')) {
    throw new Error('The flag --gpu-only needs the Metal trace, so it refuses --no-metal.');
  }
  if (switches.has('gpu-only') && !xctraceFound) {
    throw new Error(`The flag --gpu-only needs the Metal trace. ${noXctraceText()}`);
  }
  const positive = (name: string, fallback: number): number => {
    const text = values.get(name);
    const value = text === undefined ? fallback : Number(text);
    if (!Number.isFinite(value) || value <= 0) {
      throw new Error(`The flag --${name} needs a positive number, not "${text ?? ''}".`);
    }
    return value;
  };
  return {
    demo: values.get('demo') ?? 'perf-60',
    scene: values.get('scene'),
    scale: positive('scale', 2),
    size: sizeOf(values.get('size')),
    headed: switches.has('headed'),
    free: switches.has('free'),
    maxCpu: positive('max-cpu', MAX_CPU),
    waitSec: positive('wait', CPU_WAIT_SEC),
    metal: xctraceFound && !switches.has('no-metal'),
    gpuOnly: switches.has('gpu-only'),
    keep: values.get('keep'),
    port: Math.round(positive('port', 4191)),
  };
}

/**
 * The table has a row for each state interval that starts and ends in the trace, so its rows can
 * cover less than the trace.
 */
export function stateTimes(table: TraceTable): Map<string, number> {
  const state = table.columns.indexOf('gpu-performance-state');
  const duration = table.columns.indexOf('duration');
  if (state < 0 || duration < 0) {
    throw new Error('The table of the GPU performance states has no state or duration column.');
  }
  const times = new Map<string, number>();
  for (const row of table.rows) {
    const name = row[state]?.fmt ?? '';
    times.set(name, (times.get(name) ?? 0) + Number(row[duration]?.raw ?? 0) / 1e6);
  }
  return times;
}

/**
 * The table is no clock log: the trace puts one row of the state "Minimum" of about 0.3 ms at its
 * start and at its end, and the row of the state "Maximum" between them can end at any time of
 * the record, with no row after it, while the GPU time of the frames stays the same. Only a long
 * row of a lower state shows a lower clock.
 */
export function lowStateMs(table: TraceTable): number {
  const state = table.columns.indexOf('gpu-performance-state');
  const duration = table.columns.indexOf('duration');
  if (state < 0 || duration < 0) {
    throw new Error('The table of the GPU performance states has no state or duration column.');
  }
  let total = 0;
  for (const row of table.rows) {
    const ms = Number(row[duration]?.raw ?? 0) / 1e6;
    if (row[state]?.fmt !== 'Maximum' && ms >= LOW_STATE_ROW_MS) {
      total += ms;
    }
  }
  return total;
}

/**
 * With a fault, the GPU values of the trace are not valid: a lower clock or the work of other
 * processes makes them too high (design 9.7).
 */
export function gpuGuardFaults(
  lowMs: number,
  thermal: readonly string[],
  otherShare: number,
): string[] {
  const faults: string[] = [];
  if (lowMs > MAX_LOW_STATE_MS) {
    faults.push(
      `The GPU was in a lower state than "Maximum" for ${lowMs.toFixed(0)} ms, above ` +
        `${MAX_LOW_STATE_MS} ms.`,
    );
  }
  if (thermal.length > 0) {
    faults.push(`The thermal state of the Mac was ${thermal.join(', ')}, not Nominal.`);
  }
  if (otherShare > OTHER_GPU_LIMIT) {
    faults.push(
      `Other processes used the GPU in ${(otherShare * 100).toFixed(0)}% of the trace, ` +
        `above ${OTHER_GPU_LIMIT * 100}%.`,
    );
  }
  return faults;
}

/** A hot Mac lowers the clock of the GPU. */
export function thermalFaults(table: TraceTable): string[] {
  const state = table.columns.indexOf('thermal-state');
  const found = table.rows.map((row) => row[state]?.fmt ?? '').filter((name) => name !== 'Nominal');
  return [...new Set(found)];
}

/**
 * The page marks its frames from the message of the start of the record to the message of its
 * end. The data of the trace starts after the first message and ends before the second one, so
 * the middle half lies in the data. In four runs, the page drew 1.1% to 2.7% more frames than the
 * trace holds, so the self-check gives this count for information. The result is 0 with fewer
 * than two frames in the middle half.
 */
export function middleFramesPerSecond(marks: readonly number[]): number {
  const first = marks[0] ?? 0;
  const window = (marks.at(-1) ?? 0) - first;
  const middle = marks.filter(
    (mark) => mark >= first + window * 0.25 && mark <= first + window * 0.75,
  );
  return framesPerSecond(middle);
}

export function framesPerSecond(stamps: readonly number[]): number {
  const span = (stamps.at(-1) ?? 0) - (stamps[0] ?? 0);
  return span > 0 ? ((stamps.length - 1) * 1000) / span : 0;
}

const RUNNING = {
  browsers: new Set<Browser>(),
  children: new Set<ChildProcess>(),
  folders: new Set<string>(),
  /** The waits for a low CPU use end at the stop. */
  stop: new AbortController(),
  messages: new Map<string, number>(),
  measure: Promise.resolve(),
};

const CHROME_ARGS = chromiumArgs('darwin');

const UNCAPPED_ARGS = ['--disable-gpu-vsync', '--disable-frame-rate-limit'];

async function launchChrome(options: FrameOptions, uncapped: boolean): Promise<Browser> {
  RUNNING.stop.signal.throwIfAborted();
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: !options.headed,
    args: uncapped ? [...CHROME_ARGS, ...UNCAPPED_ARGS] : CHROME_ARGS,
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  RUNNING.browsers.add(browser);
  browser.on('disconnected', () => RUNNING.browsers.delete(browser));
  return browser;
}

/** Without `--free`, the play is in Cinematic mode. The page is during play, after the warm-up. */
async function playDemo(browser: Browser, base: string, options: FrameOptions): Promise<Page> {
  const page = await browser.newPage({
    viewport: { width: options.size[0], height: options.size[1] },
    deviceScaleFactor: options.scale,
    reducedMotion: options.free ? 'reduce' : 'no-preference',
  });
  await page.addInitScript(FRAME_PROBE);
  const count = (text: string): void => {
    RUNNING.messages.set(text, (RUNNING.messages.get(text) ?? 0) + 1);
  };
  page.on('console', (message) => {
    if (message.type() === 'warning' || message.type() === 'error') {
      count(`${message.type()}: ${message.text()}`);
    }
  });
  page.on('pageerror', (error) => count(`page error: ${error.message}`));
  const venue = options.scene ? `&scene=${options.scene}` : '';
  await page.goto(`${base}#demo=${options.demo}${venue}`);
  await page.waitForSelector(`canvas[data-demo="${options.demo}"]`, { timeout: 60_000 });
  await page.waitForSelector(SAMPLES_READY, { timeout: 120_000 });
  if (!options.free) {
    await startCinematic(page);
  }
  await page.click(FIRST_PLAY);
  await pinHighQuality(page);
  await page.waitForTimeout(WARM_SEC * 1000);
  return page;
}

/**
 * The automatic tier drops a step when the mean frame interval of a window is above 1.08 times
 * the interval of the display that it reads from the fast frames. With no frame cap, the frames
 * come at 150 to 220 fps, so the tier dropped to the medium tier in some runs, with a lower pixel
 * ratio, and the table was no measure of the high tier. A pinned setting also keeps the drawing
 * buffer at the size that the self-check of the trace expects (design 2.6).
 */
async function pinHighQuality(page: Page): Promise<void> {
  // A slow frame can end the 3 s hide time (design 2.3) before a click, and a click then waits
  // for a control that is no longer visible. Thus each click is a DOM event.
  await page.locator('#tab-settings').dispatchEvent('click');
  await page
    .locator('[role="group"][aria-label="Quality"] button', { hasText: /^High$/ })
    .dispatchEvent('click');
}

/** Two runs then measure the same shots. */
async function seekTo(page: Page, seconds: number): Promise<number> {
  await page.$eval(
    '.seek',
    (element, value) => {
      if (element instanceof HTMLInputElement) {
        element.value = String(value);
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      }
    },
    seconds,
  );
  await page.waitForTimeout(SEEK_SETTLE_MS);
  return songTimeOf(page);
}

function currentLoad(): number {
  return loadavg()[0] ?? 0;
}

/** The result is 0 with no time. */
export function cpuUse(before: readonly CpuInfo[], after: readonly CpuInfo[]): number {
  let busy = 0;
  let all = 0;
  after.forEach((core, i) => {
    const first = before[i]?.times;
    if (!first) {
      return;
    }
    const { user, nice, sys, irq, idle } = core.times;
    const work = user - first.user + (nice - first.nice) + (sys - first.sys) + (irq - first.irq);
    busy += work;
    all += work + (idle - first.idle);
  });
  return all > 0 ? (busy / all) * 100 : 0;
}

/**
 * The tool starts no process before the main-thread phase, so the use is the use of the other
 * processes. A busy machine slows the main thread of the page.
 */
async function waitForLowCpu(options: FrameOptions, phase: string): Promise<number> {
  const end = Date.now() + options.waitSec * 1000;
  for (;;) {
    const before = cpus();
    await delay(CPU_WINDOW_SEC * 1000, undefined, { signal: RUNNING.stop.signal });
    const use = cpuUse(before, cpus());
    if (use <= options.maxCpu) {
      return use;
    }
    if (Date.now() >= end) {
      throw new Error(
        `The CPU use stayed above ${options.maxCpu}% for ${options.waitSec} s ` +
          `(${use.toFixed(0)}%). Stop the other work, or run again later.`,
      );
    }
    console.log(
      `CPU use ${use.toFixed(0)}% over ${CPU_WINDOW_SEC} s is above ${options.maxCpu}%: ` +
        `${phase} waits.`,
    );
  }
}

interface PageInfo {
  readonly browser: string;
  readonly players: number;
  readonly camera: string;
}

async function pageInfo(browser: Browser, page: Page, options: FrameOptions): Promise<PageInfo> {
  const players = await page.evaluate(() => window.pawchestra?.instruments.length ?? 0);
  const camera = await page.evaluate(() => window.pawchestra?.cameraMode ?? '');
  const mode = options.headed ? 'headed' : 'headless';
  return { browser: `Chrome ${browser.version()}, ${mode}`, players, camera };
}

interface CappedMeasure {
  readonly info: PageInfo;
  readonly probe: ProbeValues;
  readonly frames: TraceFrames;
  readonly songs: readonly [number, number];
}

async function measureCapped(base: string, options: FrameOptions): Promise<CappedMeasure> {
  const browser = await launchChrome(options, false);
  try {
    const page = await playDemo(browser, base, options);
    const info = await pageInfo(browser, page, options);
    const probe = await probeFor(page, MEASURE_SEC);
    const from = await seekTo(page, CHROME_SEEK_SEC);
    await browser.startTracing(page, { categories: TRACE_CATEGORIES });
    await page.waitForTimeout(MEASURE_SEC * 1000);
    const songs: readonly [number, number] = [from, await songTimeOf(page)];
    const trace = await browser.stopTracing();
    if (options.keep) {
      await writeFile(join(options.keep, 'main-trace.json'), trace);
    }
    // SAFETY: Chrome writes the trace in the JSON trace event format, with this field.
    const { traceEvents } = JSON.parse(trace.toString('utf8')) as {
      traceEvents: TraceEvent[];
    };
    return { info, probe, frames: traceFrames(traceEvents), songs };
  } finally {
    await browser.close();
  }
}

/**
 * After a signal, it starts no run, so that no export starts after the stop of the measure. It
 * rejects with an `AbortError` after the stop.
 */
export function xctrace(
  args: readonly string[],
  limitMs: number,
  onOutput: (text: string) => void = () => undefined,
  stop: AbortSignal = RUNNING.stop.signal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    stop.throwIfAborted();
    const child = spawn('xcrun', ['xctrace', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    RUNNING.children.add(child);
    let output = '';
    const collect = (data: Buffer): void => {
      output += data.toString();
      onOutput(data.toString());
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    const timer = setTimeout(() => {
      void stopChild(child);
      reject(new Error(`xctrace ${args[0] ?? ''} did not end in ${limitMs} ms:\n${output}`));
    }, limitMs);
    child.on('error', (error) => {
      clearTimeout(timer);
      RUNNING.children.delete(child);
      reject(error);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      RUNNING.children.delete(child);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`xctrace ${args[0] ?? ''} ended with ${code ?? 'a signal'}:\n${output}`));
      }
    });
  });
}

const KILL_AFTER_MS = 3000;

/**
 * An interrupt first, so that `xctrace` can end its file, then a kill after {@link KILL_AFTER_MS}.
 */
function stopChild(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const kill = setTimeout(() => child.kill('SIGKILL'), KILL_AFTER_MS);
    child.once('close', () => {
      clearTimeout(kill);
      resolve();
    });
    child.kill('SIGINT');
  });
}

function hasXctrace(): boolean {
  try {
    execFileSync('xcrun', ['--find', 'xctrace'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

/** A `DEVELOPER_DIR` at the Command Line Tools hides the xctrace of Xcode from xcrun. */
function noXctraceText(): string {
  const dir = process.env['DEVELOPER_DIR'];
  return dir
    ? `xcrun finds no xctrace with DEVELOPER_DIR=${dir}. Unset DEVELOPER_DIR to use Xcode.`
    : 'xcrun finds no xctrace. Install Xcode for the Metal trace.';
}

function isSize(value: unknown): value is readonly [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    value.every((side) => Number.isInteger(side) && Number(side) > 0)
  );
}

/**
 * It is the size of the canvas surfaces in the Metal trace. The pixel ratio of the quality tier can
 * make it smaller than the device pixels of the viewport.
 */
async function drawingBufferSize(page: Page): Promise<readonly [number, number]> {
  const size: unknown = await page.evaluate(
    '[window.frameProbe.gl?.drawingBufferWidth, window.frameProbe.gl?.drawingBufferHeight]',
  );
  if (!isSize(size)) {
    throw new Error('The page has no WebGL2 context of the stage.');
  }
  return size;
}

function isNumbers(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((item) => Number.isFinite(item));
}

async function songTimeOf(page: Page): Promise<number> {
  const song = await page.evaluate('[window.pawchestra?.songTime]').catch(() => null);
  return isNumbers(song) && song[0] !== undefined ? song[0] : NaN;
}

async function startMarks(page: Page): Promise<number> {
  await page
    .evaluate('(window.frameProbe.values.marks = [], window.frameProbe.mark = true)')
    .catch(() => undefined);
  return songTimeOf(page);
}

interface TraceEnd {
  readonly song: number;
  readonly marks: readonly number[];
}

async function endMarks(page: Page): Promise<TraceEnd> {
  const marks = await page
    .evaluate('(window.frameProbe.mark = false, window.frameProbe.values.marks)')
    .catch(() => null);
  return { song: await songTimeOf(page), marks: isNumbers(marks) ? marks : [] };
}

interface UncappedMeasure {
  readonly info: PageInfo;
  readonly probe: ProbeValues;
  readonly metal: readonly number[] | null;
  readonly states: ReadonlyMap<string, number> | null;
  readonly lowMs: number | null;
  readonly thermal: readonly string[] | null;
  readonly otherShare: number | null;
  readonly check: FrameCheck | null;
  readonly traceFps: number | null;
  readonly faults: readonly string[];
  readonly songs: readonly [number, number] | null;
  readonly canvas: readonly [number, number];
}

/**
 * At the frame rate of the display, the GPU of the Mac lowers its clock while the frames fit, so
 * a timer query there measures the clock more than the work. With no frame cap, the GPU runs at
 * its highest clock (design 9.7). The phase takes the GPU timer query of each frame for
 * {@link MEASURE_SEC}, then a Metal System Trace for {@link METAL_SEC}.
 */
async function measureUncapped(base: string, options: FrameOptions): Promise<UncappedMeasure> {
  const browser = await launchChrome(options, true);
  const folder = await mkdtemp(join(tmpdir(), 'pawchestra-frame-'));
  RUNNING.folders.add(folder);
  let tempsBefore: ReadonlySet<string> | null = null;
  try {
    const page = await playDemo(browser, base, options);
    const canvas = await drawingBufferSize(page);
    const info = await pageInfo(browser, page, options);
    const probe = await probeFor(page, MEASURE_SEC);
    if (!options.metal) {
      const none = {
        states: null,
        lowMs: null,
        thermal: null,
        otherShare: null,
        check: null,
        traceFps: null,
        faults: [],
      };
      return { info, probe, metal: null, songs: null, canvas, ...none };
    }

    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    const gpu = processInfo.find((entry) => entry.type.toLowerCase() === 'gpu');
    if (!gpu) {
      throw new Error('Chrome gave no GPU process.');
    }
    await seekTo(page, METAL_SEEK_SEC);
    // A trace of all processes saved in about 2 minutes. A trace that attached to the GPU process
    // did not save in that time.
    const traceFile = join(folder, 'gpu.trace');
    const record = ['record', '--template', 'Metal System Trace', '--all-processes'];
    const time = ['--time-limit', `${METAL_SEC}s`, '--output', traceFile, '--no-prompt'];
    // The page marks its frames during the record: their rate gives the expected count of the
    // self-check.
    let started: Promise<number> = Promise.resolve(NaN);
    let ended: Promise<TraceEnd> = Promise.resolve({ song: NaN, marks: [] });
    let stopped = false;
    tempsBefore = await xctraceTemps();
    await xctrace([...record, ...time], METAL_LIMIT_SEC * 1000, (text) => {
      if (text.includes('Starting recording')) {
        started = startMarks(page);
      }
      if (!stopped && text.includes('ending recording')) {
        stopped = true;
        ended = endMarks(page).then((end) => {
          page.goto('about:blank').catch(() => undefined);
          return end;
        });
      }
    });
    const end = await ended;
    const songs: readonly [number, number] = [await started, end.song];
    await browser.close();

    const table = async (schema: string): Promise<TraceTable> => {
      const file = join(options.keep ?? folder, `${schema}.xml`);
      const run = '/trace-toc/run[@number="1"]/data';
      const query = ['--xpath', `${run}/table[@schema="${schema}"]`, '--output', file];
      await xctrace(['export', '--input', traceFile, ...query], 120_000);
      return parseTraceTable(await readFile(file, 'utf8'));
    };
    const intervals = gpuIntervals(await table('metal-gpu-intervals'));
    const frames = webglFrames(intervals, `(${gpu.id})`, canvas);
    const check = checkFrames(intervals, `(${gpu.id})`, canvas, frames);
    const traceFps = middleFramesPerSecond(end.marks);
    const faults = frameCheckFaults(check, canvasWriteFrames(check));
    const stateTable = await table('gpu-performance-state-intervals');
    const states = stateTimes(stateTable);
    const lowMs = lowStateMs(stateTable);
    const thermal = thermalFaults(await table('device-thermal-state-intervals'));
    const otherShare = otherGpuShare(intervals, `(${gpu.id})`);
    const metalTimes = frames.map((frame) => busyMs(frame));
    const values = { states, lowMs, thermal, otherShare, songs, canvas, check, traceFps, faults };
    return { info, probe, metal: metalTimes, ...values };
  } finally {
    await browser.close();
    await rm(folder, { recursive: true, force: true });
    RUNNING.folders.delete(folder);
    if (tempsBefore) {
      await removeNewTemps(tempsBefore);
    }
  }
}

const XCTRACE_TEMP = /^instruments\w*\.ktrace$/;

async function xctraceTemps(): Promise<ReadonlySet<string>> {
  const names = await readdir(tmpdir()).catch((): string[] => []);
  return new Set(names.filter((name) => XCTRACE_TEMP.test(name)));
}

/**
 * xctrace keeps one file of 1.3 to 1.8 GB in the temporary folder of the user after each record
 * of all processes, and 139 such files filled the disk of the development Mac on 2026-12-05. The
 * measure lock lets one record run at a time, so each new file belongs to this record.
 */
async function removeNewTemps(before: ReadonlySet<string>): Promise<void> {
  for (const name of await xctraceTemps()) {
    if (!before.has(name)) {
      await rm(join(tmpdir(), name), { force: true });
    }
  }
}

function guardFaults(measure: UncappedMeasure): string[] {
  if (measure.lowMs === null || measure.thermal === null || measure.otherShare === null) {
    return [];
  }
  return gpuGuardFaults(measure.lowMs, measure.thermal, measure.otherShare);
}

const STOP_WAIT_MS = 30_000;

function stopOnSignal(close: () => Promise<void>): () => void {
  return () => {
    console.log(
      '\nStopped: the measure closes its browsers, xctrace, and the dev server, and removes ' +
        'its temporary folders.',
    );
    RUNNING.stop.abort();
    const children = [...RUNNING.children].map((child) => stopChild(child));
    const browsers = [...RUNNING.browsers].map((browser) => browser.close());
    void (async () => {
      await Promise.allSettled([...children, ...browsers, close()]);
      await Promise.race([RUNNING.measure.catch(() => undefined), delay(STOP_WAIT_MS)]);
      const folders = [...RUNNING.folders].map((folder) =>
        rm(folder, { recursive: true, force: true }),
      );
      await Promise.allSettled(folders);
      process.exit(130);
    })();
  };
}

export function checkLines(
  check: FrameCheck,
  traceFps: number,
  faults: readonly string[],
): string[] {
  const percent = (expected: number): string =>
    expected > 0 ? `${((check.frames / expected - 1) * 100).toFixed(1)}%` : 'no count';
  const writes = canvasWriteFrames(check);
  const writesText = Number.isInteger(writes) ? String(writes) : writes.toFixed(1);
  const page = traceFps * check.spanSec;
  const perFrame = (dropped: DroppedBuffers): string => droppedPerFrame(check, dropped).toFixed(3);
  const lines = [
    `Self-check of the GPU row: ${check.frames} WebGL frames in ${check.spanSec.toFixed(3)} s ` +
      `of the Metal trace, against ${writesText} from the ${check.canvasWrites} canvas writes ` +
      `of the trace, with ${check.endWrites} at its ends (${percent(writes)}). ` +
      `Merged frames: ${check.merged}.`,
    `The page drew ${traceFps.toFixed(1)} fps in the middle of the record: ${page.toFixed(0)} ` +
      `frames (${percent(page)}), for information.`,
    `Dropped by the filter in each frame: canvas buffers ${perFrame(check.droppedCanvas)} ms ` +
      `(${check.droppedCanvas.buffers} buffers), other buffers ` +
      `${perFrame(check.droppedOther)} ms (${check.droppedOther.buffers} buffers).`,
  ];
  if (faults.length > 0) {
    lines.push(`Warning: the self-check fails, so the GPU row fails. ${faults.join(' ')}`);
  }
  return lines;
}

interface RunLoads {
  readonly mainThread: number | null;
  readonly gpu: number;
  readonly end: number;
}

interface RunRecord {
  readonly commit: string;
  readonly dirty: boolean;
  readonly demo: string;
  readonly scene: string | null;
  readonly scale: number;
  readonly size: readonly [number, number];
  readonly canvas: readonly [number, number];
  readonly songs: {
    readonly chrome: { readonly seek: number; readonly trace: readonly [number, number] } | null;
    readonly metal: { readonly seek: number; readonly trace: readonly [number, number] } | null;
  };
  readonly loads: RunLoads;
  readonly cpu: number | null;
  readonly gpuStates: Readonly<Record<string, number>> | null;
  readonly otherGpuShare: number | null;
  readonly traceFps: number | null;
  readonly records: number;
}

/** A temporary tree of `pnpm frame-compare` has no commit, so it gives `none` and no changes. */
function treeState(root: string): Pick<RunRecord, 'commit' | 'dirty'> {
  const git = (args: readonly string[]): string =>
    execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim();
  try {
    return { commit: git(['rev-parse', 'HEAD']), dirty: git(['status', '--porcelain']) !== '' };
  } catch {
    return { commit: 'none', dirty: false };
  }
}

export function loadsText(loads: RunLoads): string {
  const parts = [`GPU phase ${loadText(loads.gpu)}`, `end ${loadText(loads.end)}`];
  if (loads.mainThread !== null) {
    parts.unshift(`main-thread phase ${loadText(loads.mainThread)}`);
  }
  return parts.join(', ');
}

const MESSAGE_CHARS = 200;

export function messageLines(messages: ReadonlyMap<string, number>): string[] {
  if (messages.size === 0) {
    return ['Console warnings and errors of the pages: none.'];
  }
  const sorted = [...messages].toSorted((a, b) => b[1] - a[1]);
  return [
    'Console warnings and errors of the pages (count and text):',
    ...sorted.map(([text, n]) => {
      const short = text.length > MESSAGE_CHARS ? `${text.slice(0, MESSAGE_CHARS)}...` : text;
      return `  ${n} × ${short}`;
    }),
  ];
}

function loadText(load: number): string {
  return load.toFixed(1);
}

async function main(): Promise<void> {
  const started = Date.now();
  const args = process.argv.slice(2);
  const xctraceFound = hasXctrace();
  const options = frameOptions(args, xctraceFound);
  if (!xctraceFound && !args.includes('--no-metal')) {
    console.warn(`No Metal trace: ${noXctraceText()} The GPU rows only inform.`);
  }
  if (options.keep) {
    await mkdir(options.keep, { recursive: true });
  }

  const cpu = options.gpuOnly ? null : await waitForLowCpu(options, 'the main-thread phase');
  const mainLoad = options.gpuOnly ? null : currentLoad();
  const root = join(import.meta.dirname, '..', '..', '..');
  const server = await createServer(devServerConfig(root, options.port));
  const close = (): Promise<void> => server.close();
  const onSignal = stopOnSignal(close);
  process.once('SIGINT', onSignal);
  process.once('SIGTERM', onSignal);
  try {
    await server.listen();
    const base = server.resolvedUrls?.local[0] ?? `http://localhost:${options.port}/`;
    const capped = options.gpuOnly ? null : await measureCapped(base, options);
    // The GPU phase has no CPU gate: the GPU states and the other GPU work of its trace guard it.
    const gpuLoad = currentLoad();
    let uncapped = await measureUncapped(base, options);
    let guard = guardFaults(uncapped);
    let records = 1;
    if (guard.length > 0) {
      console.log(`The GPU phase is not valid. ${guard.join(' ')} It records one more time.`);
      uncapped = await measureUncapped(base, options);
      guard = guardFaults(uncapped);
      records = 2;
    }
    const loads = { mainThread: mainLoad, gpu: gpuLoad, end: currentLoad() };

    const rows: FrameRow[] = [];
    if (capped) {
      rows.push({
        name: 'Main thread: tasks of each frame (Chrome trace, 60 fps)',
        times: capped.frames.main,
        target: true,
      });
    }
    if (uncapped.metal) {
      const row = {
        name: 'GPU: WebGL frames in the Metal trace (no frame cap)',
        times: uncapped.metal,
        target: true,
      };
      if (guard.length > 0) {
        rows.push({ ...row, note: 'not valid' });
      } else if (uncapped.faults.length > 0) {
        rows.push({ ...row, note: 'self-check' });
      } else {
        rows.push(row);
      }
    }
    // On ANGLE on Metal, the query gets the whole command buffer with its wait in the full queue
    // of the GPU, so it is for information (design 9.7).
    rows.push({
      name: 'GPU: timer query (no frame cap)',
      times: uncapped.probe.gpu,
      target: false,
    });
    if (capped) {
      rows.push(
        {
          name: 'GPU: timer query (60 fps, clock of the GPU)',
          times: capped.probe.gpu,
          target: false,
        },
        {
          name: 'Frame callback (performance.now, 60 fps)',
          times: capped.probe.cpu,
          target: false,
        },
      );
    }

    const { info } = capped ?? uncapped;
    const view = options.free ? 'Free' : info.camera;
    const size = `${options.size.join(' × ')} at the device scale ${options.scale}`;
    const venue = options.scene ? ` in ${options.scene}` : '';
    console.log(
      `Frame measure of ${options.demo}${venue} (${info.players} players), ${view}, ${size}`,
    );
    console.log(`${info.browser}, ${uncapped.probe.renderer}`);
    console.log(`Drawing buffer of the stage: ${uncapped.canvas.join(' × ')} pixels.`);
    if (cpu === null) {
      console.log('No main-thread phase (--gpu-only), so no CPU gate.');
    } else {
      console.log(
        `CPU use over ${CPU_WINDOW_SEC} s before the main-thread phase: ${cpu.toFixed(0)}% of ` +
          `all cores. Limit ${options.maxCpu}%.`,
      );
    }
    console.log(`Load average (1 min, for information): ${loadsText(loads)}.`);
    if (capped) {
      const [from, to] = capped.songs;
      console.log(
        `The Chrome trace started at the song time ${from.toFixed(1)} s and ended at ` +
          `${to.toFixed(1)} s, after a seek to ${CHROME_SEEK_SEC} s.`,
      );
    }
    const uncappedFps = `${framesPerSecond(uncapped.probe.stamps).toFixed(1)} fps with no cap`;
    const fps = capped
      ? `${framesPerSecond(capped.probe.stamps).toFixed(1)} fps with the cap, `
      : '';
    console.log(`Frame rate: ${fps}${uncappedFps}.`);
    const disjoint = (capped?.probe.disjoint ?? 0) + uncapped.probe.disjoint;
    console.log(`Disjoint timer results (dropped): ${disjoint}.`);
    if (!uncapped.states || uncapped.otherShare === null) {
      console.log('No Metal trace (--no-metal, or no Xcode): the tool does not check the GPU.');
    } else {
      const states = [...uncapped.states].map(([name, ms]) => `${name} ${ms.toFixed(0)} ms`);
      console.log(
        `GPU performance states in the Metal trace: ${states.join(', ')} (for information: ` +
          `the row of "Maximum" can end early with no change of the frame time). Long rows of a ` +
          `lower state: ${(uncapped.lowMs ?? 0).toFixed(0)} ms. Thermal states other than ` +
          `Nominal: ${uncapped.thermal?.join(', ') || 'none'}.`,
      );
      const other = (uncapped.otherShare * 100).toFixed(0);
      console.log(`Other processes used the GPU in ${other}% of the Metal trace.`);
      const [from, to] = uncapped.songs ?? [NaN, NaN];
      // The page reads the song time at the messages of xctrace, so the data of the trace lies
      // inside this window, and it can be shorter.
      console.log(
        `The messages of xctrace at the start and at the end of the record came at the song ` +
          `times ${from.toFixed(1)} s and ${to.toFixed(1)} s, after a seek to ` +
          `${METAL_SEEK_SEC} s. These times bracket the Metal trace.`,
      );
      if (uncapped.check) {
        for (const line of checkLines(uncapped.check, uncapped.traceFps ?? 0, uncapped.faults)) {
          console.log(line);
        }
      }
      const verdict = guard.length > 0 ? `not valid. ${guard.join(' ')}` : 'valid.';
      console.log(
        `Guard of the GPU phase (at most ${MAX_LOW_STATE_MS} ms in a lower GPU state, thermal ` +
          `state Nominal, at most ${OTHER_GPU_LIMIT * 100}% other GPU work), ${records} ` +
          `record(s): ${verdict}`,
      );
    }
    if (options.keep) {
      const record: RunRecord = {
        ...treeState(root),
        demo: options.demo,
        scene: options.scene ?? null,
        scale: options.scale,
        size: options.size,
        canvas: uncapped.canvas,
        songs: {
          chrome: capped ? { seek: CHROME_SEEK_SEC, trace: capped.songs } : null,
          metal: uncapped.songs ? { seek: METAL_SEEK_SEC, trace: uncapped.songs } : null,
        },
        loads,
        cpu,
        gpuStates: uncapped.states ? Object.fromEntries(uncapped.states) : null,
        otherGpuShare: uncapped.otherShare,
        traceFps: uncapped.traceFps,
        records,
      };
      await writeFile(join(options.keep, 'run.json'), `${JSON.stringify(record, null, 2)}\n`);
      console.log(`Wrote ${join(options.keep, 'run.json')}.`);
    }
    for (const line of messageLines(RUNNING.messages)) {
      console.log(line);
    }
    console.log('');
    for (const line of frameTable(rows)) {
      console.log(line);
    }
    console.log(`\nRun time: ${((Date.now() - started) / 1000).toFixed(0)} s.`);
    if (guard.length > 0) {
      console.log(
        'The GPU phase stayed not valid after two records. Close the pages that render, and ' +
          'run again.',
      );
      process.exitCode = 2;
    } else if (
      rows.some((row) => row.target && (row.note !== undefined || !meetsTarget(row.times)))
    ) {
      console.log('The frame target of design 9.7 fails.');
      process.exitCode = 1;
    }
  } finally {
    process.off('SIGINT', onSignal);
    process.off('SIGTERM', onSignal);
    await close();
  }
}

if (import.meta.main) {
  RUNNING.measure = main();
  try {
    await RUNNING.measure;
  } catch (error) {
    // After a signal, the handler ends the process with the exit code 130.
    if (!RUNNING.stop.signal.aborted) {
      console.error(error instanceof Error ? error.message : error);
      process.exitCode = 2;
    }
  }
}
