/**
 * Scans the variants of a hold fast (`pnpm hold-scan <role>`, `docs/agents/rigging.md`, "Holds
 * and reach"): the product of the grids of `--grid`, and rigid moves of a bowed instrument around
 * the end of its bone with `--move` (`yaw`, `tilt`, `side`, and `roll` in degrees, `dx`, `dy`, and
 * `dz` in meters, on the hold of `--hold` or of the first player), each on top of the changes of
 * `--set`. For each variant, it prepares the plans of the players of the role again
 * (`preparePoses()` with a reuse), and sweeps `--samples` play samples, 12 by default, and the rest
 * of the first demo of the role, or of each `--demo`, with one part for each arm bone
 * (`perBoneRole()` of `tools/rig/src/pose-depth.ts`). A row gives the deepest point of each pair,
 * the reached share of the fingerboard and of the hair of a bowed player (with the mark `no reach`
 * or `short` of `tools/rig/src/bow-warning.ts` at a hair part that shows nearly no stroke), and the
 * score ({@link scoreOf}). The rows come sorted by the score, and `--top` rows show. A variant that
 * changes a model, such as a scale of a species, builds new scenes, and takes about 1 s. Check the
 * best rows with `pnpm pose-depth --per-bone` and `pnpm arm-check --variant`.
 */
import { MathUtils, Quaternion, Vector3 } from 'three';

import { bowMark } from './bow-warning.ts';
import { gridChanges, gridVariants } from './hold-fit.ts';
import { setHolds } from './hold-sets.ts';
import { perBoneRole, roleDemos } from './pose-depth.ts';
import { isSpeciesId } from '@pawchestra/core/models/species.ts';
import type { Quat, Vec3 } from '@pawchestra/core/models/tuples.ts';
import { BOWED_HOLDS, SPECIES_HOLDS } from '@pawchestra/core/pose/bowed-rig.ts';
import type { BowedHold, BowedInstrument } from '@pawchestra/core/pose/bowed-rig.ts';
import { preparePoses } from '@pawchestra/core/pose/plan.ts';
import { sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import { depthLimit, sweepDepths } from '@pawchestra/core/pose/test-sweep.ts';
import type { RoleSweep, SweepSample } from '@pawchestra/core/pose/test-sweep.ts';
import { SWEEP_ROLES } from '@pawchestra/core/pose/test-sweep-roles.ts';

const USAGE = `Usage: pnpm hold-scan <${Object.keys(SWEEP_ROLES).join(' | ')}> [--demo <id>]... [--set <changes>] [--grid <path>=<a>:<b>:<step>]... [--move <yaw|tilt|side|roll|dx|dy|dz>=<a>:<b>:<step>]... [--hold <instrument>[@<species>]] [--samples <n>] [--top <n>]`;

const MOVES = ['yaw', 'tilt', 'side', 'roll', 'dx', 'dy', 'dz'] as const;

type MoveAxis = (typeof MOVES)[number];

const MOVE_ROOT = 'move.';

const MODEL_ROOTS: ReadonlySet<string> = new Set([
  'kettles',
  'harpPlace',
  'bassDrum',
  'snareDrum',
  'suspendedCymbal',
  'tambourine',
  'triangle',
  'bars',
]);

const REACH_WEIGHT = 10;

interface Options {
  readonly role: RoleSweep;
  readonly demos: readonly string[];
  readonly fixed: string;
  readonly grids: readonly string[];
  readonly hold: string | null;
  readonly samples: number;
  readonly top: number;
}

interface ScanRow {
  readonly variant: string;
  readonly depths: ReadonlyMap<string, number>;
  readonly over: number;
  readonly reach: {
    readonly fingerboard: number;
    readonly hair: number;
    readonly mark: ReturnType<typeof bowMark>;
  } | null;
  score: number;
}

function parseOptions(args: readonly string[]): Options {
  const [name, ...rest] = args;
  const role = Object.entries(SWEEP_ROLES).find(([key]) => key === name)?.[1];
  if (!role) {
    throw new Error(USAGE);
  }
  const demos: string[] = [];
  const grids: string[] = [];
  let fixed = '';
  let hold: string | null = null;
  let samples = 12;
  let top = 20;
  for (let i = 0; i < rest.length; i += 2) {
    const value = rest[i + 1];
    if (value === undefined) {
      throw new Error(`The option "${rest[i]}" has no value.\n${USAGE}`);
    }
    switch (rest[i]) {
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--set':
        fixed = fixed ? `${fixed};${value}` : value;
        break;
      case '--grid':
        gridChanges(value);
        grids.push(value);
        break;
      case '--move': {
        const axis = value.slice(0, value.indexOf('='));
        if (!MOVES.some((m) => m === axis)) {
          throw new Error(
            `The option --move takes an axis of ${MOVES.join(', ')}, and not "${axis}".`,
          );
        }
        gridChanges(value);
        grids.push(`${MOVE_ROOT}${value}`);
        break;
      }
      case '--hold':
        hold = value;
        break;
      case '--samples':
      case '--top': {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 1) {
          throw new Error(
            `The option ${rest[i]} takes a whole number of 1 or more, and not "${value}".`,
          );
        }
        if (rest[i] === '--samples') {
          samples = n;
        } else {
          top = n;
        }
        break;
      }
      default:
        throw new Error(`The option "${rest[i]}" is not known.\n${USAGE}`);
    }
  }
  setHolds(fixed).undo();
  return { role, demos, fixed, grids, hold, samples, top };
}

