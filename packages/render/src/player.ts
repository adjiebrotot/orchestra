import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  DetachedBindMode,
  DynamicDrawUsage,
  Group,
  Matrix4,
  Mesh,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from 'three';
import type { MeshStandardMaterial } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import type {
  HarpPedals,
  HarpStrings,
  PianoKeys,
  PieceCopies,
} from '@pawchestra/core/models/instruments/hold.ts';
import type { ModelCache } from '@pawchestra/core/models/model-cache.ts';
import type { PlayerModel } from '@pawchestra/core/models/player.ts';
import type { Support } from '@pawchestra/core/models/props.ts';
import type { SpeciesId } from '@pawchestra/core/models/species.ts';
import type { KettleCount } from '@pawchestra/core/models/instruments/percussion.ts';
import type { InstrumentId } from '@pawchestra/core/models/instruments/types.ts';
import { boneIndex } from '@pawchestra/core/models/rig.ts';
import type { BoneName } from '@pawchestra/core/models/rig.ts';
import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import type { BodyTexture } from '@pawchestra/core/models/body-format.ts';
import { bodyRenderMeshSteps } from '@pawchestra/core/models/body.ts';
import { runAll } from '@pawchestra/core/score/steps.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import {
  CLOSED_EYE_SCALE,
  BODY_POSE_BONES,
  createBodyPose,
  poseBodyBones,
  bodyOffsets,
  NO_OFFSETS,
} from '@pawchestra/core/models/body-rig.ts';
import type { BodyPose, BodyRig, WritableBoneOffsets } from '@pawchestra/core/models/body-rig.ts';
import type { Skeleton as PlayerSkeleton } from '@pawchestra/core/models/rig.ts';
import type { AnimalPose, ScenePose } from '@pawchestra/core/pose/types.ts';
import { bodyMapMaterial } from './body-texture.ts';
import { fillUvsOnLoad } from './body-uvs.ts';
import { eyeLightMaterial } from './eye-light.ts';
import { createGeometry } from './geometry.ts';
import { longerAttribute } from './fine-body.ts';
import {
  createDepthGeometry,
  depthGeometryOf,
  keepDepthGeometry,
  shareCorners,
} from './shared-corners.ts';
import { createStringBands, updateStringBands } from './harp-strings.ts';
import type { StringBands } from './harp-strings.ts';

/**
 * Creates the geometry of a player model with a body (design 4.4, 4.5). The colors of the body
 * hold its baked occlusion, so the geometry adds none. A body with a color map gets its texture
 * points as `uv1` when they load after the first frame (design 7.2). All players of one model
 * share the geometry, and its skin indices point at the bones of {@link createPlayerMesh}.
 */
export function createPlayerGeometry(model: PlayerModel): BufferGeometry {
  return runAll(createPlayerGeometrySteps(model));
}

/** Creates the geometry of a player model in steps (design 7.2). */
function* createPlayerGeometrySteps(model: PlayerModel): Steps<BufferGeometry> {
  const render = yield* bodyRenderMeshSteps(model.bodyRig, model.mesh);
  yield;
  const geometry = createGeometry(render.data);
  geometry.setAttribute('skinIndex', new BufferAttribute(render.joints, 4));
  geometry.setAttribute('skinWeight', new BufferAttribute(render.weights, 4));
  geometry.morphAttributes['position'] = render.correctives.map(
    (move) => new BufferAttribute(move, 3),
  );
  const normals = geometry.getAttribute('normal');
  if (normals.array instanceof Float32Array) {
    normals.array.set(render.normals.corners);
  }
  geometry.morphAttributes['normal'] = render.normals.moves.map(
    (move) => new BufferAttribute(move, 3),
  );
  if (render.texture) {
    // The texture points of the color map of the body (design 4.5), on the channel of the map.
    geometry.setAttribute('uv1', new BufferAttribute(render.texture.uvs, 2));
  }
  // The moves add to the bind places, as in a glTF file.
  geometry.morphTargetsRelative = true;
  // The keys of a keyboard, the strings of a harp, and the switched pieces move by their ranges of
  // corners (`PianoKeys.corners`, `HarpStrings.corners`, `PieceCopies`), so such a geometry keeps
  // one vertex for each corner, and each such player gets its own depth geometry
  // ({@link ownGeometry}).
  if (!movesCorners(model)) {
    yield;
    createDepthGeometry(geometry);
    yield;
    shareCorners(geometry);
  }
  if (render.texture && !render.texture.loaded) {
    // The texture points of the body load after the first frame (design 7.2). Until then, `uv1`
    // holds the number of the point of each corner, which shares the same corners.
    fillUvsOnLoad(geometry, model.bodyRig.body, model.mesh.bones.length);
  }
  return geometry;
}

