import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { BOW_PART, bowSweep } from './bow-sweep.ts';
import { bowWarnings } from './bow-warning.ts';
import { findRole, findSweep, roleAnimal } from './fold-probe.ts';
import type { PlayFilter } from './fold-probe.ts';
import { runTool, takeGlb, withGlbBody } from './glb-swap.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { absoluteMidi, midiPath, probeDemos, userDemoFile } from './probe-demos.ts';
import { setHolds } from './hold-sets.ts';
import { whereLines } from './part-where.ts';
import {
  PROBE_NO_CACHE,
  ROOT,
  probeBeside,
  probeCacheDir,
  shortHash,
  storeBase,
  treeCacheFile,
  withoutOptions,
} from '@pawchestra/site/ref-tree.ts';
import type { RefRole } from '@pawchestra/site/ref-tree.ts';
import { scoreOf } from '@pawchestra/core/score/test-score.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { BONE_NAMES } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import { isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { NoteLayer, PlayerPlan } from '@pawchestra/core/pose/plan.ts';
import { createStrikeState, strikeStateAt } from '@pawchestra/core/pose/strikes.ts';
import type { StrikeTrack } from '@pawchestra/core/pose/strikes.ts';
import { recastSceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import {
  depthLimit,
  gapPairs,
  gapSweep,
  gapText,
  pairText,
  sweepDepths,
} from '@pawchestra/core/pose/test-sweep.ts';
import { poseSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import type {
  AcceptedDepth,
  GapPair,
  PairDepth,
  PairGap,
  RoleSweep,
  SampleSet,
  SweepPart,
  SweepPlayer,
  SweepVisit,
  TargetError,
} from '@pawchestra/core/pose/test-sweep.ts';
import {
  SOLOIST_FILE,
  SOLOIST_ROLES,
  SWEEP_ROLES,
  playSample,
  soloistScene,
} from '@pawchestra/core/pose/test-sweep-roles.ts';
import type { SoloistRole } from '@pawchestra/core/pose/test-sweep-roles.ts';

export interface Options {
  readonly role: RoleSweep;
  readonly demos: readonly string[];
  readonly midi: readonly string[];
  readonly variants: readonly string[];
  readonly bones: readonly BoneName[] | null;
  readonly into: readonly string[] | null;
  readonly times: readonly number[] | null;
  readonly gaps: boolean;
  readonly targets: boolean;
  readonly json: string | null;
  readonly base: string | null;
  readonly soloist: SpeciesId | null;
  readonly goal: number | null;
  readonly perBone: boolean;
  readonly every: number;
  readonly where: WhereRequest | null;
}

export interface WhereRequest {
  readonly bone: BoneName;
  readonly demo: string;
  readonly song: number;
}

/** A sweep of the hornist with 4 rows over its 10 demos runs for more than 20 minutes. */
const ROW_LIMIT = 5;

const USAGE = `Usage: pnpm pose-depth <${Object.keys(SWEEP_ROLES).join(' | ')} | <role>@<species>> [--demo <id>]... [--midi <path>]... [--soloist <species>] [--set <path>=<value>[;<path>=<value>]...]... [--bones <list>] [--into <list>] [--times <list>] [--gaps] [--targets] [--goal <cm>] [--per-bone] [--every <n>] [--base <ref>] [--json <file>] [--long] [--glb <file>], or pnpm pose-depth <role> --where <bone> <demo>:<time> [--set <changes>]`;

const FLAGS: ReadonlySet<string> = new Set(['--gaps', '--targets', '--long', '--per-bone']);

function isSoloistRole(name: string): name is SoloistRole {
  return Object.keys(SOLOIST_ROLES).includes(name);
}

function soloistOf(role: string, value: string): SpeciesId {
  if (!isSoloistRole(role)) {
    throw new Error(
      `The option --soloist goes only with a bowed role: ${Object.keys(SOLOIST_ROLES).join(', ')}.`,
    );
  }
  const allowed = SOLOIST_ROLES[role].species;
  if (!isSpeciesId(value) || !allowed.has(value)) {
    throw new Error(
      `The species "${value}" is not a species of the ${role}: ${[...allowed].join(', ')}.`,
    );
  }
  return value;
}

function isBone(name: string): name is BoneName {
  return BONE_NAMES.some((bone) => bone === name);
}

interface WhereArgs {
  readonly where: WhereRequest | null;
  readonly rest: string[];
}

function takeWhere(args: readonly string[]): WhereArgs {
  const at = args.indexOf('--where');
  if (at < 0) {
    return { where: null, rest: [...args] };
  }
  const bone = args[at + 1] ?? '';
  const place = args[at + 2] ?? '';
  const colon = place.lastIndexOf(':');
  const song = Number(place.slice(colon + 1));
  if (!isBone(bone)) {
    throw new Error(
      `The option --where takes a bone first, and "${bone}" is not a bone.\n${USAGE}`,
    );
  }
  if (colon < 1 || place.slice(colon + 1).trim() === '' || !Number.isFinite(song)) {
    throw new Error(`The option --where takes <demo>:<time> after the bone, and not "${place}".`);
  }
  const demo = place.slice(0, colon).replace(/\.mid$/, '');
  return { where: { bone, demo, song }, rest: [...args.slice(0, at), ...args.slice(at + 3)] };
}

export function parseOptions(args: readonly string[]): Options {
  const [name, ...given] = args;
  const role = findSweep(name ?? '');
  if (!role) {
    throw new Error(USAGE);
  }
  const { where, rest } = takeWhere(given);
  const demos: string[] = [];
  const midi: string[] = [];
  const variants = [''];
  let bones: BoneName[] | null = null;
  let into: string[] | null = null;
  let times: number[] | null = null;
  let json: string | null = null;
  let base: string | null = null;
  let soloist: SpeciesId | null = null;
  let goal: number | null = null;
  let every = 1;
  const gaps = rest.includes('--gaps');
  const targets = rest.includes('--targets');
  const long = rest.includes('--long');
  const perBone = rest.includes('--per-bone');
  const valued = rest.filter((arg) => !FLAGS.has(arg));
  for (let i = 0; i < valued.length; i += 2) {
    const value = valued[i + 1];
    if (value === undefined) {
      throw new Error(`The option "${valued[i]}" has no value.\n${USAGE}`);
    }
    const list = value.split(',');
    switch (valued[i]) {
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--midi':
        midi.push(midiPath(value));
        demos.push(userDemoFile(value).replace(/\.mid$/, ''));
        break;
      case '--set':
        variants.push(value);
        break;
      case '--bones':
        bones = list.map((bone) => {
          if (!isBone(bone)) {
            throw new Error(`The bone "${bone}" is not known.`);
          }
          return bone;
        });
        break;
      case '--into':
        into = list.map((obstacle) => {
          if (!role.obstacles.some((o) => o.name === obstacle)) {
            throw new Error(
              `The part "${obstacle}" is not an obstacle of the ${role.role}: ${role.obstacles.map((o) => o.name).join(', ')}.`,
            );
          }
          return obstacle;
        });
        break;
      case '--json':
        json = value;
        break;
      case '--base':
        base = value;
        break;
      case '--soloist':
        soloist = soloistOf(role.role, value);
        break;
      case '--times':
        times = list.map(Number);
        if (times.some((t) => !Number.isFinite(t))) {
          throw new Error(`The times "${value}" are not numbers.`);
        }
        break;
      case '--every':
        every = Number(value);
        if (!Number.isInteger(every) || every < 1) {
          throw new Error(
            `The option --every takes a whole number of 1 or more, and not "${value}".`,
          );
        }
        break;
      case '--goal':
        goal = Number(value) / 100;
        if (value.trim() === '' || !Number.isFinite(goal) || goal < 0) {
          throw new Error(`The option --goal takes a depth of 0 cm or more, and not "${value}".`);
        }
        break;
      default:
        throw new Error(`The option "${valued[i]}" is not known.\n${USAGE}`);
    }
  }
  for (const variant of variants) {
    setHolds(variant).undo();
  }
  if (base !== null && json !== null) {
    throw new Error(`The options --base and --json do not go together.\n${USAGE}`);
  }
  if (soloist !== null && demos.length > 0) {
    throw new Error(`The options --soloist and --demo or --midi do not go together.\n${USAGE}`);
  }
  const rows = variants.length - 1;
  if (rows > ROW_LIMIT && demos.length === 0 && soloist === null && !long) {
    throw new Error(
      `The run has ${rows} --set rows over all demos of the ${role.role}, more than ${ROW_LIMIT} (ROW_LIMIT). Name the demos with --demo <id>, or give --long to sweep all demos.\n${USAGE}`,
    );
  }
  if (targets && (times !== null || gaps || base !== null)) {
    throw new Error(
      `The option --targets goes with none of --times, --gaps, and --base.\n${USAGE}`,
    );
  }
  if (perBone && bones !== null) {
    throw new Error(`The options --per-bone and --bones do not go together.\n${USAGE}`);
  }
  if (base !== null && (perBone || every > 1)) {
    throw new Error(`The option --base goes with neither --per-bone nor --every.\n${USAGE}`);
  }
  const sweepOptions = [demos.length > 0, gaps, targets, json, base, soloist, times, goal, long];
  if (where && (variants.length > 2 || sweepOptions.some((o) => o !== false && o !== null))) {
    throw new Error(`The option --where goes only with one --set.\n${USAGE}`);
  }
  return {
    role,
    demos,
    midi,
    variants,
    bones,
    into,
    times,
    gaps,
    targets,
    json,
    base,
    soloist,
    goal,
    perBone,
    every,
    where,
  };
}

export interface DemoResult {
  readonly demo: string;
  readonly species: SpeciesId | null;
  readonly headHeight: number;
  readonly sets: readonly SetResult[];
  readonly targets: readonly TargetError[];
  readonly reached: TargetReach;
}

/** 5 mm, as in the reach scans of the mallets of the elephant. */
export const TARGET_REACH = 0.005;

export interface TargetReach {
  readonly samples: number;
  readonly within: number;
  readonly worst: number;
}

export const NO_TARGETS: TargetReach = { samples: 0, within: 0, worst: 0 };

interface TargetMeasure {
  readonly worst: readonly TargetError[];
  readonly reach: TargetReach;
}

function measureTargets(player: SweepPlayer): TargetMeasure {
  const worst = new Map<'L' | 'R', TargetError>();
  let samples = 0;
  let within = 0;
  let largest = 0;
  for (const { side, sample, error: errorOf } of player.targets()) {
    const error = errorOf(poseSkeleton(player.model, player.poseAt(sample)));
    if (error >= (worst.get(side)?.error ?? -1)) {
      worst.set(side, { side, error, song: sample[0] });
    }
    samples += 1;
    within += error <= TARGET_REACH ? 1 : 0;
    largest = Math.max(largest, error);
  }
  return { worst: [...worst.values()], reach: { samples, within, worst: largest } };
}

export function joinReach(results: readonly DemoResult[]): TargetReach {
  return results.reduce(
    (sum, { reached }) => ({
      samples: sum.samples + reached.samples,
      within: sum.within + reached.within,
      worst: Math.max(sum.worst, reached.worst),
    }),
    NO_TARGETS,
  );
}

function reachText(reach: TargetReach): string {
  if (reach.samples === 0) {
    return '-';
  }
  const share = ((100 * reach.within) / reach.samples).toFixed(1);
  return `${share}% of ${reach.samples} within ${TARGET_REACH * 1000} mm, worst ${(reach.worst * 1000).toFixed(2)} mm`;
}

interface SetResult {
  readonly name: string;
  readonly pairs: readonly PhasedDepth[];
  readonly gaps: readonly PairGap[];
}

export type GapsOf = (set: string, player: SweepPlayer) => readonly GapPair[];

export interface PairPhase {
  readonly next: number | null;
  readonly lift: number | null;
}

type PhasedDepth = PairDepth & {
  readonly phase?: PairPhase;
};

function noteStarts(note: NoteLayer, side: 'L' | 'R' | null): Float64Array[] {
  switch (note.family) {
    case 'percussion':
    case 'keyboard':
    case 'harp': {
      const tracks = [side === 'R' ? null : note.left, side === 'L' ? null : note.right];
      return tracks.flatMap((track) => (track ? [track.starts] : []));
    }
    case 'bowed':
      return [note.starts];
    case 'woodwind':
    case 'brass':
      return [note.track.starts];
    case 'conductor':
      return [note.baton.beats];
    case 'choir':
      return [];
  }
}

function strikeHeight(track: StrikeTrack, time: number): number {
  const state = createStrikeState();
  strikeStateAt(track, time, state);
  return state.height;
}

/**
 * The bone of the point gives the hand, such as `handL` or `malletR`. The note layer runs
 * `timeOffset` later than the song time.
 */
function pairPhase(plan: PlayerPlan, pair: PairDepth): PairPhase {
  const end = pair.bone?.at(-1);
  const side = end === 'L' || end === 'R' ? end : null;
  const time = pair.song - plan.timeOffset;
  const nexts = noteStarts(plan.note, side).flatMap((starts) => {
    const start = starts.find((value) => value > time);
    return start === undefined ? [] : [start - time];
  });
  const { note } = plan;
  const track =
    note.family === 'percussion' && side ? (side === 'L' ? note.left : note.right) : null;
  return {
    next: nexts.length > 0 ? Math.min(...nexts) : null,
    lift: track ? strikeHeight(track, time) : null,
  };
}

function planOf(scene: TestScene, name: string): PlayerPlan | null {
  if (name === 'conductor') {
    return scene.plan.conductor;
  }
  const index = /^\S+ (\d+)(?: \(|$)/.exec(name)?.[1];
  return index === undefined ? null : (scene.plan.players[Number(index)] ?? null);
}

/** The models of a scene come from one cache, so each kind of player has one model object. */
export function speciesOf(scene: TestScene, model: PlayerModel): SpeciesId | null {
  for (const { cast } of scene.layout.players) {
    if (scene.models.get(cast.species, cast.instrument, cast.kettles, cast.support) === model) {
      return cast.species;
    }
  }
  const conductor = scene.plan.conductor
    ? scene.models.get(CONDUCTOR.species, CONDUCTOR.instrument, 4)
    : null;
  return conductor === model ? CONDUCTOR.species : null;
}

export function playerLabel(name: string, species: SpeciesId | null): string {
  if (!species) {
    return name;
  }
  const inner = /^(.*) \((.*)\)$/.exec(name);
  return inner ? `${inner[1]} (${species}, ${inner[2]})` : `${name} (${species})`;
}

type SweepOptions = Pick<Options, 'demos' | 'times' | 'gaps'> & {
  readonly midi?: readonly string[];
  readonly goal?: number | null;
  readonly targets?: boolean;
  readonly gapsOf?: GapsOf;
  readonly soloist?: SpeciesId | null;
  readonly keep?: PlayFilter | null;
  readonly every?: number;
};

function joinVisits(...visits: readonly (SweepVisit | undefined)[]): SweepVisit | undefined {
  const given = visits.filter((visit) => visit !== undefined);
  if (given.length === 0) {
    return undefined;
  }
  return (posed, sample, surfaces) => {
    for (const visit of given) {
      visit(posed, sample, surfaces);
    }
  };
}

function keptPlay(
  sets: readonly SampleSet[],
  scene: TestScene,
  name: string,
  keep: PlayFilter,
): SampleSet[] {
  const found = /^\S+ (\d+)(?: \(|$)/.exec(name)?.[1];
  const index = found === undefined ? null : Number(found);
  return sets.map((set) =>
    set.name === 'play'
      ? { name: set.name, samples: [...set.samples].filter(([song]) => keep(scene, index, song)) }
      : set,
  );
}

function everyPlay(sets: readonly SampleSet[], every: number): readonly SampleSet[] {
  if (every <= 1) {
    return sets;
  }
  return sets.map((set) =>
    set.name === 'play'
      ? { name: set.name, samples: [...set.samples].filter((...[, i]) => i % every === 0) }
      : set,
  );
}

function sweepScene(
  id: string,
  scene: TestScene,
  options: SweepOptions,
  role: RoleSweep,
  bowPoints: boolean,
): DemoResult[] {
  const bowed = bowPoints && role.parts.some((part) => part.name === BOW_PART);
  const swept: RoleSweep = bowed
    ? { ...role, parts: role.parts.filter((part) => part.name !== BOW_PART) }
    : role;
  const times = options.times;
  return role.players(scene).map((player) => {
    const given: readonly SampleSet[] = options.targets
      ? []
      : times
        ? [{ name: 'play', samples: times.map((song) => playSample(scene, song)) }]
        : role.sampleSets(scene);
    const kept = options.keep ? keptPlay(given, scene, player.name, options.keep) : given;
    const sets = everyPlay(kept, options.every ?? 1);
    const species = speciesOf(scene, player.model);
    const plan = planOf(scene, player.name);
    const measured = times ? null : measureTargets(player);
    return {
      demo: `${id} ${playerLabel(player.name, species)}`,
      species,
      headHeight: player.model.body.headHeight,
      sets: sets.map(({ name, samples }) => {
        const pairs = options.gaps ? gapPairs(role) : (options.gapsOf?.(name, player) ?? []);
        const gaps = pairs.length > 0 ? gapSweep(pairs) : null;
        const bow = bowed ? bowSweep() : null;
        const goal = (pair: Pick<PairDepth, 'part' | 'into'>): number =>
          options.goal ?? depthLimit(role, pair, name).depth;
        const visits = joinVisits(gaps?.visit, bow?.visit);
        const depths = sweepDepths(swept, player, samples, visits, goal);
        const smallest = gaps?.gaps() ?? [];
        if (bow) {
          depths.push(...bow.depths());
          smallest.push(bow.floor());
        }
        const phased: PhasedDepth[] = [];
        for (const pair of depths) {
          phased.push(plan && pair.bone ? { ...pair, phase: pairPhase(plan, pair) } : pair);
        }
        return { name, pairs: phased, gaps: smallest };
      }),
      targets: measured?.worst ?? [],
      reached: measured?.reach ?? NO_TARGETS,
    };
  });
}

export async function sweepDemos(options: SweepOptions, role: RoleSweep): Promise<DemoResult[]> {
  if (options.soloist) {
    if (!isSoloistRole(role.role)) {
      throw new Error(`The ${role.role} has no soloist.`);
    }
    return sweepScene(SOLOIST_FILE, soloistScene(role.role, options.soloist), options, role, true);
  }
  const results: DemoResult[] = [];
  const warned = new Set<string>();
  for (const demo of await roleDemos(options.demos, options.midi ?? [], role)) {
    const scene = recastSceneOf(demo.bytes, role.recast);
    for (const line of bowWarnings(scene, role)) {
      if (!warned.has(line)) {
        warned.add(line);
        console.warn(line);
      }
    }
    results.push(...sweepScene(demo.id, scene, options, role, false));
  }
  return results;
}

export async function roleDemos(
  asked: readonly string[],
  midi: readonly string[],
  role: RoleSweep,
): Promise<DemoFile[]> {
  return (await probeDemos(midi)).filter(
    (demo) => (asked.length === 0 || asked.includes(demo.id)) && role.hasRole(scoreOf(demo.bytes)),
  );
}

type DemoTimes = Readonly<Record<string, Readonly<Record<string, number>>>>;

function timesFile(): string {
  return join(probeCacheDir(), 'pose-depth-times.json');
}

function timeKey(options: Options): string {
  return [
    options.role.role,
    ...(options.targets ? ['--targets'] : []),
    ...(options.times ? ['--times'] : []),
    ...(options.gaps ? ['--gaps'] : []),
    ...(options.perBone ? ['--per-bone'] : []),
    ...(options.every > 1 ? [`--every ${options.every}`] : []),
  ].join(' ');
}

function readTimes(): DemoTimes {
  const file = timesFile();
  if (!existsSync(file)) {
    return {};
  }
  try {
    // SAFETY: only storeTimes() of this tool writes the file, with the type DemoTimes.
    return JSON.parse(readFileSync(file, 'utf8')) as DemoTimes;
  } catch {
    return {};
  }
}

function storeTimes(options: Options, seconds: Readonly<Record<string, number>>): void {
  const times = readTimes();
  const key = timeKey(options);
  const next = { ...times, [key]: { ...times[key], ...seconds } };
  storeBase(timesFile(), `${JSON.stringify(next, null, 2)}\n`);
}

interface TimedRow {
  readonly results: DemoResult[];
  readonly seconds: Record<string, number>;
}

async function timedSweep(
  options: Options,
  role: RoleSweep,
  ids: readonly string[],
): Promise<TimedRow> {
  const results: DemoResult[] = [];
  const seconds: Record<string, number> = {};
  for (const id of options.soloist ? [SOLOIST_FILE] : ids) {
    const started = performance.now();
    results.push(
      ...(await sweepDemos(options.soloist ? options : { ...options, demos: [id] }, role)),
    );
    seconds[id] = (performance.now() - started) / 1000;
  }
  return { results, seconds };
}

function rowTime(
  ids: readonly string[],
  known: Readonly<Record<string, number>>,
): { readonly seconds: number; readonly known: number } | null {
  const times = Object.values(known);
  if (times.length === 0) {
    return null;
  }
  const mean = times.reduce((sum, t) => sum + t, 0) / times.length;
  const own = ids.filter((id) => known[id] !== undefined);
  return { seconds: ids.reduce((sum, id) => sum + (known[id] ?? mean), 0), known: own.length };
}

function planLines(
  options: Options,
  ids: readonly string[],
  cached: number | null,
  known: Readonly<Record<string, number>>,
): string[] {
  const demos = options.soloist ? [SOLOIST_FILE] : ids;
  const scene = options.soloist
    ? 'the scene of the soloist'
    : `${ids.length} demo${ids.length === 1 ? '' : 's'} with the role (${ids.join(', ')})`;
  const rows = options.variants.length - (cached === null ? 0 : 1);
  const fromCache = cached === null ? '' : ', and the tree row comes from the cache';
  const count = `${rows} row${rows === 1 ? '' : 's'}`;
  const lines = [`Sweep of the ${options.role.role}: ${scene}, ${count} to sweep${fromCache}.`];
  const last = rowTime(demos, known);
  const row = cached ?? last?.seconds ?? null;
  if (row === null) {
    lines.push('No time of this sweep is known yet. The time of the first row gives it.');
    return lines;
  }
  const source =
    cached === null
      ? `from the last rows of this sweep, with a time for ${last?.known ?? 0} of ${demos.length} demos`
      : 'from the tree row of the cache';
  const seconds = rows * row;
  const total = seconds < 120 ? `${seconds.toFixed(0)} s` : `${(seconds / 60).toFixed(1)} minutes`;
  lines.push(`Estimated time: about ${total}: ${count} of ${row.toFixed(1)} s, ${source}.`);
  return lines;
}

function overText(pair: PairDepth, goal: number): string {
  if (pair.samples === undefined || pair.over === undefined || !Number.isFinite(goal)) {
    return '';
  }
  const share = ((100 * pair.over) / Math.max(1, pair.samples)).toFixed(1);
  return `; ${pair.over} of ${pair.samples} samples over ${(goal * 100).toFixed(1)} cm (${share}%)`;
}

function phaseText(phase: PairPhase | undefined): string {
  if (!phase) {
    return '';
  }
  const next =
    phase.next === null ? 'after the last note' : `next note in ${phase.next.toFixed(2)} s`;
  const lift = phase.lift === null ? '' : `, lift ${(phase.lift * 100).toFixed(1)} cm`;
  return `; ${next}${lift}`;
}

function printDetails(role: RoleSweep, results: readonly DemoResult[], goal: number | null): void {
  for (const { demo, sets, targets, reached } of results) {
    console.log(`  ${demo}`);
    for (const { name, pairs, gaps } of sets) {
      for (const pair of pairs) {
        const limit = depthLimit(role, pair, name);
        const mark = pair.depth > limit.depth ? ' OVER' : '';
        const text = `limit ${(limit.depth * 100).toFixed(1)} cm${mark}`;
        const over = overText(pair, goal ?? limit.depth);
        console.log(`    ${name}: ${pairText(pair)}${phaseText(pair.phase)}; ${text}${over}`);
      }
      for (const gap of gaps) {
        console.log(`    ${name}: gap of the ${gapText(gap)}`);
      }
    }
    for (const { side, error, song } of targets) {
      console.log(
        `    target ${side}: ${(error * 1000).toFixed(2)} mm at song ${song.toFixed(2)} s`,
      );
    }
    if (reached.samples > 0) {
      console.log(`    targets: ${reachText(reached)}`);
    }
  }
}

function printTable(rows: readonly SweepRow[]): void {
  const columns = new Map<string, number[]>();
  const places = new Map<string, string[]>();
  const gapColumns = new Set<string>();
  const add = (column: string, row: number, value: number, at: string): void => {
    const values = columns.get(column) ?? rows.map(() => 0);
    const where = places.get(column) ?? rows.map(() => '-');
    if (value > (values[row] ?? 0)) {
      values[row] = value;
      where[row] = at;
    }
    columns.set(column, values);
    places.set(column, where);
  };
  const addGap = (column: string, row: number, value: number, at: string): void => {
    const values = columns.get(column) ?? rows.map(() => Infinity);
    const where = places.get(column) ?? rows.map(() => '-');
    if (value < (values[row] ?? Infinity)) {
      values[row] = value;
      where[row] = at;
    }
    columns.set(column, values);
    places.set(column, where);
    gapColumns.add(column);
  };
  for (const [row, { results }] of rows.entries()) {
    for (const { demo, sets, targets } of results) {
      for (const { name, pairs, gaps } of sets) {
        for (const pair of pairs) {
          const at = sampleAt(demo, name, pair);
          add(`${name} ${pair.part}>${pair.into} cm`, row, pair.depth * 100, at);
        }
        for (const gap of gaps) {
          const at = sampleAt(demo, name, gap);
          addGap(`${name} ${gap.part}~${gap.into} gap cm`, row, gap.gap * 100, at);
        }
      }
      for (const { side, error, song } of targets) {
        add(`target ${side} mm`, row, error * 1000, sampleAt(demo, 'play', { song, wall: 0 }));
      }
    }
  }
  for (const [column, values] of columns) {
    if (!gapColumns.has(column) && values.every((v) => v < 0.05)) {
      columns.delete(column);
    }
  }
  const reaches = rows.map(({ results }) => joinReach(results));
  if (reaches.some((reach) => reach.samples > 0)) {
    columns.set(
      `targets within ${TARGET_REACH * 1000} mm %`,
      reaches.map((reach) => (100 * reach.within) / Math.max(1, reach.samples)),
    );
  }
  const header = ['variant', ...columns.keys()];
  console.log(`| ${header.join(' | ')} |`);
  console.log(`|${header.map(() => '---').join('|')}|`);
  for (const [row, { variant }] of rows.entries()) {
    const cells = [...columns.values()].map((values) => (values[row] ?? 0).toFixed(1));
    console.log(`| ${variant || 'tree'} | ${cells.join(' | ')} |`);
  }
  const placed = [...columns.keys()].filter((column) => places.has(column));
  if (placed.length > 0) {
    console.log('\nThe demo and the time of the sample of each value of the table:');
    console.log(`| variant | ${placed.join(' | ')} |`);
    console.log(`|---|${placed.map(() => '---').join('|')}|`);
    for (const [row, { variant }] of rows.entries()) {
      const cells = placed.map((column) => places.get(column)?.[row] ?? '-');
      console.log(`| ${variant || 'tree'} | ${cells.join(' | ')} |`);
    }
  }
  printOverTable(rows);
}

export function sampleAt(
  demo: string,
  set: string,
  sample: { readonly song: number; readonly wall: number },
): string {
  const id = demo.split(' ')[0] ?? demo;
  return set === 'play'
    ? `${id} ${sample.song.toFixed(2)} s`
    : `${id} wall ${sample.wall.toFixed(2)} s`;
}

function printOverTable(rows: readonly SweepRow[]): void {
  const columns = new Map<string, { samples: number; over: number }[]>();
  for (const [row, { results }] of rows.entries()) {
    for (const { sets } of results) {
      for (const { name, pairs } of sets) {
        for (const { part, into, samples, over } of pairs) {
          if (samples === undefined || over === undefined) {
            continue;
          }
          const column = `${name} ${part}>${into} %`;
          const values = columns.get(column) ?? rows.map(() => ({ samples: 0, over: 0 }));
          const cell = values[row];
          if (cell) {
            cell.samples += samples;
            cell.over += over;
          }
          columns.set(column, values);
        }
      }
    }
  }
  for (const [column, values] of columns) {
    if (values.every((cell) => cell.over === 0)) {
      columns.delete(column);
    }
  }
  if (columns.size === 0) {
    return;
  }
  const header = ['variant', ...columns.keys()];
  console.log('\nThe share of the samples over the goal of each pair (the limit, or --goal):');
  console.log(`| ${header.join(' | ')} |`);
  console.log(`|${header.map(() => '---').join('|')}|`);
  for (const [row, { variant }] of rows.entries()) {
    const cells = [...columns.values()].map((values) => {
      const cell = values[row];
      return cell && cell.samples > 0 ? ((100 * cell.over) / cell.samples).toFixed(1) : '-';
    });
    console.log(`| ${variant || 'tree'} | ${cells.join(' | ')} |`);
  }
}

const ARM_BONES: ReadonlySet<BoneName> = new Set([
  'upperArmL',
  'upperArmR',
  'forearmL',
  'forearmR',
  'handL',
  'handR',
  'fingersL',
  'fingersR',
]);

export function perBoneRole(role: RoleSweep): RoleSweep {
  const split = (part: SweepPart): boolean =>
    part.bones.length > 1 && part.bones.every((bone) => ARM_BONES.has(bone));
  const parts = role.parts.flatMap((part): SweepPart[] =>
    split(part)
      ? part.bones.map((bone) => Object.assign({}, part, { name: bone, bones: [bone] }))
      : [part],
  );
  const accepted = role.accepted.flatMap((entry): AcceptedDepth[] => {
    const group = role.parts.find((part) => part.name === entry.part);
    return group && split(group)
      ? group.bones.map((bone) => Object.assign({}, entry, { part: bone }))
      : [entry];
  });
  return { ...role, parts, accepted };
}

function roleOf(options: Options): RoleSweep {
  const { role, bones, into } = options;
  const obstacles = role.obstacles.filter((o) => !into || into.includes(o.name));
  if (options.perBone) {
    return { ...perBoneRole(role), obstacles };
  }
  if (!bones) {
    return { ...role, obstacles };
  }
  const holder = (bone: BoneName): string | undefined =>
    role.parts.find((part) => part.bones.includes(bone))?.name;
  return {
    ...role,
    parts: bones.map((bone) => ({ name: bone, bones: [bone] })),
    obstacles,
    accepted: role.accepted.flatMap((entry) =>
      bones
        .filter((bone) => holder(bone) === entry.part)
        .map((bone): AcceptedDepth => ({
          part: bone,
          into: entry.into,
          samples: entry.samples,
          depth: entry.depth,
          reason: entry.reason,
        })),
    ),
  };
}

interface SweepRow {
  readonly variant: string;
  readonly seconds: number;
  readonly results: readonly DemoResult[];
}

export type StoredDepth = Omit<PhasedDepth, 'along'> & {
  readonly along: number | null;
};

type StoredGap = Omit<PairGap, 'gap'> & {
  readonly gap: number | null;
};

export type StoredResult = Omit<DemoResult, 'sets' | 'reached'> & {
  readonly reached?: TargetReach;
  readonly sets: readonly (Omit<SetResult, 'pairs' | 'gaps'> & {
    readonly pairs: readonly StoredDepth[];
    readonly gaps: readonly StoredGap[];
  })[];
};

interface StoredRows {
  readonly rows: readonly (Omit<SweepRow, 'results'> & {
    readonly results: readonly StoredResult[];
  })[];
}

/** A change of the format takes the next version. */
export const ROWS_FORMAT = 5;

/**
 * The oldest version that {@link ROWS_FORMAT} only adds fields to (`ProbeFormat.since` of
 * `tools/site/src/ref-tree.ts`): a compare with `--base` reads a text of each version from it to
 * {@link ROWS_FORMAT}. A change of a field sets it to the new version.
 */
const ROWS_SINCE = 1;

export function rowsJson(rows: readonly SweepRow[]): string {
  return JSON.stringify({ version: ROWS_FORMAT, since: ROWS_SINCE, rows });
}

export function readRows(text: string): SweepRow[] {
  // SAFETY: the text comes from rowsJson() of this tool, in the probe of a commit or of the
  // working tree.
  const stored = JSON.parse(text) as StoredRows;
  return stored.rows.map((row) => ({
    variant: row.variant,
    seconds: row.seconds,
    results: row.results.map(restoreResult),
  }));
}

export function restoreDepth(stored: StoredDepth): PhasedDepth {
  let base: PairDepth = {
    part: stored.part,
    into: stored.into,
    depth: stored.depth,
    song: stored.song,
    wall: stored.wall,
    bone: stored.bone,
    along: stored.along ?? Number.NaN,
  };
  if (stored.partPlace !== undefined) {
    base = { ...base, partPlace: stored.partPlace };
  }
  if (stored.intoPlace !== undefined) {
    base = { ...base, intoPlace: stored.intoPlace };
  }
  const depth: PhasedDepth = stored.phase ? { ...base, phase: stored.phase } : base;
  if (stored.samples === undefined || stored.over === undefined) {
    return depth;
  }
  return { ...depth, samples: stored.samples, over: stored.over };
}

function restoreGap(stored: StoredGap): PairGap {
  return {
    part: stored.part,
    into: stored.into,
    gap: stored.gap ?? Infinity,
    song: stored.song,
    wall: stored.wall,
    bone: stored.bone,
  };
}

export function restoreResult(stored: StoredResult): DemoResult {
  return {
    demo: stored.demo,
    species: stored.species,
    headHeight: stored.headHeight,
    targets: stored.targets,
    reached: stored.reached ?? NO_TARGETS,
    sets: stored.sets.map((set) => ({
      name: set.name,
      pairs: set.pairs.map(restoreDepth),
      gaps: set.gaps.map(restoreGap),
    })),
  };
}

export const DEPTH_STEP = 0.001;

interface SpeciesDepth {
  readonly species: string;
  readonly set: string;
  readonly pair: string;
  readonly depth: number;
  readonly headHeight: number;
  readonly at: string;
}

function speciesDepths(results: readonly DemoResult[]): Map<string, SpeciesDepth> {
  const deepest = new Map<string, SpeciesDepth>();
  for (const { demo, species, headHeight, sets } of results) {
    const name = species ?? 'unknown';
    for (const { name: set, pairs } of sets) {
      for (const { part, into, depth, song, wall } of pairs) {
        const pair = `${part} in ${into}`;
        const key = `${name}\t${set}\t${pair}`;
        const best = deepest.get(key);
        if (!best || depth > best.depth) {
          const at = sampleAt(demo, set, { song, wall });
          deepest.set(key, { species: name, set, pair, depth, headHeight, at });
        }
      }
    }
  }
  return deepest;
}

export function compareDepths(
  label: string,
  base: readonly DemoResult[],
  tree: readonly DemoResult[],
): string[] {
  const before = speciesDepths(base);
  const after = speciesDepths(tree);
  const keys = [...new Set([...after.keys(), ...before.keys()])];
  const species = [...new Set(keys.map((key) => key.split('\t')[0] ?? ''))];
  const heights = species.map((name) => {
    const of = (depths: Map<string, SpeciesDepth>): string => {
      const found = [...depths.values()].find((d) => d.species === name);
      return found ? `${found.headHeight.toFixed(3)} m` : '-';
    };
    return `${name} ${of(before)} -> ${of(after)}`;
  });

  const cm = (d: SpeciesDepth | undefined): string => (d ? (d.depth * 100).toFixed(1) : '-');
  const inH = (d: SpeciesDepth | undefined): string =>
    d ? (d.depth / d.headHeight).toFixed(3) : '-';
  const lines = [
    `H of each body, ${label} -> working tree: ${heights.join(', ')}`,
    `| Species | Set | Pair | ${label} cm | ${label} H | tree cm | tree H | Mark | tree at |`,
    '|---|---|---|---:|---:|---:|---:|---|---|',
  ];
  for (const name of species) {
    for (const key of keys.filter((k) => k.startsWith(`${name}\t`))) {
      const a = before.get(key);
      const b = after.get(key);
      const any = b ?? a;
      if (!any || Math.max(a?.depth ?? 0, b?.depth ?? 0) < DEPTH_STEP / 2) {
        continue;
      }
      const grows =
        a && b && b.depth / b.headHeight - a.depth / a.headHeight > DEPTH_STEP / b.headHeight;
      lines.push(
        `| ${name} | ${any.set} | ${any.pair} | ${cm(a)} | ${inH(a)} | ${cm(b)} | ${inH(b)} | ${grows ? 'GROWS' : ''} | ${b?.at ?? '-'} |`,
      );
    }
  }
  return lines;
}

function treeRowCache(options: Options): string | null {
  if (options.variants.length < 2 || process.env[PROBE_NO_CACHE] === '1') {
    return null;
  }
  const args = withoutOptions(
    absoluteMidi(process.argv.slice(2)),
    ['--set', '--json', '--base'],
    ['--long'],
  );
  return treeCacheFile('pose-depth.ts', [String(ROWS_FORMAT), ...args]);
}

/** The rule runs in a child process, because the imports of its module come back to this module. */
function setRoleHolds(role: RoleSweep, variant: string): ReturnType<typeof setHolds> {
  if (!role.recast) {
    return setHolds(variant);
  }
  const script = join(import.meta.dirname, 'recast-scale.ts');
  const args = [script, role.role, variant];
  return setHolds(execFileSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8' }).trim());
}

async function sweepRows(options: Options, role: RoleSweep): Promise<SweepRow[]> {
  const rows: SweepRow[] = [];
  const cache = treeRowCache(options);
  const cached = cache && existsSync(cache) ? readRows(readFileSync(cache, 'utf8'))[0] : undefined;
  const ids = options.soloist
    ? []
    : (await roleDemos(options.demos, options.midi, role)).map((demo) => demo.id);
  for (const variant of options.variants) {
    if (variant === '' && cached) {
      rows.push(cached);
      console.log(`tree: cached (${basename(cache ?? '', '.json').slice(5, 17)})`);
      console.log(`tree (${cached.seconds.toFixed(1)} s when swept):`);
      printDetails(role, cached.results, options.goal);
      continue;
    }
    const { undo, text } = setRoleHolds(role, variant);
    const started = performance.now();
    let timed: TimedRow;
    try {
      timed = await timedSweep(options, role, ids);
    } finally {
      undo();
    }
    const seconds = (performance.now() - started) / 1000;
    const { results } = timed;
    storeTimes(options, timed.seconds);
    rows.push({ variant: text, seconds, results });
    if (variant === '' && cache) {
      storeBase(cache, rowsJson([{ variant: text, seconds, results }]));
    }
    console.log(`${text || 'tree'} (${seconds.toFixed(1)} s):`);
    printDetails(role, results, options.goal);
  }
  return rows;
}

export const SWEEP_ROLE_TABLE: Omit<RefRole, 'name'> = {
  module: 'packages/core/src/pose/test-sweep-roles.ts',
  table: 'SWEEP_ROLES',
};

async function compareRef(
  role: RoleSweep,
  ref: string,
  goal: number | null,
  glb: string | null,
): Promise<void> {
  const label = `${ref} (${shortHash(ref)})`;
  const args = withoutOptions(absoluteMidi(process.argv.slice(2)), ['--base', '--glb']);
  const started = performance.now();
  const texts = await probeBeside(
    ref,
    'pose-depth.ts',
    {
      base: withoutOptions(args, ['--set', '--goal'], ['--gaps', '--long']),
      tree: glb === null ? args : [...args, '--glb', glb],
    },
    { prefix: 'pose-depth-', role: { ...SWEEP_ROLE_TABLE, name: role.role }, cache: true },
  );
  const [base] = readRows(texts.base);
  const rows = readRows(texts.tree);
  console.log(
    `Sweeps of ${label} and of the working tree: ${((performance.now() - started) / 1000).toFixed(1)} s.`,
  );
  for (const { variant, seconds, results } of rows) {
    console.log(`${variant || 'tree'} (${seconds.toFixed(1)} s):`);
    printDetails(role, results, goal);
  }
  printTable(rows);
  for (const { variant, results } of rows) {
    console.log(`\nThe depths of ${label} and of the working tree with ${variant || 'no change'}:`);
    console.log(compareDepths(label, base?.results ?? [], results).join('\n'));
  }
}

async function printPlan(options: Options, role: RoleSweep): Promise<void> {
  const ids = options.soloist
    ? []
    : (await roleDemos(options.demos, options.midi, role)).map((demo) => demo.id);
  const cache = options.base === null ? treeRowCache(options) : null;
  const cached = cache && existsSync(cache) ? readRows(readFileSync(cache, 'utf8'))[0] : undefined;
  const known = readTimes()[timeKey(options)] ?? {};
  console.log(planLines(options, ids, cached ? cached.seconds : null, known).join('\n'));
}

/**
 * The child sweeps the tree row each time, because a cache by tree does not know the file ({@link
 * PROBE_NO_CACHE}).
 */
async function sweepGlb(options: Options, glb: string, args: readonly string[]): Promise<number> {
  const source = findRole(options.role.role);
  if (!source) {
    throw new Error(`The ${options.role.role} has no body, so --glb does not apply.`);
  }
  return withGlbBody(roleAnimal(source), glb, (dir) =>
    runTool(dir, 'pose-depth.ts', args, { ...process.env, [PROBE_NO_CACHE]: '1' }),
  );
}

async function main(): Promise<void> {
  const { glb, rest } = takeGlb(process.argv.slice(2));
  const options = parseOptions(rest);
  if (glb && options.base === null) {
    process.exitCode = await sweepGlb(options, glb, rest);
    return;
  }
  if (options.where) {
    const undo = setRoleHolds(options.role, options.variants[1] ?? '').undo;
    try {
      console.log(
        whereLines(
          options.role,
          options.where,
          await roleDemos([options.where.demo], [], options.role),
        ).join('\n'),
      );
    } finally {
      undo();
    }
    return;
  }
  const role = roleOf(options);
  await printPlan(options, role);
  if (options.base !== null) {
    await compareRef(role, options.base, options.goal, glb);
    return;
  }
  const rows = await sweepRows(options, role);
  printTable(rows);
  if (options.json !== null) {
    writeFileSync(options.json, rowsJson(rows));
  }
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
