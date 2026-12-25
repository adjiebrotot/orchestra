import { Vector3 } from 'three';

import type { BodyBones } from './biped.ts';
import { addEye } from './eyes.ts';
import type { EyeColors } from './eyes.ts';
import { FINISH_ORDER, srgb } from './mesh.ts';
import type { CornerSkin, MeshBuilder, MeshData } from './mesh.ts';
import { BONE_NAMES, boneIndex } from './rig.ts';
import { makeSkeleton } from './rig.ts';
import {
  NO_UV,
  BODY_BONES,
  BODY_INFLUENCES,
  unpackBodyMesh,
  unpackBodyUvCorners,
  unpackBodyUvs,
} from './body-format.ts';
import type { Body, BodyPalette, BodyTexture } from './body-format.ts';
import { bodyCornerColorsSteps, bodyCorrectiveNormalsSteps } from './body-normals.ts';
import {
  NO_OFFSETS,
  createBodyPose,
  poseBodyBones,
  skinBodyMesh,
  bodyRig,
  unpackedBodyMesh,
} from './body-rig.ts';
import type { BodyRig } from './body-rig.ts';
import { BODIES, BODY_UVS } from './bodies.ts';
import { BODY_HEIGHTS } from './body-heights.ts';
import { EYE_COLOR, EYE_LIGHT_COLOR } from './species.ts';
import type { Vec3 } from './tuples.ts';
import { runAll } from '../score/steps.ts';
import type { Steps } from '../score/steps.ts';

/** The name of a body of a species (design 4.4). */
export type BodyName = keyof typeof BODY_HEIGHTS;

/**
 * In Node all bodies of `BODIES`, and in the browser the bodies loaded with {@link addBody} (design
 * 7.2).
 */
const loaded = new Map<BodyName, Body>();

/**
 * The name of each loaded body with a color map, by its texture. A standing body keeps the
 * texture of its seated body, so both find the module of their texture points (design 7.2).
 */
const textureNames = new WeakMap<BodyTexture, BodyName>();

const uvPoints = new WeakMap<BodyTexture, string>();

for (const [name, body] of Object.entries(BODIES)) {
  if (isBodyName(name)) {
    addBody(name, body);
  }
}
for (const [name, points] of Object.entries(BODY_UVS)) {
  if (isBodyName(name) && points !== undefined && loaded.get(name)?.texture) {
    addBodyUvs(name, points);
  }
}

export function isBodyName(name: string): name is BodyName {
  return Object.hasOwn(BODY_HEIGHTS, name);
}

/** Adds a loaded body so that a player can have it (design 7.2). */
export function addBody(name: BodyName, body: Body): void {
  loaded.set(name, body);
  if (body.texture) {
    textureNames.set(body.texture, name);
  }
}

/** Adds the packed `PackedBodyUvs.points` of a loaded body with a color map (design 7.2). */
export function addBodyUvs(name: BodyName, points: string): void {
  const texture = bodyOf(name).texture;
  if (!texture) {
    throw new Error(`The body ${name} has no color map, so it has no texture points.`);
  }
  uvPoints.set(texture, points);
}

export function hasBodyUvs(texture: BodyTexture): boolean {
  return uvPoints.has(texture);
}

export function textureBodyName(texture: BodyTexture): BodyName | null {
  return textureNames.get(texture) ?? null;
}

export function hasBody(name: BodyName): boolean {
  return loaded.has(name);
}

export function bodyOf(name: BodyName): Body {
  const body = loaded.get(name);
  if (!body) {
    throw new Error(
      `The body ${name} is not loaded. Call loadBodies() of app/body-loads.ts before a player of its species (design 7.2).`,
    );
  }
  return body;
}

/**
 * Gives the web copy path of the color map relative to the repository, or `null` for no map (design
 * 4.5).
 */
export function bodyMapOf(name: BodyName, palette?: BodyPalette): string | null {
  const texture = bodyOf(name).texture;
  if (!texture) {
    return null;
  }
  return palette === undefined ? texture.file : (texture.palettes?.[palette] ?? null);
}

const rigs = new Map<string, BodyRig>();