function movesCorners(model: PlayerModel): boolean {
  return !!(model.keys || model.strings || model.pedals || model.copies);
}

interface BodyPlayer {
  /** The player model, for the wireframe armature overlay (`wireframe.ts`). */
  readonly model: PlayerModel;
  readonly rig: BodyRig;
  readonly skeleton: PlayerSkeleton;
  readonly pose: BodyPose;
}

/**
 * A skeleton that the stage poses one time in each frame (design 4.5). three.js calls `update()` in
 * each render that draws a skinned mesh. A frame of the stage has three such renders: the depth
 * pass of the beam, its shadow pass, and the depth pass of the depth of field. The bones do not
 * move between them, so each later call computed the same bone matrices again, and the call of the
 * depth of field uploaded each bone texture a second time. Out of a hold, the skeleton updates as
 * a skeleton of three.js, for example in the gallery.
 */
class FrameSkeleton extends Skeleton {
  #held = false;

  /**
   * The matrix of each bone in the axes of the mesh, from the pose of the frame, or `null` to
   * read the world matrices of the bones ({@link FrameSkeleton.readLocals}).
   */
  #locals: Float32Array | null = null;

  /**
   * Takes the bone matrices from the matrices of a pose, in the axes of the mesh (16 numbers for
   * each bone). The mesh uses the detached bind mode of three.js with the identity bind matrix
   * ({@link readPoseLocals}), and the inverse bind matrix of each bone is the identity
   * ({@link createBodyMesh}), so an update copies the pose and does no matrix product (design 9.7).
   */
  readLocals(locals: Float32Array): void {
    this.#locals = locals;
  }

  get readsLocals(): boolean {
    return this.#locals !== null;
  }

  hold(): void {
    this.#held = false;
    this.update();
    this.#held = true;
  }

  release(): void {
    this.#held = false;
  }

  override update(): void {
    if (this.#held) {
      return;
    }
    const locals = this.#locals;
    if (!locals) {
      super.update();
      return;
    }
    this.boneMatrices?.set(locals);
    if (this.boneTexture) {
      this.boneTexture.needsUpdate = true;
    }
  }
}

/**
 * Computes the bone matrices of the players one time for the renders of a frame. A mesh with the
 * flag 0 in `needed` keeps its old bone matrices: the frame does not draw it (design 9.7).
 */
export function holdSkeletons(
  meshes: readonly SkinnedMesh[],
  needed: Uint8Array | null = null,
): void {
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    if (mesh?.skeleton instanceof FrameSkeleton && needed?.[i] !== 0) {
      mesh.skeleton.hold();
    }
  }
}

export function releaseSkeletons(meshes: readonly SkinnedMesh[]): void {
  for (const mesh of meshes) {
    if (mesh.skeleton instanceof FrameSkeleton) {
      mesh.skeleton.release();
    }
  }
}

/**
 * Creates the hidden group that holds the bones of a player mesh. three.js visits each child of a
 * visible object in each render and in each shadow map, and stops at a hidden object. A player
 * with a body has `BODY_POSE_BONES` (102) bones, so the 55 players of `perf-60.mid` give about
 * 5,600 visits in each pass. The group stays at the origin of the mesh, so the world matrices of
 * the bones do not change.
 */
function createBoneGroup(): Group {
  const group = new Group();
  group.visible = false;
  group.matrixAutoUpdate = false;
  return group;
}

const bodyPlayers = new WeakMap<SkinnedMesh, BodyPlayer>();

/** The keys of a player mesh with a keyboard (design 4.6, 5.3). */
interface KeyMesh {
  readonly keys: PianoKeys;
  /** The geometry that the players of the model share. Its positions are the bind places. */
  readonly shared: BufferGeometry;
  readonly bind: Float32Array;
  readonly position: BufferAttribute;
  readonly levels: Float32Array;
}

const keyMeshes = new WeakMap<SkinnedMesh, KeyMesh>();