function isBowedInstrument(id: string): id is BowedInstrument {
  return Object.keys(BOWED_HOLDS).includes(id);
}

function bowedHoldOf(path: string): BowedHold {
  const [instrument = '', species] = path.split('@');
  const own = species && isSpeciesId(species) ? SPECIES_HOLDS[species] : undefined;
  const bowed = isBowedInstrument(instrument) ? instrument : null;
  const found = bowed ? (species ? own?.[bowed] : BOWED_HOLDS[bowed]) : undefined;
  if (!found) {
    throw new Error(`The hold "${path}" is not a bowed hold, so --move does not apply.`);
  }
  return found;
}

function movePath(scene: TestScene, role: RoleSweep, given: string | null): string {
  if (given) {
    return given;
  }
  const [player] = role.players(scene);
  const index = Number(/^\S+ (\d+)/.exec(player?.name ?? '')?.[1] ?? -1);
  const cast = scene.layout.players[index]?.cast;
  if (!cast) {
    throw new Error(`The ${role.role} has no player in the first demo, so give --hold.`);
  }
  const bowed = isBowedInstrument(cast.instrument) ? cast.instrument : null;
  const own = bowed ? SPECIES_HOLDS[cast.species]?.[bowed] : undefined;
  return own ? `${cast.instrument}@${cast.species}` : cast.instrument;
}

/**
 * Turns the moves of a variant into changes of the place of the instrument: a turn around the end
 * of the `instrument` bone in the model axes (the yaw around y, the tilt around x with the top
 * forward for a positive tilt, the side lean around z, and the roll around the turned long axis),
 * on top of the turn of the hold (`BowedHold.playTurn`), and a move in meters
 * (`BowedHold.playShift`, in head heights).
 */
function moveChanges(
  moves: ReadonlyMap<MoveAxis, number>,
  path: string,
  hold: BowedHold,
  headHeight: number,
): string {
  const at = (axis: MoveAxis): number => moves.get(axis) ?? 0;
  const deg = MathUtils.DEG2RAD;
  let turn = new Quaternion()
    .setFromAxisAngle(new Vector3(0, 1, 0), at('yaw') * deg)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -at('tilt') * deg))
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), at('side') * deg))
    .multiply(new Quaternion(...hold.playTurn));
  if (at('roll') !== 0) {
    const axis = new Vector3(0, 1, 0).applyQuaternion(turn).normalize();
    turn = new Quaternion().setFromAxisAngle(axis, at('roll') * deg).multiply(turn);
  }
  const quat: Quat = [turn.x, turn.y, turn.z, turn.w];
  const shift: Vec3 = [
    hold.playShift[0] + at('dx') / headHeight,
    hold.playShift[1] + at('dy') / headHeight,
    hold.playShift[2] + at('dz') / headHeight,
  ];
  const text = (values: readonly number[]): string =>
    `[${values.map((v) => Number(v.toFixed(4))).join(',')}]`;
  return `${path}.playTurn=${text(quat)};${path}.playShift=${text(shift)}`;
}

function scanSamples(
  role: RoleSweep,
  scene: TestScene,
  count: number,
): { readonly name: string; readonly samples: SweepSample[] }[] {
  return role.sampleSets(scene).flatMap(({ name, samples }) => {
    if (name === 'rest') {
      return [{ name, samples: [...samples] }];
    }
    if (name !== 'play') {
      return [];
    }
    const all = [...samples];
    const step = Math.max(1, all.length / count);
    return [
      {
        name,
        samples: Array.from(
          { length: Math.min(count, all.length) },
          (...[, i]) => all[Math.floor(i * step)],
        ).filter((s) => s !== undefined),
      },
    ];
  });
}

function changesModel(variant: string): boolean {
  return variant
    .split(';')
    .map((change) => change.trim().split('.')[0] ?? '')
    .some((root) => MODEL_ROOTS.has(root) || isSpeciesId(root));
}

