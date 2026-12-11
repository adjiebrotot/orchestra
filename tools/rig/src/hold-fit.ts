/**
 * Fits the hold of a role of a body in one run (`docs/agents/rigging.md`, "Holds and reach"): for
 * the base and for each variant of `--set`, it gives the folds of `pnpm fold-probe` with the most
 * folded faces of one rest sample by side, the deepest point of each sample set of the sweep of
 * `pnpm pose-depth` with the note-target errors, and, for a violin role, the reach of `pnpm
 * hold-reach`. For a role that holds its instrument against its body, it gives the deepest point
 * of the instrument in the body. For a wind role with a paw that leaves its grip in the rest pose
 * (`WindHold.restFreeL`), it gives the gap of that paw to the body in the rest and the reach share
 * of its rest place. It prints one table with one row for each variant. The source files do not
 * change.
 *
 * `--grid '<path>=<a>:<b>:<step>'` adds the variants of a range of values, and several `--grid`
 * options give the product of their ranges. With `--set`, the grids go on top of each variant of
 * `--set`, and the run has no row of a `--set` variant alone. The limit is {@link GRID_LIMIT}
 * variants. A run with a grid sorts the rows of the variants by the play folds, then by the
 * deepest point. With `--faces <n>`, the faces that fold most in the base and in the best variant
 * follow the table, as `pnpm fold-probe --faces` writes them. `--faces-of <face>[,<face>]...` adds
 * a column for each named face with the share of the play samples in which it folds
 * (`tools/rig/src/face-shares.ts`). Each row also names the {@link TOP_FOLDS} faces that fold in
 * the most samples, with the mark `new` at a face that folds in no sample of the base row of the
 * working tree ({@link topFolds}).
 *
 * With `--base <ref>`, the commit and the working tree run at the same time, each in a child
 * process. The table then starts with the row of the commit, and one compare of the deepest points
 * in the H of each body follows for each variant.
 *
 * `--sets <set>[,<set>]...` takes only the named sample sets of {@link FIT_SETS}, such as
 * `--sets lift,rest,lower` for the rest mode: the run then skips the play samples of the folds and
 * of the sweep, which take most of its time.
 *
 * A run with the rest set gives the lap rest of a seated role with a lap rest ({@link hasLapRest}):
 * the gap of the lower end of the instrument to the skin of the thighs, and for a violin role the
 * tilt of the violin, the place of the left palm on it, the upright bow at the right side, and the
 * place of the right elbow (`tools/rig/src/lap-rest.ts`). A wind role gives the spare reach of
 * each grip in the play and in the rest (`spareRow()` of `pnpm hold-reach`).
 *
 * `--technique <technique>` counts only the play samples of the folds, the turns, and the sweep in
 * which the last note of the seat of the player has the technique, such as `pizzicato`
 * ({@link techniqueFilter}). The note targets and the lap rest count all samples.
 *
 * `--scan` scans variants of the rest of a role with a lap rest or a wind hold in a part of the
 * time: for each variant, it builds only the rig of one seated player again, and measures one rest
 * sample at the wall time `SCAN_WALL` of `tools/rig/src/lap-rest.ts`, or one sample at each wall
 * time of `--walls` ({@link scanHolds}). It goes with `--set`, `--grid` (up to
 * {@link SCAN_GRID_LIMIT} variants), and `--demo`.
 *
 * `--glb <file>` fits the hold on the body that the export makes from another GLB file, such as a
 * GLB file of `pnpm rig-export --out`: the tool runs again in a child process, in a copy of the
 * source with the module of the file (`withGlbBody()` of `tools/rig/src/glb-swap.ts`). It goes with
 * each option except `--base`.
 *
 * Usage: pnpm hold-fit <role> [--set <path>=<value>[;<path>=<value>]...]...
 * [--grid <path>=<a>:<b>:<step>]... [--sets <set>[,<set>]...] [--demo <id>|all]...
 * [--midi <path>]... [--step <seconds>] [--faces <n>] [--base <ref>] [--json <file>] [--glb <file>], or pnpm hold-fit
 * <role> --scan [--walls <seconds>[,<seconds>]...] [--set <changes>]... [--grid <grid>]...
 * [--demo <id>|all]... [--midi <path>]... [--glb <file>]
 *
 * Each `--midi <path>` adds a MIDI file of the user to the run as one more `--demo`.
 */
import { writeFileSync } from 'node:fs';

import { Matrix4, Quaternion, Vector3 } from 'three';

import {
  FOLD_ROLES,
  FOLD_ROLE_TABLE,
  SAMPLE_SETS,
  faceLines,
  findRole,
  homeBody,
  meanTurn,
  probeFolds,
  roleAnimal,
  roleBodies,
  roleScene,
  splitText,
  turnAngle,
} from './fold-probe.ts';
import type {
  FoldCount,
  FoldReport,
  FoldVisit,
  PlayFilter,
  RoleSource,
  SampleSet,
  SideSplit,
} from './fold-probe.ts';
import { faceList, faceShares, foldShareText } from './face-shares.ts';
import { runTool, takeGlb, withGlbBody } from './glb-swap.ts';
import type { FaceShare } from './face-shares.ts';
import {
  freeRestReach,
  holdReach,
  rangeTexts,
  reachShare,
  ruleSize,
  spareRow,
} from './hold-reach.ts';
import type { ChinInstrument, GripSpare, HoldReach } from './hold-reach.ts';
import { setHolds } from './hold-sets.ts';
import { PAW_PLACES, SCAN_WALL, lapWorsts, probeLaps, scanRest, scanSamples } from './lap-rest.ts';
import type { LapWorst, LapWorsts, ScanSample } from './lap-rest.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { absoluteMidi, midiPath, probeDemos, userDemoFile } from './probe-demos.ts';
import {
  TARGET_REACH,
  compareDepths,
  joinReach,
  restoreDepth,
  restoreResult,
  sampleAt,
  sweepDemos,
} from './pose-depth.ts';
import type { DemoResult, GapsOf, StoredDepth, StoredResult } from './pose-depth.ts';
import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import type { Side } from '@pawchestra/core/models/body-format.ts';
import { probeBeside, shortHash, withoutOptions } from '@pawchestra/site/ref-tree.ts';
import { twistAngle } from '@pawchestra/core/models/body-rig.ts';
import type { BodyRig } from '@pawchestra/core/models/body-rig.ts';
import type { Quat } from '@pawchestra/core/models/tuples.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import type { Technique } from '@pawchestra/core/score/types.ts';
import {
  INSTRUMENT_PART,
  SWEEP_ROLES,
  recastSweep,
} from '@pawchestra/core/pose/test-sweep-roles.ts';
import {
  BODY_OBSTACLE,
  PAW_PARTS,
  depthLimit,
  pairText,
} from '@pawchestra/core/pose/test-sweep.ts';
import type { PairDepth, RoleSweep } from '@pawchestra/core/pose/test-sweep.ts';
import { isInFamily } from '@pawchestra/core/pose/family.ts';
import { windHoldOf } from '@pawchestra/core/pose/winds.ts';
import type { WindInstrument } from '@pawchestra/core/pose/winds.ts';

/**
 * One variant of `fox-violinist` over all 14 demos takes about 173 s. A role with none of these
 * demos takes its one demo with the most notes of the role ({@link chooseDemos}), and `--demo all`
 * takes all demos of the role.
 */
export const FIT_DEMOS: readonly string[] = [
  'bach-bwv1050',
  'beethoven-8',
  'boulanger-matin',
  'mozart-k525',
];

export const FIT_STEP = 1;

const PLAY_FOLD_GOAL = 0.01;

const TOP_FOLDS = 5;

export const GRID_LIMIT = 40;

const SCAN_GRID_LIMIT = 1000;

const FIT_SETS = ['play', 'lift', 'rest', 'lower'] as const;

type FitSet = (typeof FIT_SETS)[number];

