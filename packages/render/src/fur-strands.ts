import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';
import type { Texture, WebGLProgramParametersWithUniforms } from 'three';

import type { BodyName } from '@pawchestra/core/models/body.ts';
import { TILE_SIDE, coatTileSteps } from './fur-tile.ts';
import type { Coat } from './fur-tile.ts';
import { runSliced } from './slices.ts';

/**
 * The fine strands of a coat (design 4.5): a small tile that repeats over the body and turns with
 * the direction of the fur. The maps of a body show the marks and the locks, and the strands add
 * the detail that a 4K close shot needs.
 */
export const COAT_LOOK = {
  fur: {
    /** The side of a tile on the body, in meters. */
    tile: 0.085,
    /** The slope of the strands in the normal, for the largest slope of the tile. */
    tilt: 0.3,
    /** The share of the fur color that the brightest strand adds and the darkest one loses. */
    tone: 0.6,
  },
  skin: { tile: 0.13, tilt: 0.2, tone: 0.1 },
} as const satisfies Readonly<Record<Coat, CoatLook>>;

interface CoatLook {
  readonly tile: number;
  readonly tilt: number;
  readonly tone: number;
}

/** The bodies with bare skin. Each other body has fur or feathers and a flow map. */
const SKIN_BODIES: ReadonlySet<BodyName> = new Set(['elephant', 'hippo', 'pig', 'rhino']);

export function coatOf(name: BodyName | null): Coat {
  return name !== null && SKIN_BODIES.has(name) ? 'skin' : 'fur';
}

/** The strands at a far distance are smaller than a pixel. They fade out over this range. */
const FADE = { from: 5, to: 11 } as const;

/** The number of fixed directions of the tile over a half turn. */
const TURNS = 8;

/** 1 on a tier with fine strands (design 2.6), and 0 on each other tier. */
const strandsOn = { value: 0 };

export function setFineStrands(on: boolean): void {
  strandsOn.value = on ? 1 : 0;
}

function createTile(side: number, bytes: Uint8Array<ArrayBuffer>): DataTexture {
  const texture = new DataTexture(bytes, side, side, RGBAFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** A tile with no slope and no tone, until the tile of the coat exists. */
const flatTile = (): DataTexture => createTile(1, new Uint8Array([128, 128, 128, 255]));

const tiles: Partial<
  Record<Coat, { readonly uniform: { value: Texture }; load: Promise<void> | null }>
> = {};

function tileOf(coat: Coat): NonNullable<(typeof tiles)[Coat]> {
  let tile = tiles[coat];
  if (!tile) {
    tile = { uniform: { value: flatTile() }, load: null };
    tiles[coat] = tile;
  }
  return tile;
}

/** Makes the tile of a coat one time, in slices between the frames (design 7.2). */
export function loadCoatTile(coat: Coat): Promise<void> {
  const tile = tileOf(coat);
  tile.load ??= runSliced(coatTileSteps(coat), () => true).then((bytes) => {
    if (bytes) {
      tile.uniform.value.dispose();
      tile.uniform.value = createTile(TILE_SIDE, bytes);
    }
  });
  return tile.load;
}

export interface StrandUniforms {
  readonly furStrandsOn: { value: number };
  readonly furTile: { value: Texture };
  readonly furFlow: { value: Texture };
  /** 1 when the flow map is on the GPU, and always for skin. */
  readonly furFlowOn: { value: number };
  /** The number of tiles for one unit of the texture points. */
  readonly furTiles: { value: number };
}

/** `span` is the length on the body of one unit of its texture points, in meters. */
export function coatTiles(coat: Coat, span: number): number {
  return span / COAT_LOOK[coat].tile;
}

/** Gives the uniforms of the strands of a body with the flow map `flow`. */
export function createStrandUniforms(
  coat: Coat,
  flow: { readonly texture: Texture; readonly on: { value: number } },
): StrandUniforms {
  return {
    furStrandsOn: strandsOn,
    furTile: tileOf(coat).uniform,
    furFlow: { value: flow.texture },
    furFlowOn: coat === 'skin' ? { value: 1 } : flow.on,
    furTiles: { value: coatTiles(coat, 2) },
  };
}

const STRAND_COMMON = /* glsl */ `
uniform float furStrandsOn;
uniform sampler2D furTile;
uniform sampler2D furFlow;
uniform float furFlowOn;
uniform float furTiles;

// The tile at one of the fixed directions: the slopes along u and v in xy, and the tone in z. The
// derivatives come from the caller, because the direction jumps between two pixels.
vec3 furTileAt(float turn, vec2 place, vec2 dx, vec2 dy) {
  float angle = turn * PI / ${TURNS.toFixed(1)};
  vec2 along = vec2(cos(angle), sin(angle));
  mat2 toTile = mat2(along.x, -along.y, along.y, along.x);
  vec4 texel = textureGrad(furTile, toTile * place + turn * vec2(0.37, 0.61), toTile * dx, toTile * dy);
  return vec3((texel.xy * 2.0 - 1.0) * toTile, texel.z * 2.0 - 1.0);
}
`;

/**
 * Two of the fixed directions mix by their distance from the direction of the fur. A turn of the
 * tile by the exact direction of each pixel would shear the strands where the direction changes.
 * The division keeps the contrast of the mix. The reads are in a branch, because they take their
 * derivatives as arguments.
 */
function strandMain(coat: Coat): string {
  const { tilt, tone } = COAT_LOOK[coat];
  const flow =
    coat === 'skin' ? 'vec3(1.0, 0.5, 1.0)' : 'textureGrad(furFlow, vMapUv, furDx, furDy).rgb';
  return /* glsl */ `
vec2 furStrandTilt = vec2(0.0);
vec2 furDx = dFdx(vMapUv);
vec2 furDy = dFdy(vMapUv);
if (furFace * furStrandsOn * furFlowOn > 0.5) {
  float furTexels = max(length(furDx), length(furDy)) * furTiles * ${TILE_SIDE.toFixed(1)};
  float furNear = 1.0 - smoothstep(${FADE.from.toFixed(1)}, ${FADE.to.toFixed(1)}, furTexels);
  if (furNear > 0.0) {
    vec3 flow = ${flow};
    float turn = fract(atan(flow.y - 0.5, flow.x - 0.5) / (2.0 * PI)) * ${TURNS.toFixed(1)};
    float first = floor(turn);
    float part = smoothstep(0.25, 0.75, turn - first);
    vec2 place = vMapUv * furTiles;
    vec3 strand = furTileAt(first, place, furDx * furTiles, furDy * furTiles) * (1.0 - part)
      + furTileAt(mod(first + 1.0, ${TURNS.toFixed(1)}), place, furDx * furTiles, furDy * furTiles) * part;
    strand *= furNear * flow.z / sqrt(part * part + (1.0 - part) * (1.0 - part));
    furStrandTilt = strand.xy * ${tilt.toFixed(3)};
    diffuseColor.rgb = min(diffuseColor.rgb * max(1.0 + strand.z * ${tone.toFixed(3)}, 0.0), vec3(1.0));
  }
}
`;
}

/**
 * Draws the fine strands of a coat on the fur faces (`furFace`). `furStrandTilt` holds their slopes
 * for the normal. Call it in `onBeforeCompile`, and put {@link strandMain} after the color.
 */
export function addStrands(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: StrandUniforms,
  coat: Coat,
): string {
  Object.assign(shader.uniforms, uniforms);
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <common>',
    `#include <common>\n${STRAND_COMMON}`,
  );
  return strandMain(coat);
}
