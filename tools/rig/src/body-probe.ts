/**
 * Probes the rest joints and a hash of the body mesh of each species on each support, and the
 * skeleton and a hash of the mesh of each player of the section cast and of the conductor (design
 * 4.3, 4.4). It also probes a hash of the poses of each player of each demo in each set of
 * samples: the rest pose, the lift, the play, and the return to rest after a pause (design 5.1,
 * 5.2). Two runs on two commits show if a change moved a body or a pose: the JSON of the same code
 * is the same, byte for byte.
 *
 * Usage: pnpm body-probe [--out <file>] [--no-poses]
 *        pnpm body-probe --compare <base.json> <new.json>
 *        pnpm body-probe --base <ref>
 *
 * --out <file>                      Writes the JSON in addition to the summary and SHA-256.
 *                                   Default: none.
 * --no-poses                        Probes only the bodies and the players. Default: includes poses.
 * --compare <base.json> <new.json>  Compares two JSON files and exits with 1 on a difference.
 * --base <ref>                      Probes <ref> and the working tree, and exits with 1 on a
 *                                   difference.
 */
import { createHash } from 'node:crypto';
import type { Hash } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

import { buildBiped } from '@pawchestra/core/models/biped.ts';
import type { BodyBones } from '@pawchestra/core/models/biped.ts';
import { CONDUCTOR, SECTION_INSTRUMENTS, SECTION_SPECIES } from '@pawchestra/core/models/cast.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { MeshBuilder } from '@pawchestra/core/models/mesh.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import { INSTRUMENT_SUPPORTS, buildPlayer, stanceOn } from '@pawchestra/core/models/player.ts';
import type { Support } from '@pawchestra/core/models/props.ts';
import { BONE_NAMES } from '@pawchestra/core/models/rig.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import { bodyRenderMesh, bodyRigOf } from '@pawchestra/core/models/body.ts';
import type { SmoothNormals, BodyRenderMesh } from '@pawchestra/core/models/body.ts';
import type { SpeciesId, SpeciesParams } from '@pawchestra/core/models/species.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { LOWER_MAX_SEC } from '@pawchestra/core/pose/rest.ts';
import { NOT_STARTED, PLAYING, allAudible, sceneOf } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import type { AnimalPose, Transport } from '@pawchestra/core/pose/types.ts';
import { patchedDemos } from '@pawchestra/core/test-demos.ts';
import { probeCommit, probeJson, runCompareModes } from '@pawchestra/measure/probe-compare.ts';
import type { ProbeComparison } from '@pawchestra/measure/probe-compare.ts';

const PROBE_SUPPORTS = ['chair', 'stool', 'bench', 'stand'] as const satisfies readonly Support[];

type JointTable = Record<string, Vec3 | number>;

export const MESH_FIELDS = [
  'positions',
  'colors',
  'bones',
  'blendBones',
  'blendWeights',
  'finishes',
  'correctives',
  'normals',
] as const;

type MeshField = (typeof MESH_FIELDS)[number];

type FieldHashes = Partial<Record<MeshField, string>>;

interface BodyProbe {
  readonly joints: Readonly<JointTable>;
  readonly triangles: number;
  readonly mesh: string;
  readonly fields?: Readonly<FieldHashes>;
}

interface PlayerProbe {
  readonly skeleton: Readonly<Record<string, Vec3>>;
  readonly triangles: number;
  readonly mesh: string;
  readonly fields?: Readonly<FieldHashes>;
}

export const POSE_SETS = ['rest', 'lift', 'play', 'lower'] as const;

type PoseSetName = (typeof POSE_SETS)[number];

export type PoseSample = readonly [song: number, wall: number, transport: Transport];

interface PoseSetProbe {
  readonly hash: string;
  readonly steps: string;
}

export interface DemoPoses {
  readonly samples: Readonly<Record<string, readonly (readonly [number, number])[]>>;
  readonly players: Readonly<Record<string, Readonly<Record<string, PoseSetProbe>>>>;
}

interface BodiesProbe {
  readonly species: Readonly<Record<string, Readonly<Record<string, BodyProbe>>>>;
  readonly players: Readonly<Record<string, PlayerProbe>>;
}

export interface Probe extends BodiesProbe {
  readonly poses?: Readonly<Record<string, DemoPoses>>;
}

export function round(value: number): number {
  const rounded = Math.round(value * 1e6) / 1e6;
  return rounded === 0 ? 0 : rounded;
}

