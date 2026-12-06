/**
 * Measures the carry of a bowed instrument in the left paw, in each lift and each lowering of the
 * roles with a carried instrument: the violin and the viola (design 5.2). At each step of
 * {@link MOVE_STEP} of each move of `demoMoves()` of `tools/rig/src/arm-check.ts`, it compares the
 * turn of the instrument with the turn of the left paw (the body bone `hand_L`). A rigid carry
 * turns the two together. For each role, it prints:
 *
 * - the fast steps, in which both turn faster than {@link FAST_TURN}, and the count of those in
 *   which the two turn axes are more than {@link OPPOSED_ANGLE} apart (opposite senses);
 * - the largest angle between the two turn axes in a fast step, with its move;
 * - the turn of the instrument in the paw over one move, as the largest path (the sum of the step
 *   turns) and the largest net turn (from the first to the last step);
 * - the largest detour of the instrument in the stage over one move, with its move: the largest
 *   sum of the turn from the first step to a step and the turn from that step to the last step,
 *   less the turn from the first step to the last step. A turn on the short arc has a detour near
 *   0°. A turn the long way round, such as a viola that swings upside down on its way to the jaw,
 *   has a large detour.
 * - the deepest point of the bow in the instrument over one move, with its move: a point at each
 *   1 cm along each edge of the bow (`edgePoints()` of `tools/rig/src/lap-rest.ts`), in the closed
 *   shells of the instrument, at steps of {@link BOW_STEPS} steps of the move. The row gives the
 *   depth, the part of the instrument, and the place of the point along the bow from the frog end,
 *   the count of the moves with a point deeper than {@link BOW_CLEAR}, and the longest time of one
 *   move with such a point.
 *
 * With `--base <ref>`, the commit and the working tree run at the same time, each in a child
 * process (`probeBeside()` of `tools/site/src/ref-tree.ts`), and each value of the commit follows
 * in parentheses. `--set` changes the holds of the working tree only.
 *
 * Usage: pnpm carry-check <role,...> [--demo <id>]... [--set <changes>] [--base <ref>]
 *        [--json <file>]
 */
import { writeFileSync } from 'node:fs';

import { Matrix4, Quaternion, Vector3 } from 'three';