const LAP_GAP_GOAL = 0.02;

const END_DEPTH_GOAL = 0.01;

const HELD_DEPTH_GOAL = 0.01;

const TILT_GOAL = 15;

const FROG_GAP_GOAL = 0.03;

const FROG_DEPTH_GOAL = 0.01;

const BOW_DEPTH_GOAL = 0.005;

/**
 * The elbow hangs below the shoulder, as the elbows of the seated violinist of the reference image.
 */
const ELBOW_RISE_GOAL = 0;

const ELBOW_BACK_GOAL = 0.05;

const ELBOW_OUT_GOAL = 0.08;

const UPPER_ARM_GOAL = 35;

const LEG_RESTS: ReadonlySet<string> = new Set(['flute@fox-tan', 'clarinet@wolf']);

const USAGE = `Usage: pnpm hold-fit <${[...FOLD_ROLES.keys()].join(' | ')} | <role>@<species>> [--set <path>=<value>[;<path>=<value>]...]... [--grid <path>=<a>:<b>:<step>]... [--sets <${FIT_SETS.join(' | ')}>[,<set>]...] [--demo <id>|all]... [--midi <path>]... [--step <seconds>] [--faces <n>] [--faces-of <face>[,<face>]...] [--technique <normal | pizzicato | tremolo>] [--base <ref>] [--json <file>] [--glb <file>]
       pnpm hold-fit <role> --scan [--walls <seconds>[,<seconds>]...] [--set <changes>]... [--grid <path>=<a>:<b>:<step>]... [--demo <id>|all]... [--midi <path>]... [--glb <file>]`;

function isFitSet(name: string): name is FitSet {
  return FIT_SETS.some((set) => set === name);
}

function parseSets(value: string): FitSet[] {
  const names = value
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name !== '');
  const unknown = names.filter((name) => !isFitSet(name));
  if (names.length === 0 || unknown.length > 0) {
    throw new Error(
      `The option --sets takes the names ${FIT_SETS.join(', ')}, and "${value}" has ${unknown.length > 0 ? unknown.join(', ') : 'none'}.`,
    );
  }
  return FIT_SETS.filter((set) => names.includes(set));
}

/** A value with the unit `deg` is an angle in degrees, as in `--set`. */
export function gridChanges(grid: string): string[] {
  const equals = grid.indexOf('=');
  const parts = grid.slice(equals + 1).split(':');
  if (equals < 1 || parts.length !== 3) {
    throw new Error(`The grid "${grid}" is not <path>=<a>:<b>:<step>.`);
  }
  const path = grid.slice(0, equals);
  const degrees = parts.map((part) => part.endsWith('deg'));
  if (degrees.some((d) => d !== degrees[0])) {
    throw new Error(`The numbers of the grid "${grid}" all have the unit deg, or none has it.`);
  }
  const unit = degrees[0] ? 'deg' : '';
  const [a = Number.NaN, b = Number.NaN, step = Number.NaN] = parts.map((part) =>
    part.trim() === '' ? Number.NaN : Number(unit ? part.slice(0, -3) : part),
  );
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(step)) {
    throw new Error(`The grid "${grid}" has a value that is not a number.`);
  }
  if (!(step > 0)) {
    throw new Error(`The step of the grid "${grid}" must be above 0.`);
  }

  const count = Math.floor(Math.abs(b - a) / step + 1e-9) + 1;
  const direction = b < a ? -1 : 1;
  return Array.from({ length: count }, (...[, i]) => {
    const value = Number((a + direction * i * step).toFixed(9));
    return `${path}=${value}${unit}`;
  });
}

/**
 * The changes of a grid come after the changes of its base, so a grid of a path that the base
 * changes too wins.
 */
export function gridVariants(
  grids: readonly string[],
  bases: readonly string[] = [''],
  limit: number = GRID_LIMIT,
): string[] {
  if (grids.length === 0) {
    return [];
  }
  const ranges = grids.map(gridChanges);
  const product = ranges.reduce((count, range) => count * range.length, 1);
  const total = product * bases.length;
  if (total > limit) {
    const sizes = ranges.map((range) => range.length).join(' × ');
    const on =
      bases.length > 1 ? ` on each of ${bases.length} --set variants, ${total} in all,` : '';
    throw new Error(
      `The grids give ${sizes} = ${product} variants${on} more than the limit of ${limit}.`,
    );
  }
  return bases.flatMap((base) =>
    ranges
      .reduce<string[]>(
        (variants, range) => variants.flatMap((variant) => range.map((c) => `${variant};${c}`)),
        [base],
      )
      .map((variant) => (base === '' ? variant.slice(1) : variant)),
  );
}

const TECHNIQUES = ['normal', 'pizzicato', 'tremolo'] as const satisfies readonly Technique[];

export function techniqueOf(value: string): Technique {
  const found = TECHNIQUES.find((technique) => technique === value);
  if (!found) {
    throw new Error(
      `The option --technique takes one of ${TECHNIQUES.join(', ')}, and not "${value}".`,
    );
  }
  return found;
}

/** The conductor and the samples before the first note do not count. */
function techniqueFilter(technique: Technique): PlayFilter {
  const seen = new WeakMap<TestScene, Map<number, { starts: number[]; techniques: Technique[] }>>();
  return (scene, player, song) => {
    const seat = player === null ? null : (scene.layout.players[player]?.cast.seatIndex ?? null);
    if (seat === null) {
      return false;
    }
    const seats =
      seen.get(scene) ?? new Map<number, { starts: number[]; techniques: Technique[] }>();
    seen.set(scene, seats);
    let notes = seats.get(seat);
    if (!notes) {
      const own = scene.score.notes
        .filter((note) => note.seatIndex === seat)
        .toSorted((a, b) => a.startSec - b.startSec);
      notes = {
        starts: own.map((note) => note.startSec),
        techniques: own.map((note) => note.technique),
      };
      seats.set(seat, notes);
    }
    let low = 0;
    let high = notes.starts.length;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if ((notes.starts[middle] ?? 0) <= song) {
        low = middle + 1;
      } else {
        high = middle;
      }
    }
    return low > 0 && notes.techniques[low - 1] === technique;
  };
}

interface FitOptions {
  readonly name: string;
  readonly role: RoleSource;
  readonly variants: readonly string[];
  readonly grids: readonly string[];
  readonly gridBases: number;
  readonly faces: number;
  readonly facesOf: readonly number[];
  readonly demos: readonly string[];
  readonly midi: readonly string[];
  readonly step: number;
  readonly sets: readonly FitSet[];
  readonly json: string | null;
  readonly base: string | null;
  readonly scan: boolean;
  readonly walls: readonly number[];
  readonly technique: Technique | null;
}

const SCAN_REFUSES: readonly string[] = [
  '--base',
  '--json',
  '--faces',
  '--faces-of',
  '--sets',
  '--step',
  '--technique',
];

function parseWalls(value: string): number[] {
  const walls = value.split(',').map((text) => (text.trim() === '' ? Number.NaN : Number(text)));
  if (walls.length === 0 || walls.some((wall) => !Number.isFinite(wall) || wall < 0)) {
    throw new Error(`The option --walls takes wall times of 0 s or more, and "${value}" has none.`);
  }
  return walls;
}

