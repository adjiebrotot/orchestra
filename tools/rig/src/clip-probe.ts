/**
 * Finds the clips of the players of a MIDI file over the whole song (design 9.3): the parts that
 * go into each other, which no sweep of one role sees. A sample is a time of the play from the song
 * start to the song end, at steps of `--step` seconds, with the count-in first, as the sweep plays
 * it (`playSample()` of `packages/core/src/pose/test-sweep-roles.ts`). The measures:
 *
 * - `seats`: the pairs of items of the layout whose footprints overlap (`layoutObstacles()`): two
 *   players with their instruments and seats, a stand, the podium, or the risers.
 * - `paw in paw`: the depth of the corners of one paw of a player in the other paw, closed with a
 *   cap at the wrist, such as the wide paws of a pianist on near keys.
 * - `held across`: a mallet, a stick, or a beater of one hand that crosses the other paw or the
 *   held part of the other hand. A thin part can cross another part with no corner inside it, so
 *   this measure counts the samples where the triangles cross.
 * - `in instrument`: the depth of the paws, of the shafts of the held parts, and of the middle of
 *   each mallet head in the closed shells of the own instrument: the piano case off the keys
 *   (`pianoCase()`), or each closed shell of a percussion instrument. A head lies on its target at
 *   a strike, so only its middle counts. Of the body, only the paws count: `pnpm body-clip`
 *   measures the trunk, the arms, and the legs.
 * - `under floor`: the depth of the lowest corner of the instrument and of the held parts below the
 *   floor under the player.
 * - `between players`: the arms, the held parts, and the instrument of a player that cross the arms,
 *   the held parts, or the instrument of a near player, or go into the boxes of its other bones in
 *   the bind pose (one box for each bone in each band of height, as `playerFootprint()` makes).
 *
 * A measure clips when more than {@link SHARE_LIMIT} of the samples are over its limit. The files
 * are each demo and the percussion test score (`probeDemos()`), the demos of `--demo`, or the MIDI
 * files of `--midi`. With `--base <ref>`, the commit runs beside the working tree
 * (`probeBeside()`), and each value gives the value of the commit in parentheses.
 *
 * `--set <changes>` changes the holds of the working tree in memory (`setHolds()` of
 * `tools/rig/src/hold-sets.ts`), and the commit of `--base` runs with no change. `--variant <name>`
 * starts a variant, and each `--set` after it adds its changes to the variant, as `pnpm arm-check`
 * takes them. Each variant runs as one child, one after the other, and one table gives a block of
 * rows for each variant ({@link variantLines}). The commit runs one time for all variants.
 *
 * Usage: pnpm clip-probe [--midi <path>]... [--demo <id>]... [--step <s>] [--jobs <n>]
 *        [--set <changes>]... [--variant <name> [--set <changes>]...]... [--base <ref>]
 *        [--json <file>]
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { Box3, Matrix4, Triangle, Vector3 } from 'three';

import { setHolds } from './hold-sets.ts';
import { midiPath, probeDemos } from './probe-demos.ts';
import {
  ROOT,
  probeBeside,
  probeRef,
  runChild,
  runChildren,
  shortHash,
  withTempFolder,
  withoutOptions,
} from '@pawchestra/site/ref-tree.ts';
import { obstaclesTouch } from '@pawchestra/core/models/footprint.ts';
import type { Obstacle } from '@pawchestra/core/models/footprint.ts';
import { layoutObstacles } from '@pawchestra/core/models/layout-scene.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import { MOTION_FAMILIES } from '@pawchestra/core/pose/family.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import {
  closeSurface,
  closedDepth,
  closedPart,
  openLoops,
  partDistance,
  posedPart,
} from '@pawchestra/core/pose/test-clearance.ts';
import type { ClosedSurface, PosedPart } from '@pawchestra/core/pose/test-clearance.ts';
import { poseSkeleton, posedPiecePoint } from '@pawchestra/core/pose/test-kinematics.ts';
import type { PosedSkeleton } from '@pawchestra/core/pose/test-kinematics.ts';
import { allAudible, sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import { pianoCase, playSample } from '@pawchestra/core/pose/test-sweep-roles.ts';

const USAGE =
  'Usage: pnpm clip-probe [--midi <path>]... [--demo <id>]... [--step <s>] [--jobs <n>] [--set <changes>]... [--variant <name> [--set <changes>]...]... [--base <ref>] [--json <file>]';

const FORMAT = 1;

const DEFAULT_STEP = 0.25;

/** Each child holds the models of its file, about 0.5 GB. */
const DEFAULT_JOBS = 4;