function scanVariant(
  role: RoleSweep,
  scenes: readonly TestScene[],
  count: number,
  variant: string,
): ScanRow {
  const depths = new Map<string, number>();
  const limits = new Map<string, number>();
  let reach: ScanRow['reach'] = null;
  for (const base of scenes) {
    const own = new Set(
      role.players(base).map((player) => Number(/^\S+ (\d+)/.exec(player.name)?.[1] ?? -1)),
    );
    const reuse = { plan: base.plan, players: own };
    const scene = changesModel(variant)
      ? base
      : { ...base, plan: preparePoses(base.score, base.layout, 1, base.models, reuse) };
    for (const player of role.players(scene)) {
      for (const { name, samples } of scanSamples(role, scene, count)) {
        for (const pair of sweepDepths(role, player, samples)) {
          const key = `${pair.part}>${pair.into}`;
          depths.set(key, Math.max(depths.get(key) ?? 0, pair.depth));
          const limit = depthLimit(role, pair, name).depth;
          limits.set(key, Math.min(limits.get(key) ?? Infinity, limit));
        }
      }
      const index = Number(/^\S+ (\d+)/.exec(player.name)?.[1] ?? -1);
      const note = scene.plan.players[index]?.note;
      if (note?.family === 'bowed' && !reach) {
        const [low, high] = note.rig.stopRange;
        const [from, to] = note.rig.bowRange;
        reach = {
          fingerboard: high - low,
          hair: (to - from) / note.rig.hairLength,
          mark: bowMark(note.rig),
        };
      }
    }
  }
  let over = 0;
  for (const [key, depth] of depths) {
    over += Math.max(0, depth - (limits.get(key) ?? Infinity));
  }
  return { variant, depths, over, reach, score: 0 };
}

function scoreOf(row: ScanRow, base: ScanRow): number {
  const lost =
    row.reach && base.reach
      ? Math.max(0, base.reach.fingerboard - row.reach.fingerboard) +
        Math.max(0, base.reach.hair - row.reach.hair)
      : 0;
  return row.over * 100 + REACH_WEIGHT * lost;
}

async function scenesOf(options: Options): Promise<TestScene[]> {
  const demos = await roleDemos(options.demos, [], options.role);
  const chosen = options.demos.length > 0 ? demos : demos.slice(0, 1);
  if (chosen.length === 0) {
    throw new Error(`No demo of --demo has the ${options.role.role}.`);
  }
  return chosen.map((demo) => sceneOf(demo.bytes));
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  const role = perBoneRole(options.role);
  const fixed = setHolds(options.fixed);
  const scenes = await scenesOf(options);
  const variants = ['', ...gridVariants(options.grids)];
  const moving = options.grids.some((grid) => grid.startsWith(MOVE_ROOT));
  const first = scenes[0];
  const path = moving && first ? movePath(first, options.role, options.hold) : null;
  const hold = path ? bowedHoldOf(path) : null;
  const [player] = first ? options.role.players(first) : [];
  const headHeight = player?.model.body.headHeight ?? 1;
  const rows: ScanRow[] = [];
  const started = performance.now();
  try {
    for (const variant of variants) {
      const moves = new Map<MoveAxis, number>();
      const changes: string[] = [];
      for (const change of variant.split(';').filter((c) => c !== '')) {
        if (change.startsWith(MOVE_ROOT)) {
          const [axis = '', value = ''] = change.slice(MOVE_ROOT.length).split('=');
          // SAFETY: parseOptions() takes only the axes of MOVES.
          moves.set(axis as MoveAxis, Number(value.replace(/deg$/, '')));
        } else {
          changes.push(change);
        }
      }
      if (moves.size > 0 && path && hold) {
        changes.push(moveChanges(moves, path, hold, headHeight));
      }
      const applied = setHolds(changes.join(';'));
      try {
        const own = changesModel(applied.text) ? await scenesOf(options) : scenes;
        rows.push(scanVariant(role, own, options.samples, variant));
      } finally {
        applied.undo();
      }
    }
  } finally {
    fixed.undo();
  }
  const seconds = (performance.now() - started) / 1000;
  const [base] = rows;
  for (const row of rows) {
    row.score = base ? scoreOf(row, base) : 0;
  }
  const sorted = rows.toSorted((a, b) => a.score - b.score);
  const keys = [
    ...new Set(rows.flatMap((row) => [...row.depths].filter(([, d]) => d > 0).map(([k]) => k))),
  ].toSorted();
  const bowed = rows.some((row) => row.reach);
  console.log(
    `Hold scan of the ${options.role.role}: ${scenes.length} demo(s), ${options.samples} play samples and the rest of each player, ${rows.length} variants in ${seconds.toFixed(1)} s (${(seconds / Math.max(1, rows.length)).toFixed(2)} s each)${path ? `, moves of ${path}` : ''}.`,
  );
  console.log(
    `The score is the depth past the limit of each pair, summed in cm, plus ${REACH_WEIGHT} for each share of the fingerboard and of the hair lost against the base. Lower is better.`,
  );
  const head = [
    'rank',
    'score',
    'variant',
    ...keys.map((k) => `${k} cm`),
    ...(bowed ? ['fingerboard', 'hair'] : []),
  ];
  console.log(`| ${head.join(' | ')} |`);
  console.log(`|${head.map(() => '---').join('|')}|`);
  for (const [rank, row] of sorted.slice(0, options.top).entries()) {
    const cells = keys.map((k) => ((row.depths.get(k) ?? 0) * 100).toFixed(1));
    const reach = bowed
      ? [
          row.reach ? row.reach.fingerboard.toFixed(2) : '-',
          row.reach
            ? `${row.reach.hair.toFixed(2)}${row.reach.mark ? ` (${row.reach.mark})` : ''}`
            : '-',
        ]
      : [];
    console.log(
      `| ${[rank + 1, row.score.toFixed(1), row.variant || 'base', ...cells, ...reach].join(' | ')} |`,
    );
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