export function parseFitOptions(args: readonly string[]): FitOptions {
  const [name = '', ...rest] = args;
  const role = findRole(name);
  if (!role) {
    throw new Error(USAGE);
  }
  const sets: string[] = [];
  const grids: string[] = [];
  const demos: string[] = [];
  const midi: string[] = [];
  const given = new Set<string>();
  let step = FIT_STEP;
  let samples: readonly FitSet[] = FIT_SETS;
  let faces = 0;
  const facesOf: number[] = [];
  let json: string | null = null;
  let base: string | null = null;
  let scan = false;
  let walls: readonly number[] | null = null;
  let technique: Technique | null = null;
  for (let i = 0; i < rest.length; i++) {
    const option = rest[i] ?? '';
    given.add(option);
    if (option === '--scan') {
      scan = true;
      continue;
    }
    const value = rest[i + 1];
    if (value === undefined) {
      throw new Error(`The option "${option}" has no value.\n${USAGE}`);
    }
    i++;
    switch (option) {
      case '--set':
        sets.push(value);
        break;
      case '--grid':
        grids.push(value);
        break;
      case '--sets':
        samples = parseSets(value);
        break;
      case '--faces':
        faces = Number(value);
        if (!Number.isInteger(faces) || faces < 1) {
          throw new Error('The option --faces takes a whole number of faces above 0.');
        }
        break;
      case '--faces-of':
        facesOf.push(...faceList(value, '--faces-of'));
        break;
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--midi':
        midi.push(midiPath(value));
        demos.push(userDemoFile(value).replace(/\.mid$/, ''));
        break;
      case '--json':
        json = value;
        break;
      case '--base':
        base = value;
        break;
      case '--step':
        step = Number(value);
        if (!(step > 0)) {
          throw new Error('The step must be a number of seconds above 0.');
        }
        break;
      case '--walls':
        walls = parseWalls(value);
        break;
      case '--technique':
        technique = techniqueOf(value);
        break;
      default:
        throw new Error(`The option "${option}" is not known.\n${USAGE}`);
    }
  }
  const refused = SCAN_REFUSES.filter((option) => given.has(option));
  if (scan && refused.length > 0) {
    throw new Error(`The option --scan goes with none of ${refused.join(', ')}.\n${USAGE}`);
  }
  if (!scan && walls !== null) {
    throw new Error(`The option --walls needs --scan.\n${USAGE}`);
  }
  const bases = sets.length > 0 ? sets : [''];
  const limit = scan ? SCAN_GRID_LIMIT : GRID_LIMIT;
  const variants = ['', ...(grids.length > 0 ? gridVariants(grids, bases, limit) : sets)];
  for (const variant of variants) {
    setHolds(variant).undo();
  }
  if (base !== null && json !== null) {
    throw new Error(`The options --base and --json do not go together.\n${USAGE}`);
  }
  if (base !== null && technique !== null) {
    throw new Error(
      `The option --technique goes with no --base, because the hold-fit of the commit does not know it.\n${USAGE}`,
    );
  }
  return {
    name,
    role,
    variants,
    grids,
    gridBases: bases.length,
    faces,
    facesOf,
    demos,
    midi,
    step,
    sets: samples,
    json,
    base,
    scan,
    walls: walls ?? [SCAN_WALL],
    technique,
  };
}

/**
 * The violinist sweep holds the rabbits and the red foxes, so the fold role `fox-violinist` sweeps
 * only the red foxes. A new role of both tables thus needs no entry here. A recast role
 * (`findRole()`) takes the body of its species (`recastSweep()`).
 */
export function fitSweep(
  role: RoleSource,
  scene: TestScene,
  sets: readonly FitSet[] = FIT_SETS,
): RoleSweep | null {
  const models = new Set(roleBodies(role, scene).map((body) => body.model));
  const sweep = Object.values(SWEEP_ROLES).find((candidate) =>
    candidate.players(scene).some((player) => models.has(player.model)),
  );
  if (!sweep) {
    return null;
  }
  const cast =
    role.kind === 'player' && role.recast
      ? recastSweep(sweep, role.recast, homeBody(role.recast.species))
      : sweep;
  return {
    ...cast,
    sampleSets: (other) =>
      sweep.sampleSets(other).filter((set) => sets.some((name) => name === set.name)),
    players: (other) => {
      const own = new Set(roleBodies(role, other).map((body) => body.model));
      return cast.players(other).filter((player) => own.has(player.model));
    },
  };
}

interface HeldSplit {
  readonly held: SetWorst | null;
  readonly results: DemoResult[];
}

/**
 * A real player touches the instrument with the body, and the instrument goes no deeper than the
 * limit of the part (`INSTRUMENT_PART` of `packages/core/src/pose/test-sweep-roles.ts`,
 * `depthLimit()`).
 */
export function splitHeld(role: RoleSweep, results: readonly DemoResult[]): HeldSplit {
  let held: SetWorst | null = null;
  const kept = results.map((result): DemoResult => ({
    demo: result.demo,
    species: result.species,
    headHeight: result.headHeight,
    reached: result.reached,
    sets: result.sets.map((set) => {
      for (const pair of set.pairs) {
        if (pair.part !== INSTRUMENT_PART.name || pair.into !== BODY_OBSTACLE) {
          continue;
        }
        if (!held || pair.depth > held.pair.depth) {
          const limit = depthLimit(role, pair, set.name).depth;
          held = { set: set.name, demo: result.demo, pair, limit };
        }
      }
      return {
        name: set.name,
        pairs: set.pairs.filter((pair) => pair.part !== INSTRUMENT_PART.name),
        gaps: set.gaps,
      };
    }),
    targets: result.targets,
  }));
  return { held, results: kept };
}

interface PawGap {
  readonly paw: string;
  readonly gap: number;
  readonly demo: string;
}

export function restGaps(results: readonly DemoResult[]): PawGap[] {
  const gaps = new Map<string, PawGap>();
  for (const { demo, sets } of results) {
    for (const gap of sets.find((set) => set.name === 'rest')?.gaps ?? []) {
      const known = gaps.get(gap.part);
      if (Number.isFinite(gap.gap) && gap.into === BODY_OBSTACLE && gap.gap >= (known?.gap ?? -1)) {
        gaps.set(gap.part, { paw: gap.part, gap: gap.gap, demo });
      }
    }
  }
  return [...gaps.values()];
}

export function freeGaps(role: RoleSource): GapsOf {
  const wind = windOf(role);
  const free = wind && windHoldOf(wind.species, wind.instrument).restFreeL ? ['paw L'] : [];
  const pairs = PAW_PARTS.filter((part) => free.includes(part.name)).map((part) => ({
    part,
    into: BODY_OBSTACLE,
  }));
  return (set, player) => (set === 'rest' && player.model.support !== 'stand' ? pairs : []);
}

interface FreeShare {
  readonly side: 'L' | 'R';
  readonly share: number | null;
}

interface SetWorst {
  readonly set: string;
  readonly demo: string;
  readonly pair: PairDepth;
  readonly limit: number;
}

/**
 * The pair with the largest depth less its limit (`depthLimit()`), so that a pair over its limit
 * always shows.
 */
export function worstPairs(role: RoleSweep, results: readonly DemoResult[]): SetWorst[] {
  const worst = new Map<string, SetWorst>();
  for (const { demo, sets } of results) {
    for (const { name, pairs } of sets) {
      for (const pair of pairs) {
        const limit = depthLimit(role, pair, name).depth;
        const best = worst.get(name);
        if (!best || pair.depth - limit > best.pair.depth - best.limit) {
          worst.set(name, { set: name, demo, pair, limit });
        }
      }
    }
  }
  return [...worst.values()];
}

type FoldShare = Readonly<Pick<FoldCount, 'samples' | 'withFold'>>;

/**
 * The rest folds in each sample on `main`, so the share of the samples cannot show a change of the
 * rest, and the faces can. A run with no rest set has no rest sample.
 */
type RestFolds = Readonly<Pick<FoldCount, 'samples' | 'most' | 'split'>>;

interface FoldShares {
  readonly play: FoldShare;
  readonly lift: FoldShare;
  readonly rest: RestFolds;
}

export function foldShares(report: FoldReport): FoldShares {
  const { play, lift, rest } = report.sets;
  return {
    play: { samples: play.samples, withFold: play.withFold },
    lift: { samples: lift.samples, withFold: lift.withFold },
    rest: { samples: rest.samples, most: rest.most, split: { ...rest.split } },
  };
}