/** Caches and returns the rig of a body for its stance (`standingBody()` when `stands` is true). */
export function bodyRigOf(name: BodyName, stands: boolean): BodyRig {
  const body = bodyOf(name);
  const key = `${name} ${stands && body.standing ? 'standing' : 'bind'}`;
  let rig = rigs.get(key);
  if (!rig) {
    rig = bodyRig(body, stands);
    rigs.set(key, rig);
  }
  return rig;
}

const paletteColors = new Map<string, Float32Array>();

/** Returns the linear r, g, b of each triangle for an alternate palette (design 4.4, 4.5). */
function colorsWith(name: BodyName, palette: BodyPalette): Float32Array {
  const key = `${name} ${palette}`;
  let colors = paletteColors.get(key);
  if (!colors) {
    const body = bodyOf(name);
    const packed = body.palettes?.[palette];
    if (packed === undefined) {
      throw new Error(`The body ${name} has no ${palette} palette.`);
    }
    colors = unpackBodyMesh(body.mesh, packed).colors;
    paletteColors.set(key, colors);
  }
  return colors;
}

/** The drop of the mouth below the tip of the nose, in H, when `Body.mouth` is omitted. */
const MOUTH_DROP = 0.08;

const EYE_COLORS: EyeColors = { eye: srgb(EYE_COLOR), eyeLight: srgb(EYE_LIGHT_COLOR) };

/** Maps each body vertex to the two player bones with the largest weight sums (design 4.7). */
function playerSkins(rig: BodyRig): CornerSkin[] {
  const { joints, weights } = rig.mesh;
  const sums = new Map<number, number>();
  return Array.from({ length: rig.mesh.positions.length / 3 }, (_, v) => {
    sums.clear();
    for (let k = 0; k < BODY_INFLUENCES; k++) {
      const w = weights[v * BODY_INFLUENCES + k] ?? 0;
      if (w > 0) {
        const bone = rig.follows[joints[v * BODY_INFLUENCES + k] ?? 0] ?? 0;
        sums.set(bone, (sums.get(bone) ?? 0) + w);
      }
    }
    const [first, second] = [...sums].toSorted((a, b) => b[1] - a[1] || a[0] - b[0]);
    const main = first?.[0] ?? 0;
    if (!second) {
      return { bone: main, blendBone: main, blendWeight: 0 };
    }
    return {
      bone: main,
      blendBone: second[0],
      blendWeight: second[1] / (second[1] + (first?.[1] ?? 1)),
    };
  });
}

/**
 * Builds a body in the bind pose of the player, with arms hanging straight down, and adds its
 * triangles and bead eyes to `builder` (design 4.4, 4.5).
 */
export function buildBody(
  builder: MeshBuilder,
  name: BodyName,
  stands: boolean,
  palette?: BodyPalette,
): BodyBones {
  return runAll(buildBodySteps(builder, name, stands, palette));
}

/**
 * Gives the finishes of the faces with a wet gloss on each eyeball (design 4.4). An eyeball with a
 * painted light has the finish `varnish`, whose wide highlight would lay a haze over the pupil.
 */
function wetEyes(body: Body, finishes: Uint8Array): Uint8Array {
  const varnish = FINISH_ORDER.indexOf('varnish');
  const lacquer = FINISH_ORDER.indexOf('lacquer');
  const wet = finishes.slice();
  for (const face of body.eyeballs ?? []) {
    if (wet[face] === varnish) {
      wet[face] = lacquer;
    }
  }
  return wet;
}