import { MOVE_STEP, demoMoves } from './arm-check.ts';
import { turnOf } from './bone-turns.ts';
import { FOLD_ROLES, findRole, isRole, roleBodies, roleScene } from './fold-probe.ts';
import { setHolds } from './hold-sets.ts';
import { edgePoints } from './lap-rest.ts';
import type { DemoFile } from '@pawchestra/core/test-demos.ts';
import { probeDemos } from './probe-demos.ts';
import { probeBeside, shortHash, withoutOptions } from '@pawchestra/site/ref-tree.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import { createBodyPose, poseBodyBones, bodyOffsets } from '@pawchestra/core/models/body-rig.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { LIFT_FIT_SEC, LOWER_MAX_SEC } from '@pawchestra/core/pose/rest.ts';
import {
  closeSurface,
  closedDepth,
  openLoops,
  posedPart,
} from '@pawchestra/core/pose/test-clearance.ts';
import type { ClosedSurface } from '@pawchestra/core/pose/test-clearance.ts';
import {
  cornerShown,
  posedPiecePoint,
  poseSkeleton,
} from '@pawchestra/core/pose/test-kinematics.ts';
import type { PosedSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import { PLAYING, allAudible } from '@pawchestra/core/pose/test-scene.ts';
import { bowedPlace } from '@pawchestra/core/pose/test-sweep.ts';
import type { AnimalPose, Transport } from '@pawchestra/core/pose/types.ts';

const USAGE =
  'Usage: pnpm carry-check <role,...> [--demo <id>]... [--set <changes>] [--base <ref>] [--json <file>]';

const CARRIED: ReadonlySet<InstrumentId> = new Set(['violin', 'viola']);

const FAST_TURN = 20;

const OPPOSED_ANGLE = 90;

const CARRY_FORMAT = 3;

const CARRY_SINCE = 1;

const BOW_STEPS = 5;

const BOW_CLEAR = 0.001;

const HAIR_START = 0.025;

const HAIR_LENGTH = 0.4;

interface MoveCarry {
  readonly demo: string;
  readonly kind: 'lift' | 'lower';
  readonly at: number;
  readonly fast: number;
  readonly opposed: number;
  readonly angle: number;
  readonly path: number;
  readonly net: number;
  readonly turn?: number;
  readonly detour?: number;
  readonly bow?: BowClip | null;
  readonly bowSec?: number;
}

interface BowClip {
  readonly depth: number;
  readonly wall: number;
  readonly place: string;
  readonly along: number;
}

interface RoleCarry {
  readonly role: string;
  readonly moves: readonly MoveCarry[];
}

interface CarrySummary {
  readonly moves: number;
  readonly fast: number;
  readonly opposed: number;
  readonly angle: number;
  readonly worst: MoveCarry | null;
  readonly path: number;
  readonly net: number;
  readonly detour: MoveCarry | null;
  readonly bow: MoveCarry | null;
  readonly bowClips: number;
  readonly bowSec: number;
  readonly bowMeasured: boolean;
}

interface CarryArgs {
  readonly roles: readonly string[];
  readonly demos: readonly string[];
  readonly holds: string | null;
  readonly base: string | null;
  readonly json: string | null;
}

function carryRoles(): string[] {
  return [...FOLD_ROLES]
    .filter(([, source]) => source.kind === 'player' && CARRIED.has(source.instrument))
    .map(([role]) => role);
}

function carries(role: string): boolean {
  const source = isRole(role) ? findRole(role) : undefined;
  return source?.kind === 'player' && CARRIED.has(source.instrument);
}

function carryArgs(args: readonly string[]): CarryArgs {
  const [list = '', ...rest] = args;
  if (list === '' || list.startsWith('--')) {
    throw new Error(USAGE);
  }
  const roles = list.split(',').map((role) => role.trim());
  const known = carryRoles();
  const wrong = roles.filter((role, i) => !carries(role) || roles.indexOf(role) !== i);
  if (wrong.length > 0) {
    throw new Error(
      `The roles ${wrong.join(', ')} are not roles with a carried instrument, or come two times. The roles are: ${known.join(', ')}, and their recast roles <role>@<species>.`,
    );
  }

  const demos: string[] = [];
  let holds: string | null = null;
  let base: string | null = null;
  let json: string | null = null;
  for (let i = 0; i < rest.length; i++) {
    const flag = rest[i] ?? '';
    const value = rest[i + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`The option "${flag}" has no value, or is not an option.\n${USAGE}`);
    }
    i++;
    switch (flag) {
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--set':
        holds = holds === null ? value : `${holds};${value}`;
        break;
      case '--base':
        base = value;
        break;
      case '--json':
        json = value;
        break;
      default:
        throw new Error(`The option "${flag}" is not known.\n${USAGE}`);
    }
  }
  if (base !== null && json !== null) {
    throw new Error(`The options --base and --json do not go together.\n${USAGE}`);
  }
  return { roles, demos, holds, base, json };
}

function angularVelocity(from: Quaternion, to: Quaternion, dt: number): Vector3 {
  const step = to.clone().multiply(from.clone().invert());
  if (step.w < 0) {
    step.set(-step.x, -step.y, -step.z, -step.w);
  }
  const angle = 2 * Math.acos(Math.min(1, step.w));
  const sin = Math.sqrt(Math.max(0, 1 - step.w * step.w));
  if (sin < 1e-9) {
    return new Vector3();
  }
  const axis = new Vector3(step.x / sin, step.y / sin, step.z / sin);
  return axis.multiplyScalar((angle * 180) / Math.PI / dt);
}

function turnDegrees(a: Quaternion, b: Quaternion): number {
  return (2 * Math.acos(Math.min(1, Math.abs(a.dot(b)))) * 180) / Math.PI;
}

interface CarryStep {
  readonly held: Quaternion;
  readonly carried: Quaternion;
}

type StepValues = Omit<MoveCarry, 'demo' | 'kind' | 'at'>;

function detourOf(turns: readonly Quaternion[]): number {
  const [first] = turns;
  const last = turns.at(-1);
  if (!first || !last) {
    return 0;
  }
  const direct = turnDegrees(first, last);
  return Math.max(0, ...turns.map((q) => turnDegrees(first, q) + turnDegrees(q, last) - direct));
}