const CONTACT = 0.015;

const FLOOR_LIMIT = 0.01;

const SHARE_LIMIT = 0.01;

const SCOPE =
  'Of the body, "in instrument" tests the paws only. Use pnpm body-clip for the trunk, the arms, and the legs.';

const NEAR = 0.3;

const BAND_HEIGHT = 0.2;

const BALL_REACH = 0.08;

const PAWS = {
  L: ['handL', 'fingersL'],
  R: ['handR', 'fingersR'],
} as const satisfies Readonly<Record<'L' | 'R', readonly BoneName[]>>;

const HELD = { L: 'malletL', R: 'malletR' } as const satisfies Readonly<
  Record<'L' | 'R', BoneName>
>;

const MOVING: readonly BoneName[] = [
  'upperArmL',
  'forearmL',
  'handL',
  'fingersL',
  'upperArmR',
  'forearmR',
  'handR',
  'fingersR',
  'malletL',
  'malletR',
  'instrument',
  'slide',
];

export const MEASURES = [
  'seats',
  'paw in paw',
  'held across',
  'in instrument',
  'under floor',
  'between players',
] as const;

type MeasureName = (typeof MEASURES)[number];

interface MeasureResult {
  readonly value: number;
  readonly share: number;
  readonly limit: number;
  readonly who: string | null;
  readonly at: number | null;
}

interface FileResult {
  readonly file: string;
  readonly players: number;
  readonly samples: number;
  readonly measures: Readonly<Record<MeasureName, MeasureResult>>;
}

interface ProbeOutput {
  readonly version: number;
  readonly step: number;
  readonly files: readonly FileResult[];
}

interface ProbeOptions {
  readonly midi: readonly string[];
  readonly demos: readonly string[];
  readonly step: number;
  readonly base: string | null;
  readonly json: string | null;
  readonly jobs: number;
  readonly sets: readonly string[];
  readonly variants: readonly ClipVariant[];
}

interface ClipVariant {
  readonly name: string;
  readonly sets: readonly string[];
}

interface ProbeFile {
  readonly file: string;
  readonly bytes: Uint8Array;
}

class Worst {
  value = 0;
  over = 0;
  who: string | null = null;
  at: number | null = null;
  readonly limit: number;

  constructor(limit: number) {
    this.limit = limit;
  }

  add(value: number, who: string, at: number): boolean {
    if (value > this.value) {
      this.value = value;
      this.who = who;
      this.at = at;
    }
    return value > this.limit;
  }
}

interface StagedPlayer {
  readonly moving: PosedPart;
  readonly corners: readonly Vector3[];
}

interface PlayerData {
  readonly index: number;
  readonly label: string;
  readonly model: PlayerModel;
  readonly toStage: Matrix4;
  readonly fromStage: Matrix4;
  readonly body: readonly Box3[];
  readonly bodyBounds: Box3;
  readonly pawLoops: Readonly<Record<'L' | 'R', number>>;
  readonly held: Readonly<Record<'L' | 'R', boolean>>;
}

