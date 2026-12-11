/**
 * Prints the rate of each beat-driven and note-driven motion of the body over a whole song
 * (design 5.1, 5.4): the notated beat, the conducted beat, the sway of the spine, the sway of a
 * singer, the preparatory beat of the count-in (the nod of a leader), the turns of the cues, and
 * the bow changes. The sway rates come from the poses of `poseAt()` at each `--step`, so the tool
 * measures what the viewer sees, on each tree. A side of a sway is the time between two zero
 * crossings of its angle, and its tempo is 60 divided by that time.
 *
 * A row with a limit gives the song time over the limit: the sum of the events faster than the
 * limit (with {@link LIMIT_SLACK}), for the player with the most. The sway and the singer sway take
 * `--limit`, and the conducted beat takes {@link CONDUCTED_LIMIT}. The verdict is `FAIL` when a
 * row has more than {@link MAX_OVER_SEC} over its limit, and the tool then exits with 1. With
 * `--base <ref>`, the commit and the working tree run at the same time, each in a child process
 * (`probeBeside()`), and the tool prints one table for each file with the values of both.
 *
 * `--trace <from>-<to>` prints the side sway of the spine of one player of one file at steps of
 * {@link TRACE_STEP} ({@link traceLines}): the player of `--player`, or the player with the largest
 * sway in the range. With `--base`, the commit runs this script of the working tree, so that both
 * trees give the same measure, and each line gives the angle of both.
 *
 * Usage: pnpm beat-rates [--midi <path>]... [--demo <id>]... [--limit <bpm>] [--step <s>]
 *        [--base <ref>] [--json <file>], or
 *        pnpm beat-rates --midi <path> | --demo <id> --trace <from>-<to> [--player <n>]
 *        [--base <ref>]
 * With no `--midi` and no `--demo`, it probes each demo.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';

import { Quaternion, Vector3 } from 'three';

import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import { probeBeside, shortHash, withoutOptions } from '@pawchestra/site/ref-tree.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { midiPath } from './probe-demos.ts';
import { PLAYING, allAudible, sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import { buildTimeline } from '@pawchestra/core/score/timeline.ts';

const USAGE =
  'Usage: pnpm beat-rates [--midi <path>]... [--demo <id>]... [--limit <bpm>] [--step <s>] [--base <ref>] [--json <file>], or pnpm beat-rates --midi <path> | --demo <id> --trace <from>-<to> [--player <n>] [--base <ref>]';

const RATES_FORMAT = 1;

const DEFAULT_LIMIT = 120;

const CONDUCTED_LIMIT = 168;

const LIMIT_SLACK = 0.03;

const MAX_OVER_SEC = 2;

const DEFAULT_STEP = 0.02;

const TRACE_STEP = 0.01;

const TRACE_SAMPLES = 2001;

const TRACE_FORMAT = 1;

const MIN_PEAK = 0.05 * (Math.PI / 180);

const ZERO_ANGLE = 1e-5;

interface RatesOptions {
  readonly midi: readonly string[];
  readonly demos: readonly string[];
  readonly limit: number;
  readonly step: number;
  readonly base: string | null;
  readonly json: string | null;
  readonly trace: TraceRange | null;
  readonly player: number | null;
}

interface TraceRange {
  readonly from: number;
  readonly to: number;
}

interface SwayTrace {
  readonly version: number;
  readonly file: string;
  readonly players: readonly string[];
  readonly times: readonly number[];
  readonly angles: readonly (readonly number[])[];
}

interface TempoEvent {
  readonly tempo: number;
  readonly at: number;
  readonly group: number;
}

interface MotionRate {
  readonly motion: string;
  readonly p50: number | null;
  readonly max: number | null;
  readonly atSec: number | null;
  readonly count: number;
  readonly note: string;
  readonly limit: number | null;
  readonly overSec: number;
}

interface FileRates {
  readonly file: string;
  readonly rates: readonly MotionRate[];
}

function parseOptions(args: readonly string[]): RatesOptions {
  const midi: string[] = [];
  const demos: string[] = [];
  let limit = DEFAULT_LIMIT;
  let step = DEFAULT_STEP;
  let base: string | null = null;
  let json: string | null = null;
  let trace: TraceRange | null = null;
  let player: number | null = null;
  for (let i = 0; i < args.length; i += 2) {
    const flag = args[i] ?? '';
    const value = args[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`The option "${flag}" has no value.\n${USAGE}`);
    }
    switch (flag) {
      case '--midi':
        midi.push(midiPath(value));
        break;
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--limit':
        limit = numberOf(flag, value);
        break;
      case '--step':
        step = numberOf(flag, value);
        break;
      case '--base':
        base = value;
        break;
      case '--json':
        json = value;
        break;
      case '--trace':
        trace = traceRange(value);
        break;
      case '--player':
        player = Number(value);
        if (!Number.isInteger(player) || player < 0) {
          throw new Error(`The player "${value}" is not a whole number of 0 or more.`);
        }
        break;
      default:
        throw new Error(`The option "${flag}" is not known.\n${USAGE}`);
    }
  }
  if (player !== null && trace === null) {
    throw new Error(`The option --player needs --trace.\n${USAGE}`);
  }
  if (trace !== null && midi.length + demos.length !== 1) {
    throw new Error(`The option --trace takes one file: one --midi or one --demo.\n${USAGE}`);
  }
  return { midi, demos, limit, step, base, json, trace, player };
}

function traceRange(text: string): TraceRange {
  const found = /^(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(text);
  const from = Number(found?.[1]);
  const to = Number(found?.[2]);
  if (!found || !(to > from)) {
    throw new Error(
      `The range "${text}" of --trace is not <from>-<to> in song seconds, such as 12-13.5.`,
    );
  }
  if (Math.round((to - from) / TRACE_STEP) + 1 > TRACE_SAMPLES) {
    throw new Error(
      `The range "${text}" of --trace has more than ${TRACE_SAMPLES} samples. Give at most ${((TRACE_SAMPLES - 1) * TRACE_STEP).toFixed(0)} s.`,
    );
  }
  return { from, to };
}

function numberOf(flag: string, text: string): number {
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) {
    throw new Error(`The value "${text}" of ${flag} is not a positive number.`);
  }
  return value;
}

function rateOf(
  motion: string,
  times: readonly number[],
  note: string,
  limit: number | null = null,
): MotionRate {
  return rateRow(motion, eventsOf(times, 0), note, limit);
}

function eventsOf(times: readonly number[], group: number): TempoEvent[] {
  const events: TempoEvent[] = [];
  for (let k = 1; k < times.length; k++) {
    const gap = (times[k] ?? 0) - (times[k - 1] ?? 0);
    if (gap > 1e-6) {
      events.push({ tempo: 60 / gap, at: times[k - 1] ?? 0, group });
    }
  }
  return events;
}

function rateRow(
  motion: string,
  events: readonly TempoEvent[],
  note: string,
  limit: number | null = null,
): MotionRate {
  if (events.length === 0) {
    return { motion, p50: null, max: null, atSec: null, count: 0, note, limit, overSec: 0 };
  }

  const sorted = events.map((e) => e.tempo).toSorted((a, b) => a - b);
  const top = events.reduce((a, b) => (b.tempo > a.tempo ? b : a));
  const over = new Map<number, number>();
  for (const e of events) {
    if (limit !== null && e.tempo > limit * (1 + LIMIT_SLACK)) {
      over.set(e.group, (over.get(e.group) ?? 0) + 60 / e.tempo);
    }
  }
  return {
    motion,
    p50: sorted[Math.floor(sorted.length / 2)] ?? null,
    max: top.tempo,
    atSec: top.at,
    count: events.length,
    note,
    limit,
    overSec: Math.max(0, ...over.values()),
  };
}

function notatedRate(bytes: Uint8Array): MotionRate {
  const result = buildTimeline(bytes);
  if (!result.ok) {
    return rateRow('notated beat', [], result.error);
  }
  const { tempoMap, timeSignatures, ticksPerQuarter, durationSec } = result.timeline;
  const events: TempoEvent[] = [];
  for (const [s, signature] of timeSignatures.entries()) {
    const endTick = timeSignatures[s + 1]?.tick ?? Infinity;
    const barTicks = (signature.numerator * 4 * ticksPerQuarter) / signature.denominator;
    for (let bar = signature.tick; bar < endTick; bar += barTicks) {
      const at = tempoMap.toSeconds(bar);
      if (at >= durationSec) {
        break;
      }
      const quarterTempo = 60_000_000 / tempoMap.tempoAt(bar);
      events.push({ tempo: (quarterTempo * signature.denominator) / 4, at, group: 0 });
    }
  }
  const signatures = [...new Set(timeSignatures.map((t) => `${t.numerator}/${t.denominator}`))];
  return rateRow('notated beat', events, signatures.join(' '));
}

const X_AXIS = new Vector3(1, 0, 0);

const Z_AXIS = new Vector3(0, 0, 1);

const axis = new Vector3();

const rotation = new Quaternion();

function swayAngle(rotations: Float32Array, bone: number): number {
  rotation.fromArray(rotations, bone * 4);
  axis.copy(X_AXIS).applyQuaternion(rotation);
  return Math.asin(Math.max(-1, Math.min(1, axis.y)));
}

function twistAngle(rotations: Float32Array, bone: number): number {
  rotation.fromArray(rotations, bone * 4);
  axis.copy(Z_AXIS).applyQuaternion(rotation);
  return Math.atan2(axis.x, axis.z);
}

function sidesOf(times: Float64Array, angles: Float64Array, group: number): TempoEvent[] {
  const sides: TempoEvent[] = [];
  let start: number | null = null;
  let peak = 0;
  let last = -1;
  for (let i = 0; i < angles.length; i++) {
    const b = angles[i] ?? 0;
    if (Math.abs(b) < ZERO_ANGLE) {
      continue;
    }
    const a = angles[last] ?? 0;
    if (last < 0 || i - last > 2) {
      start = null;
      peak = Math.abs(b);
    } else if (Math.sign(a) !== Math.sign(b)) {
      const t0 = times[last] ?? 0;
      const t1 = times[i] ?? 0;
      const crossing = t0 + ((t1 - t0) * a) / (a - b);
      if (start !== null && peak >= MIN_PEAK) {
        sides.push({ tempo: 60 / (crossing - start), at: start, group });
      }
      start = crossing;
      peak = Math.abs(b);
    } else {
      peak = Math.max(peak, Math.abs(b));
    }
    last = i;
  }
  return sides;
}

interface SwaySides {
  readonly sway: readonly TempoEvent[];
  readonly singer: readonly TempoEvent[];
}

function swaySides(scene: TestScene, step: number): SwaySides {
  const { plan, score, layout } = scene;
  const audible = allAudible(score);
  const buffer = createScenePose(plan);
  const count = Math.floor(score.durationSec / step) + 1;
  const times = Float64Array.from({ length: count }, (_, i) => i * step);
  const spine = boneIndex('spine');
  const chest = boneIndex('chest');
  const sways = layout.players.map(() => new Float64Array(count));
  const twists = layout.players.map(() => new Float64Array(count));
  for (const [i, time] of times.entries()) {
    const pose = poseAt(plan, time, 10 + time, PLAYING, audible, buffer);
    for (const [p, player] of pose.players.entries()) {
      (sways[p] ?? new Float64Array(count))[i] = swayAngle(player.rotations, spine);
      (twists[p] ?? new Float64Array(count))[i] = twistAngle(player.rotations, chest);
    }
  }
  const sway: TempoEvent[] = [];
  const singer: TempoEvent[] = [];
  for (const p of layout.players.keys()) {
    sway.push(...sidesOf(times, sways[p] ?? new Float64Array(count), p));
    if (plan.players[p]?.note.family === 'choir') {
      singer.push(...sidesOf(times, twists[p] ?? new Float64Array(count), p));
    }
  }
  return { sway, singer };
}

function swayTrace(file: string, bytes: Uint8Array, range: TraceRange): SwayTrace {
  const { plan, score, layout } = sceneOf(bytes);
  const audible = allAudible(score);
  const buffer = createScenePose(plan);
  const spine = boneIndex('spine');
  const count = Math.round((range.to - range.from) / TRACE_STEP) + 1;
  const times = Array.from({ length: count }, (_, i) => range.from + i * TRACE_STEP);
  const angles = layout.players.map(() => Array.from({ length: count }, () => 0));
  for (const [i, time] of times.entries()) {
    const pose = poseAt(plan, time, 10 + time, PLAYING, audible, buffer);
    for (const [p, player] of pose.players.entries()) {
      const row = angles[p];
      if (row) {
        row[i] = (swayAngle(player.rotations, spine) * 180) / Math.PI;
      }
    }
  }
  const players = layout.players.map(
    ({ cast }) => `${cast.species} ${cast.instrument} (seat ${cast.seatIndex})`,
  );
  return { version: TRACE_FORMAT, file, players, times, angles };
}

function tracePlayer(trace: SwayTrace, asked: number | null): number {
  if (asked !== null) {
    if (asked >= trace.players.length) {
      throw new Error(
        `The file ${trace.file} has ${trace.players.length} players, from 0 to ${trace.players.length - 1}.`,
      );
    }
    return asked;
  }
  const peaks = trace.angles.map((row) => Math.max(0, ...row.map(Math.abs)));
  return peaks.reduce((best, peak, p) => (peak > (peaks[best] ?? 0) ? p : best), 0);
}

function traceLines(
  tree: SwayTrace,
  base: { readonly trace: SwayTrace; readonly label: string } | null,
  asked: number | null,
): string[] {
  const player = tracePlayer(tree, asked);
  const own = tree.angles[player] ?? [];
  const old = base?.trace.angles[player] ?? null;
  const how = asked === null ? 'the player with the largest sway in the range' : '--player';
  const crossed = (row: readonly number[], i: number): boolean =>
    i > 0 && Math.sign(row[i] ?? 0) * Math.sign(row[i - 1] ?? 0) < 0;
  const lines = [
    `Sway trace of the player ${player}, ${tree.players[player] ?? '?'} (${how}), in ${tree.file}, at steps of ${TRACE_STEP} s. The side sway of the spine in degrees (swayAngle()). The mark side shows a zero crossing since the line before.`,
    '',
    base
      ? `| Song s | ${base.label} | side | working tree | side | change |`
      : '| Song s | working tree | side |',
    base ? '|---|---|---|---|---|---|' : '|---|---|---|',
  ];
  if (base && base.trace.players[player] !== tree.players[player]) {
    lines.splice(
      1,
      0,
      `The player ${player} of ${base.label} is ${base.trace.players[player] ?? 'missing'}.`,
    );
  }
  for (const [i, time] of tree.times.entries()) {
    const angle = own[i] ?? 0;
    const side = crossed(own, i) ? 'side' : '';
    if (!old) {
      lines.push(`| ${time.toFixed(2)} | ${angle.toFixed(3)} | ${side} |`);
      continue;
    }
    const before = old[i] ?? 0;
    const oldSide = crossed(old, i) ? 'side' : '';
    lines.push(
      `| ${time.toFixed(2)} | ${before.toFixed(3)} | ${oldSide} | ${angle.toFixed(3)} | ${side} | ${(angle - before).toFixed(3)} |`,
    );
  }
  return lines;
}

async function runTrace(options: RatesOptions, trace: TraceRange): Promise<void> {
  if (options.base !== null) {
    const args = withoutOptions(process.argv.slice(2), ['--base', '--midi']);
    args.push(...options.midi.flatMap((path) => ['--midi', path]));
    const texts = await probeBeside(
      options.base,
      'beat-rates.ts',
      { base: args, tree: args },
      { prefix: 'beat-rates-', scripts: ['beat-rates.ts'] },
    );
    const label = `${options.base} (${shortHash(options.base)})`;
    // SAFETY: each text comes from the --json output of this script in a child process.
    const tree = JSON.parse(texts.tree) as SwayTrace;
    // SAFETY: as above.
    const base = JSON.parse(texts.base) as SwayTrace;
    console.log(traceLines(tree, { trace: base, label }, options.player).join('\n'));
    return;
  }

  const [file] = await filesOf(options);
  if (!file) {
    throw new Error(`The option --trace takes one file.\n${USAGE}`);
  }
  const result = swayTrace(file.file, file.bytes, trace);
  if (options.json !== null) {
    writeFileSync(options.json, JSON.stringify(result));
    return;
  }
  console.log(traceLines(result, null, options.player).join('\n'));
}

function bowRate(scene: TestScene): MotionRate {
  const events: TempoEvent[] = [];
  for (const [p, player] of scene.plan.players.entries()) {
    if (player.note.family !== 'bowed') {
      continue;
    }
    const { strokes } = player.note;
    const starts = strokes
      .filter((stroke, k) => k === 0 || stroke.slur !== strokes[k - 1]?.slur)
      .map((stroke) => stroke.start);
    events.push(...eventsOf(starts, p));
  }
  return rateRow('bow change', events, 'note-driven');
}

function probeFile(file: string, bytes: Uint8Array, step: number, limit: number): FileRates {
  const scene = sceneOf(bytes);
  const { score, plan } = scene;
  const beats = score.beats.map((b) => b.timeSec);
  const patterns = [...new Set(score.beats.map((b) => String(b.pattern)))].join(' ');
  const countIn = countInAt(plan.beats, 0).beatSec;
  const conductor = plan.conductor?.note;
  const cues = conductor?.family === 'conductor' ? [...conductor.cues.lands] : [];
  const { sway, singer } = swaySides(scene, step);
  return {
    file,
    rates: [
      notatedRate(bytes),
      rateOf('conducted beat', beats, `patterns ${patterns}`, CONDUCTED_LIMIT),
      rateRow('sway side', sway, 'all players', limit),
      rateRow('singer sway side', singer, 'choir', limit),
      rateRow(
        'count-in beat',
        [{ tempo: 60 / countIn, at: 0, group: 0 }],
        'conductor or leader nod',
      ),
      rateOf('cue turn', cues, 'entries'),
      bowRate(scene),
    ],
  };
}

function verdictOf(rates: FileRates): 'PASS' | 'FAIL' {
  return rates.rates.some((r) => r.overSec > MAX_OVER_SEC) ? 'FAIL' : 'PASS';
}

function fixed(value: number | null): string {
  return value === null ? '-' : value.toFixed(1);
}

function tableLines(rates: FileRates, base: { rates: FileRates; label: string } | null): string[] {
  const verdict = verdictOf(rates);
  if (!base) {
    const lines = [
      `${rates.file}: ${verdict}`,
      '| Motion | p50 /min | max /min | shortest (s) | at (s) | count | limit /min | over (s) | note |',
      '|---|---|---|---|---|---|---|---|---|',
    ];
    for (const r of rates.rates) {
      const shortest = r.max === null ? '-' : (60 / r.max).toFixed(3);
      const at = r.atSec === null ? '-' : r.atSec.toFixed(2);
      lines.push(
        `| ${r.motion} | ${fixed(r.p50)} | ${fixed(r.max)} | ${shortest} | ${at} | ${r.count} | ${fixed(r.limit)} | ${fixed(r.overSec)} | ${r.note} |`,
      );
    }
    return lines;
  }

  const lines = [
    `${rates.file}: ${base.label} ${verdictOf(base.rates)}, working tree ${verdict}`,
    '| Motion | base p50 | base max | base over (s) | tree p50 | tree max | tree over (s) | limit /min | tree note |',
    '|---|---|---|---|---|---|---|---|---|',
  ];
  for (const r of rates.rates) {
    const b = base.rates.rates.find((row) => row.motion === r.motion);
    lines.push(
      `| ${r.motion} | ${fixed(b?.p50 ?? null)} | ${fixed(b?.max ?? null)} | ${fixed(b?.overSec ?? null)} | ${fixed(r.p50)} | ${fixed(r.max)} | ${fixed(r.overSec)} | ${fixed(r.limit)} | ${r.note} |`,
    );
  }
  return lines;
}

async function filesOf(options: RatesOptions): Promise<{ file: string; bytes: Uint8Array }[]> {
  const files = options.midi.map((path) => ({
    file: basename(path),
    bytes: new Uint8Array(readFileSync(path)),
  }));
  if (options.midi.length > 0 && options.demos.length === 0) {
    return files;
  }

  const demos = await patchedDemos();
  const wanted = options.demos.length > 0 ? options.demos : demos.map((d) => d.file);
  for (const id of wanted) {
    const demo = demos.find((d) => d.file === id || d.file === `${id}.mid`);
    if (!demo) {
      throw new Error(`The demo "${id}" is not known.`);
    }
    files.push({ file: demo.file, bytes: demo.bytes });
  }
  return files;
}

async function compareRates(ref: string, options: RatesOptions): Promise<boolean> {
  const args = withoutOptions(process.argv.slice(2), ['--base', '--midi']);
  args.push(...options.midi.flatMap((path) => ['--midi', path]));
  const texts = await probeBeside(
    ref,
    'beat-rates.ts',
    { base: args, tree: args },
    { prefix: 'beat-rates-' },
  );
  // SAFETY: each text comes from the --json output of this script in a child process.
  const base = (JSON.parse(texts.base) as { files: FileRates[] }).files;
  // SAFETY: as above.
  const tree = (JSON.parse(texts.tree) as { files: FileRates[] }).files;
  const label = `${ref} (${shortHash(ref)})`;
  for (const [i, rates] of tree.entries()) {
    const before = base[i];
    console.log([...tableLines(rates, before ? { rates: before, label } : null), ''].join('\n'));
  }
  return tree.some((rates) => verdictOf(rates) === 'FAIL');
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  if (options.trace !== null) {
    await runTrace(options, options.trace);
    return;
  }
  if (options.base !== null) {
    process.exitCode = (await compareRates(options.base, options)) ? 1 : 0;
    return;
  }

  const results: FileRates[] = [];
  for (const { file, bytes } of await filesOf(options)) {
    results.push(probeFile(file, bytes, options.step, options.limit));
  }
  if (options.json !== null) {
    writeFileSync(options.json, JSON.stringify({ version: RATES_FORMAT, files: results }));
    return;
  }
  console.log(
    `Sway limit ${options.limit} sides for each minute, conducted limit ${CONDUCTED_LIMIT}.`,
  );
  for (const rates of results) {
    console.log([...tableLines(rates, null), ''].join('\n'));
  }
  process.exitCode = results.some((r) => verdictOf(r) === 'FAIL') ? 1 : 0;
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