/** The pedals of a player mesh with a harp (design 4.6, 5.3). */
interface PedalMesh {
  readonly pedals: HarpPedals;
  readonly bind: Float32Array;
  readonly position: BufferAttribute;
  readonly notches: Float32Array;
}

const pedalMeshes = new WeakMap<SkinnedMesh, PedalMesh>();

/** The copies of the switched pieces of a player mesh (design 4.6, 5.3). */
interface CopyMesh {
  readonly copies: PieceCopies;
  readonly bind: Float32Array;
  /** The positions of the mesh, with the hidden copies at one point. */
  readonly position: BufferAttribute;
  /** 1 for each shown copy, and 0 for a hidden copy. */
  readonly shown: Uint8Array;
}

const copyMeshes = new WeakMap<SkinnedMesh, CopyMesh>();

/**
 * The strings of a player mesh with a harp (design 4.6, 5.3): the bands of the swinging strings,
 * and the parts of the strings, which close onto their lines while their bands show.
 */
interface StringMesh {
  readonly bands: StringBands;
  /** The geometry that the players of the model share. Its positions are the bind places. */
  readonly shared: BufferGeometry;
  readonly bind: Float32Array;
  readonly position: BufferAttribute;
  /** The point on the line of its string of each corner of the strings, from the first string. */
  readonly lines: Float32Array;
  /** 1 for each string whose part is closed in `position`. */
  readonly closed: Uint8Array;
}

const stringMeshes = new WeakMap<SkinnedMesh, StringMesh>();

/**
 * Creates a geometry with a position attribute of its own for a player with moving keys or
 * strings, sharing all other attributes and the morph attributes (design 4.6). The attribute
 * names stay the same, so the mesh keeps the program variant of the shared geometry, and it adds
 * no draw call.
 */
function ownGeometry(shared: BufferGeometry): BufferGeometry {
  const geometry = new BufferGeometry();
  for (const [name, attribute] of Object.entries(shared.attributes)) {
    if (name !== 'position') {
      geometry.setAttribute(name, attribute);
    }
  }
  const bind = shared.getAttribute('position');
  if (!(bind instanceof BufferAttribute) || !(bind.array instanceof Float32Array)) {
    throw new Error('The geometry of a player has no positions of 32-bit floats.');
  }
  const position = new BufferAttribute(new Float32Array(bind.array), 3);
  position.setUsage(DynamicDrawUsage);
  geometry.setAttribute('position', position);
  geometry.morphAttributes = { ...shared.morphAttributes };
  geometry.morphTargetsRelative = shared.morphTargetsRelative;
  for (const group of shared.groups) {
    geometry.addGroup(group.start, group.count, group.materialIndex);
  }
  createDepthGeometry(geometry);
  return geometry;
}

/** Copies `geometry` with `position` as its positions. It shares all other buffers. */
function withPositions(geometry: BufferGeometry, position: BufferAttribute): BufferGeometry {
  const copy = new BufferGeometry();
  for (const [name, attribute] of Object.entries(geometry.attributes)) {
    copy.setAttribute(name, name === 'position' ? position : attribute);
  }
  copy.morphAttributes = { ...geometry.morphAttributes };
  copy.morphTargetsRelative = geometry.morphTargetsRelative;
  copy.setIndex(geometry.index);
  for (const group of geometry.groups) {
    copy.addGroup(group.start, group.count, group.materialIndex);
  }
  return copy;
}

/**
 * Gives the fine geometry of one player from the fine geometry of its model
 * (`createFineGeometrySteps()`). A player with moving keys, strings, pedals, or switched pieces
 * gets one list of positions for its two geometries, so a move of a key shows in both.
 */
export function finePlayerGeometry(mesh: SkinnedMesh, fine: BufferGeometry): BufferGeometry {
  const maps = [keyMeshes, pedalMeshes, copyMeshes, stringMeshes];
  if (!maps.some((map) => map.has(mesh))) {
    return fine;
  }
  const own = mesh.geometry;
  const old = own.getAttribute('position');
  const depth = depthGeometryOf(fine);
  if (!(old instanceof BufferAttribute) || !depth) {
    throw new Error('A player with moving corners has no positions of its own.');
  }
  const places = fine.getAttribute('position');
  const position = longerAttribute(old, places.count);
  position.array.set(places.array.slice(old.array.length), old.array.length);
  own.setAttribute('position', position);
  depthGeometryOf(own)?.setAttribute('position', position);
  movePositions(keyMeshes, mesh, position);
  movePositions(pedalMeshes, mesh, position);
  movePositions(copyMeshes, mesh, position);
  movePositions(stringMeshes, mesh, position);
  const geometry = withPositions(fine, position);
  keepDepthGeometry(geometry, withPositions(depth, position));
  return geometry;
}