function readOptions(args: readonly string[]): ProbeOptions {
  const midi: string[] = [];
  const demos: string[] = [];
  let step = DEFAULT_STEP;
  let base: string | null = null;
  let json: string | null = null;
  let jobs = DEFAULT_JOBS;
  const sets: string[] = [];
  const variants: { readonly name: string; readonly sets: string[] }[] = [];
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    const value = args[i + 1];
    if (!value || value.startsWith('--')) {
      throw new Error(`The option ${arg ?? ''} needs a value.\n${USAGE}`);
    }
    switch (arg) {
      case '--set': {
        const variant = variants.at(-1);
        if (variant) {
          variant.sets.push(value);
        } else {
          sets.push(value);
        }
        break;
      }
      case '--variant':
        if (variants.some((variant) => variant.name === value)) {
          throw new Error(`The variant ${value} comes more than one time.`);
        }
        variants.push({ name: value, sets: [] });
        break;
      case '--midi':
        midi.push(midiPath(value));
        break;
      case '--demo':
        demos.push(value.replace(/\.mid$/, ''));
        break;
      case '--step':
        step = Number(value);
        if (!(step > 0)) {
          throw new Error(`The step ${value} is not a number above 0.\n${USAGE}`);
        }
        break;
      case '--base':
        base = value;
        break;
      case '--json':
        json = value;
        break;
      case '--jobs':
        jobs = Number(value);
        if (!Number.isInteger(jobs) || jobs < 1) {
          throw new Error(`The jobs ${value} are not a whole number above 0.\n${USAGE}`);
        }
        break;
      default:
        throw new Error(`The option ${arg ?? ''} is not known.\n${USAGE}`);
    }
    i++;
  }
  if (variants.length > 0 && sets.length > 0) {
    throw new Error(
      `With --variant, each --set goes after a --variant, and "--set ${sets[0] ?? ''}" comes before the first one.\n${USAGE}`,
    );
  }
  if (variants.length > 0 && json !== null) {
    throw new Error(`The options --variant and --json do not go together.\n${USAGE}`);
  }
  for (const changes of [sets, ...variants.map((variant) => variant.sets)]) {
    setHolds(changes.join(';')).undo();
  }
  return { midi, demos, step, base, json, jobs, sets, variants };
}

async function probeFiles(options: ProbeOptions): Promise<ProbeFile[]> {
  const midi = options.midi.map((path) => ({
    file: basename(path),
    bytes: new Uint8Array(readFileSync(path)),
  }));
  if (options.midi.length > 0 && options.demos.length === 0) {
    return midi;
  }
  const all = await probeDemos();
  const demos =
    options.demos.length === 0
      ? all
      : options.demos.map((id) => {
          const found = all.find((demo) => demo.file === `${id}.mid`);
          if (!found) {
            throw new Error(
              `The demo ${id} is not known. The demos are: ${all.map((d) => d.file).join(', ')}.`,
            );
          }
          return found;
        });
  return [...demos.map((d) => ({ file: d.file, bytes: d.bytes })), ...midi];
}

function bodyBoxes(model: PlayerModel): Box3[] {
  const moving = new Set(MOVING.map(boneIndex));
  const boxes = new Map<number, Box3>();
  const { positions, bones } = model.mesh;
  const corner = new Vector3();
  for (let t = 0; t < positions.length / 9; t++) {
    const bone = bones[t * 3] ?? 0;
    if (moving.has(bone)) {
      continue;
    }
    const y =
      ((positions[t * 9 + 1] ?? 0) + (positions[t * 9 + 4] ?? 0) + (positions[t * 9 + 7] ?? 0)) / 3;
    const key = bone * 100 + Math.floor(y / BAND_HEIGHT);
    const box = boxes.get(key) ?? new Box3();
    for (let k = 0; k < 3; k++) {
      box.expandByPoint(corner.fromArray(positions, t * 9 + k * 3));
    }
    boxes.set(key, box);
  }
  return [...boxes.values()];
}

