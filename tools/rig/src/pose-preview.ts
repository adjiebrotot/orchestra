/**
 * Writes the pose that the app draws for the first player of a role into a JSON file for the
 * preview in Blender (`tools/rig/blender/body_preview.py`, design 4.4, "Hand rig"). Each moment
 * gives the turn and the head of each bone of the skin, the arm segments and the helpers too
 * (`poseBodyBones()`), and the weight of each morph target, in the axes and the units of the
 * `.blend`. A moment of `ROLE_VIEWS` of `tools/rig/src/close-views/roles.ts` (`--moments`) poses
 * the gallery page of that moment, with the test notes of the role. A demo time (`--times`) poses
 * the seat of the first player of the role in the demo of `--demo`, or in the first demo with the
 * role. With no `--times`, the file holds each moment of the role. With `--times` and no
 * `--moments`, it holds only the demo times, and `--moments all` adds each moment.
 *
 * A standing stance of the body (`standingBody()`) puts the stance matrices before the pose, and
 * sets the leg shapes to 1. The app skins such a body twice, so the preview of that moment differs
 * from the app at the joints of the legs. `--skin` also writes, for `body_preview.py --check`, the
 * place of each vertex of the app in the bind of the GLB file, its posed place in the app
 * (`skinBodyMesh()` on the packed mesh), and its posed place from the data of the GLB file with the
 * same pose (the exact preview).
 *
 * `--glb <file>` takes the body of another GLB file, such as an export of `refresh_preview()`
 * (`tools/rig/src/glb-swap.ts`). `--from <file>` is the GLB file of the module in such a run.
 *
 * Usage: pnpm pose-preview <role> [--moments <name,...>] [--times <s,...>] [--demo <id>]
 *   [--wall <s>] [--set <changes>]... [--skin] [--glb <file>] [--out <file>]
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

import { viewsOf } from './close-views/role-args.ts';
import { castRoleOf, closeViewPath } from './close-views/roles.ts';
import type { RoleViews } from './close-views/roles.ts';
import { findRole, roleBodies, roleScene } from './fold-probe.ts';
import { runTool, speciesAnimal, takeGlb, withGlbBody } from './glb-swap.ts';
import { setHolds } from './hold-sets.ts';
import { probeDemos } from './probe-demos.ts';
import { ROOT, sha256 } from '@pawchestra/site/ref-tree.ts';
import {
  CORRECTIVE_NAMES,
  LEG_CORRECTIVE_NAMES,
  ANIMALS,
  eyeVertices,
  keptCorrectives,
  orderByFirstUse,
  raisesOf,
  readGlb,
  readSkeleton,
  settingsOf,
  weldMesh,
} from './body-module.ts';
import type { Glb } from './body-module.ts';
import {
  galleryMove,
  gallerySupport,
  galleryTransport,
  moveTransport,
  selectItems,
  speciesItems,
} from '@pawchestra/web/gallery/items.ts';
import type { GalleryItem } from '@pawchestra/web/gallery/items.ts';
import { DEFAULT_TEST_NOTES, parseTestNotes } from '@pawchestra/web/gallery/notes.ts';
import { galleryPlan } from '@pawchestra/web/gallery/plan.ts';
import type { GalleryAnimal } from '@pawchestra/web/gallery/plan.ts';
import { keyLightPlace } from '@pawchestra/core/models/beam.ts';
import { CONDUCTOR } from '@pawchestra/core/models/cast.ts';
import { buildPlayer } from '@pawchestra/core/models/player.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import { SPECIES } from '@pawchestra/core/models/species.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import { bodyOf } from '@pawchestra/core/models/body.ts';
import { BODY_BONES, BODY_PARENTS, unpackBodyMesh } from '@pawchestra/core/models/body-format.ts';
import type { Body, BodyBone, BodyMesh } from '@pawchestra/core/models/body-format.ts';
import {
  CLOSED_EYE_SCALE,
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
  standingBody,
  bodyOffsets,
} from '@pawchestra/core/models/body-rig.ts';
import type { BodyPose } from '@pawchestra/core/models/body-rig.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { countInAt } from '@pawchestra/core/pose/count-in.ts';
import { createScenePose, poseAt } from '@pawchestra/core/pose/pose-at.ts';
import { PLAYING, allAudible } from '@pawchestra/core/pose/test-scene.ts';
import type { TestScene } from '@pawchestra/core/pose/test-scene.ts';
import type { PosePlan } from '@pawchestra/core/pose/plan.ts';
import type { AnimalPose } from '@pawchestra/core/pose/types.ts';

const USAGE =
  'Usage: pnpm pose-preview <role> [--moments <name,...>] [--times <s,...>] [--demo <id>] [--wall <s>] [--set <changes>]... [--skin] [--glb <file>] [--out <file>]';

const VALUE_OPTIONS: ReadonlySet<string> = new Set([
  '--moments',
  '--times',
  '--demo',
  '--wall',
  '--set',
  '--from',
  '--out',
]);

const PREVIEW_FORMAT = 1;

const GALLERY_WALL = 10;

const DEMO_WALL = 10;

const FIT_LIMIT = 1e-5;

const RIGID_LIMIT = 1e-4;

const PACKED_LIMIT = 2.5e-4;

const DECIMALS = 7;

const MODEL_TO_BLEND = new Matrix3().set(-1, 0, 0, 0, 0, 1, 0, 1, 0);

interface Options {
  readonly role: string;
  readonly moments: readonly string[] | null;
  readonly times: readonly number[];
  readonly demo: string | null;
  readonly wall: number;
  readonly holds: string | null;
  readonly skin: boolean;
  readonly from: string | null;
  readonly out: string;
}

interface PreviewBone {
  readonly turn: readonly [number, number, number, number];
  readonly head: Vec3;
}

type Stance = 'bind' | 'standing';

interface StanceMatrices {
  readonly stance: Stance;
  readonly matrices: Float32Array | null;
}

interface FileMesh {
  readonly mesh: BodyMesh;
  readonly bind: number[];
}

interface PreviewMoment {
  readonly name: string;
  readonly source: string;
  readonly time: number;
  readonly wall: number;
  readonly stance: Stance;
  readonly bones: Readonly<Record<string, PreviewBone>>;
  readonly targets: Readonly<Record<string, number>>;
}

interface PreviewSkin {
  readonly bind: readonly number[];
  readonly app: Readonly<Record<string, readonly number[]>>;
  readonly exact: Readonly<Record<string, readonly number[]>>;
}

interface PosePreview {
  readonly version: number;
  readonly role: string;
  readonly species: SpeciesId;
  readonly animal: string;
  readonly glb: string;
  readonly sha256: string;
  readonly scale: number;
  readonly bones: readonly BodyBone[];
  readonly parents: Readonly<Record<string, string | null>>;
  readonly light: Vec3;
  readonly holds: string | null;
  readonly moments: readonly PreviewMoment[];
  readonly skin?: PreviewSkin;
}

interface BlendFrame {
  readonly scale: number;
  readonly toBlend: Matrix4;
  readonly toModel: Matrix4;
  readonly bones: readonly BodyBone[];
  readonly heads: ReadonlyMap<BodyBone, Vector3>;
}

interface Posed {
  readonly name: string;
  readonly source: string;
  readonly time: number;
  readonly wall: number;
  readonly model: PlayerModel;
  readonly pose: AnimalPose;
}

function optionsOf(args: readonly string[]): Options {
  const value = (name: string): string | null => {
    const at = args.indexOf(name);
    const next = at >= 0 ? args[at + 1] : undefined;
    if (at >= 0 && (next === undefined || next.startsWith('--'))) {
      throw new Error(`The option ${name} takes a value. ${USAGE}`);
    }
    return next ?? null;
  };
  const role = args.find(
    (arg, i) => !arg.startsWith('--') && !VALUE_OPTIONS.has(args[i - 1] ?? ''),
  );
  if (!role) {
    throw new Error(USAGE);
  }
  const list = (text: string | null): string[] | null =>
    text === null
      ? null
      : text.split(',').flatMap((item) => (item.trim() === '' ? [] : [item.trim()]));
  const times = (list(value('--times')) ?? []).map(Number);
  if (times.some((t) => !Number.isFinite(t))) {
    throw new Error(`The option --times takes song times in seconds. ${USAGE}`);
  }
  const wall = Number(value('--wall') ?? GALLERY_WALL);
  if (!Number.isFinite(wall)) {
    throw new Error(`The option --wall takes a time in seconds. ${USAGE}`);
  }
  const moments = list(value('--moments'));
  const sets = args.flatMap((arg, i) => (arg === '--set' ? [args[i + 1] ?? ''] : []));
  const from = value('--from');
  return {
    role,
    moments: moments?.join() === 'all' ? null : (moments ?? (times.length > 0 ? [] : null)),
    times,
    demo: value('--demo'),
    wall,
    holds: sets.length > 0 ? sets.join(';') : null,
    skin: args.includes('--skin'),
    from: from === null ? null : resolve(from),
    out: resolve(value('--out') ?? join(ROOT, 'scratch', 'pose-preview', `${role}.json`)),
  };
}

function galleryFacing(item: GalleryItem): number {
  return item.instrument === 'piano' ? -Math.PI / 2 : Math.PI;
}

function galleryPoses(views: RoleViews, names: readonly string[] | null, wall: number): Posed[] {
  const known = views.moments.map((moment) => moment.name);
  const unknown = (names ?? []).filter((name) => !known.includes(name));
  if (unknown.length > 0) {
    throw new Error(
      `The role has no moment ${unknown.join(', ')}. Its moments: ${known.join(', ')}.`,
    );
  }
  const notes = parseTestNotes(views.notes ?? DEFAULT_TEST_NOTES);
  if (!notes.ok) {
    throw new Error(`The test notes of the role are not valid at line ${notes.line}.`);
  }
  const view = views.views[0];
  if (!view) {
    throw new Error('The role has no view.');
  }

  const posed: Posed[] = [];
  for (const moment of views.moments.filter((m) => names === null || names.includes(m.name))) {
    const search = new URLSearchParams(closeViewPath(views, view, moment).split('?')[1] ?? '');
    const animals = selectItems(speciesItems(), search.get('only')).map((item) => ({
      item,
      model: buildPlayer(item.species, item.instrument, 4, gallerySupport(search, item.instrument)),
    }));
    const subject = animals[0];
    if (!subject) {
      throw new Error(`The gallery query ${search.toString()} shows no animal.`);
    }
    const lead = animals.find((a) => a.item.instrument === CONDUCTOR.instrument) ?? null;
    const place = (a: (typeof animals)[number], seatIndex: number): GalleryAnimal => ({
      model: a.model,
      place: {
        position: [0, 0, 0],
        facing: galleryFacing(a.item),
        cast: {
          seatIndex,
          player: 0,
          species: a.item.species,
          instrument: a.item.instrument,
          kettles: 4,
          support: a.model.support,
        },
      },
    });
    const players = animals.filter((a) => a !== lead);
    const plan = galleryPlan(
      players.map(place),
      lead ? place(lead, players.length) : null,
      notes.notes,
    );
    const pose = subjectPose(plan, players.indexOf(subject), moment.time, wall, search);
    if (!pose) {
      throw new Error(
        `The gallery gives no pose of the ${subject.item.species} at ${moment.name}.`,
      );
    }
    posed.push({
      name: moment.name,
      source: 'gallery',
      time: moment.time,
      wall,
      model: subject.model,
      pose,
    });
  }
  return posed;
}

function subjectPose(
  plan: PosePlan,
  k: number,
  time: number,
  wall: number,
  search: URLSearchParams,
): AnimalPose | null {
  const move = galleryMove(search);
  if (k >= 0) {
    const own = plan.players[k];
    if (!own) {
      return null;
    }
    if (!move) {
      return (
        poseAt(plan, time, wall, galleryTransport(search), [], createScenePose(plan)).players[k] ??
        null
      );
    }
    const alone: PosePlan = { ...plan, players: [own], conductor: null };
    const at = moveTransport(move, own.motion, wall);
    return poseAt(alone, time, wall, at, [], createScenePose(alone)).players[0] ?? null;
  }

  const own = plan.conductor;
  if (!own) {
    return null;
  }
  if (!move) {
    return poseAt(plan, time, wall, galleryTransport(search), [], createScenePose(plan)).conductor;
  }
  const alone: PosePlan = { ...plan, players: [], conductor: own };
  const at = moveTransport(move, own.motion, wall);
  return poseAt(alone, time, wall, at, [], createScenePose(alone)).conductor;
}

interface RoleSeat {
  readonly id: string;
  readonly scene: TestScene;
  readonly index: number | null;
  readonly model: PlayerModel;
}

async function roleSeat(name: string, demo: string | null): Promise<RoleSeat> {
  const role = findRole(name);
  if (!role) {
    throw new Error(`${name} is no role. ${USAGE}`);
  }
  for (const file of await probeDemos()) {
    const id = file.id;
    if (demo !== null && id !== demo) {
      continue;
    }
    const scene = roleScene(role, file.bytes);
    const body = roleBodies(role, scene)[0];
    if (body) {
      return { id, scene, index: body.index, model: body.model };
    }
  }
  throw new Error(`No demo${demo === null ? '' : ` ${demo}`} has a player of the role ${name}.`);
}

function demoPoses(seat: RoleSeat, times: readonly number[]): Posed[] {
  const { scene, index, model, id } = seat;
  const audible = allAudible(scene.score);
  const countIn = countInAt(scene.plan.beats, 0).lengthSec;
  return times.map((time) => {
    const wall = DEMO_WALL + countIn + time;
    // The pose arrays are scratch arrays of the buffer, so each time has its own buffer.
    const frame = poseAt(scene.plan, time, wall, PLAYING, audible, createScenePose(scene.plan));
    const pose = index === null ? frame.conductor : frame.players[index];
    if (!pose) {
      throw new Error(`The demo ${id} gives no pose of the role at ${time} s.`);
    }
    return { name: `${time.toFixed(2)}s`, source: id, time, wall, model, pose };
  });
}

function keyLight(seat: RoleSeat): Vec3 {
  const { layout } = seat.scene;
  const place = seat.index === null ? layout.conductor : layout.players[seat.index];
  const facing = place?.facing ?? 0;
  const up = new Vector3(0, 1, 0);
  const chest = new Vector3(...seat.model.bodyRig.body.heads.chest)
    .applyAxisAngle(up, facing)
    .add(new Vector3(...(place?.position ?? [0, 0, 0])));
  const toLight = new Vector3(...keyLightPlace(layout.stageSide))
    .sub(chest)
    .applyAxisAngle(up, -facing)
    .applyMatrix3(MODEL_TO_BLEND)
    .normalize();
  return [fixed(toLight.x), fixed(toLight.y), fixed(toLight.z)];
}

function blendFrame(body: Body, glb: Glb): BlendFrame {
  const binds = readSkeleton(glb).binds;
  const bones = BODY_BONES.filter((bone) => binds.has(bone));
  // The model point m = s D (p + o), with D = diag(-1, 1, -1): D m = s p + s o for each head.
  const pairs = bones.map((bone) => {
    const [x = 0, y = 0, z = 0] = body.heads[bone] ?? [];
    return {
      model: new Vector3(-x, y, -z),
      file: new Vector3().setFromMatrixPosition(binds.get(bone) ?? new Matrix4()),
    };
  });
  const mean = (pick: 'model' | 'file'): Vector3 =>
    pairs.reduce((sum, pair) => sum.add(pair[pick]), new Vector3()).divideScalar(pairs.length);
  const modelMean = mean('model');
  const fileMean = mean('file');
  let across = 0;
  let square = 0;
  for (const pair of pairs) {
    const f = pair.file.clone().sub(fileMean);
    across += pair.model.clone().sub(modelMean).dot(f);
    square += f.lengthSq();
  }
  const scale = across / square;
  const offset = modelMean.clone().divideScalar(scale).sub(fileMean);
  const gap = Math.max(
    ...pairs.map((pair) =>
      pair.file.clone().add(offset).multiplyScalar(scale).distanceTo(pair.model),
    ),
  );
  if (gap > FIT_LIMIT) {
    throw new Error(
      `The heads of the module are ${gap.toExponential(2)} m off the GLB file: the module comes from another export. Run pnpm body-module, or give the file with --glb.`,
    );
  }

  // x of the .blend = B (D m / s - o), with B (x, y, z) = (x, -z, y) from the body axes.
  const turn = new Matrix4().setFromMatrix3(MODEL_TO_BLEND);
  const toBlend = new Matrix4()
    .makeTranslation(-offset.x, offset.z, -offset.y)
    .multiply(new Matrix4().makeScale(1 / scale, 1 / scale, 1 / scale))
    .multiply(turn);
  const heads = new Map(
    bones.map((bone) => [
      bone,
      new Vector3()
        .setFromMatrixPosition(binds.get(bone) ?? new Matrix4())
        .applyMatrix4(fileToBlend()),
    ]),
  );
  return { scale, toBlend, toModel: toBlend.clone().invert(), bones, heads };
}

function fileToBlend(): Matrix4 {
  return new Matrix4().set(1, 0, 0, 0, 0, 0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
}

function stanceOf(model: PlayerModel, bound: Body): StanceMatrices {
  if (model.bodyRig.body === bound) {
    return { stance: 'bind', matrices: null };
  }
  return { stance: 'standing', matrices: standingBody(bound, unpackBodyMesh(bound.mesh)).stance };
}

function exportMatrices(bodyPose: BodyPose, stance: Float32Array | null): Float32Array {
  const out = bodyPose.matrices.slice(0, BODY_BONES.length * 16);
  if (!stance) {
    return out;
  }
  const pose = new Matrix4();
  const move = new Matrix4();
  for (let b = 0; b < BODY_BONES.length; b++) {
    pose
      .fromArray(out, b * 16)
      .multiply(move.fromArray(stance, b * 16))
      .toArray(out, b * 16);
  }
  return out;
}

function fixed(value: number): number {
  return Number(value.toFixed(DECIMALS)) + 0;
}

function previewBones(frame: BlendFrame, matrices: Float32Array): PreviewMoment['bones'] {
  const turns = new Map<BodyBone, Quaternion>();
  const out: Record<string, PreviewBone> = {};
  const m = new Matrix4();
  const basis = new Matrix3();
  for (const bone of frame.bones) {
    m.fromArray(matrices, BODY_BONES.indexOf(bone) * 16)
      .premultiply(frame.toBlend)
      .multiply(frame.toModel);
    basis.setFromMatrix4(m);
    const e = basis.elements;
    const columns = [0, 3, 6].map((k) => new Vector3(e[k] ?? 0, e[k + 1] ?? 0, e[k + 2] ?? 0));
    const gap = Math.max(
      ...columns.map((c) => Math.abs(c.length() - 1)),
      Math.abs(columns[0]?.dot(columns[1] ?? new Vector3()) ?? 1),
      Math.abs(columns[1]?.dot(columns[2] ?? new Vector3()) ?? 1),
      Math.abs(basis.determinant() - 1),
    );
    if (gap > RIGID_LIMIT) {
      throw new Error(`The pose of the bone ${bone} is no rigid move in the .blend (gap ${gap}).`);
    }
    const world = new Quaternion().setFromRotationMatrix(m);
    const parent = BODY_PARENTS[bone];
    const local = (parent ? turns.get(parent)?.clone().invert() : undefined) ?? new Quaternion();
    local.multiply(world);
    turns.set(bone, world);
    const head = (frame.heads.get(bone) ?? new Vector3()).clone().applyMatrix4(m);
    out[bone] = {
      turn: [fixed(local.w), fixed(local.x), fixed(local.y), fixed(local.z)],
      head: [fixed(head.x), fixed(head.y), fixed(head.z)],
    };
  }
  return out;
}

function targetWeights(
  bodyPose: BodyPose,
  raises: readonly string[],
  stance: Stance,
): PreviewMoment['targets'] {
  const out: Record<string, number> = {};
  for (const [k, name] of [...CORRECTIVE_NAMES, ...raises].entries()) {
    out[name] = fixed(bodyPose.correctives[k] ?? 0);
  }
  for (const name of stance === 'standing' ? LEG_CORRECTIVE_NAMES : []) {
    out[name] = 1;
  }
  return out;
}

function blendPoints(frame: BlendFrame, points: ArrayLike<number>): number[] {
  const p = new Vector3();
  const out: number[] = [];
  for (let v = 0; v < points.length; v += 3) {
    p.set(points[v] ?? 0, points[v + 1] ?? 0, points[v + 2] ?? 0).applyMatrix4(frame.toBlend);
    out.push(fixed(p.x), fixed(p.y), fixed(p.z));
  }
  return out;
}

function fileMesh(glb: Glb, kept: readonly string[], frame: BlendFrame, app: BodyMesh): FileMesh {
  const welded = weldMesh(glb, kept);
  // The export drops the faces of the old eyes, as `glbBody()` does.
  const eyes = eyeVertices(welded);
  const inEye = (v: number): boolean => eyes.L.has(v) || eyes.R.has(v);
  const { vertices } = orderByFirstUse({
    vertices: welded.vertices,
    faces: welded.faces.filter((face) => !face.corners.every(inEye)),
  });
  if (vertices.length * 3 !== app.positions.length) {
    throw new Error(
      `The GLB file has ${vertices.length} vertices, and the module ${app.positions.length / 3}.`,
    );
  }

  const toFile = fileToBlend();
  const toModel = frame.toModel;
  const fileToModel = new Matrix4().multiplyMatrices(toModel, toFile);
  const turn = new Matrix3().setFromMatrix4(fileToModel);
  const positions = new Float32Array(vertices.length * 3);
  const joints = new Uint8Array(vertices.length * 4);
  const weights = new Float32Array(vertices.length * 4);
  const correctives = kept.map(() => new Float32Array(vertices.length * 3));
  const bind: number[] = [];
  let worst = 0;
  for (const [v, vertex] of vertices.entries()) {
    const placed = vertex.position.clone().applyMatrix4(fileToModel);
    placed.toArray(positions, v * 3);
    worst = Math.max(worst, placed.distanceTo(new Vector3().fromArray(app.positions, v * 3)));
    const inBlend = vertex.position.clone().applyMatrix4(toFile);
    bind.push(inBlend.x, inBlend.y, inBlend.z);
    for (const [k, [bone, weight]] of vertex.skin.slice(0, 4).entries()) {
      joints[v * 4 + k] = BODY_BONES.findIndex((own) => own === bone);
      weights[v * 4 + k] = weight;
    }
    for (const [s, move] of vertex.moves.entries()) {
      move
        .clone()
        .applyMatrix3(turn)
        .toArray(correctives[s] ?? new Float32Array(3), v * 3);
    }
  }
  if (worst > PACKED_LIMIT) {
    throw new Error(`A vertex of the GLB file is ${worst.toFixed(6)} m off the module.`);
  }
  return { mesh: { ...app, positions, joints, weights, correctives }, bind };
}

async function preview(options: Options): Promise<PosePreview> {
  const cast = castRoleOf(options.role);
  if (!cast) {
    throw new Error(`${options.role} is no role of ROLE_VIEWS. ${USAGE}`);
  }
  const views = viewsOf(cast);
  const species = views.species;
  const animal = speciesAnimal(species);
  const name = SPECIES[species].body;
  if (!animal || !name) {
    throw new Error(`The ${species} has no body.`);
  }
  const bound = bodyOf(name);
  const file = options.from ?? resolve(ROOT, bound.source);
  const bytes = new Uint8Array(readFileSync(file));
  const sha = sha256(bytes);
  if (sha !== bound.sha256) {
    throw new Error(
      `The module of the ${species} comes from another export than ${relative(ROOT, file)}. Run pnpm body-module ${animal}, or give the file with --glb.`,
    );
  }
  const glb = readGlb(bytes);
  const frame = blendFrame(bound, glb);
  const raises = raisesOf(glb).map((raise) => raise.target);

  if (options.holds !== null) {
    console.log(`Hold changes: ${setHolds(options.holds).text}.`);
  }
  const seat = await roleSeat(options.role, options.demo);
  const posed = [
    ...galleryPoses(views, options.moments, options.wall),
    ...demoPoses(seat, options.times),
  ];

  const entry = ANIMALS.get(animal);
  if (!entry) {
    throw new Error(`ANIMALS of tools/rig/src/body-module.ts has no animal ${animal}.`);
  }
  const settings = settingsOf(glb, entry);
  const kept = keptCorrectives(settings, raises);
  const app = unpackBodyMesh(bound.mesh);
  const exact = options.skin ? fileMesh(glb, kept, frame, app) : null;
  const appSkins: Record<string, number[]> = {};
  const exactSkins: Record<string, number[]> = {};
  const moments = posed.map((p): PreviewMoment => {
    const bodyPose = poseBodyBones(
      p.model.bodyRig,
      p.model.skeleton,
      p.pose.rotations,
      bodyOffsets(p.pose),
      Math.max(CLOSED_EYE_SCALE, 1 - p.pose.blink),
      createBodyPose(),
    );
    const { stance, matrices: stanceMatrices } = stanceOf(p.model, bound);
    const matrices = exportMatrices(bodyPose, stanceMatrices);
    const targets = targetWeights(bodyPose, raises, stance);
    if (exact) {
      appSkins[p.name] = blendPoints(frame, skinBodyMesh(p.model.bodyRig.mesh, bodyPose));
      const weights = Float32Array.from(kept, (target) => targets[target] ?? 0);
      exactSkins[p.name] = blendPoints(
        frame,
        skinBodyMesh(exact.mesh, { matrices, correctives: weights }),
      );
    }
    return {
      name: p.name,
      source: p.source,
      time: p.time,
      wall: p.wall,
      stance,
      bones: previewBones(frame, matrices),
      targets,
    };
  });

  const out: PosePreview = {
    version: PREVIEW_FORMAT,
    role: options.role,
    species,
    animal,
    glb: file,
    sha256: sha,
    scale: fixed(frame.scale),
    bones: frame.bones,
    parents: Object.fromEntries(frame.bones.map((bone) => [bone, BODY_PARENTS[bone]])),
    light: keyLight(seat),
    holds: options.holds,
    moments,
  };
  return exact ? { ...out, skin: { bind: exact.bind, app: appSkins, exact: exactSkins } } : out;
}

async function main(): Promise<void> {
  const { glb, rest } = takeGlb(process.argv.slice(2));
  if (glb !== null) {
    // The body of the file lives in a copy of src/, so the run goes to a child in that copy.
    const options = optionsOf(rest);
    const cast = castRoleOf(options.role);
    const animal = cast ? speciesAnimal(viewsOf(cast).species) : null;
    if (!animal) {
      throw new Error(`${options.role} is no role with a body. ${USAGE}`);
    }
    const args = [
      ...rest.filter((arg, i) => arg !== '--out' && rest[i - 1] !== '--out'),
      '--out',
      options.out,
      '--from',
      glb,
    ];
    const code = await withGlbBody(animal, glb, (dir) => runTool(dir, 'pose-preview.ts', args));
    process.exitCode = code;
    return;
  }

  const options = optionsOf(rest);
  const file = await preview(options);
  mkdirSync(dirname(options.out), { recursive: true });
  writeFileSync(options.out, `${JSON.stringify(file)}\n`);
  const lines = file.moments.map((m) => {
    const weights = Object.entries(m.targets).flatMap(([target, w]) =>
      w > 0 ? [`${target} ${w.toFixed(3)}`] : [],
    );
    return `  ${m.name.padEnd(10)} ${m.source.padEnd(16)} ${m.time.toFixed(2).padStart(7)} s  ${m.stance.padEnd(8)} ${weights.join(', ')}`;
  });
  console.log(
    `Wrote ${relative(process.cwd(), options.out)}: ${file.moments.length} moments of the ${file.species} (${file.role}), ${file.bones.length} bones.`,
  );
  console.log(
    ['  moment     source              time  stance   morph targets', ...lines].join('\n'),
  );
}

if (import.meta.main) {
  try {
    await main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}