function roundPoint(point: Vec3): Vec3 {
  return [round(point[0]), round(point[1]), round(point[2])];
}

interface FieldValues {
  readonly field: MeshField;
  readonly lists: readonly ArrayLike<number>[];
  readonly exact: boolean;
}

function fieldValues(mesh: MeshData, bodyMesh: BodyRenderMesh | null): FieldValues[] {
  const fields: FieldValues[] = [
    { field: 'positions', lists: [mesh.positions], exact: false },
    { field: 'colors', lists: [mesh.colors], exact: false },
    { field: 'bones', lists: [mesh.bones], exact: true },
    { field: 'blendBones', lists: [mesh.blendBones], exact: true },
    { field: 'blendWeights', lists: [mesh.blendWeights], exact: false },
    { field: 'finishes', lists: [mesh.finishes], exact: true },
  ];
  if (bodyMesh) {
    fields.push({ field: 'correctives', lists: bodyMesh.correctives, exact: false });
    const normals: SmoothNormals | undefined = bodyMesh.normals;
    if (normals) {
      fields.push({ field: 'normals', lists: [normals.corners, ...normals.moves], exact: false });
    }
  }
  return fields;
}

function addField(hash: Hash, values: FieldValues): void {
  for (const [i, list] of values.lists.entries()) {
    const label = values.lists.length === 1 ? values.field : `${values.field}[${i}]`;
    hash.update(`${label}:${list.length};`);
    const rounded = Array.from(list, (v) => (values.exact ? v : round(v)));
    hash.update(rounded.join(','));
  }
}

export function meshHash(mesh: MeshData, bodyMesh: BodyRenderMesh | null = null): string {
  const hash = createHash('sha256');
  for (const values of fieldValues(mesh, bodyMesh)) {
    addField(hash, values);
  }
  return hash.digest('hex').slice(0, 16);
}

export function fieldHashes(mesh: MeshData, bodyMesh: BodyRenderMesh | null = null): FieldHashes {
  const hashes: FieldHashes = {};
  for (const values of fieldValues(mesh, bodyMesh)) {
    const hash = createHash('sha256');
    addField(hash, values);
    hashes[values.field] = hash.digest('hex').slice(0, 16);
  }
  return hashes;
}

function bodyMeshOf(
  species: SpeciesParams,
  standing: boolean,
  mesh: MeshData,
): BodyRenderMesh | null {
  if (!species.body) {
    return null;
  }
  return bodyRenderMesh(bodyRigOf(species.body, standing), mesh);
}

export function jointsOf(bones: BodyBones): JointTable {
  const sorted = Object.entries(bones.positions).toSorted(([a], [b]) => a.localeCompare(b));
  const landmarks = ['headCenter', 'mouth', 'floor', 'palmL', 'palmR', 'fingerBlockL'] as const;
  return Object.fromEntries([
    ['headHeight', round(bones.headHeight)],
    ...sorted.map(([name, point]) => [name, roundPoint(point)] as const),
    ...landmarks.map((name) => [name, roundPoint(bones[name])] as const),
  ]);
}

function probeBody(species: SpeciesParams, support: Support): BodyProbe {
  const builder = new MeshBuilder();
  const stance = stanceOn(support, species);
  const bones = buildBiped(builder, species, stance);
  const mesh = builder.build();
  const bodyMesh = bodyMeshOf(species, stance.kind === 'standing', mesh);
  return {
    joints: jointsOf(bones),
    triangles: mesh.finishes.length,
    mesh: meshHash(mesh, bodyMesh),
    fields: fieldHashes(mesh, bodyMesh),
  };
}