/** Builds a body as {@link buildBody} does, in steps (design 7.2). */
export function* buildBodySteps(
  builder: MeshBuilder,
  name: BodyName,
  stands: boolean,
  palette?: BodyPalette,
): Steps<BodyBones> {
  const rig = bodyRigOf(name, stands);
  yield;
  const { body, positions } = rig;
  const skeleton = makeSkeleton(
    {
      ...positions,
      instrument: positions.chest,
      bow: positions.handR,
      malletL: positions.handL,
      malletR: positions.handR,
      baton: positions.handR,
      slide: positions.chest,
    },
    'chest',
  );
  const bind = new Float32Array(BONE_NAMES.length * 4).map((_, i) => (i % 4 === 3 ? 1 : 0));
  const posed = skinBodyMesh(
    rig.mesh,
    poseBodyBones(rig, skeleton, bind, NO_OFFSETS, 1, createBodyPose()),
  );
  yield;

  const { corners } = rig.mesh;
  const finishes = wetEyes(body, rig.mesh.finishes);
  const colors = yield* bodyCornerColorsSteps(
    rig.mesh,
    palette ? colorsWith(name, palette) : rig.mesh.colors,
    body.crease,
    body.colorBlend ?? 0,
  );
  yield;
  const skins = playerSkins(rig);
  const places = new Float32Array(corners.length * 3);
  for (const [c, v] of corners.entries()) {
    places.set(posed.subarray(v * 3, v * 3 + 3), c * 3);
  }
  builder.addFaces(places, colors, finishes, (c) => {
    const skin = skins[corners[c] ?? 0];
    return skin ?? { bone: 0, blendBone: 0, blendWeight: 0 };
  });
  yield;
  const { eyes } = body;
  if (eyes) {
    for (const side of ['L', 'R'] as const) {
      addEye(
        builder,
        EYE_COLORS,
        { point: body.heads[`eye_${side}`], normal: eyes.directions[side] },
        eyes.headHeight,
        boneIndex(`eye${side}`),
        eyes.bends?.[side],
      );
    }
  }

  const midpoint = (a: Vec3, b: Vec3): Vec3 => [
    (a[0] + b[0]) / 2,
    (a[1] + b[1]) / 2,
    (a[2] + b[2]) / 2,
  ];
  // The finger block of the bind pose of the player hangs straight down from its bone.
  const tip = (side: 'L' | 'R'): Vec3 => {
    const length = new Vector3(...body.fingerTips[side]).distanceTo(
      new Vector3(...body.heads[`fingers_${side}`]),
    );
    const fingers = positions[`fingers${side}`];
    return [fingers[0], fingers[1] - length, fingers[2]];
  };
  const h = body.headHeight;
  return {
    headHeight: h,
    headCenter: body.headCenter,
    mouth: body.mouth ?? [body.nose[0], body.nose[1] - MOUTH_DROP * h, body.nose[2]],
    floor: body.floor,
    palmL: midpoint(positions.handL, positions.fingersL),
    palmR: midpoint(positions.handR, positions.fingersR),
    fingerBlockL: midpoint(positions.fingersL, tip('L')),
    positions,
  };
}

/**
 * The mesh of a player as the GPU draws it (design 4.4): the body in its own bind pose on the
 * body bones, followed by the instrument in the player bind pose on the player bones.
 */
export interface BodyRenderMesh {
  readonly data: MeshData;
  /**
   * Four bone indices in `BodyPose.matrices` for each corner: the body bones, then the player
   * bones.
   */
  readonly joints: Uint16Array;
  /** Four weights for each corner. */
  readonly weights: Float32Array;
  /** The corner deltas for each corrective shape, in meters. */
  readonly correctives: readonly Float32Array[];
  readonly normals: SmoothNormals;
  readonly texture: PlayerTexture | null;
}

/** The color map of a body as the GPU draws it (design 4.5). */
interface PlayerTexture {
  /** The path to the web copy of the image, relative to the repository (`BodyTexture.file`). */
  readonly file: string;
  /**
   * The `u` and `v` (from the top) of each corner, or {@link NO_UV} for untextured corners. Before
   * the points load ({@link PlayerTexture.loaded}), textured corners hold the point index in `u`
   * and 0 in `v` (design 7.2).
   */
  readonly uvs: Float32Array;
  /**
   * False before the point module loads. Placeholder point indices keep shared vertices
   * (`shareCorners()`) stable when the real points arrive ({@link playerUvs}).
   */
  readonly loaded: boolean;
}

const cornerPoints = new WeakMap<BodyTexture, Int32Array>();

const cornerUvs = new WeakMap<BodyTexture, Float32Array>();

function cornerPointsOf(body: Body, texture: BodyTexture): Int32Array {
  let points = cornerPoints.get(texture);
  if (!points) {
    points = unpackBodyUvCorners(texture.corners, unpackedBodyMesh(body));
    cornerPoints.set(texture, points);
  }
  return points;
}

