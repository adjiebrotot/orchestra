import { NoColorSpace, SRGBColorSpace, Texture } from 'three';
import type { MeshStandardMaterial, WebGLProgramParametersWithUniforms } from 'three';

import { bodyUvSpan, textureBodyName } from '@pawchestra/core/models/body.ts';
import type { BodyTexture } from '@pawchestra/core/models/body-format.ts';
import { loadBodyUvs } from './body-uvs.ts';
import { addFurShading, createFurUniforms, furNormalScale } from './fur.ts';
import { coatOf, coatTiles, createStrandUniforms, loadCoatTile } from './fur-strands.ts';
import { decodeMap } from './map-decode.ts';
import type { MapReply, MapRequest } from './map-decode.ts';

/** The fur of a seated player slopes away from the stage camera. */
const BODY_MAP_ANISOTROPY = 4;

/** The texture channel is `uv1`. The finish table reads `uv`. */
const BODY_MAP_CHANNEL = 1;

type BodyMapKind = 'color' | 'normal' | 'flow';

interface BodyMap {
  readonly texture: Texture;
  /** The uniform is 1 when the image is on the GPU, and 0 before. */
  readonly on: { value: number };
  readonly optional: boolean;
  load: Promise<ImageBitmap | null> | null;
  settled: boolean;
}

const maps = new Map<string, BodyMap>();

/**
 * A map keeps the size of its load (design 2.6): a later drop of the tier does not load it again,
 * because the tier drops for a slow GPU and a load costs more frames.
 */
let loadScale = 1;

/**
 * Sets the scale of the side of the maps of the next loads (design 2.6): 1 for the size of the
 * file, or a smaller part of each side.
 */
export function setBodyMapScale(scale: number): void {
  loadScale = scale;
}

let mapWorker: Worker | null = null;

const waitingMaps = new Map<
  number,
  { readonly resolve: (bitmap: ImageBitmap) => void; readonly reject: (error: Error) => void }
>();

let nextMapId = 0;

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
 * A map at full size decodes on the main thread, because the browser decodes a file in a thread
 * of its own. A smaller map decodes in a Worker (`decodeMap()`), because the resize of a bitmap
 * runs in the thread of the call (design 7.2).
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

const materials = new WeakMap<MeshStandardMaterial, Map<string, MeshStandardMaterial>>();

/**
 * Each image is an asset of a lazy chunk of Vite, so the first download holds none of them
 * (design 7.2). The call runs only in the browser: Node has no `import.meta.glob`.
 */
function mapUrls(): Record<string, () => Promise<string>> {
  return import.meta.glob<string>(
    [
      '../../../assets/models/**/*-color.webp',
      '../../../assets/models/**/*-normal.webp',
      '../../../assets/models/**/*-flow.webp',
    ],
    { query: '?url', import: 'default' },
  );
}

/** The path to the normal map or the flow map beside the color map `file`. */
function mapBeside(file: string, kind: 'normal' | 'flow'): string {
  return file.replace(/-color\.webp$/, `-${kind}.webp`);
}

/**
 * `file` is relative to the repository. A normal map and a flow map hold directions, so they have
 * no color space.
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
      optional: kind !== 'color',
      load: null,
      settled: false,
    };
    maps.set(file, map);
  }
  return map;
}

type MapGroup = readonly (readonly [BodyMap, ImageBitmap | null])[];

const landed: MapGroup[] = [];

let releasing = false;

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
 * Each upload of a map takes main-thread time in the next render, so the queue releases at most
 * one body in each animation frame. The color map and the normal map of a body turn on in the
 * same frame, so no frame shows the color map with the flat normals of the mesh. A hidden tab
 * runs no animation frame, so there the group turns on at once.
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
 * The load ends when the texture points of its body are in the geometries too (`loadBodyUvs()`,
 * design 7.2), so no frame shows a map with no points. A failed load gives null and leaves the
 * colors of the faces or the normals of the mesh.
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
 * True when no load runs and no map waits in the queue of the uploads ({@link queueUpload}). The
 * image tools wait for this before a screenshot (`apps/web/src/gallery/main.ts`).
 */
export function bodyMapsSettled(): boolean {
  return [...maps.values()].every((map) => !map.load || map.settled);
}

/**
 * Each corner with a texture point (`u >= 0`) takes the color of the map in place of its vertex
 * color after the load. Call it in `onBeforeCompile`.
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
 * Gives the material of a player whose body has a color map (design 4.5). Its first draw starts
 * the load of each image and of the texture points of the body, so the body shows the colors of
 * its faces and the normals of its mesh until both loads end. The fur takes the normal map of
 * `texture.file` also for a map of a palette, because the UVs and the strands of both maps are
 * the same.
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
    const normalFile = mapBeside(texture.file, 'normal');
    const normalMap = bodyMapOf(normalFile, 'normal');
    const flowFile = mapBeside(texture.file, 'flow');
    const flowMap = bodyMapOf(flowFile, 'flow');
    const fur = createFurUniforms(normalMap.on);
    const coat = coatOf(textureBodyName(texture));
    const strands = { uniforms: createStrandUniforms(coat, flowMap), coat };
    const copy = shared.clone();
    copy.map = map.texture;
    copy.normalMap = normalMap.texture;
    copy.normalScale = furNormalScale();
    copy.onBeforeCompile = (shader, renderer) => {
      shared.onBeforeCompile(shader, renderer);
      addBodyMap(shader, map.on);
      addFurShading(shader, fur, strands);
    };
    copy.customProgramCacheKey = () => `${shared.customProgramCacheKey()} bodyMap fur ${coat}`;
    let queued = false;
    copy.onBeforeRender = () => {
      if (queued) {
        return;
      }
      queued = true;
      map.load ??= startLoad(file, map, texture);
      normalMap.load ??= startLoad(normalFile, normalMap, texture);
      flowMap.load ??= startLoad(flowFile, flowMap, texture);
      void loadCoatTile(coat);
      void Promise.all([map.load, normalMap.load, flowMap.load]).then(([color, normal, flow]) => {
        strands.uniforms.furTiles.value = coatTiles(coat, bodyUvSpan(texture));
        queueUpload([
          [map, color],
          [normalMap, normal],
          [flowMap, flow],
        ]);
      });
    };
    byFile.set(file, copy);
    material = copy;
  }
  return material;
}