function bindTriangles(model: PlayerModel, bones: readonly BoneName[]): Triangle[] {
  const wanted = new Set(bones.map(boneIndex));
  const { positions, bones: owners } = model.mesh;
  const triangles: Triangle[] = [];
  for (let t = 0; t < positions.length / 9; t++) {
    if (wanted.has(owners[t * 3] ?? -1)) {
      const at = (k: number): Vector3 => new Vector3().fromArray(positions, t * 9 + k * 3);
      triangles.push(new Triangle(at(0), at(1), at(2)));
    }
  }
  return triangles;
}

function playerData(scene: TestScene): PlayerData[] {
  return scene.layout.players.map((place, index) => {
    const { species, instrument, kettles, support } = place.cast;
    const model = scene.models.get(species, instrument, kettles, support);
    const toStage = new Matrix4().makeRotationY(place.facing).setPosition(...place.position);
    const owners = new Set(model.mesh.bones);
    const body = bodyBoxes(model);
    return {
      index,
      label: `${species} ${instrument} (player ${index})`,
      model,
      toStage,
      fromStage: toStage.clone().invert(),
      body,
      bodyBounds: body.reduce((all, box) => all.union(box), new Box3()),
      pawLoops: {
        L: openLoops(bindTriangles(model, PAWS.L)),
        R: openLoops(bindTriangles(model, PAWS.R)),
      },
      held: { L: owners.has(boneIndex(HELD.L)), R: owners.has(boneIndex(HELD.R)) },
    };
  });
}

function instrumentSurface(posed: PosedSkeleton): ClosedSurface | null {
  const family = MOTION_FAMILIES[posed.model.instrument.id];
  if (family === 'keyboard') {
    return pianoCase(posed).surface;
  }
  if (family !== 'percussion') {
    return null;
  }
  const part = posedPart(posed, ['instrument']);
  const shells = (part.closed?.() ?? [part]).filter((shell) => openLoops(shell.triangles) === 0);
  return shells.length > 0
    ? closeSurface(
        shells.flatMap((shell) => shell.triangles),
        0,
      )
    : null;
}

function cornersOf(part: PosedPart): Vector3[] {
  return part.triangles.flatMap((t) => [t.a, t.b, t.c]);
}

interface HeldCorners {
  readonly shaft: Vector3[];
  readonly head: Vector3[];
}

function shaftAndHead(
  posed: PosedSkeleton,
  bone: (typeof HELD)['L' | 'R'],
  corners: readonly Vector3[],
): HeldCorners {
  const target = posed.model.instrument.targets.find(
    (t) => t.kind === 'mallet-head' && t.bone === bone,
  );
  if (!target) {
    return { shaft: [...corners], head: [] };
  }
  const middle = new Vector3(...posedPiecePoint(posed, { bone, at: target.from }));
  const near = corners.map((c) => c.distanceTo(middle)).filter((d) => d < BALL_REACH);
  const radius = near.length > 0 ? Math.max(...near) : 0;
  return {
    shaft: corners.filter((c) => c.distanceTo(middle) > radius + 0.005),
    head: [middle],
  };
}

function onStage(part: PosedPart, toStage: Matrix4): PosedPart {
  const box = new Box3();
  const triangles = part.triangles.map((t) => {
    const moved = new Triangle(
      t.a.clone().applyMatrix4(toStage),
      t.b.clone().applyMatrix4(toStage),
      t.c.clone().applyMatrix4(toStage),
    );
    box.expandByPoint(moved.a).expandByPoint(moved.b).expandByPoint(moved.c);
    return moved;
  });
  return { triangles, box };
}

function boxDepth(points: readonly Vector3[], player: PlayerData): number {
  let deepest = 0;
  const local = new Vector3();
  for (const point of points) {
    local.copy(point).applyMatrix4(player.fromStage);
    if (!player.bodyBounds.containsPoint(local)) {
      continue;
    }
    for (const box of player.body) {
      if (!box.containsPoint(local)) {
        continue;
      }
      const depth = Math.min(
        local.x - box.min.x,
        box.max.x - local.x,
        local.y - box.min.y,
        box.max.y - local.y,
        local.z - box.min.z,
        box.max.z - local.z,
      );
      deepest = Math.max(deepest, depth);
    }
  }
  return deepest;
}