function movePositions<T extends { readonly position: BufferAttribute }>(
  meshes: WeakMap<SkinnedMesh, T>,
  mesh: SkinnedMesh,
  position: BufferAttribute,
): void {
  const entry = meshes.get(mesh);
  if (entry) {
    meshes.set(mesh, { ...entry, position });
  }
}

/** Gives the number of corners of the body, which come first in the mesh of a player. */
export function bodyCornersOf(mesh: SkinnedMesh): number {
  return bodyPlayers.get(mesh)?.rig.mesh.corners.length ?? 0;
}

/** Gives the color map of the body of a player, or `null` for face colors. */
export function bodyTextureOf(mesh: SkinnedMesh): BodyTexture | null {
  return bodyPlayers.get(mesh)?.rig.body.texture ?? null;
}

export function sharedGeometryOf(mesh: SkinnedMesh): BufferGeometry {
  return keyMeshes.get(mesh)?.shared ?? stringMeshes.get(mesh)?.shared ?? mesh.geometry;
}

/**
 * Gives the point on the line of its string for each corner of the strings of a harp, in the bind
 * pose (design 4.6): three numbers for each corner, from the first corner of the first string.
 */
function stringLinePoints(strings: HarpStrings, bind: Float32Array): Float32Array {
  const start = strings.corners[0] ?? 0;
  const end = strings.corners[strings.lines.length] ?? start;
  const out = new Float32Array((end - start) * 3);
  for (const [i, line] of strings.lines.entries()) {
    const [bx, by, bz] = line.bottom;
    const [tx, ty, tz] = line.top;
    const length = Math.hypot(tx - bx, ty - by, tz - bz);
    const [ux, uy, uz] = [(tx - bx) / length, (ty - by) / length, (tz - bz) / length];
    for (let c = strings.corners[i] ?? 0; c < (strings.corners[i + 1] ?? 0); c++) {
      const along =
        ((bind[c * 3] ?? 0) - bx) * ux +
        ((bind[c * 3 + 1] ?? 0) - by) * uy +
        ((bind[c * 3 + 2] ?? 0) - bz) * uz;
      out.set([bx + ux * along, by + uy * along, bz + uz * along], (c - start) * 3);
    }
  }
  return out;
}

/**
 * Creates the skinned mesh of one player with its own bones (design 4.4, 4.5). A player with a
 * keyboard or a harp also gets its own positions ({@link ownGeometry}).
 */
export function createPlayerMesh(
  model: PlayerModel,
  geometry: BufferGeometry,
  materials: readonly MeshStandardMaterial[],
): SkinnedMesh {
  const own = movesCorners(model) ? ownGeometry(geometry) : geometry;
  const { body } = model.bodyRig;
  const file = model.bodyMap;
  const texture = body.texture;
  const mapped =
    file === null || !texture
      ? materials
      : materials.map((shared) => bodyMapMaterial(shared, file, texture));
  const mesh = createBodyMesh(
    model,
    model.bodyRig,
    own,
    body.eyeballs ? mapped.map((base) => eyeLightMaterial(base, body, model.bodyRig.mesh)) : mapped,
  );
  const position = own.getAttribute('position');
  const bind = geometry.getAttribute('position').array;
  if (!(position instanceof BufferAttribute) || !(bind instanceof Float32Array)) {
    return mesh;
  }
  if (model.keys) {
    keyMeshes.set(mesh, {
      keys: model.keys,
      shared: geometry,
      bind,
      position,
      levels: new Float32Array(model.keys.corners.length - 1),
    });
  }
  if (model.pedals) {
    pedalMeshes.set(mesh, {
      pedals: model.pedals,
      bind,
      position,
      notches: new Float32Array(model.pedals.turns.length),
    });
  }
  if (model.copies) {
    copyMeshes.set(mesh, {
      copies: model.copies,
      bind,
      position,
      shown: new Uint8Array(model.copies.starts.length).fill(1),
    });
  }
  const material = materials[0];
  if (model.strings && material) {
    const bands = createStringBands(model.strings, geometry, material);
    mesh.add(bands.mesh);
    stringMeshes.set(mesh, {
      bands,
      shared: geometry,
      bind,
      position,
      lines: stringLinePoints(model.strings, bind),
      closed: new Uint8Array(model.strings.lines.length),
    });
  }
  return mesh;
}