function stepsCarry(steps: readonly CarryStep[]): StepValues {
  const inPaw = steps.map((step) => step.held.clone().invert().multiply(step.carried));
  let fast = 0;
  let opposed = 0;
  let angle = 0;
  let path = 0;
  for (const [k, step] of steps.entries()) {
    const before = steps[k - 1];
    const turnBefore = inPaw[k - 1];
    const turnNow = inPaw[k];
    if (!before || !turnBefore || !turnNow) {
      continue;
    }
    path += turnDegrees(turnBefore, turnNow);
    const turnI = angularVelocity(before.carried, step.carried, MOVE_STEP);
    const turnP = angularVelocity(before.held, step.held, MOVE_STEP);
    if (turnI.length() > FAST_TURN && turnP.length() > FAST_TURN) {
      const apart = (turnI.angleTo(turnP) * 180) / Math.PI;
      fast++;
      angle = Math.max(angle, apart);
      opposed += apart > OPPOSED_ANGLE ? 1 : 0;
    }
  }

  const [first] = inPaw;
  const last = inPaw.at(-1);
  const carried = steps.map((step) => step.carried);
  const [start] = carried;
  const end = carried.at(-1);
  return {
    fast,
    opposed,
    angle,
    path,
    net: first && last ? turnDegrees(first, last) : 0,
    turn: start && end ? turnDegrees(start, end) : 0,
    detour: detourOf(carried),
  };
}

interface BowBind {
  readonly points: readonly Vector3[];
  readonly shells: ClosedSurface;
  readonly bind: PosedSkeleton;
  readonly frog: Vector3;
  readonly axis: Vector3;
}

const BOW_BINDS = new WeakMap<PlayerModel, BowBind | null>();

function bowBind(model: PlayerModel, pose: AnimalPose): BowBind | null {
  const known = BOW_BINDS.get(model);
  if (known !== undefined) {
    return known;
  }
  const rotations = new Float32Array(pose.rotations.length);
  for (let i = 3; i < rotations.length; i += 4) {
    rotations[i] = 1;
  }
  const bind = poseSkeleton(model, {
    ...pose,
    rotations,
    rootOffset: [0, 0, 0],
    instrumentOffset: [0, 0, 0],
  });
  const { positions, bones } = model.mesh;
  const bow = boneIndex('bow');
  const corners: Vector3[] = [];
  for (let c = 0; c + 2 < bones.length; c += 3) {
    if (bones[c] === bow && cornerShown(bind, c)) {
      for (let k = 0; k < 3; k++) {
        corners.push(new Vector3().fromArray(positions, (c + k) * 3));
      }
    }
  }
  const hair = model.instrument.targets.find((t) => t.kind === 'bow-hair');
  if (corners.length === 0 || !hair) {
    BOW_BINDS.set(model, null);
    return null;
  }
  const part = posedPart(bind, ['instrument']);
  const closed = (part.closed?.() ?? [part]).filter((shell) => openLoops(shell.triangles) === 0);
  const from = new Vector3(...posedPiecePoint(bind, { bone: hair.bone, at: hair.from }));
  const to = new Vector3(...posedPiecePoint(bind, { bone: hair.bone, at: hair.to }));
  const axis = to.clone().sub(from).normalize();
  const size = to.distanceTo(from) / HAIR_LENGTH;
  const found: BowBind = {
    points: edgePoints(corners),
    shells: closeSurface(
      closed.flatMap((shell) => shell.triangles),
      0,
    ),
    bind,
    frog: from.clone().addScaledVector(axis, -HAIR_START * size),
    axis,
  };
  BOW_BINDS.set(model, found);
  return found;
}

function boneMove(posed: PosedSkeleton, bone: 'bow' | 'instrument'): Matrix4 {
  const index = boneIndex(bone);
  const frame = posed.frames[index];
  const bind = posed.model.skeleton.positions[index] ?? [0, 0, 0];
  if (!frame) {
    throw new Error(`The bone "${bone}" has no frame.`);
  }
  return new Matrix4()
    .compose(frame.position, frame.rotation, new Vector3(1, 1, 1))
    .multiply(new Matrix4().makeTranslation(-bind[0], -bind[1], -bind[2]));
}

function bowDepth(model: PlayerModel, pose: AnimalPose, wall: number): BowClip | null {
  const bow = bowBind(model, pose);
  if (!bow) {
    return null;
  }
  const posed = poseSkeleton(model, pose);
  const move = boneMove(posed, 'instrument').invert().multiply(boneMove(posed, 'bow'));
  const moved = bow.points.map((p) => p.clone().applyMatrix4(move));
  const deepest = closedDepth(moved, bow.shells);
  const point = moved[deepest.index];
  const own = bow.points[deepest.index];
  if (deepest.depth <= 0 || !point || !own) {
    return null;
  }
  return {
    depth: deepest.depth,
    wall,
    place: bowedPlace(bow.bind, point) ?? 'instrument',
    along: own.clone().sub(bow.frog).dot(bow.axis),
  };
}