function measurePlayer(
  player: PlayerData,
  posed: PosedSkeleton,
  song: number,
  worst: Readonly<Record<MeasureName, Worst>>,
): void {
  const paw = { L: posedPart(posed, PAWS.L), R: posedPart(posed, PAWS.R) };
  const held = {
    L: player.held.L ? posedPart(posed, [HELD.L]) : null,
    R: player.held.R ? posedPart(posed, [HELD.R]) : null,
  };

  let pawDepth = 0;
  if (paw.L.box.intersectsBox(paw.R.box)) {
    const closedL = closedPart(posed, PAWS.L, player.pawLoops.L);
    const closedR = closedPart(posed, PAWS.R, player.pawLoops.R);
    pawDepth = Math.max(
      closedDepth(cornersOf(paw.L), closedR).depth,
      closedDepth(cornersOf(paw.R), closedL).depth,
    );
  }
  if (worst['paw in paw'].add(pawDepth, player.label, song)) {
    worst['paw in paw'].over++;
  }

  const crosses = (['L', 'R'] as const).some((side) => {
    const own = held[side];
    const other = side === 'L' ? 'R' : 'L';
    const otherHeld = held[other];
    return (
      own !== null &&
      (partDistance(own, paw[other], CONTACT) === 0 ||
        (otherHeld !== null && partDistance(own, otherHeld, CONTACT) === 0))
    );
  });
  worst['held across'].add(crosses ? 1 : 0, player.label, song);
  if (crosses) {
    worst['held across'].over++;
  }

  const surface = instrumentSurface(posed);
  if (surface) {
    const points = [...cornersOf(paw.L), ...cornersOf(paw.R)];
    for (const side of ['L', 'R'] as const) {
      const part = held[side];
      if (part) {
        const { shaft, head } = shaftAndHead(posed, HELD[side], cornersOf(part));
        points.push(...shaft, ...head);
      }
    }
    if (worst['in instrument'].add(closedDepth(points, surface).depth, player.label, song)) {
      worst['in instrument'].over++;
    }
  }

  const low = posedPart(posed, ['instrument', HELD.L, HELD.R]);
  const under = low.triangles.length > 0 ? Math.max(0, -low.box.min.y) : 0;
  if (worst['under floor'].add(under, player.label, song)) {
    worst['under floor'].over++;
  }
}