/**
 * Creates the skinned mesh of a player with a body in the bind pose (design 4.4). Each bone is a
 * child of the mesh, with no parent bone: {@link applyPose} writes the matrix of each bone from
 * `poseBodyBones()`.
 */
function createBodyMesh(
  model: PlayerModel,
  rig: BodyRig,
  geometry: BufferGeometry,
  materials: readonly MeshStandardMaterial[],
): SkinnedMesh {
  const mesh = new SkinnedMesh(geometry, [...materials]);
  const group = createBoneGroup();
  mesh.add(group);
  const bones = Array.from({ length: BODY_POSE_BONES }, () => {
    const bone = new Bone();
    bone.matrixAutoUpdate = false;
    group.add(bone);
    return bone;
  });
  mesh.updateMatrixWorld(true);
  mesh.bind(
    new FrameSkeleton(
      bones,
      bones.map(() => new Matrix4()),
    ),
  );
  bodyPlayers.set(mesh, { model, rig, skeleton: model.skeleton, pose: createBodyPose() });
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  applyBodyPose(mesh, {
    rotations: new Float32Array(model.skeleton.positions.length * 4).map((_, i) =>
      i % 4 === 3 ? 1 : 0,
    ),
    rootOffset: [0, 0, 0],
    slideOffset: [0, 0, 0],
    blink: 0,
  });
  return mesh;
}

const frameOffsets: WritableBoneOffsets = { ...NO_OFFSETS };

/** The bones of a mesh whose skeleton reads the pose: none of them gets a copy of the pose. */
const NO_BONES: readonly Bone[] = [];

/**
 * Copies a pose to the bones and corrective shapes of a player mesh with a body (design 4.4, 5.1).
 */
function applyBodyPose(mesh: SkinnedMesh, pose: AnimalPose): void {
  const player = bodyPlayers.get(mesh);
  if (!player) {
    return;
  }
  const eyeScale = Math.max(CLOSED_EYE_SCALE, 1 - pose.blink);
  const { matrices, correctives } = poseBodyBones(
    player.rig,
    player.skeleton,
    pose.rotations,
    bodyOffsets(pose, frameOffsets),
    eyeScale,
    player.pose,
  );
  const skeleton = mesh.skeleton;
  const bones =
    skeleton instanceof FrameSkeleton && skeleton.readsLocals ? NO_BONES : skeleton.bones;
  // A copy by index: an iterator of entries with Matrix4.fromArray() took twice the time.
  for (let b = 0; b < bones.length; b++) {
    const bone = bones[b];
    if (!bone) {
      continue;
    }
    const elements = bone.matrix.elements;
    const offset = b * 16;
    for (let k = 0; k < 16; k++) {
      elements[k] = matrices[offset + k] ?? 0;
    }
    bone.matrixWorldNeedsUpdate = true;
  }
  const influences = mesh.morphTargetInfluences;
  if (influences) {
    // A body has two morph targets for the arms down, and one more for each shape of a raised
    // arm or of a bent wrist.
    for (let i = 0; i < influences.length; i++) {
      influences[i] = correctives[i] ?? 0;
    }
  }
}

/**
 * Lets the skeleton read its bone matrices directly from the pose ({@link
 * FrameSkeleton.readLocals}) and removes the bone group from the mesh, so world matrix updates do
 * not visit the bones. The mesh uses the detached bind mode with the identity bind matrix, and its
 * bones keep the bind pose, so {@link hideBone} does not apply to it.
 */
function readPoseLocals(mesh: SkinnedMesh): void {
  const player = bodyPlayers.get(mesh);
  const skeleton = mesh.skeleton;
  const group = skeleton.bones[0]?.parent;
  if (player && group && skeleton instanceof FrameSkeleton) {
    skeleton.readLocals(player.pose.matrices);
    mesh.remove(group);
    mesh.bindMode = DetachedBindMode;
    mesh.bindMatrix.identity();
    mesh.bindMatrixInverse.identity();
  }
}