export function probeBodies(): BodiesProbe {
  const species: Record<string, Record<string, BodyProbe>> = {};
  for (const [id, params] of Object.entries<SpeciesParams>(SPECIES)) {
    const bySupport: Record<string, BodyProbe> = {};
    for (const support of PROBE_SUPPORTS) {
      bySupport[support] = probeBody(params, support);
    }
    species[id] = bySupport;
  }

  const players: Record<string, PlayerProbe> = {};
  const instruments = new Map<string, readonly InstrumentId[]>(Object.entries(SECTION_INSTRUMENTS));
  const cast: { key: string; id: SpeciesId; instrument: InstrumentId }[] = Object.entries(
    SECTION_SPECIES,
  ).flatMap(([section, list]) =>
    list.flatMap((id) =>
      (instruments.get(section) ?? []).map((instrument) => ({
        key: `${section}/${id}/${instrument}`,
        id,
        instrument,
      })),
    ),
  );
  cast.push({
    key: `conductor/${CONDUCTOR.species}/${CONDUCTOR.instrument}`,
    id: CONDUCTOR.species,
    instrument: CONDUCTOR.instrument,
  });
  for (const { key, id, instrument } of cast) {
    const player = buildPlayer(id, instrument, 4, INSTRUMENT_SUPPORTS[instrument]);
    const bodyMesh = player.bodyRig ? bodyRenderMesh(player.bodyRig, player.mesh) : null;
    const skeleton: Record<string, Vec3> = {};
    BONE_NAMES.forEach((name, i) => {
      const point = player.skeleton.positions[i];
      if (point) {
        skeleton[name] = roundPoint(point);
      }
    });
    players[key] = {
      skeleton,
      triangles: player.mesh.finishes.length,
      mesh: meshHash(player.mesh, bodyMesh),
      fields: fieldHashes(player.mesh, bodyMesh),
    };
  }
  return { species, players };
}

export const PLAY_STEP = 0.5;

export const STEP_DIGITS = 6;

const LIFTING: Transport = { ...PLAYING, changedAtWall: 10 };

const PAUSED: Transport = { ...PLAYING, playing: false, changedAtWall: 10, before: PLAYING };

/**
 * The rest pose has a sample at each second of 4 s of the wall clock before the first play. The
 * lift has a sample each 0.1 s in the first 4 s of a play from the count-in. The play has a sample
 * each {@link PLAY_STEP} of the song from the count-in to the end. The lowering has the samples of
 * a pause in the middle of the song and of a stop at its end, through the hold and the longest
 * lowering.
 */
function poseSamples(scene: TestScene): Record<PoseSetName, PoseSample[]> {
  const start = -countInAt(scene.plan.beats, 0).lengthSec;
  const end = scene.score.durationSec;
  const rest = Array.from({ length: 4 }, (_, i): PoseSample => [start, 10 + i, NOT_STARTED]);
  const lift = Array.from({ length: 40 }, (_, i): PoseSample => [
    Math.min(0, start + i * 0.1),
    10 + i * 0.1,
    LIFTING,
  ]);
  const play: PoseSample[] = [];
  for (let i = 0; start + i * PLAY_STEP <= end; i++) {
    const song = start + i * PLAY_STEP;
    play.push([song, 10 - start + song, PLAYING]);
  }
  const lower: PoseSample[] = [];
  for (const song of [end / 2, end]) {
    for (let i = 0; i * 0.5 < PAUSED.holdSec; i++) {
      lower.push([song, 10 + i * 0.5, PAUSED]);
    }
    for (let i = 0; i * 0.1 < LOWER_MAX_SEC; i++) {
      lower.push([song, 10 + PAUSED.holdSec + i * 0.1, PAUSED]);
    }
  }
  return { rest, lift, play, lower };
}

export function poseValues(pose: AnimalPose): Int32Array {
  const instrument = pose.instrumentOffset ?? [0, 0, 0];
  const values = new Int32Array(pose.rotations.length + 10);
  let k = 0;
  for (const list of [pose.rotations, pose.rootOffset, pose.slideOffset, instrument]) {
    for (const value of list) {
      values[k++] = Math.round(value * 1e6);
    }
  }
  values[k] = Math.round(pose.blink * 1e6);
  return values;
}

export function stepHash(values: Int32Array): string {
  let hash = 0x811c9dc5;
  for (const value of values) {
    hash = Math.imul(hash ^ value, 0x01000193);
  }
  return (hash >>> (32 - STEP_DIGITS * 4)).toString(16).padStart(STEP_DIGITS, '0');
}

