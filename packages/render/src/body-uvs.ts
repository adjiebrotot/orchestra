import { BufferAttribute } from 'three';
import type { BufferGeometry } from 'three';

import { yieldToMain } from './slices.ts';
import {
  addBodyUvs,
  bodyOf,
  bodyUvsOf,
  hasBodyUvs,
  playerUvs,
  textureBodyName,
} from '@pawchestra/core/models/body.ts';
import type { BodyName } from '@pawchestra/core/models/body.ts';
import type { Body, BodyTexture } from '@pawchestra/core/models/body-format.ts';

/** Each module is a chunk of its own, so the first download holds no texture point (design 7.2). */
const UV_LOADS = {
  badger: async () =>
    (await import('@pawchestra/core/models/bodies/badger-uvs.ts')).BODY_BADGER_UVS,
  bear: async () => (await import('@pawchestra/core/models/bodies/bear-uvs.ts')).BODY_BEAR_UVS,
  beaver: async () =>
    (await import('@pawchestra/core/models/bodies/beaver-uvs.ts')).BODY_BEAVER_UVS,
  cat: async () => (await import('@pawchestra/core/models/bodies/cat-uvs.ts')).BODY_CAT_UVS,
  deer: async () => (await import('@pawchestra/core/models/bodies/deer-uvs.ts')).BODY_DEER_UVS,
  dog: async () => (await import('@pawchestra/core/models/bodies/dog-uvs.ts')).BODY_DOG_UVS,
  elephant: async () =>
    (await import('@pawchestra/core/models/bodies/elephant-uvs.ts')).BODY_ELEPHANT_UVS,
  fox: async () => (await import('@pawchestra/core/models/bodies/fox-uvs.ts')).BODY_FOX_UVS,
  hippo: async () => (await import('@pawchestra/core/models/bodies/hippo-uvs.ts')).BODY_HIPPO_UVS,
  monkey: async () =>
    (await import('@pawchestra/core/models/bodies/monkey-uvs.ts')).BODY_MONKEY_UVS,
  mouse: async () => (await import('@pawchestra/core/models/bodies/mouse-uvs.ts')).BODY_MOUSE_UVS,
  panda: async () => (await import('@pawchestra/core/models/bodies/panda-uvs.ts')).BODY_PANDA_UVS,
  penguin: async () =>
    (await import('@pawchestra/core/models/bodies/penguin-uvs.ts')).BODY_PENGUIN_UVS,
  pig: async () => (await import('@pawchestra/core/models/bodies/pig-uvs.ts')).BODY_PIG_UVS,
  'polar-bear': async () =>
    (await import('@pawchestra/core/models/bodies/polar-bear-uvs.ts')).BODY_POLAR_BEAR_UVS,
  rabbit: async () =>
    (await import('@pawchestra/core/models/bodies/rabbit-uvs.ts')).BODY_RABBIT_UVS,
  rhino: async () => (await import('@pawchestra/core/models/bodies/rhino-uvs.ts')).BODY_RHINO_UVS,
  wolf: async () => (await import('@pawchestra/core/models/bodies/wolf-uvs.ts')).BODY_WOLF_UVS,
} as const satisfies Readonly<Partial<Record<BodyName, () => Promise<string>>>>;

function hasUvModule(name: BodyName): name is keyof typeof UV_LOADS {
  return Object.hasOwn(UV_LOADS, name);
}

interface UvFill {
  readonly geometry: BufferGeometry;
  readonly body: Body;
  /** The number of corners of the mesh of the player, with the instrument. */
  readonly total: number;
}

const fills = new Map<BodyTexture, UvFill[]>();

const loads = new Map<BodyTexture, Promise<void>>();

/**
 * The corners of one vertex of a geometry with shared corners (`shareCorners()`) have one point,
 * because the numbers of their points were the same when the corners became one vertex.
 */
function writeUvs(geometry: BufferGeometry, uvs: Float32Array): void {
  const attribute = geometry.getAttribute('uv1');
  if (!(attribute instanceof BufferAttribute) || !(attribute.array instanceof Float32Array)) {
    throw new Error('The geometry of a player has no texture points of 32-bit floats.');
  }
  const values = attribute.array;
  const index = geometry.index?.array ?? null;
  const corners = uvs.length / 2;
  for (let c = 0; c < corners; c++) {
    const v = index ? (index[c] ?? 0) : c;
    values[v * 2] = uvs[c * 2] ?? 0;
    values[v * 2 + 1] = uvs[c * 2 + 1] ?? 0;
  }
  attribute.needsUpdate = true;
}

/**
 * Gives a player geometry the texture points of its body when they load (design 7.2). Call it
 * when `PlayerTexture.loaded` is false, after its corners are shared; `total` is the number of
 * corners of the mesh of the player, with the instrument. The players of a keyboard or a harp
 * share the attribute `uv1` of the geometry of their model, so they get the points too.
 */
export function fillUvsOnLoad(geometry: BufferGeometry, body: Body, total: number): void {
  const texture = body.texture;
  if (!texture) {
    return;
  }
  const uvs = playerUvs(body, total);
  if (uvs) {
    writeUvs(geometry, uvs);
    return;
  }
  let list = fills.get(texture);
  if (!list) {
    list = [];
    fills.set(texture, list);
  }
  list.push({ geometry, body, total });
}

/**
 * The read and the writes run in tasks of their own, so that no task of the main thread grows
 * long (design 7.2).
 */
async function loadPoints(texture: BodyTexture): Promise<void> {
  if (!hasBodyUvs(texture)) {
    const name = textureBodyName(texture);
    if (name === null || !hasUvModule(name)) {
      throw new Error(`The color map ${texture.file} has no module of texture points.`);
    }
    const points = await UV_LOADS[name]();
    await yieldToMain();
    addBodyUvs(name, points);
    bodyUvsOf(bodyOf(name));
  }

  const waiting = fills.get(texture) ?? [];
  fills.delete(texture);
  if (waiting.length > 0) {
    await yieldToMain();
  }
  for (const { geometry, body, total } of waiting) {
    const uvs = playerUvs(body, total);
    if (uvs) {
      writeUvs(geometry, uvs);
    }
  }
}

/**
 * Loads the texture points of a body one time (design 7.2). The promise resolves after each
 * waiting geometry has its points, so a color map that waits for it shows no corner with the
 * number of its point. In Node, the points are loaded already.
 */
export function loadBodyUvs(texture: BodyTexture): Promise<void> {
  let load = loads.get(texture);
  if (!load) {
    load = loadPoints(texture);
    loads.set(texture, load);
  }
  return load;
}