/** The middles of the eyes and of the head of a posed player, in world axes (design 4.5, 5.6). */
export interface HeadPoints {
  readonly eyeL: [number, number, number];
  readonly eyeR: [number, number, number];
  readonly head: [number, number, number];
}

const HEAD_POINT_BONES = {
  eyeL: BODY_BONES.indexOf('eye_L'),
  eyeR: BODY_BONES.indexOf('eye_R'),
  head: BODY_BONES.indexOf('head'),
} as const;

const posedMatrix = new Matrix4();
const posedPoint = new Vector3();

/** `mesh.matrixWorld` must be ready. `bind` is in model axes, and `out` is in world axes. */
function writePosedPoint(
  mesh: SkinnedMesh,
  matrices: Float32Array,
  bone: number,
  bind: Vec3,
  out: [number, number, number],
): void {
  posedMatrix.fromArray(matrices, bone * 16);
  posedPoint
    .set(bind[0], bind[1], bind[2])
    .applyMatrix4(posedMatrix)
    .applyMatrix4(mesh.matrixWorld);
  out[0] = posedPoint.x;
  out[1] = posedPoint.y;
  out[2] = posedPoint.z;
}

/**
 * Writes the middles of the eyes and of the head in the pose of the last frame (design 4.4, 4.5,
 * 5.6). `mesh.matrixWorld` must be ready. The pose matrix of an eye bone keeps the middle of the
 * eye at its place in a blink. Returns false for a mesh with no body.
 */
export function writeHeadPoints(mesh: SkinnedMesh, out: HeadPoints): boolean {
  const player = bodyPlayers.get(mesh);
  if (!player) {
    return false;
  }

  const { heads, headCenter } = player.rig.body;
  const { matrices } = player.pose;
  writePosedPoint(mesh, matrices, HEAD_POINT_BONES.eyeL, heads.eye_L, out.eyeL);
  writePosedPoint(mesh, matrices, HEAD_POINT_BONES.eyeR, heads.eye_R, out.eyeR);
  writePosedPoint(mesh, matrices, HEAD_POINT_BONES.head, headCenter, out.head);
  return true;
}

/** The model and the bone matrices of a posed player, for the armature overlay. */
export interface PlayerArmature {
  readonly model: PlayerModel;
  /** The bone matrices of the last pose, 16 numbers for each bone in model axes. */
  readonly matrices: Float32Array;
}

export function playerArmatureOf(mesh: SkinnedMesh): PlayerArmature | null {
  const player = bodyPlayers.get(mesh);
  return player ? { model: player.model, matrices: player.pose.matrices } : null;
}

/**
 * Scales the bone to 0 to hide its parts, for example the baton of a silhouette. The next pose
 * shows the parts again.
 */
export function hideBone(mesh: SkinnedMesh, name: BoneName): void {
  const bone = mesh.skeleton.bones[BODY_BONES.length + boneIndex(name)];
  if (!bone) {
    return;
  }
  bone.matrix.multiply(new Matrix4().makeScale(0, 0, 0));
  bone.matrixWorldNeedsUpdate = true;
}

/**
 * Copies a pose to the bones, keys, pedals, switched pieces, and harp strings of a player mesh
 * (design 5.1).
 */
export function applyPose(mesh: SkinnedMesh, pose: AnimalPose): void {
  applyKeys(mesh, pose.keys);
  applyPedals(mesh, pose.pedals);
  applyCopies(mesh, pose.held);
  applyBodyPose(mesh, pose);
  applyStrings(mesh, pose.strings);
}

/**
 * Sends corners `from` to `to` (excluded) to the GPU in the next render. A range that the renderer
 * did not upload, for example of a culled mesh, joins the new range.
 */
function uploadCorners(position: BufferAttribute, from: number, to: number): void {
  let start = from;
  let end = to;
  const pending = position.updateRanges[0];
  if (pending) {
    start = Math.min(start, pending.start / 3);
    end = Math.max(end, (pending.start + pending.count) / 3);
    position.clearUpdateRanges();
  }
  position.addUpdateRange(start * 3, (end - start) * 3);
  position.needsUpdate = true;
}