export function probeScenePoses(scene: TestScene): DemoPoses {
  const sets = poseSamples(scene);
  const buffer = createScenePose(scene.plan);
  const audible = allAudible(scene.score);
  const keys = scene.layout.players.map(({ cast }, index) => {
    const section = scene.score.seats[cast.seatIndex]?.section ?? 'none';
    return `${index} ${section}/${cast.species}/${cast.instrument}`;
  });
  if (scene.plan.conductor) {
    keys.push(`conductor/${CONDUCTOR.species}/${CONDUCTOR.instrument}`);
  }

  const players: Record<string, Record<string, PoseSetProbe>> = {};
  for (const name of POSE_SETS) {
    const hashes: Hash[] = keys.map(() => createHash('sha256'));
    const steps: string[][] = keys.map(() => []);
    for (const [song, wall, transport] of sets[name]) {
      const pose = poseAt(scene.plan, song, wall, transport, audible, buffer);
      const all = pose.conductor ? [...pose.players, pose.conductor] : pose.players;
      for (const [i, player] of all.entries()) {
        const values = poseValues(player);
        hashes[i]?.update(values);
        steps[i]?.push(stepHash(values));
      }
    }
    for (const [i, key] of keys.entries()) {
      players[key] = {
        ...players[key],
        [name]: {
          hash: hashes[i]?.digest('hex').slice(0, 16) ?? '',
          steps: steps[i]?.join('') ?? '',
        },
      };
    }
  }

  const samples = Object.fromEntries(
    POSE_SETS.map((name) => [
      name,
      sets[name].map(([song, wall]): readonly [number, number] => [round(song), round(wall)]),
    ]),
  );
  return { samples, players };
}

async function probePoses(): Promise<Record<string, DemoPoses>> {
  const poses: Record<string, DemoPoses> = {};
  for (const demo of await patchedDemos()) {
    poses[demo.id] = probeScenePoses(sceneOf(demo.bytes));
  }
  return poses;
}

export async function runProbe(): Promise<Probe> {
  const bodies = probeBodies();
  return { ...bodies, poses: await probePoses() };
}

interface SetSamples {
  readonly samples: readonly (readonly [number, number])[];
  readonly steps: string;
}

function firstDifference(a: SetSamples, b: SetSamples): string {
  const count = Math.max(a.samples.length, b.samples.length);
  for (let i = 0; i < count; i++) {
    const at = (side: SetSamples): string =>
      `${String(side.samples[i])} ${side.steps.slice(i * STEP_DIGITS, (i + 1) * STEP_DIGITS)}`;
    if (at(a) !== at(b)) {
      const [song, wall] = b.samples[i] ?? a.samples[i] ?? [Number.NaN, Number.NaN];
      return `sample ${i + 1} of ${b.samples.length} (song ${song.toFixed(2)} s, wall ${wall.toFixed(2)} s)`;
    }
  }
  return 'a sample that the short hashes do not show';
}

interface PoseComparison {
  readonly sets: number;
  readonly equal: number;
  readonly lines: readonly string[];
}

function comparePoses(
  base: Readonly<Record<string, DemoPoses>>,
  next: Readonly<Record<string, DemoPoses>>,
): PoseComparison {
  let sets = 0;
  let equal = 0;
  const lines: string[] = [];
  for (const demo of new Set([...Object.keys(base), ...Object.keys(next)])) {
    const a = base[demo];
    const b = next[demo];
    const keys = new Set([...Object.keys(a?.players ?? {}), ...Object.keys(b?.players ?? {})]);
    for (const key of keys) {
      const pa = a?.players[key];
      const pb = b?.players[key];
      if (!a || !b || !pa || !pb) {
        sets += POSE_SETS.length;
        lines.push(`pose ${demo} ${key}: missing in the ${pa ? 'new probe' : 'base'}`);
        continue;
      }
      const changed: string[] = [];
      for (const name of new Set([...Object.keys(pa), ...Object.keys(pb)])) {
        sets += 1;
        const sa: SetSamples = { samples: a.samples[name] ?? [], steps: pa[name]?.steps ?? '' };
        const sb: SetSamples = { samples: b.samples[name] ?? [], steps: pb[name]?.steps ?? '' };
        const sameTimes = JSON.stringify(sa.samples) === JSON.stringify(sb.samples);
        if (pa[name] && pa[name]?.hash === pb[name]?.hash && sameTimes) {
          equal += 1;
        } else {
          changed.push(`${name} from ${firstDifference(sa, sb)}`);
        }
      }
      if (changed.length > 0) {
        lines.push(`pose ${demo} ${key}: ${changed.join(', ')}`);
      }
    }
  }
  return { sets, equal, lines };
}

export function meshChange(
  a: Pick<BodyProbe, 'mesh' | 'fields'>,
  b: Pick<BodyProbe, 'mesh' | 'fields'>,
): string {
  if (a.mesh === b.mesh) {
    return 'mesh same';
  }
  if (!a.fields || !b.fields) {
    return `mesh differs (no field hashes in the ${a.fields ? 'new probe' : 'base'})`;
  }
  const changed = MESH_FIELDS.filter((field) => a.fields?.[field] !== b.fields?.[field]);
  return changed.length > 0 ? `mesh differs (${changed.join(', ')})` : 'mesh differs';
}