function measureCarry(role: string, demos: readonly DemoFile[]): MoveCarry[] {
  const source = findRole(role);
  if (source?.kind !== 'player' || !CARRIED.has(source.instrument)) {
    throw new Error(`The role ${role} has no carried instrument.`);
  }
  const instrument = BODY_BONES.length + boneIndex('instrument');
  const paw = BODY_BONES.indexOf('hand_L');
  const bodyPose = createBodyPose();

  const moves: MoveCarry[] = [];
  for (const demo of demos) {
    const scene = roleScene(source, demo.bytes);
    const audible = allAudible(scene.score);
    const buffer = createScenePose(scene.plan);
    for (const { index, model } of roleBodies(source, scene)) {
      if (index === null) {
        continue;
      }
      const rig = model.bodyRig;
      for (const move of demoMoves(scene.score.durationSec)) {
        const lead = countInAt(scene.plan.beats, move.at).lengthSec;
        const transport: Transport =
          move.kind === 'lift'
            ? { ...PLAYING, changedAtWall: 10, startSec: move.at }
            : { ...PLAYING, playing: false, changedAtWall: 10, before: PLAYING };
        const span = move.kind === 'lift' ? LIFT_FIT_SEC : transport.holdSec + LOWER_MAX_SEC;
        const from = move.kind === 'lift' ? 0 : transport.holdSec;
        const count = Math.round((span - from) / MOVE_STEP) + 1;
        const steps: CarryStep[] = [];
        let bow: BowClip | null = null;
        let bowSec = 0;
        for (let k = 0; k < count; k++) {
          const wall = from + k * MOVE_STEP;
          const song = move.kind === 'lift' ? Math.min(move.at, move.at - lead + wall) : move.at;
          const frame = poseAt(scene.plan, song, 10 + wall, transport, audible, buffer);
          const pose = frame.players[index];
          if (pose) {
            poseBodyBones(rig, model.skeleton, pose.rotations, bodyOffsets(pose), 1, bodyPose);
            steps.push({
              held: turnOf(bodyPose.matrices, paw),
              carried: turnOf(bodyPose.matrices, instrument),
            });
            const clip =
              k % BOW_STEPS === 0 || k === count - 1 ? bowDepth(model, pose, wall) : null;
            if (clip && clip.depth > (bow?.depth ?? 0)) {
              bow = clip;
            }
            if (clip && clip.depth > BOW_CLEAR) {
              bowSec += BOW_STEPS * MOVE_STEP;
            }
          }
        }
        moves.push({
          demo: demo.file,
          kind: move.kind,
          at: move.at,
          ...stepsCarry(steps),
          bow,
          bowSec,
        });
      }
    }
  }
  return moves;
}

function carrySummary(moves: readonly MoveCarry[]): CarrySummary {
  let worst: MoveCarry | null = null;
  let detour: MoveCarry | null = null;
  let bow: MoveCarry | null = null;
  for (const move of moves) {
    if (move.bow && (!bow?.bow || move.bow.depth > bow.bow.depth)) {
      bow = move;
    }
    if (!worst || move.angle > worst.angle) {
      worst = move;
    }
    if (move.detour !== undefined && (!detour || move.detour > (detour.detour ?? 0))) {
      detour = move;
    }
  }
  return {
    moves: moves.length,
    fast: moves.reduce((sum, move) => sum + move.fast, 0),
    opposed: moves.reduce((sum, move) => sum + move.opposed, 0),
    angle: worst?.angle ?? 0,
    worst,
    path: Math.max(0, ...moves.map((move) => move.path)),
    net: Math.max(0, ...moves.map((move) => move.net)),
    detour,
    bow,
    bowClips: moves.filter((move) => (move.bow?.depth ?? 0) > BOW_CLEAR).length,
    bowSec: Math.max(0, ...moves.map((move) => move.bowSec ?? 0)),
    bowMeasured: moves.some((move) => move.bow !== undefined),
  };
}