/**
 * Updates the swinging string bands of a harp and closes each swinging string onto its line so
 * that only its band shows (design 4.6, 5.3).
 */
function applyStrings(mesh: SkinnedMesh, swings: Float32Array | null | undefined): void {
  const own = stringMeshes.get(mesh);
  const player = bodyPlayers.get(mesh);
  if (!own || !player) {
    return;
  }

  const { bands, bind, position, lines, closed } = own;
  const { strings } = bands;
  const offset = (BODY_BONES.length + boneIndex(strings.bone)) * 16;
  const shown = updateStringBands(bands, swings, player.pose.matrices, offset);
  const out = position.array;
  if (!(out instanceof Float32Array)) {
    return;
  }
  const first = strings.corners[0] ?? 0;
  let from = Infinity;
  let to = -Infinity;
  for (let i = 0; i < closed.length; i++) {
    const close = (shown[2 * i] ?? 0) > 0 ? 1 : 0;
    if (close === closed[i]) {
      continue;
    }
    closed[i] = close;
    const start = strings.corners[i] ?? 0;
    const end = strings.corners[i + 1] ?? start;
    out.set(
      close
        ? lines.subarray((start - first) * 3, (end - first) * 3)
        : bind.subarray(start * 3, end * 3),
      start * 3,
    );
    from = Math.min(from, start);
    to = Math.max(to, end);
  }
  if (from < to) {
    uploadCorners(position, from, to);
  }
}

/** `angle` is in radians. A positive turn moves the front of the key down (design 4.6). */
function turnKey(
  keys: PianoKeys,
  bind: Float32Array,
  out: Float32Array,
  key: number,
  angle: number,
): void {
  turnCorners(bind, out, keys.corners[key] ?? 0, keys.corners[key + 1] ?? 0, keys, angle);
}

/**
 * Turns corners `from` to `to` (excluded) around `line.axis` (a unit direction) by `angle` in
 * radians (design 4.6).
 */
function turnCorners(
  bind: Float32Array,
  out: Float32Array,
  from: number,
  to: number,
  line: { readonly pivot: Vec3; readonly axis: Vec3 },
  angle: number,
): void {
  const [ux, uy, uz] = line.axis;
  const [px, py, pz] = line.pivot;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const end = to * 3;
  // The rotation formula of Rodrigues, around the unit axis through the pivot.
  for (let i = from * 3; i < end; i += 3) {
    const x = (bind[i] ?? 0) - px;
    const y = (bind[i + 1] ?? 0) - py;
    const z = (bind[i + 2] ?? 0) - pz;
    const along = (ux * x + uy * y + uz * z) * (1 - cos);
    out[i] = px + x * cos + (uy * z - uz * y) * sin + ux * along;
    out[i + 1] = py + y * cos + (uz * x - ux * z) * sin + uy * along;
    out[i + 2] = pz + z * cos + (ux * y - uy * x) * sin + uz * along;
  }
}

/** Turns the keys of a keyboard to their press levels (design 4.6, 5.3). */
function applyKeys(mesh: SkinnedMesh, levels: Float32Array | null | undefined): void {
  const own = keyMeshes.get(mesh);
  if (!own) {
    return;
  }

  const { keys, bind, position, levels: shown } = own;
  const out = position.array;
  if (!(out instanceof Float32Array)) {
    return;
  }
  let from = Infinity;
  let to = -Infinity;
  for (let k = 0; k < shown.length; k++) {
    const level = levels?.[k] ?? 0;
    if (level === shown[k]) {
      continue;
    }
    shown[k] = level;
    turnKey(keys, bind, out, k, level * keys.angle);
    from = Math.min(from, keys.corners[k] ?? 0);
    to = Math.max(to, keys.corners[k + 1] ?? 0);
  }
  if (from < to) {
    uploadCorners(position, from, to);
  }
}

