import { NoColorSpace, SRGBColorSpace, Texture } from 'three';
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';

import type { BodyTexture } from '@pawchestra/core/models/body-format.ts';
import { loadBodyUvs } from './body-uvs.ts';
import { addFurShading, createFurUniforms, furNormalScale } from './fur.ts';
import { decodeMap } from './map-decode.ts';
import type { MapReply, MapRequest } from './map-decode.ts';

/**
 * The anisotropic filter of a color map or a normal map of a body: the fur of a seated
 * player slopes away from the stage camera.
 */
const BODY_MAP_ANISOTROPY = 4;

/**
 * The texture channel of the color map and of the normal map: the attribute `uv1`. The finish
 * table reads `uv`.
 */
const BODY_MAP_CHANNEL = 1;

/**
 * The kind of an image of a body: the color map (`BodyTexture`), or the normal map of
 * the fur (`<name>-normal.webp` beside `<name>-color.webp`, design 4.5).
 */
type BodyMapKind = 'color' | 'normal';

/** A color map or a normal map of a body (design 4.5) and the state of its load. */
interface BodyMap {
  /** The texture. It has no image until the load ends. */
  readonly texture: Texture;
  /**
   * The uniform of the shader that turns the map on (`bodyMapOn` or `bodyNormalOn`): 1 when the
   * image is on the GPU, 0 before.
   */
  readonly on: { value: number };
  /** True for a map that a body can lack: the normal map. Its missing file is no fault. */
  readonly optional: boolean;
  /**
   * The load of the image, after it starts ({@link startLoad}): the decoded image, or null for a
   * failed load and for a missing optional file.
   */
  load: Promise<ImageBitmap | null> | null;
  /** True after the texture gets its image ({@link releaseGroup}), or after a failed load. */
  settled: boolean;
}

/** The map of each image file, made on its first use. */
const maps = new Map<string, BodyMap>();

/**
 * The scale of the side of each map that a load starts after now (`TIER_SETTINGS.bodyMapScale`,
 * design 2.6). A map keeps the size of its load: a later drop of the tier does not load it
 * again, because the tier drops for a slow GPU and a load costs more frames.
 */
let loadScale = 1;

/**
 * Sets the scale of the side of the maps of the next loads (design 2.6). The stage calls it with
 * the value of its tier.
 *
 * @param scale 1 for the size of the file, or a smaller part of each side.
 */
export function setBodyMapScale(scale: number): void {
  loadScale = scale;
}

/** The Worker that decodes the maps at a smaller scale, made at its first use. */
let mapWorker: Worker | null = null;

/** The decodes that wait for the Worker, by the id of their request. */
const waitingMaps = new Map<
  number,
  { readonly resolve: (bitmap: ImageBitmap) => void; readonly reject: (error: Error) => void }
>();

/** The id of the next request to the Worker. */
let nextMapId = 0;

/**
 * Gives the Worker of the maps, and makes it at the first call. A failed load of the Worker
 * fails each decode that waits.
 *
 * @returns The Worker.
 */
function mapWorkerOf(): Worker {
  if (!mapWorker) {
    const worker = new Worker(new URL('./map-worker.ts', import.meta.url), { type: 'module' });
    worker.addEventListener('message', (event: MessageEvent<MapReply>) => {
      const reply = event.data;
      const waiting = waitingMaps.get(reply.id);
      waitingMaps.delete(reply.id);
      if (reply.type === 'decoded') {
        waiting?.resolve(reply.bitmap);
      } else {
        waiting?.reject(new Error(reply.message));
      }
    });
    worker.addEventListener('error', () => {
      for (const waiting of waitingMaps.values()) {
        waiting.reject(new Error('The Worker of the body maps did not load.'));
      }
      waitingMaps.clear();
    });
    mapWorker = worker;
  }
  return mapWorker;
}

/**
 * Decodes an image off the main thread, at a scale of each side. A map at full size decodes on
 * the main thread, because the browser decodes a file in a thread of its own. A smaller map
 * decodes in a Worker (`decodeMap()`), because the resize of a bitmap runs in the thread of the
 * call (design 7.2).
 *
 * @param blob The image file.
 * @param scale The scale of each side: 1, or a smaller part.
 * @returns The bitmap.
 */
function decodeOffMain(blob: Blob, scale: number): Promise<ImageBitmap> {
  if (scale >= 1) {
    return decodeMap(blob, scale);
  }

  const worker = mapWorkerOf();
  const id = nextMapId++;
  return new Promise((resolve, reject) => {
    waitingMaps.set(id, { resolve, reject });
    const request: MapRequest = { id, blob, scale };
    worker.postMessage(request, []);
  });
}

/** The material with the color map of each shared material and image file. */
const materials = new WeakMap<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();

/**
 * Gives a loader of the URL of each color map and normal map of a body, by its path
 * relative to this module. Each image is an asset of a lazy chunk of Vite, so the first download
 * holds none of them (design 7.2). The call runs only in the browser: Node has no
 * `import.meta.glob`.
 *
 * @returns The loaders.
 */