/** Gives the `u` and `v` of each body corner once loaded ({@link addBodyUvs}), or `null`. */
export function bodyUvsOf(body: Body): Float32Array | null {
  const texture = body.texture;
  if (!texture) {
    return null;
  }
  let uvs = cornerUvs.get(texture);
  if (!uvs) {
    const points = uvPoints.get(texture);
    if (points === undefined) {
      return null;
    }
    uvs = unpackBodyUvs(points, cornerPointsOf(body, texture), unpackedBodyMesh(body));
    cornerUvs.set(texture, uvs);
  }
  return uvs;
}

const uvSpans = new WeakMap<BodyTexture, number>();

/**
 * Gives the length on the body of one unit of its texture points, in meters (design 4.5, fine
 * strands): the root of the area of the fur faces over their area on the color map. The points of
 * `texture` must be loaded.
 */
export function bodyUvSpan(texture: BodyTexture): number {
  let span = uvSpans.get(texture);
  if (span !== undefined) {
    return span;
  }
  const name = textureNames.get(texture);
  const body = name === undefined ? null : bodyOf(name);
  const uvs = body ? bodyUvsOf(body) : null;
  if (!body || !uvs) {
    throw new Error(`The texture points of ${texture.file} are not loaded.`);
  }
  const { positions, corners } = unpackedBodyMesh(body);
  let area = 0;
  let mapArea = 0;
  for (let c = 0; c + 2 < corners.length; c += 3) {
    if ((uvs[c * 2] ?? NO_UV) < 0) {
      continue;
    }
    const [a, b, d] = [0, 1, 2].map((k) => (corners[c + k] ?? 0) * 3);
    const side = (to = 0, axis = 0): number =>
      (positions[to + axis] ?? 0) - (positions[(a ?? 0) + axis] ?? 0);
    area += Math.hypot(
      side(b, 1) * side(d, 2) - side(b, 2) * side(d, 1),
      side(b, 2) * side(d, 0) - side(b, 0) * side(d, 2),
      side(b, 0) * side(d, 1) - side(b, 1) * side(d, 0),
    );
    const step = (k: number, axis: number): number =>
      (uvs[(c + k) * 2 + axis] ?? 0) - (uvs[c * 2 + axis] ?? 0);
    mapArea += Math.abs(step(1, 0) * step(2, 1) - step(2, 0) * step(1, 1));
  }
  span = Math.sqrt(area / mapArea);
  uvSpans.set(texture, span);
  return span;
}

/**
 * Gives the `u` and `v` for all `total` player corners (body first, then {@link NO_UV}), or `null`.
 */
export function playerUvs(body: Body, total: number): Float32Array | null {
  const corners = bodyUvsOf(body);
  if (!corners) {
    return null;
  }
  const uvs = new Float32Array(total * 2).fill(NO_UV);
  uvs.set(corners.subarray(0, Math.min(corners.length, uvs.length)));
  return uvs;
}

function bodyTextureOf(body: Body, total: number): PlayerTexture | null {
  const texture = body.texture;
  if (!texture) {
    return null;
  }
  const uvs = playerUvs(body, total);
  if (uvs) {
    return { file: texture.file, uvs, loaded: true };
  }

  const points = cornerPointsOf(body, texture);
  const keys = new Float32Array(total * 2).fill(NO_UV);
  const count = Math.min(points.length, total);
  for (let c = 0; c < count; c++) {
    const point = points[c] ?? -1;
    if (point >= 0) {
      keys[c * 2] = point;
      keys[c * 2 + 1] = 0;
    }
  }
  return { file: texture.file, uvs: keys, loaded: false };
}

/** The smooth normals of a body as the GPU draws them (design 4.5). */
export interface SmoothNormals {
  /** The unit normal of each body corner. */
  readonly corners: Float32Array;
  /**
   * The normal delta of each mesh corner for each corrective shape at full weight, in the order of
   * {@link BodyRenderMesh.correctives}.
   */
  readonly moves: readonly Float32Array[];
}

const rigNormals = new WeakMap<BodyRig, SmoothNormals>();