/** Turns the pedals of a harp into their notches (design 4.6, 5.3). */
function applyPedals(mesh: SkinnedMesh, notches: Float32Array | null | undefined): void {
  const own = pedalMeshes.get(mesh);
  const out = own?.position.array;
  if (!own || !(out instanceof Float32Array)) {
    return;
  }

  let from = Infinity;
  let to = -Infinity;
  const turns = own.pedals.turns;
  for (let p = 0; p < turns.length; p++) {
    const turn = turns[p];
    const notch = notches?.[p] ?? 0;
    if (!turn || notch === own.notches[p]) {
      continue;
    }
    own.notches[p] = notch;
    const start = own.pedals.corners[p] ?? 0;
    const end = own.pedals.corners[p + 1] ?? start;
    turnCorners(own.bind, out, start, end, turn, notch * (notch > 0 ? turn.sharp : -turn.flat));
    from = Math.min(from, start);
    to = Math.max(to, end);
  }
  if (from < to) {
    uploadCorners(own.position, from, to);
  }
}

/**
 * Shows copy `2 p` of piece `p` on the trap table when `held[p]` is below 0.5, and copy `2 p + 1`
 * in a paw otherwise (design 4.6, 5.3). The corners of a hidden copy go to `PieceCopies.hides`,
 * so its triangles draw nothing.
 */
function applyCopies(mesh: SkinnedMesh, held: Float32Array | null | undefined): void {
  const own = copyMeshes.get(mesh);
  const out = own?.position.array;
  if (!own || !(out instanceof Float32Array)) {
    return;
  }
  const { copies, bind, shown } = own;
  let from = Infinity;
  let to = -Infinity;
  for (let c = 0; c < shown.length; c++) {
    const inPaw = (held?.[c >> 1] ?? 0) >= 0.5;
    const show = (c % 2 === 1) === inPaw ? 1 : 0;
    if (show === shown[c]) {
      continue;
    }
    shown[c] = show;
    const start = copies.starts[c] ?? 0;
    const end = copies.ends[c] ?? start;
    if (show) {
      out.set(bind.subarray(start * 3, end * 3), start * 3);
    } else {
      for (let i = start * 3; i < end * 3; i += 3) {
        out[i] = copies.hides[c * 3] ?? 0;
        out[i + 1] = copies.hides[c * 3 + 1] ?? 0;
        out[i + 2] = copies.hides[c * 3 + 2] ?? 0;
      }
    }
    from = Math.min(from, start);
    to = Math.max(to, end);
  }
  if (from < to) {
    uploadCorners(own.position, from, to);
  }
}

/**
 * Copies a scene pose to `meshes` in the order of `ScenePose.players`, then the conductor (design
 * 5.1). A mesh with the flag 0 in `needed` keeps its old pose (design 9.7).
 */
export function applyScenePose(
  meshes: readonly SkinnedMesh[],
  pose: ScenePose,
  needed: Uint8Array | null = null,
): void {
  for (let i = 0; i < meshes.length; i++) {
    const mesh = meshes[i];
    const animal = i === pose.players.length ? pose.conductor : pose.players[i];
    if (mesh && animal && needed?.[i] !== 0) {
      applyPose(mesh, animal);
    }
  }
}

export interface PlayerSpot {
  readonly species: SpeciesId;
  readonly instrument: InstrumentId;
  readonly kettles: KettleCount;
  /** The support of the player: a soloist can stand (design 4.5). */
  readonly support: Support;
  readonly position: Vec3;
  /** Radians around y. 0 faces -z (the back). */
  readonly facing: number;
}

/**
 * Creates one skinned mesh in the bind pose for each spot, in steps (design 5.1, 7.2). Players of
 * one kind share one model and one geometry, and all players share `materials`.
 */
export function* createPlayersSteps(
  spots: readonly PlayerSpot[],
  materials: readonly MeshStandardMaterial[],
  models: ModelCache,
): Steps<SkinnedMesh[]> {
  const geometries = new Map<PlayerModel, BufferGeometry>();
  const meshes: SkinnedMesh[] = [];
  for (const spot of spots) {
    yield;
    const model = models.get(spot.species, spot.instrument, spot.kettles, spot.support);
    let geometry = geometries.get(model);
    if (!geometry) {
      geometry = yield* createPlayerGeometrySteps(model);
      geometries.set(model, geometry);
      yield;
    }
    const mesh = createPlayerMesh(model, geometry, materials);
    readPoseLocals(mesh);
    mesh.position.set(...spot.position);
    mesh.rotation.y = spot.facing;
    meshes.push(mesh);
  }
  return meshes;
}

export function createStaticMesh(data: MeshData, materials: readonly MeshStandardMaterial[]): Mesh {
  const mesh = new Mesh(shareCorners(createGeometry(data)), [...materials]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}