function mapUrls(): Record<string, () => Promise<string>> {
  return import.meta.glob<string>(
    ['../../../assets/models/**/*-color.webp', '../../../assets/models/**/*-normal.webp'],
    { query: '?url', import: 'default' },
  );
}

/**
 * Gives the file of the normal map of the fur beside a color map: `<name>-normal.webp` for
 * `<name>-color.webp`.
 *
 * @param file The color map, relative to the repository.
 * @returns The normal map, relative to the repository. The file can be missing.
 */
function normalFileOf(file: string): string {
  return file.replace(/-color\.webp$/, '-normal.webp');
}

/**
 * Gives the map of an image file, made on its first use.
 *
 * @param file The image, relative to the repository.
 * @param kind The kind of the image. A normal map holds directions, so it has no color space.
 * @returns The map.
 */
function bodyMapOf(file: string, kind: BodyMapKind): BodyMap {
  let map = maps.get(file);
  if (!map) {
    const texture = new Texture();
    texture.name = file;
    texture.colorSpace = kind === 'color' ? SRGBColorSpace : NoColorSpace;
    texture.channel = BODY_MAP_CHANNEL;
    // The texture points have v from the top edge, as in glTF, and an image bitmap keeps its rows.
    texture.flipY = false;
    texture.anisotropy = BODY_MAP_ANISOTROPY;
    map = {
      texture,
      on: { value: 0 },
      optional: kind === 'normal',
      load: null,
      settled: false,
    };
    maps.set(file, map);
  }
  return map;
}

/** The maps of one body that turn on together, with the result of each load. */
type MapGroup = readonly (readonly [BodyMap, ImageBitmap | null])[];

/** The groups whose loads ended and that wait for their upload, in the order of their end. */
const landed: MapGroup[] = [];

/** True while an animation frame of {@link releaseGroup} waits. */
let releasing = false;

/**
 * Gives each map of a group its image and turns it on, or ends a failed load. The next render
 * uploads the images. A map that an earlier group gave is skipped.
 *
 * @param group The group.
 * @returns The number of images that the group gave.
 */
function giveGroup(group: MapGroup): number {
  let given = 0;
  for (const [map, bitmap] of group) {
    if (map.settled) {
      continue;
    }
    if (bitmap) {
      map.texture.image = bitmap;
      map.texture.needsUpdate = true;
      map.on.value = 1;
      given++;
    }
    map.settled = true;
  }
  return given;
}

/**
 * Queues the upload of the maps of a body ({@link releaseGroup}). Each upload of a map takes
 * main-thread time in the next render, so the queue releases at most one body in each animation
 * frame, and the maps of a new layout do not upload together in one frame. The color map and the
 * normal map of a body turn on in the same frame, so no frame shows the color map with the flat
 * normals of the mesh. A hidden tab runs no animation frame and draws nothing, so there the group
 * turns on at once, as with no queue.
 *
 * @param group The maps of the body and the result of each load.
 */
function queueUpload(group: MapGroup): void {
  if (document.hidden) {
    giveGroup(group);
    return;
  }
  landed.push(group);
  if (!releasing) {
    releasing = true;
    requestAnimationFrame(releaseGroup);
  }
}

/**
 * Gives the first group of the queue that has an image to upload ({@link giveGroup}). While
 * groups wait, the next animation frame releases the next one.
 */
function releaseGroup(): void {
  for (let next = landed.shift(); next; next = landed.shift()) {
    if (giveGroup(next) > 0) {
      break;
    }
  }
  releasing = landed.length > 0;
  if (releasing) {
    requestAnimationFrame(releaseGroup);
  }
}

/**
 * Loads the image of a map in the next animation frame, and decodes it off the main thread at
 * the scale of the tier ({@link setBodyMapScale}). The load ends when the texture points of its
 * body are in the geometries too (`loadBodyUvs()`, design 7.2), so no frame shows a map with no
 * points. A failed load gives null and leaves the colors of the faces, or the normals of the
 * mesh. An optional map with no file of the build gives null with no message.
 *
 * @param file The image, relative to the repository.
 * @param map The map.
 * @param texture The color map of the body, whose texture points the map needs.
 * @returns The load: the decoded image, or null.
 */
function startLoad(file: string, map: BodyMap, texture: BodyTexture): Promise<ImageBitmap | null> {
  const scale = loadScale;
  const image = async (url: () => Promise<string>): Promise<ImageBitmap> => {
    const response = await fetch(await url());
    if (!response.ok) {
      throw new Error(`The map ${file} gave the status ${response.status}.`);
    }
    return decodeOffMain(await response.blob(), scale);
  };
  const load = async (): Promise<ImageBitmap | null> => {
    const url = mapUrls()[`../../../${file}`];
    if (!url) {
      if (map.optional) {
        return null;
      }
      throw new Error(`The map ${file} is not an asset of the build.`);
    }
    const [bitmap] = await Promise.all([image(url), loadBodyUvs(texture)]);
    return bitmap;
  };
  return new Promise((resolve) => {
    requestAnimationFrame(() => {
      resolve(
        load().catch((error: Error) => {
          console.warn(error.message);
          return null;
        }),
      );
    });
  });
}