/** Caches the body-only smooth normals of `rig`. Callers must not mutate the returned arrays. */
function* rigSmoothNormalsSteps(rig: BodyRig): Steps<SmoothNormals> {
  let normals = rigNormals.get(rig);
  if (!normals) {
    const { rim, eyeballs, crease } = rig.body;
    normals = yield* bodyCorrectiveNormalsSteps(
      rig.mesh,
      crease,
      rig.mesh.correctives,
      rim,
      eyeballs,
    );
    rigNormals.set(rig, normals);
  }
  return normals;
}

/**
 * Pads the smooth normals and corrective normal deltas to `total` corners. A corrective shape
 * turns some shoulder normals by more than 20°, so the GPU adds the deltas as morph normals.
 */
function* smoothNormalsSteps(rig: BodyRig, total: number): Steps<SmoothNormals> {
  const { corners, moves } = yield* rigSmoothNormalsSteps(rig);
  return {
    corners,
    moves: moves.map((body) => {
      const move = new Float32Array(total * 3);
      move.set(body);
      return move;
    }),
  };
}

/**
 * Maps player eye bones to body eye bones so bead eyes blink with the body (design 5.1):
 * `poseBodyBones()` scales or turns only the body eye bones.
 */
const BODY_EYES: ReadonlyMap<number, number> = new Map([
  [boneIndex('eyeL'), BODY_BONES.indexOf('eye_L')],
  [boneIndex('eyeR'), BODY_BONES.indexOf('eye_R')],
]);

/**
 * Gives the index of a bone of the player in the matrices of a `BodyPose`: the eye bone of the
 * body for an eye bone of the player ({@link BODY_EYES}), or the bone of the player after the
 * bones of the body.
 *
 * @param bone The bone of the player.
 * @returns The index of the matrix.
 */
export function playerJoint(bone: number): number {
  return BODY_EYES.get(bone) ?? BODY_BONES.length + bone;
}

/**
 * Builds the GPU render mesh of a player from `mesh`, where the body triangles come first
 * (`buildBody()`) and parts on the player bones follow.
 */
export function bodyRenderMesh(rig: BodyRig, mesh: MeshData): BodyRenderMesh {
  return runAll(bodyRenderMeshSteps(rig, mesh));
}

/** Builds the GPU render mesh as {@link bodyRenderMesh} does, in steps (design 7.2). */
export function* bodyRenderMeshSteps(rig: BodyRig, mesh: MeshData): Steps<BodyRenderMesh> {
  const normals = yield* smoothNormalsSteps(rig, mesh.bones.length);
  yield;
  const { corners, positions, joints, weights, correctives } = rig.mesh;
  const bodyCorners = corners.length;
  const total = mesh.bones.length;
  const places = new Float32Array(mesh.positions);
  const cornerJoints = new Uint16Array(total * BODY_INFLUENCES);
  const cornerWeights = new Float32Array(total * BODY_INFLUENCES);
  const moves = correctives.map(() => new Float32Array(total * 3));
  for (let c = 0; c < total; c++) {
    if (c < bodyCorners) {
      const v = corners[c] ?? 0;
      places.set(positions.subarray(v * 3, v * 3 + 3), c * 3);
      for (let k = 0; k < BODY_INFLUENCES; k++) {
        cornerJoints[c * BODY_INFLUENCES + k] = joints[v * BODY_INFLUENCES + k] ?? 0;
        cornerWeights[c * BODY_INFLUENCES + k] = weights[v * BODY_INFLUENCES + k] ?? 0;
      }
      for (const [s, move] of moves.entries()) {
        move.set(correctives[s]?.subarray(v * 3, v * 3 + 3) ?? [0, 0, 0], c * 3);
      }
    } else {
      const blend = mesh.blendWeights[c] ?? 0;
      cornerJoints[c * BODY_INFLUENCES] = playerJoint(mesh.bones[c] ?? 0);
      cornerJoints[c * BODY_INFLUENCES + 1] = playerJoint(mesh.blendBones[c] ?? 0);
      cornerWeights[c * BODY_INFLUENCES] = 1 - blend;
      cornerWeights[c * BODY_INFLUENCES + 1] = blend;
    }
  }
  return {
    data: { ...mesh, positions: places },
    joints: cornerJoints,
    weights: cornerWeights,
    correctives: moves,
    normals,
    texture: bodyTextureOf(rig.body, total),
  };
}