function probeFile(file: ProbeFile, step: number): FileResult {
  const scene = sceneOf(file.bytes);
  const players = playerData(scene);
  const worst: Record<MeasureName, Worst> = {
    seats: new Worst(0),
    'paw in paw': new Worst(CONTACT),
    'held across': new Worst(0),
    'in instrument': new Worst(CONTACT),
    'under floor': new Worst(FLOOR_LIMIT),
    'between players': new Worst(0),
  };

  const obstacles = layoutObstacles(scene.layout, scene.models);
  const pairs: [Obstacle, Obstacle][] = [];
  for (const [i, a] of obstacles.entries()) {
    for (const b of obstacles.slice(i + 1)) {
      if (obstaclesTouch(a, b, 0)) {
        pairs.push([a, b]);
      }
    }
  }
  worst.seats.value = pairs.length;
  worst.seats.over = pairs.length;
  worst.seats.who =
    pairs.length > 0 ? pairs.map(([a, b]) => `${a.label} | ${b.label}`).join('; ') : null;

  const near: [PlayerData, PlayerData][] = [];
  for (const [i, a] of players.entries()) {
    for (const b of players.slice(i + 1)) {
      const oa = obstacleOfPlayer(obstacles, scene, a);
      const ob = obstacleOfPlayer(obstacles, scene, b);
      if (oa && ob && obstaclesTouch(oa, ob, NEAR)) {
        near.push([a, b]);
      }
    }
  }

  const buffer = createScenePose(scene.plan);
  const audible = allAudible(scene.score);
  let samples = 0;
  for (let song = 0; song <= scene.score.durationSec; song += step) {
    samples++;
    const [, wall, transport] = playSample(scene, song);
    const pose = poseAt(scene.plan, song, wall, transport, audible, buffer);
    const staged = new Map<number, StagedPlayer>();
    for (const player of players) {
      const own = pose.players[player.index];
      if (!own) {
        continue;
      }
      const posed = poseSkeleton(player.model, own);
      measurePlayer(player, posed, song, worst);
      if (near.some(([a, b]) => a === player || b === player)) {
        const moving = onStage(posedPart(posed, MOVING), player.toStage);
        staged.set(player.index, { moving, corners: cornersOf(moving) });
      }
    }
    for (const [a, b] of near) {
      const sa = staged.get(a.index);
      const sb = staged.get(b.index);
      if (!sa || !sb) {
        continue;
      }
      const touch = partDistance(sa.moving, sb.moving, CONTACT) === 0;
      const depth = Math.max(boxDepth(sa.corners, b), boxDepth(sb.corners, a));
      const value = touch ? Math.max(depth, 1e-3) : depth;
      if (worst['between players'].add(value, `${a.label} | ${b.label}`, song) || touch) {
        worst['between players'].over++;
      }
    }
  }

  const result = (name: MeasureName): MeasureResult => {
    const w = worst[name];
    const share = w.over / Math.max(1, samples);
    return {
      value: name === 'held across' ? share : w.value,
      share: name === 'seats' ? w.over : share,
      limit: w.limit,
      who: w.who,
      at: name === 'seats' ? null : w.at,
    };
  };
  const measures: Record<MeasureName, MeasureResult> = {
    seats: result('seats'),
    'paw in paw': result('paw in paw'),
    'held across': result('held across'),
    'in instrument': result('in instrument'),
    'under floor': result('under floor'),
    'between players': result('between players'),
  };
  return { file: file.file, players: players.length, samples, measures };
}

function obstacleOfPlayer(
  obstacles: readonly Obstacle[],
  scene: TestScene,
  player: PlayerData,
): Obstacle | undefined {
  const { cast } = scene.layout.players[player.index] ?? {};
  if (!cast) {
    return undefined;
  }
  const label = `${cast.species} ${cast.instrument} (seat ${cast.seatIndex}, player ${cast.player})`;
  return obstacles.find((o) => o.label === label);
}

export function clips(name: MeasureName, result: MeasureResult): boolean {
  return name === 'seats' ? result.share > 0 : result.share > SHARE_LIMIT;
}

function valueText(name: MeasureName, result: MeasureResult): string {
  if (name === 'seats') {
    return `${result.share} pairs`;
  }
  const share = `${(100 * result.share).toFixed(1)}%`;
  const text = name === 'held across' ? share : `${(100 * result.value).toFixed(1)} cm, ${share}`;
  return clips(name, result) ? `${text} CLIP` : text;
}

function worstText(result: MeasureResult): string {
  if (result.who === null) {
    return '-';
  }
  return result.at === null ? result.who : `${result.who} at ${result.at.toFixed(2)} s`;
}

export function outputLines(
  tree: ProbeOutput,
  base: ProbeOutput | null,
  label: string | null,
): string[] {
  const lines = [
    `Clip probe of ${tree.files.length} files at steps of ${tree.step} s${label ? `, with ${label} in parentheses` : ''}. A depth gives the share of the samples over ${(100 * CONTACT).toFixed(1)} cm (${(100 * FLOOR_LIMIT).toFixed(1)} cm under the floor). A measure clips when the share is over ${(100 * SHARE_LIMIT).toFixed(0)}%.`,
    SCOPE,
    '',
    `| File | Players | Samples | ${MEASURES.join(' | ')} | Verdict |${base ? ' Base |' : ''}`,
    `|---|---|---|${MEASURES.map(() => '---|').join('')}---|${base ? '---|' : ''}`,
  ];
  const { rows, details } = tableRows(tree, base, null);
  lines.push(...rows);
  if (details.length > 0) {
    lines.push('', 'The worst sample of each measure that clips:', ...details);
  }
  return lines;
}