function reportShares(report: FoldReport, faces: readonly number[]): FaceShare[] {
  const { rest, play, lift } = report.sets;
  return faceShares(
    { rest: rest.samples, play: play.samples, lift: lift.samples },
    (face) => ({
      rest: rest.byFace.get(face) ?? 0,
      play: play.byFace.get(face) ?? 0,
      lift: lift.byFace.get(face) ?? 0,
    }),
    faces,
  );
}

interface TopFold {
  readonly face: number;
  readonly share: number;
  readonly isNew: boolean;
}

export function foldedFaces(report: FoldReport): Set<number> {
  return new Set(SAMPLE_SETS.flatMap((set) => [...report.sets[set].byFace.keys()]));
}

export function topFolds(
  report: FoldReport,
  base: ReadonlySet<number>,
  count: number = TOP_FOLDS,
): TopFold[] {
  const totals = new Map<number, number>();
  let samples = 0;
  for (const set of SAMPLE_SETS) {
    samples += report.sets[set].samples;
    for (const [face, n] of report.sets[set].byFace) {
      totals.set(face, (totals.get(face) ?? 0) + n);
    }
  }
  return [...totals]
    .toSorted((x, y) => y[1] - x[1] || x[0] - y[0])
    .slice(0, count)
    .map(([face, n]) => ({ face, share: n / Math.max(1, samples), isNew: !base.has(face) }));
}

function topFoldsText(folds: readonly TopFold[]): string {
  if (folds.length === 0) {
    return 'none';
  }
  return folds
    .map(({ face, share, isNew }) => `${face} ${(100 * share).toFixed(1)}%${isNew ? ' new' : ''}`)
    .join(', ');
}

export interface FitRow {
  readonly variant: string;
  readonly folds: FoldShares;
  readonly depths: readonly SetWorst[];
  readonly reach: HoldReach | null;
  readonly seconds: number;
  readonly results: readonly DemoResult[];
  readonly faces: readonly string[];
  readonly facesOf: readonly FaceShare[];
  readonly topFolds: readonly TopFold[];
  readonly held: SetWorst | null;
  readonly gaps: readonly PawGap[];
  readonly free: readonly FreeShare[];
  readonly lap: LapWorsts | null;
  readonly turns: ArmTurns | null;
  readonly spare: GripSpares | null;
}

type GripSpares = Readonly<Record<'L' | 'R', GripSpare>>;

interface ArmAngles {
  readonly upper: number;
  readonly paw: number;
  /** From -180 to 180, or none in a text before the format version 14. */
  readonly twist?: number;
  readonly swing?: number;
}

interface ArmTurns {
  readonly set: SampleSet;
  readonly L: ArmAngles;
  readonly R: ArmAngles;
}

type TurnSamples = Map<SampleSet, { readonly upper: Quat[]; readonly paw: Quat[] }[]>;

interface ArmTurnProbe {
  readonly visit: FoldVisit;
  readonly turns: () => ArmTurns | null;
}

interface PawAngles {
  readonly paw: number;
  readonly twist: number;
  readonly swing: number;
}

export function pawAngles(turn: Quat, axis: Vector3): PawAngles {
  const q = new Quaternion(...turn);
  const twist = twistAngle(q, axis);
  const swing = q.clone().multiply(new Quaternion().setFromAxisAngle(axis, -twist));
  return {
    paw: turnAngle(turn, [0, 0, 0, 1]),
    twist: (twist * 180) / Math.PI,
    swing: turnAngle([swing.x, swing.y, swing.z, swing.w], [0, 0, 0, 1]),
  };
}

function forearmAxis(rig: BodyRig, side: 'L' | 'R'): Vector3 {
  const { heads } = rig.body;
  return new Vector3(...heads[`hand_${side}`])
    .sub(new Vector3(...heads[`forearm_${side}`]))
    .normalize();
}

interface ArmKeys {
  readonly upper: Quat;
  readonly wrist: Quat;
}

function armKeys(matrices: ArrayLike<number>, side: Side): ArmKeys {
  const m = new Matrix4();
  const turnOf = (name: string): Quaternion => {
    const at = BODY_BONES.findIndex((bone) => bone === name) * 16;
    return new Quaternion().setFromRotationMatrix(
      m.fromArray(Array.from({ length: 16 }, (...[, k]) => matrices[at + k] ?? 0)),
    );
  };
  const chest = turnOf('chest').invert();
  const upper = turnOf(`upper_arm_${side}`);
  const fore = turnOf(`forearm_${side}`);
  const hand = turnOf(`hand_${side}`);
  const tuple = (q: Quaternion): Quat => [q.x, q.y, q.z, q.w];
  return {
    upper: tuple(chest.clone().multiply(upper)),
    wrist: tuple(fore.clone().invert().multiply(hand)),
  };
}

/**
 * The mean turns of the play show an upper arm that a hold twists, such as elbows out and level,
 * and a paw that twists on its forearm, such as a mallet grip.
 */
export function armTurns(): ArmTurnProbe {
  const samples: TurnSamples = new Map();
  let axes: Readonly<Record<'L' | 'R', Vector3>> | null = null;
  const visit: FoldVisit = (...[rig, bodyPose, , , set]) => {
    axes ??= { L: forearmAxis(rig, 'L'), R: forearmAxis(rig, 'R') };
    const sides = samples.get(set) ?? [
      { upper: [], paw: [] },
      { upper: [], paw: [] },
    ];
    for (const [k, side] of (['L', 'R'] as const).entries()) {
      const keys = armKeys(bodyPose.matrices, side);
      sides[k]?.upper.push(keys.upper);
      sides[k]?.paw.push(keys.wrist);
    }
    samples.set(set, sides);
  };
  const turns = (): ArmTurns | null => {
    const set = samples.has('play') ? 'play' : [...samples.keys()][0];
    const sides = set === undefined ? undefined : samples.get(set);
    if (set === undefined || !sides) {
      return null;
    }
    const angle = (list: readonly Quat[]): number =>
      turnAngle(meanTurn(list) ?? [0, 0, 0, 1], [0, 0, 0, 1]);
    const [left, right] = sides.map((side, k): ArmAngles => {
      const axis = axes?.[k === 0 ? 'L' : 'R'];
      const upper = angle(side.upper);
      if (!axis) {
        return { upper, paw: angle(side.paw) };
      }
      const { paw, twist, swing } = pawAngles(meanTurn(side.paw) ?? [0, 0, 0, 1], axis);
      return { upper, paw, twist, swing };
    });
    return left && right ? { set, L: left, R: right } : null;
  };
  return { visit, turns };
}

type StoredWorst = Omit<SetWorst, 'pair' | 'limit'> & {
  readonly pair: StoredDepth;
  readonly limit: number | null;
};

type StoredLapWorst = Omit<LapWorst, 'value'> & {
  readonly value: number | null;
};

type AddedLaps = 'elbowRise' | 'elbowBack' | 'elbowOut' | 'upperArm';

type StoredLaps = {
  readonly [K in Exclude<keyof LapWorsts, AddedLaps>]: null extends LapWorsts[K]
    ? StoredLapWorst | null
    : StoredLapWorst;
} & {
  readonly [K in AddedLaps]?: StoredLapWorst | null;
};

interface StoredFit {
  readonly demos: readonly string[];
  readonly rows: readonly (Omit<
    FitRow,
    'depths' | 'results' | 'held' | 'lap' | 'turns' | 'facesOf' | 'topFolds' | 'spare'
  > & {
    readonly facesOf?: readonly FaceShare[];
    readonly topFolds?: readonly TopFold[];
    readonly lap: StoredLaps | null;
    readonly turns?: ArmTurns | null;
    readonly spare?: GripSpares | null;
    readonly depths: readonly StoredWorst[];
    readonly held: StoredWorst | null;
    readonly results: readonly StoredResult[];
  })[];
}

interface FitRun {
  readonly demos: readonly string[];
  readonly rows: readonly FitRow[];
}