/**
 * Tells if each map whose load started has its image on its texture, or failed, with the texture
 * points of its body. A map in the queue of the uploads ({@link queueUpload}) is not settled. The
 * image tools wait for this before a screenshot (`gallery/main.ts`).
 *
 * @returns True when no load runs and no map waits for its upload.
 */
export function bodyMapsSettled(): boolean {
  return [...maps.values()].every((map) => !map.load || map.settled);
}

/**
 * Adds the color map to the shader of a material: each corner with a texture point (u >= 0)
 * takes the color of the map in place of its vertex color, after the load. The light, the
 * finish, and the grade do not change. Call it in `onBeforeCompile`.
 *
 * @param shader The shader of the material.
 * @param on The uniform that turns the map on.
 * @throws Error if the shader has no color chunk of three.js that the patch knows.
 */
function addBodyMap(shader: WebGLProgramParametersWithUniforms, on: { value: number }): void {
  if (
    !shader.fragmentShader.includes('#include <map_fragment>') ||
    !shader.fragmentShader.includes('#include <color_fragment>')
  ) {
    throw new Error('The shader has no map or color chunk of three.js. Update addBodyMap().');
  }
  shader.uniforms['bodyMapOn'] = on;
  shader.fragmentShader = `uniform float bodyMapOn;\n${shader.fragmentShader}`
    .replace('#include <map_fragment>', '')
    .replace(
      '#include <color_fragment>',
      [
        '#if defined( USE_MAP ) && ( defined( USE_COLOR ) || defined( USE_COLOR_ALPHA ) )',
        '\tvec3 bodyTexel = texture2D( map, vMapUv ).rgb;',
        '\tbool bodyMapped = vMapUv.x >= 0.0 && bodyMapOn > 0.5;',
        '\tdiffuseColor.rgb *= bodyMapped ? bodyTexel : vColor.rgb;',
        '\t#ifdef USE_COLOR_ALPHA',
        '\t\tdiffuseColor.a *= vColor.a;',
        '\t#endif',
        '#else',
        '\t#include <color_fragment>',
        '#endif',
      ].join('\n'),
    );
}

/**
 * Gives the material of a player whose body has a color map (design 4.5): a copy of the
 * shared material with the map, made once for each shared material and image. The copy keeps the
 * shader patch of the shared material, and adds {@link addBodyMap} and the fur shading
 * (`addFurShading()`): the sheen, and the normal map beside the color map ({@link normalFileOf}),
 * when the build has it. Its first draw starts the load of each image and of the texture points
 * of the body, so the body shows the colors of its faces and the normals of its mesh in the first
 * frame and until both loads end.
 *
 * @param shared The shared material (`createMaterials()`).
 * @param file The image, relative to the repository (`BodyTexture.file`, or a map of
 *   `BodyTexture.palettes`).
 * @param texture The color map of the body. The fur takes the normal map of its file, also for a
 *   map of a palette, because the UVs and the strands of both maps are the same.
 * @returns The material.
 */
export function bodyMapMaterial(
  shared: MeshStandardMaterial,
  file: string,
  texture: BodyTexture,
): MeshStandardMaterial {
  let byFile = materials.get(shared);
  if (!byFile) {
    byFile = new Map();
    materials.set(shared, byFile);
  }
  let material = byFile.get(file);
  if (!material) {
    const map = bodyMapOf(file, 'color');
    const normalFile = normalFileOf(texture.file);
    const normalMap = bodyMapOf(normalFile, 'normal');
    const fur = createFurUniforms(normalMap.on);
    const copy = shared.clone();
    copy.map = map.texture;
    copy.normalMap = normalMap.texture;
    copy.normalScale = furNormalScale();
    copy.onBeforeCompile = (shader, renderer) => {
      shared.onBeforeCompile(shader, renderer);
      addBodyMap(shader, map.on);
      addFurShading(shader, fur);
    };
    copy.customProgramCacheKey = () => `${shared.customProgramCacheKey()} bodyMap fur`;
    let queued = false;
    copy.onBeforeRender = () => {
      if (queued) {
        return;
      }
      queued = true;
      map.load ??= startLoad(file, map, texture);
      normalMap.load ??= startLoad(normalFile, normalMap, texture);
      void Promise.all([map.load, normalMap.load]).then(([color, normal]) => {
        queueUpload([
          [map, color],
          [normalMap, normal],
        ]);
      });
    };
    byFile.set(file, copy);
    material = copy;
  }
  return material;
}