export function variantLines(
  blocks: readonly { readonly variant: ClipVariant; readonly output: ProbeOutput }[],
  base: ProbeOutput | null,
  label: string | null,
): string[] {
  const [first] = blocks;
  const lines = [
    `Clip probe of ${first?.output.files.length ?? 0} files in ${blocks.length} variants at steps of ${first?.output.step ?? 0} s${label ? `, with ${label} in parentheses` : ''}. A depth gives the share of the samples over ${(100 * CONTACT).toFixed(1)} cm (${(100 * FLOOR_LIMIT).toFixed(1)} cm under the floor). A measure clips when the share is over ${(100 * SHARE_LIMIT).toFixed(0)}%.`,
    SCOPE,
    '',
    ...blocks.map(({ variant }) => `- ${variant.name}: ${variant.sets.join(';') || 'no change'}`),
    '',
    `| Variant | File | Players | Samples | ${MEASURES.join(' | ')} | Verdict |${base ? ' Base |' : ''}`,
    `|---|---|---|---|${MEASURES.map(() => '---|').join('')}---|${base ? '---|' : ''}`,
  ];
  const details: string[] = [];
  for (const { variant, output } of blocks) {
    const table = tableRows(output, base, variant.name);
    lines.push(...table.rows);
    details.push(...table.details);
  }
  if (details.length > 0) {
    lines.push('', 'The worst sample of each measure that clips:', ...details);
  }
  return lines;
}

interface TableRows {
  readonly rows: readonly string[];
  readonly details: readonly string[];
}

function tableRows(tree: ProbeOutput, base: ProbeOutput | null, variant: string | null): TableRows {
  const lines: string[] = [];
  const details: string[] = [];
  const first = variant === null ? '' : ` ${variant} |`;
  const lead = variant === null ? '' : `${variant}, `;
  for (const file of tree.files) {
    const old = base?.files.find((f) => f.file === file.file) ?? null;
    const cells = MEASURES.map((name) => {
      const result = file.measures[name];
      if (clips(name, result)) {
        details.push(`- ${lead}${file.file}, ${name}: ${worstText(result)}`);
      }
      const before = old ? ` (${valueText(name, old.measures[name])})` : '';
      return `${valueText(name, result)}${before}`;
    });
    const verdict = (f: FileResult): string =>
      MEASURES.some((name) => clips(name, f.measures[name])) ? 'CLIP' : 'PASS';
    const baseCell = base ? ` ${old ? verdict(old) : '-'} |` : '';
    lines.push(
      `|${first} ${file.file} | ${file.players} | ${file.samples} | ${cells.join(' | ')} | ${verdict(file)} |${baseCell}`,
    );
  }
  return { rows: lines, details };
}

function fileOption(file: ProbeFile, options: ProbeOptions): string[] {
  const path = options.midi.find((m) => basename(m) === file.file);
  return path ? ['--midi', path] : ['--demo', file.file];
}