/**
 * A change of the format takes the next version. The history of the versions is in the log of this
 * file.
 */
export const FIT_FORMAT = 14;

/**
 * The oldest version that {@link FIT_FORMAT} only adds fields to (`ProbeFormat.since` of
 * `tools/site/src/ref-tree.ts`), so that a compare with `--base` reads a text of each version from
 * it to {@link FIT_FORMAT}. A change of a field sets it to the new version.
 */
const FIT_SINCE = 6;

export function fitJson(run: FitRun): string {
  return JSON.stringify({ version: FIT_FORMAT, since: FIT_SINCE, ...run });
}

export function readFit(text: string): FitRun {
  // SAFETY: the text comes from fitJson() of this tool, in the probe of a commit or of the
  // working tree.
  const stored = JSON.parse(text) as StoredFit;
  const restore = (worst: StoredWorst): SetWorst => ({
    set: worst.set,
    demo: worst.demo,
    pair: restoreDepth(worst.pair),
    limit: worst.limit ?? Infinity,
  });
  return {
    demos: stored.demos,
    rows: stored.rows.map((row) => ({
      variant: row.variant,
      folds: row.folds,
      depths: row.depths.map(restore),
      reach: row.reach,
      seconds: row.seconds,
      results: row.results.map(restoreResult),
      faces: row.faces,
      facesOf: row.facesOf ?? [],
      topFolds: row.topFolds ?? [],
      held: row.held ? restore(row.held) : null,
      gaps: row.gaps,
      free: row.free,
      lap: row.lap ? restoreLaps(row.lap) : null,
      turns: row.turns ?? null,
      spare: row.spare ?? null,
    })),
  };
}

function restoreLaps(stored: StoredLaps): LapWorsts {
  const one = (worst: StoredLapWorst): LapWorst => ({ ...worst, value: worst.value ?? Infinity });
  const maybe = (worst: StoredLapWorst | null): LapWorst | null => (worst ? one(worst) : null);
  return {
    endGap: one(stored.endGap),
    endDepth: one(stored.endDepth),
    heldDepth: one(stored.heldDepth),
    tilt: maybe(stored.tilt),
    pawPlace: maybe(stored.pawPlace),
    bowTilt: maybe(stored.bowTilt),
    frogGap: maybe(stored.frogGap),
    frogDepth: maybe(stored.frogDepth),
    bowBody: maybe(stored.bowBody),
    bowArms: maybe(stored.bowArms),
    elbowRise: maybe(stored.elbowRise ?? null),
    elbowBack: maybe(stored.elbowBack ?? null),
    elbowOut: maybe(stored.elbowOut ?? null),
    upperArm: maybe(stored.upperArm ?? null),
  };
}

function foldCell(folds: FoldShares, set: 'play' | 'lift', goal: number | null): string {
  const { withFold, samples } = folds[set];
  if (samples === 0) {
    return '-';
  }
  const share = withFold / samples;
  const mark = goal !== null && share > goal ? ' OVER' : '';
  return `${(100 * share).toFixed(1)}% (${withFold}/${samples})${mark}`;
}

function lapCell(worst: LapWorst | null | undefined, goal: number | null): string {
  if (!worst) {
    return '-';
  }
  return `${(worst.value * 100).toFixed(1)}${goal !== null && worst.value > goal ? ' OVER' : ''}`;
}

function tiltCell(worst: LapWorst | null | undefined, goal: number = TILT_GOAL): string {
  if (!worst) {
    return '-';
  }
  return `${worst.value.toFixed(0)}${worst.value > goal ? ' OVER' : ''}`;
}

function placeCell(worst: LapWorst | null | undefined): string {
  if (!worst) {
    return '-';
  }
  const out = worst.value < PAW_PLACES[0] || worst.value > PAW_PLACES[1];
  return `${worst.value.toFixed(2)}${out ? ' OVER' : ''}`;
}

function lapCells(lap: LapWorsts | null, bow: boolean): string[] {
  if (!lap) {
    return ['-', ...(bow ? ['-', '-', '-', '-', '-', '-', '-', '-', '-', '-', '-'] : [])];
  }
  const violin = lap.bowTilt !== null;
  const end = `${lapCell(lap.endGap, LAP_GAP_GOAL)} (${lapCell(lap.endDepth, violin ? END_DEPTH_GOAL : null)})`;
  if (!bow) {
    return [end];
  }
  const frog = lap.frogGap
    ? `${lapCell(lap.frogGap, FROG_GAP_GOAL)} (${lapCell(lap.frogDepth, FROG_DEPTH_GOAL)})`
    : '-';
  return [
    end,
    lapCell(lap.heldDepth, HELD_DEPTH_GOAL),
    tiltCell(lap.tilt),
    placeCell(lap.pawPlace),
    tiltCell(lap.bowTilt),
    frog,
    lapCell(lap.bowBody, BOW_DEPTH_GOAL),
    lapCell(lap.bowArms, BOW_DEPTH_GOAL),
    lapCell(lap.elbowRise, ELBOW_RISE_GOAL),
    lapCell(lap.elbowBack, ELBOW_BACK_GOAL),
    lapCell(lap.elbowOut, ELBOW_OUT_GOAL),
    tiltCell(lap.upperArm, UPPER_ARM_GOAL),
  ];
}

function lapHeader(bow: boolean): string[] {
  return [
    'Rest end gap cm (in body)',
    ...(bow
      ? [
          'Rest violin in body cm',
          'Rest violin tilt °',
          'Rest paw L place',
          'Rest bow tilt °',
          'Rest frog gap cm (in body)',
          'Rest bow in body cm',
          'Rest bow in arms cm',
          'Rest elbow R rise cm',
          'Rest elbow R back cm',
          'Rest elbow R out cm',
          'Rest upper arm R °',
        ]
      : []),
  ];
}

const SPARE_HEADER: readonly string[] = ['Spare L cm play / rest', 'Spare R cm play / rest'];

function spareCells(spare: GripSpares | null): string[] {
  const cm = (value: number | null): string => {
    if (value === null) {
      return 'free';
    }
    return `${(value * 100).toFixed(1)}${value < 0 ? ' MISS' : ''}`;
  };
  return (['L', 'R'] as const).map((side) =>
    spare ? `${cm(spare[side].play)} / ${cm(spare[side].rest)}` : '-',
  );
}

function spareMisses(spare: GripSpares | null): number {
  if (!spare) {
    return 0;
  }
  const values = [spare.L.play, spare.L.rest, spare.R.play, spare.R.rest];
  return values.filter((value) => value !== null && value < 0).length;
}