function carryLines(tree: readonly RoleCarry[], base: readonly RoleCarry[] | null): string[] {
  const degrees = (value: number): string => `${value.toFixed(0)}°`;
  const lines = [
    `| Role | Moves | Steps >${OPPOSED_ANGLE}° of the fast steps | Largest angle | Turn in the paw: path | Turn in the paw: net | Move of the largest angle | Detour in the stage | Move of the largest detour | Bow in the instrument: moves >${BOW_CLEAR * 1000} mm, longest time in a move | Deepest bow point | Move of the deepest bow point |`,
    '|---|---|---|---|---|---|---|---|---|---|---|---|',
  ];
  for (const own of tree) {
    const now = carrySummary(own.moves);
    const old = base ? carrySummary(base.find((b) => b.role === own.role)?.moves ?? []) : null;
    const pair = (text: (s: CarrySummary) => string): string =>
      old ? `${text(now)} (${text(old)})` : text(now);
    const moveName = (move: MoveCarry | null): string =>
      move ? `${move.demo.replace(/\.mid$/, '')} ${move.kind} ${move.at.toFixed(1)} s` : '-';
    const detour = (s: CarrySummary): string =>
      s.detour ? `${degrees(s.detour.detour ?? 0)} of ${degrees(s.detour.turn ?? 0)}` : '-';
    const bowDeep = (s: CarrySummary): string => {
      if (!s.bowMeasured) {
        return '-';
      }
      const clip = s.bow?.bow;
      return clip
        ? `${(clip.depth * 100).toFixed(1)} cm in the ${clip.place}, ${(clip.along * 100).toFixed(0)} cm from the frog end`
        : '0.0 cm';
    };
    const bowMove = (move: MoveCarry | null): string =>
      move?.bow ? `${moveName(move)}, wall ${move.bow.wall.toFixed(2)} s` : '-';
    const cells = [
      own.role,
      pair((s) => String(s.moves)),
      pair((s) => `${s.opposed} of ${s.fast}`),
      pair((s) => degrees(s.angle)),
      pair((s) => degrees(s.path)),
      pair((s) => degrees(s.net)),
      moveName(now.worst),
      pair(detour),
      moveName(now.detour),
      pair((s) => (s.bowMeasured ? `${s.bowClips} of ${s.moves}, ${s.bowSec.toFixed(2)} s` : '-')),
      pair(bowDeep),
      bowMove(now.bow),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  return lines;
}

async function measureRoles(args: CarryArgs): Promise<RoleCarry[]> {
  const all = await probeDemos();
  const names = all.map((demo) => demo.id);
  const unknown = args.demos.filter((demo) => !names.includes(demo));
  if (unknown.length > 0) {
    throw new Error(
      `The demos ${unknown.join(', ')} are not known. The demos are: ${names.join(', ')}.`,
    );
  }
  const demos = args.demos.length === 0 ? all : all.filter((demo) => args.demos.includes(demo.id));
  const changes = args.holds === null ? null : setHolds(args.holds);
  try {
    return args.roles.map((role) => ({ role, moves: measureCarry(role, demos) }));
  } finally {
    changes?.undo();
  }
}

async function compareCarry(ref: string, holds: string | null): Promise<void> {
  const label = `${ref} (${shortHash(ref)})`;
  const tree = withoutOptions(process.argv.slice(2), ['--base']);
  const started = performance.now();
  const texts = await probeBeside(
    ref,
    'carry-check.ts',
    { base: withoutOptions(tree, ['--set']), tree },
    { prefix: 'carry-check-', cache: true },
  );
  // SAFETY: each text comes from the --json output of this script in a child process.
  const after = (JSON.parse(texts.tree) as { readonly roles: readonly RoleCarry[] }).roles;
  // SAFETY: as above.
  const before = (JSON.parse(texts.base) as { readonly roles: readonly RoleCarry[] }).roles;
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `Carry of the instrument in the left paw on the working tree${holds === null ? '' : ` with the hold changes ${holds}`}, with ${label} in parentheses: ${seconds} s. A fast step turns both faster than ${FAST_TURN}°/s, at steps of ${MOVE_STEP} s.`,
  );
  console.log(['', ...carryLines(after, before)].join('\n'));
}

/** Runs the tool: `node tools/rig/src/carry-check.ts <role,...> [options]`. */
async function main(): Promise<void> {
  const args = carryArgs(process.argv.slice(2));
  if (args.holds !== null) {
    // A wrong hold change stops the tool before the first probe.
    setHolds(args.holds).undo();
  }
  if (args.base !== null) {
    await compareCarry(args.base, args.holds);
    return;
  }
  const started = performance.now();
  const roles = await measureRoles(args);
  if (args.json !== null) {
    writeFileSync(args.json, JSON.stringify({ version: CARRY_FORMAT, since: CARRY_SINCE, roles }));
    return;
  }
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  console.log(
    `Carry of the instrument in the left paw on the working tree${args.holds === null ? '' : ` with the hold changes ${args.holds}`}: ${seconds} s. A fast step turns both faster than ${FAST_TURN}°/s, at steps of ${MOVE_STEP} s.`,
  );
  console.log(['', ...carryLines(roles, null)].join('\n'));
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