export function compareProbes(base: Probe, next: Probe): ProbeComparison {
  const same = (a: JointTable | Vec3 | undefined, b: JointTable | Vec3 | undefined): boolean =>
    JSON.stringify(a) === JSON.stringify(b);
  const lines: string[] = [];
  let bodies = 0;
  let equalBodies = 0;
  const ids = [...new Set([...Object.keys(base.species), ...Object.keys(next.species)])];
  for (const id of ids) {
    const supports = new Set([
      ...Object.keys(base.species[id] ?? {}),
      ...Object.keys(next.species[id] ?? {}),
    ]);
    for (const support of supports) {
      const a = base.species[id]?.[support];
      const b = next.species[id]?.[support];
      bodies += 1;
      const mesh = a?.mesh === b?.mesh;
      const joints = same(a?.joints, b?.joints);
      if (a && b && mesh && joints) {
        equalBodies += 1;
      } else {
        const fields = a && b ? meshChange(a, b) : `mesh ${mesh ? 'same' : 'differs'}`;
        lines.push(`body ${id} ${support}: ${fields}, joints ${joints ? 'same' : 'differ'}`);
      }
    }
  }
  let players = 0;
  let equalPlayers = 0;
  for (const key of new Set([...Object.keys(base.players), ...Object.keys(next.players)])) {
    const a = base.players[key];
    const b = next.players[key];
    players += 1;
    if (a && b && a.mesh === b.mesh && same(a.skeleton, b.skeleton)) {
      equalPlayers += 1;
      continue;
    }
    const moved =
      a && b
        ? Object.keys(a.skeleton).filter((name) => !same(a.skeleton[name], b.skeleton[name]))
        : [];
    const mesh = a && b ? meshChange(a, b) : `mesh ${a?.mesh === b?.mesh ? 'same' : 'differs'}`;
    lines.push(
      `player ${key}: ${mesh}, moved bones: ${moved.join(' ') || (a && b ? 'none' : 'missing')}`,
    );
  }
  const poses = comparePoses(base.poses ?? {}, next.poses ?? {});
  const missing = [
    ...(base.poses ? [] : ['poses missing in the base']),
    ...(next.poses ? [] : ['poses missing in the new probe']),
  ];
  return {
    counts: [
      `bodies equal: ${equalBodies} of ${bodies}`,
      `players equal: ${equalPlayers} of ${players}`,
      `pose sets equal: ${poses.equal} of ${poses.sets}`,
    ],
    differences: [...lines, ...(missing.length > 0 ? missing : poses.lines)],
  };
}

export const PROBE_FORMAT = 1;

export function probeText(probe: Probe): string {
  return probeJson(PROBE_FORMAT, probe);
}

export function probeRef(ref: string, parent: string = tmpdir(), poses = true): Promise<Probe> {
  return probeCommit(ref, {
    script: 'body-probe.ts',
    args: poses ? [] : ['--no-poses'],
    format: PROBE_FORMAT,
    parent,
    prefix: 'body-probe-',
    scripts: [],
  });
}

export function summarize(probe: Probe, json: string): string[] {
  const species = Object.values(probe.species);
  const bodies = species.reduce((sum, supports) => sum + Object.keys(supports).length, 0);
  const demos = Object.values(probe.poses ?? {});
  const sets = demos
    .flatMap((demo) => Object.values(demo.players))
    .reduce((sum, player) => sum + Object.keys(player).length, 0);
  const hash = createHash('sha256').update(json).digest('hex');
  return [
    `species ${species.length}, bodies ${bodies}, players ${Object.keys(probe.players).length}, demos ${demos.length}, pose sets ${sets}`,
    `sha256 of the JSON: ${hash}`,
  ];
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  await runCompareModes(args, {
    name: 'body-probe',
    probeRef: (ref) => probeRef(ref),
    runProbe,
    compare: compareProbes,
  });
  // The JSON is about 1 MB, so only --out writes it. The summary is a few lines.
  const outIndex = args.indexOf('--out');
  const probe: Probe = args.includes('--no-poses') ? probeBodies() : await runProbe();
  const text = probeText(probe);
  const out = outIndex >= 0 ? args[outIndex + 1] : undefined;
  if (out) {
    await writeFile(out, text);
  }
  const next = out ? `Wrote ${out}.` : 'Write the JSON with --out <file>.';
  console.log([...summarize(probe, text), next].join('\n'));
}