async function runProbe(options: ProbeOptions): Promise<ProbeOutput> {
  const files = await probeFiles(options);
  if (files.length <= 1 || options.jobs <= 1) {
    const changes = options.sets.length > 0 ? setHolds(options.sets.join(';')) : null;
    try {
      return {
        version: FORMAT,
        step: options.step,
        files: files.map((f) => probeFile(f, options.step)),
      };
    } finally {
      changes?.undo();
    }
  }
  const results = await withTempFolder(
    async (dir) => {
      const done: FileResult[] = [];
      for (let first = 0; first < files.length; first += options.jobs) {
        const batch = files.slice(first, first + options.jobs);
        const runs = batch.map((file, i) => ({
          command: process.execPath,
          args: [
            import.meta.filename,
            ...fileOption(file, options),
            ...options.sets.flatMap((set) => ['--set', set]),
            '--step',
            String(options.step),
            '--json',
            join(dir, `${first + i}.json`),
          ],
          cwd: ROOT,
        }));
        const ends = await runChildren(runs);
        for (const [i, end] of ends.entries()) {
          if (end.status !== 0) {
            throw new Error(`The probe of ${batch[i]?.file ?? '?'} failed: ${end.errors}`);
          }
          // SAFETY: the child writes the --json output of this script.
          const output = JSON.parse(
            readFileSync(join(dir, `${first + i}.json`), 'utf8'),
          ) as ProbeOutput;
          done.push(...output.files);
        }
      }
      return done;
    },
    { prefix: 'clip-probe-' },
  );
  return { version: FORMAT, step: options.step, files: results };
}

async function checkVariants(options: ProbeOptions, child: readonly string[]): Promise<void> {
  const label = options.base ? `${options.base} (${shortHash(options.base)})` : null;
  const base = options.base
    ? readOutput(await probeRef(options.base, 'clip-probe.ts', child, { prefix: 'clip-probe-' }))
    : null;
  const blocks: { readonly variant: ClipVariant; readonly output: ProbeOutput }[] = [];
  for (const variant of options.variants) {
    const text = await withTempFolder(
      async (dir) => {
        const file = join(dir, 'tree.json');
        const sets = variant.sets.flatMap((set) => ['--set', set]);
        await runChild(
          process.execPath,
          [import.meta.filename, ...child, ...sets, '--json', file],
          ROOT,
        );
        return readFileSync(file, 'utf8');
      },
      { prefix: 'clip-probe-' },
    );
    blocks.push({ variant, output: readOutput(text) });
  }
  console.log(variantLines(blocks, base, label).join('\n'));
}

function printChanges(sets: readonly string[]): void {
  if (sets.length === 0) {
    return;
  }
  const changes = setHolds(sets.join(';'));
  changes.undo();
  console.log(`The working tree takes the hold changes ${changes.text}.`);
}

function readOutput(text: string): ProbeOutput {
  // SAFETY: the text comes from the --json output of this script in a child process.
  return JSON.parse(text) as ProbeOutput;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const options = readOptions(args);
  const own = withoutOptions(args, ['--base', '--json', '--midi', '--set', '--variant']);
  const child = [...own, ...options.midi.flatMap((path) => ['--midi', path])];
  const sets = options.sets.flatMap((set) => ['--set', set]);
  if (options.variants.length > 0) {
    await checkVariants(options, child);
  } else if (options.base) {
    const label = `${options.base} (${shortHash(options.base)})`;
    printChanges(options.sets);
    const texts = await probeBeside(
      options.base,
      'clip-probe.ts',
      { base: child, tree: [...child, ...sets] },
      { prefix: 'clip-probe-' },
    );
    // SAFETY: each text comes from the --json output of this script in a child process.
    const base = JSON.parse(texts.base) as ProbeOutput;
    // SAFETY: as above.
    const tree = JSON.parse(texts.tree) as ProbeOutput;
    console.log(outputLines(tree, base, label).join('\n'));
    if (options.json) {
      writeFileSync(options.json, `${JSON.stringify({ base, tree }, null, 1)}\n`);
    }
  } else {
    if (!options.json) {
      printChanges(options.sets);
    }
    const output = await runProbe(options);
    if (options.json) {
      writeFileSync(options.json, `${JSON.stringify(output, null, 1)}\n`);
    } else {
      console.log(outputLines(output, null, null).join('\n'));
    }
  }
}
