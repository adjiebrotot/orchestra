import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  MeshStandardMaterial,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
} from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

import { INSTRUMENT_COLORS } from '@pawchestra/core/models/colors.ts';
import { GRAIN_SIZE } from '@pawchestra/core/models/grain.ts';
import { FINISHES, FINISH_ORDER } from '@pawchestra/core/models/mesh.ts';
import type { MeshData } from '@pawchestra/core/models/mesh.ts';
import { shadeMesh } from '@pawchestra/core/models/shading.ts';
import { addLightPool } from './light-pool.ts';
import { FILL } from './lights.ts';
import type { PoolUniforms } from './light-pool.ts';
import { addSurfaceGrain } from './surface-grain.ts';
import { addShotLight } from './shot-light.ts';
import { addRimLight } from './rim-light.ts';
import type { RimUniforms } from './rim-light.ts';
import type { ShotUniforms } from './shot-light.ts';

/**
 * Makes the finish table of design 4.5: the roughness in the green channel and the metalness in
 * the blue channel, as three.js reads them. The red channel holds a quarter of `reflection`, and
 * the alpha channel holds `(graze - 1) / 7` ({@link addFinishReflection}).
 */
function createFinishTexture(): DataTexture {
  const texels = new Uint8Array(FINISH_ORDER.length * 4);
  for (const [i, finish] of FINISH_ORDER.entries()) {
    texels[i * 4] = Math.round(Math.min(FINISHES[finish].reflection / 4, 1) * 255);
    texels[i * 4 + 1] = Math.round(FINISHES[finish].roughness * 255);
    texels[i * 4 + 2] = Math.round(FINISHES[finish].metalness * 255);
    texels[i * 4 + 3] = Math.round(Math.min(Math.max(FINISHES[finish].graze - 1, 0) / 7, 1) * 255);
  }
  const texture = new DataTexture(texels, FINISH_ORDER.length, 1, RGBAFormat);
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.colorSpace = NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Scales the fill light and the diffuse light of the environment by `FILL.players` (design 4.5).
 * Call it in `onBeforeCompile`.
 */
function addPlayerFill(shader: WebGLProgramParametersWithUniforms): void {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) {
    throw new Error('The shader has no light chunk of three.js. Update addPlayerFill().');
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= ${FILL.players.toFixed(3)};`,
  );
}

/**
 * Scales the reflection of the environment by the red and alpha channels of the finish table
 * (design 4.5, materials). Call it in `onBeforeCompile`.
 */
function addFinishReflection(shader: WebGLProgramParametersWithUniforms): void {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) {
    throw new Error('The shader has no light chunk of three.js. Update addFinishReflection().');
  }
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <lights_fragment_end>',
    [
      '#include <lights_fragment_end>',
      'vec4 finishTexel = texture2D(roughnessMap, vRoughnessMapUv);',
      'float finishGraze = pow(1.0 - saturate(dot(geometryNormal, geometryViewDir)), 5.0);',
      'reflectedLight.indirectSpecular *= finishTexel.r * 4.0 * (1.0 + finishTexel.a * 7.0 * finishGraze);',
    ].join('\n'),
  );
}

/**
 * The fade of the piano strings (design 4.5): a string is 4 mm to 7 mm wide, so at a distance it
 * is thinner than a pixel and makes a moiré. The sizes of a pixel are on the surface, in meters.
 */
const STRING_FADE = {
  /** The size of a pixel at which the fade starts: a treble string is 2 pixels wide. */
  from: 0.002,
  /** The size of a pixel at which the fade ends: a treble string is one pixel wide. */
  to: 0.004,
  /**
   * The part of the color of the string that stays at the end of the fade, because the plate shows
   * between the strings.
   */
  keep: 0.3,
} as const;

/**
 * Fades the finish `string` toward the color of the piano plate when a string is thinner than a
 * pixel ({@link STRING_FADE}). Call it in `onBeforeCompile`.
 */
function addStringFade(shader: WebGLProgramParametersWithUniforms): void {
  if (!shader.fragmentShader.includes('#include <color_fragment>')) {
    throw new Error('The shader has no color chunk of three.js. Update addStringFade().');
  }
  const count = FINISH_ORDER.length;
  const u = (FINISH_ORDER.indexOf('string') + 0.5) / count;
  const plate = INSTRUMENT_COLORS.pianoPlate.map((channel) => channel.toFixed(4)).join(', ');
  shader.fragmentShader = shader.fragmentShader.replace(
    '#include <color_fragment>',
    [
      '#include <color_fragment>',
      '#ifdef USE_ROUGHNESSMAP',
      `if (abs(vRoughnessMapUv.x - ${u.toFixed(6)}) < ${(0.5 / count).toFixed(6)}) {`,
      '\tfloat stringPixel = length(fwidth(vViewPosition));',
      `\tfloat stringFar = smoothstep(${STRING_FADE.from.toFixed(4)}, ${STRING_FADE.to.toFixed(4)}, stringPixel);`,
      `\tvec3 stringMean = mix(vec3(${plate}), diffuseColor.rgb, ${STRING_FADE.keep.toFixed(2)});`,
      '\tdiffuseColor.rgb = mix(diffuseColor.rgb, stringMean, stringFar);',
      '}',
      '#endif',
    ].join('\n'),
  );
}

/**
 * Creates the material of design 4.5. The `uv` of each vertex points at the texel of its finish,
 * so one material and one draw call give each triangle its own roughness and metalness. `shot`
 * (design 4.5, 5.6) and `rim` (design 4.5) need `pool`.
 */
export function createMaterials(
  pool: PoolUniforms | null = null,
  shot: ShotUniforms | null = null,
  rim: RimUniforms | null = null,
): [MeshStandardMaterial] {
  const finishes = createFinishTexture();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 1,
    metalness: 1,
    roughnessMap: finishes,
    metalnessMap: finishes,
  });
  if (pool) {
    material.onBeforeCompile = (shader) => {
      addLightPool(shader, pool, 'players');
      addPlayerFill(shader);
      addFinishReflection(shader);
      addStringFade(shader);
      addSurfaceGrain(shader);
      if (shot) {
        addShotLight(shader, shot);
      }
      if (rim) {
        addRimLight(shader, rim, 'players');
      }
    };
  }
  return [material];
}

/**
 * Creates a geometry from mesh data, with one group for {@link createMaterials} and the crease
 * normals of design 4.5.
 */
export function createGeometry(data: MeshData): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(data.positions, 3));
  const normals = shadeMesh(data);
  geometry.setAttribute('color', new BufferAttribute(data.colors, 3));
  const vertexCount = data.positions.length / 3;
  const uv = new Float32Array(vertexCount * 2);
  for (let v = 0; v < vertexCount; v++) {
    uv[v * 2] = ((data.finishes[Math.floor(v / 3)] ?? 0) + 0.5) / FINISH_ORDER.length;
    uv[v * 2 + 1] = 0.5;
  }
  geometry.setAttribute('uv', new BufferAttribute(uv, 2));
  geometry.setAttribute('grain', new BufferAttribute(data.grain, GRAIN_SIZE, true));
  geometry.setAttribute('normal', new BufferAttribute(normals, 3));
  geometry.addGroup(0, vertexCount, 0);
  return geometry;
}