export function fitTable(rows: readonly FitRow[]): string[] {
  const sets = [...new Set(rows.flatMap((row) => row.depths.map((d) => d.set)))];
  const violin = rows.some((row) => row.reach);
  const held = rows.some((row) => row.held);
  const paws = [...new Set(rows.flatMap((row) => row.gaps.map((gap) => gap.paw)))];
  const sides = [...new Set(rows.flatMap((row) => row.free.map((free) => free.side)))];
  const lap = rows.some((row) => row.lap);
  const bow = rows.some((row) => row.lap?.bowTilt);
  const grips = rows.some((row) => row.spare);
  const reaches = rows.map((row) => joinReach(row.results));
  const targets = reaches.some((reached) => reached.samples > 0);
  const turnSet = rows.find((row) => row.turns)?.turns?.set;
  const named = rows.find((row) => row.facesOf.length > 0)?.facesOf.map(({ face }) => face) ?? [];
  const header = [
    'Variant',
    'Play folds',
    'Lift folds',
    'Rest faces (by side)',
    ...named.map((face) => `Face ${face} play`),
    ...sets.map((set) => `${set} depth cm (limit)`),
    ...(targets ? [`Note targets: worst mm (within ${TARGET_REACH * 1000} mm)`] : []),
    ...(turnSet ? [`${turnSet} turns: upper arm, paw (twist, swing) L / R`] : []),
    ...(held ? ['Instrument in body cm'] : []),
    ...(grips ? SPARE_HEADER : []),
    ...paws.map((paw) => `Rest gap ${paw} cm`),
    ...sides.map((side) => `Rest reach ${side}`),
    ...(lap ? lapHeader(bow) : []),
    ...(violin ? ['Rule scale', 'Violin m', 'stopRange', 'bowRange'] : []),
  ];
  const lines = [`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`];
  for (const [k, row] of rows.entries()) {
    const reached = reaches[k];
    const targetCell =
      reached && reached.samples > 0
        ? `${(reached.worst * 1000).toFixed(1)} (${((100 * reached.within) / reached.samples).toFixed(1)}%)`
        : '-';
    const turns = row.turns;
    const angles = (arm: ArmAngles): string => {
      const parts =
        arm.twist === undefined || arm.swing === undefined
          ? ''
          : ` (${arm.twist.toFixed(0)}°, ${arm.swing.toFixed(0)}°)`;
      return `${arm.upper.toFixed(0)}°, ${arm.paw.toFixed(0)}°${parts}`;
    };
    const turnCell = turns ? `${angles(turns.L)} / ${angles(turns.R)}` : '-';
    const depths = sets.map((set) => {
      const worst = row.depths.find((d) => d.set === set);
      if (!worst) {
        return '-';
      }
      const { pair, limit } = worst;
      const mark = pair.depth > limit ? ' OVER' : '';
      return `${(pair.depth * 100).toFixed(1)} ${pair.part}>${pair.into} (${(limit * 100).toFixed(1)})${mark}`;
    });
    const heldMark = row.held && row.held.pair.depth > row.held.limit ? ' OVER' : '';
    const heldCell = row.held
      ? `${(row.held.pair.depth * 100).toFixed(1)} ${row.held.set}${heldMark}`
      : '-';
    const gapCells = paws.map((paw) => {
      const gap = row.gaps.find((g) => g.paw === paw);
      return gap ? (gap.gap * 100).toFixed(1) : '-';
    });
    const reachCells = sides.map((side) => {
      const free = row.free.find((f) => f.side === side);
      if (!free) {
        return '-';
      }
      return free.share === null
        ? 'hangs'
        : `${free.share.toFixed(3)}${free.share > 1 ? ' OVER' : ''}`;
    });
    const reach = row.reach;
    const rule = reach ? ruleSize(reach) : null;
    const ranges = reach ? rangeTexts(reach) : null;
    const cells = [
      row.variant || 'base',
      foldCell(row.folds, 'play', PLAY_FOLD_GOAL),
      foldCell(row.folds, 'lift', null),
      row.folds.rest.samples > 0
        ? `${row.folds.rest.most} (${splitText(row.folds.rest.split)})`
        : '-',
      ...named.map((face) => {
        const share = row.facesOf.find((f) => f.face === face);
        return share ? foldShareText(share.shares.play) : '-';
      }),
      ...depths,
      ...(targets ? [targetCell] : []),
      ...(turnSet ? [turnCell] : []),
      ...(held ? [heldCell] : []),
      ...(grips ? spareCells(row.spare) : []),
      ...gapCells,
      ...reachCells,
      ...(lap ? lapCells(row.lap, bow) : []),
      ...(violin
        ? [
            rule ? rule.scale.toFixed(3) : 'none',
            reach ? reach.length.toFixed(3) : '-',
            ranges?.stop ?? '-',
            ranges?.bow ?? '-',
          ]
        : []),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

function placeTable(rows: readonly FitRow[]): string[] {
  const sets = [...new Set(rows.flatMap((row) => row.depths.map((d) => d.set)))];
  const held = rows.some((row) => row.held);
  if (sets.length === 0 && !held) {
    return [];
  }
  const header = [
    'Variant',
    ...sets.map((set) => `${set} deepest at`),
    ...(held ? ['Instrument in body at'] : []),
  ];
  const lines = [
    '',
    'The demo and the time of each deepest point of the table:',
    `| ${header.join(' | ')} |`,
    `|${header.map(() => '---').join('|')}|`,
  ];
  for (const row of rows) {
    const cells = sets.map((set) => {
      const worst = row.depths.find((d) => d.set === set);
      return worst ? sampleAt(worst.demo, set, worst.pair) : '-';
    });
    const heldCell = row.held ? sampleAt(row.held.demo, row.held.set, row.held.pair) : '-';
    lines.push(`| ${[row.variant || 'base', ...cells, ...(held ? [heldCell] : [])].join(' | ')} |`);
  }
  return lines;
}

export interface ScanRow {
  readonly variant: string;
  readonly sample: string;
  readonly folds: SideSplit;
  readonly lap: LapWorsts | null;
  readonly held: number;
  readonly spare: GripSpares | null;
}

function scanMisses(row: ScanRow, bow: boolean): number {
  const lap = row.lap ? lapCells(row.lap, bow).filter((cell) => cell.includes('OVER')).length : 0;
  return lap + spareMisses(row.spare);
}

function scanTable(rows: readonly ScanRow[]): string[] {
  const samples = new Set(rows.map((row) => row.sample)).size > 1;
  const bow = rows.some((row) => row.lap?.bowTilt);
  const grips = rows.some((row) => row.spare);
  const lap = !grips || rows.some((row) => row.lap);
  const header = [
    'Variant',
    ...(samples ? ['Sample'] : []),
    'Rest faces (by side)',
    'Goals missed',
    ...(grips ? ['Rest instrument in body cm', ...SPARE_HEADER] : []),
    ...(lap ? lapHeader(bow) : []),
  ];
  const lines = [`| ${header.join(' | ')} |`, `|${header.map(() => '---').join('|')}|`];
  for (const row of rows) {
    const { L, R, other } = row.folds;
    const cells = [
      row.variant || 'base',
      ...(samples ? [row.sample] : []),
      `${L + R + other} (${splitText(row.folds)})`,
      String(scanMisses(row, bow)),
      ...(grips ? [(row.held * 100).toFixed(1), ...spareCells(row.spare)] : []),
      ...(lap ? lapCells(row.lap, bow) : []),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

function sortScanRows(rows: readonly ScanRow[]): ScanRow[] {
  const bow = rows.some((row) => row.lap?.bowTilt);
  const groups = new Map<string, ScanRow[]>();
  for (const row of rows) {
    const group = groups.get(row.variant) ?? [];
    group.push(row);
    groups.set(row.variant, group);
  }
  const sum = (group: readonly ScanRow[], value: (row: ScanRow) => number): number =>
    group.reduce((total, row) => total + value(row), 0);
  const misses = (group: readonly ScanRow[]): number => sum(group, (row) => scanMisses(row, bow));
  const folds = (group: readonly ScanRow[]): number =>
    sum(group, (row) => row.folds.L + row.folds.R + row.folds.other);
  const [base, ...variants] = [...groups.values()];
  return [
    ...(base ?? []),
    ...variants.toSorted((a, b) => misses(a) - misses(b) || folds(a) - folds(b)).flat(),
  ];
}

export function sortFitRows(rows: readonly FitRow[]): FitRow[] {
  const [base, ...variants] = rows;
  const share = (row: FitRow): number =>
    row.folds.play.withFold / Math.max(1, row.folds.play.samples);
  const margin = (row: FitRow): number =>
    row.depths.length > 0 ? Math.max(...row.depths.map((d) => d.pair.depth - d.limit)) : 0;
  return [
    ...(base ? [base] : []),
    ...variants.toSorted((a, b) => share(a) - share(b) || margin(a) - margin(b)),
  ];
}

export function faceSections(
  base: FitRow | undefined,
  baseName: string,
  rows: readonly FitRow[],
): string[] {
  const [own] = rows;
  const best = sortFitRows(rows)[1];
  const sections: [string, FitRow | undefined][] = [[baseName, base]];
  if (own !== base) {
    sections.push(['the working tree', own]);
  }
  sections.push([`the best variant, ${best?.variant ?? ''}`, best]);
  const lines: string[] = [];
  for (const [name, row] of sections) {
    if (row && row.faces.length > 0) {
      lines.push('', `Faces of ${name}:`, '', ...row.faces);
    }
  }
  return lines;
}

function gridText(
  grids: readonly string[],
  bases: number,
  limit: number = GRID_LIMIT,
  order = 'the play folds, then by the deepest point',
): string {
  if (grids.length === 0) {
    return '';
  }
  const counts = grids.map((grid) => gridChanges(grid).length);
  const total = counts.reduce((product, n) => product * n, 1);
  const on = bases > 1 ? ` on top of each of ${bases} --set variants, ${total * bases} in all` : '';
  return `Grids: ${counts.join(' × ')} = ${total} variants${on} (the limit is ${limit}), sorted by ${order}.`;
}

function chinOf(
  role: RoleSource,
): { readonly species: SpeciesId; readonly instrument: ChinInstrument } | null {
  if (role.kind !== 'player' || (role.instrument !== 'violin' && role.instrument !== 'viola')) {
    return null;
  }
  const [species] = role.species;
  return species ? { species, instrument: role.instrument } : null;
}

function windOf(
  role: RoleSource,
): { readonly species: SpeciesId; readonly instrument: WindInstrument } | null {
  if (role.kind !== 'player' || !isInFamily(role.instrument, ['woodwind', 'brass'])) {
    return null;
  }
  const [species] = role.species;
  return species ? { species, instrument: role.instrument } : null;
}

function hasLapRest(role: RoleSource): boolean {
  const wind = windOf(role);
  return chinOf(role) !== null || (!!wind && LEG_RESTS.has(`${wind.instrument}@${wind.species}`));
}

function freeShares(role: RoleSource): FreeShare[] {
  const wind = windOf(role);
  if (!wind) {
    return [];
  }
  return freeRestReach(wind.species, wind.instrument, 'chair').map((reach) => ({
    side: reach.side,
    share: reachShare(reach),
  }));
}

function windSpare(role: RoleSource): GripSpares | null {
  const wind = windOf(role);
  return wind ? spareRow('', wind.species, wind.instrument, 'chair').spare : null;
}

function roleNotes(role: RoleSource, scene: TestScene): number {
  if (role.kind === 'conductor') {
    return scene.plan.beats.length;
  }
  const players = new Set(
    scene.layout.players
      .filter(
        ({ cast }) => cast.instrument === role.instrument && role.species.includes(cast.species),
      )
      .map(({ cast }) => `${cast.seatIndex}:${cast.player}`),
  );
  return scene.score.notes.filter((note) => players.has(`${note.seatIndex}:${note.player}`)).length;
}

export function chooseDemos(
  asked: readonly string[],
  withRole: readonly string[],
  notes: ReadonlyMap<string, number>,
): string[] {
  if (asked.includes('all')) {
    return [...withRole];
  }
  if (asked.length > 0) {
    return withRole.filter((id) => asked.includes(id));
  }
  const fit = withRole.filter((id) => FIT_DEMOS.includes(id));
  if (fit.length > 0) {
    return fit;
  }
  const most = withRole.reduce<string | null>(
    (best, id) => (best === null || (notes.get(id) ?? 0) > (notes.get(best) ?? 0) ? id : best),
    null,
  );
  return most === null ? [] : [most];
}

async function fitDemos(
  options: FitOptions,
): Promise<{ readonly demos: DemoFile[]; readonly first: TestScene }> {
  const all = await probeDemos(options.midi);
  const unknown = options.demos.filter(
    (name) => name !== 'all' && !all.some((demo) => demo.id === name),
  );
  if (unknown.length > 0) {
    throw new Error(`No demo has the name ${unknown.join(', ')}.`);
  }
  const scenes = new Map<string, TestScene>();
  const notes = new Map<string, number>();
  for (const demo of all) {
    const scene = roleScene(options.role, demo.bytes);
    if (roleBodies(options.role, scene).length > 0) {
      scenes.set(demo.id, scene);
      notes.set(demo.id, roleNotes(options.role, scene));
    }
  }
  const missing = options.demos.filter((name) => name !== 'all' && !scenes.has(name));
  if (missing.length > 0) {
    throw new Error(`The demos ${missing.join(', ')} have no body of the ${options.name}.`);
  }
  const ids = chooseDemos(options.demos, [...scenes.keys()], notes);
  const first = scenes.get(ids[0] ?? '');
  if (!first) {
    throw new Error(`No demo has the role ${options.name}.`);
  }
  return { demos: all.filter((demo) => ids.includes(demo.id)), first };
}

function cmText(value: number): string {
  return `${(value * 100).toFixed(1)} cm`;
}

function printRow(row: FitRow): void {
  console.log(`${row.variant || 'base'} (${row.seconds.toFixed(1)} s):`);
  console.log(`  faces that fold most: ${topFoldsText(row.topFolds)}`);
  for (const { set, demo, pair } of row.depths) {
    console.log(`  ${set}: ${pairText(pair)}, ${demo}`);
  }
  if (row.held) {
    console.log(`  ${row.held.set}: ${pairText(row.held.pair)}, ${row.held.demo}`);
  }
  for (const { paw, gap, demo } of row.gaps) {
    console.log(`  rest: ${paw} to body: ${(gap * 100).toFixed(1)} cm, ${demo}`);
  }
  const lap = row.lap;
  if (!lap) {
    return;
  }
  const lines: [string, LapWorst | null, (value: number) => string][] = [
    ['lower end to the skin', lap.endGap, cmText],
    ['lower end in the body', lap.endDepth, cmText],
    ['instrument in the body', lap.heldDepth, cmText],
    ['tilt of the instrument', lap.tilt, (v) => `${v.toFixed(1)}°`],
    ['place of the left palm', lap.pawPlace, (v) => v.toFixed(2)],
    ['tilt of the bow', lap.bowTilt, (v) => `${v.toFixed(1)}°`],
    ['frog end to the right thigh', lap.frogGap, cmText],
    ['frog end in the body', lap.frogDepth, cmText],
    ['bow in the body', lap.bowBody, cmText],
    ['bow in the arms', lap.bowArms, cmText],
    ['right elbow above the shoulder', lap.elbowRise, cmText],
    ['right elbow behind the back', lap.elbowBack, cmText],
    ['right elbow out from the side', lap.elbowOut, cmText],
    ['right upper arm from the vertical', lap.upperArm, (v) => `${v.toFixed(1)}°`],
  ];
  for (const [name, worst, text] of lines) {
    if (worst) {
      console.log(`  rest: ${name}: ${text(worst.value)}, ${worst.sample}`);
    }
  }
}

async function compareFit(options: FitOptions, ref: string): Promise<void> {
  const label = `${ref} (${shortHash(ref)})`;
  const args = withoutOptions(absoluteMidi(process.argv.slice(2)), ['--base']);
  if (options.demos.length === 0) {
    // The hold-fit of an older commit takes all demos of a role that no demo of FIT_DEMOS has, so
    // the one demo with the most notes goes to both children by name.
    const ids = (await fitDemos(options)).demos.map((demo) => demo.id);
    if (!ids.some((id) => FIT_DEMOS.includes(id))) {
      args.push(...ids.flatMap((id) => ['--demo', id]));
    }
  }
  const started = performance.now();
  const texts = await probeBeside(
    ref,
    'hold-fit.ts',
    { base: withoutOptions(args, ['--set', '--grid', '--faces-of']), tree: args },
    {
      prefix: 'hold-fit-',
      role: { ...FOLD_ROLE_TABLE, name: options.name },
      cache: true,
    },
  );
  const base = readFit(texts.base);
  const tree = readFit(texts.tree);
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(`Hold fit of the ${options.name} on ${label} and on the working tree: ${seconds} s.`);
  console.log(`Demos of ${label}: ${base.demos.join(', ')}`);
  console.log(`Demos of the working tree: ${tree.demos.join(', ')}`);
  if (options.sets.length < FIT_SETS.length) {
    console.log(`Sample sets: ${options.sets.join(', ')}.`);
  }
  const grid = gridText(options.grids, options.gridBases);
  if (grid) {
    console.log(grid);
  }
  const [first] = base.rows;
  const rows = options.grids.length > 0 ? sortFitRows(tree.rows) : [...tree.rows];
  for (const row of rows) {
    printRow(row);
  }
  const shown = [...(first ? [{ ...first, variant: label }] : []), ...rows];
  console.log(['', ...fitTable(shown), ...placeTable(shown)].join('\n'));
  if (options.faces > 0) {
    console.log(faceSections(first, label, tree.rows).join('\n'));
  }
  for (const { variant, results } of rows) {
    console.log(`\nThe depths of ${label} and of the working tree with ${variant || 'no change'}:`);
    console.log(compareDepths(label, first?.results ?? [], results).join('\n'));
  }
}

function scanSamplesOf(options: FitOptions, demos: readonly DemoFile[]): ScanSample[] {
  if (options.demos.length > 0) {
    return scanSamples(options.role, demos, options.walls);
  }
  for (const demo of demos) {
    const samples = scanSamples(options.role, [demo], options.walls);
    if (samples.length > 0) {
      return samples;
    }
  }
  throw new Error(`No demo of the run has a seated body of the ${options.name}.`);
}

async function scanHolds(options: FitOptions): Promise<void> {
  const laps = hasLapRest(options.role);
  if (!laps && !windOf(options.role)) {
    throw new Error(
      `The scan measures the lap rest or a wind hold, and the ${options.name} has neither: only a violin, a viola, or a wind hold of LEG_RESTS has a lap rest.`,
    );
  }
  const started = performance.now();
  const { demos, first } = await fitDemos(options);
  const body = fitSweep(options.role, first, ['rest'])?.obstacles.find(
    (obstacle) => obstacle.name === BODY_OBSTACLE,
  );
  if (!body) {
    throw new Error(`The ${options.name} has no sweep with the obstacle ${BODY_OBSTACLE}.`);
  }
  const samples = scanSamplesOf(options, demos);
  console.log(
    `Hold scan of the ${options.name}: ${laps ? 'the lap rest' : 'the instrument in the body, the spare reach of the grips,'} and the folded faces by side of ${samples.length} rest sample${samples.length > 1 ? 's' : ''}. Each variant builds only the rig of the player again.`,
  );
  for (const { sample } of samples) {
    console.log(`Rest sample: ${sample}`);
  }
  const grid = gridText(
    options.grids,
    options.gridBases,
    SCAN_GRID_LIMIT,
    'the goals missed, then by the folded faces',
  );
  if (grid) {
    console.log(grid);
  }

  const scanned = performance.now();
  const rows: ScanRow[] = [];
  for (const variant of options.variants) {
    const { undo, text } = setHolds(variant);
    try {
      const spare = windSpare(options.role);
      for (const sample of samples) {
        const rest = scanRest(sample, body);
        const lap = laps && rest.lap ? lapWorsts([{ sample: rest.sample, rest: rest.lap }]) : null;
        const { folds, held } = rest;
        rows.push({ variant: text, sample: rest.sample, folds, lap, held, spare });
      }
    } finally {
      undo();
    }
  }
  const done = performance.now();
  console.log(['', ...scanTable(options.grids.length > 0 ? sortScanRows(rows) : rows)].join('\n'));
  const count = options.variants.length;
  console.log(
    `\nScan of ${count} variants × ${samples.length} samples: ${((done - scanned) / 1000).toFixed(1)} s, ${((done - scanned) / 1000 / count).toFixed(3)} s for each variant, and ${((scanned - started) / 1000).toFixed(1)} s for the scenes of the demos.`,
  );
}

function fitGlb(options: FitOptions, glb: string, args: readonly string[]): Promise<number> {
  if (options.base !== null) {
    throw new Error(`The options --glb and --base do not go together.\n${USAGE}`);
  }
  return withGlbBody(roleAnimal(options.role), glb, (dir) => runTool(dir, 'hold-fit.ts', args));
}

async function main(): Promise<void> {
  const { glb, rest } = takeGlb(process.argv.slice(2));
  const options = parseFitOptions(rest);
  if (glb) {
    process.exitCode = await fitGlb(options, glb, rest);
    return;
  }
  if (options.scan) {
    await scanHolds(options);
    return;
  }
  if (options.base !== null) {
    await compareFit(options, options.base);
    return;
  }
  const { demos, first } = await fitDemos(options);
  const sweep = fitSweep(options.role, first, options.sets);
  const chin = chinOf(options.role);
  const laps = hasLapRest(options.role) && options.sets.includes('rest');
  const ids = demos.map((demo) => demo.id);
  console.log(
    `Hold fit of the ${options.name}: play folds at a step of ${options.step} s, ${sweep ? `the sweep of the ${sweep.role} with the bodies of the role` : 'no sweep (folds only)'}${chin ? `, and the reach of ${chin.species} with the ${chin.instrument}` : ''}.`,
  );
  console.log(`Demos: ${ids.join(', ')}`);
  if (options.sets.length < FIT_SETS.length) {
    console.log(`Sample sets: ${options.sets.join(', ')}.`);
  }
  const keep = options.technique === null ? undefined : techniqueFilter(options.technique);
  if (options.technique !== null) {
    console.log(
      `Play samples: only the samples of the ${options.technique} notes of the seat of each player.`,
    );
  }
  const grid = gridText(options.grids, options.gridBases);
  if (grid) {
    console.log(grid);
  }

  const rows: FitRow[] = [];
  let baseFolds: ReadonlySet<number> | null = null;
  for (const variant of options.variants) {
    const started = performance.now();
    const { undo, text } = setHolds(variant);
    try {
      const arms = armTurns();
      const report = probeFolds(
        options.role,
        demos,
        options.step,
        arms.visit,
        SAMPLE_SETS.filter((set) => options.sets.some((name) => name === set)),
        keep,
      );
      const swept = sweep
        ? await sweepDemos(
            {
              demos: ids,
              times: null,
              gaps: false,
              gapsOf: freeGaps(options.role),
              keep: keep ?? null,
            },
            sweep,
          )
        : [];
      const { held, results } = sweep ? splitHeld(sweep, swept) : { held: null, results: swept };
      const body = laps ? sweep?.obstacles.find((o) => o.name === BODY_OBSTACLE) : undefined;
      baseFolds ??= foldedFaces(report);
      const row: FitRow = {
        variant: text,
        folds: foldShares(report),
        depths: sweep ? worstPairs(sweep, results) : [],
        reach: chin ? holdReach(chin.species, chin.instrument, 'chair') : null,
        seconds: (performance.now() - started) / 1000,
        results,
        faces: options.faces > 0 ? faceLines(report, options.faces) : [],
        facesOf: reportShares(report, options.facesOf),
        topFolds: topFolds(report, baseFolds),
        held,
        gaps: restGaps(results),
        free: freeShares(options.role),
        lap: body ? probeLaps(options.role, demos, body) : null,
        turns: arms.turns(),
        spare: windSpare(options.role),
      };
      rows.push(row);
      printRow(row);
    } finally {
      undo();
    }
  }
  const table = options.grids.length > 0 ? sortFitRows(rows) : rows;
  console.log(['', ...fitTable(table), ...placeTable(table)].join('\n'));
  if (options.faces > 0) {
    console.log(faceSections(rows[0], 'the base', rows).join('\n'));
  }
  if (options.json !== null) {
    writeFileSync(options.json, fitJson({ demos: ids, rows }));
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
