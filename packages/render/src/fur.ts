import { Color, ShaderChunk, Vector2 } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

import { FINISH_ORDER } from '@pawchestra/core/models/mesh.ts';
import { addStrands } from './fur-strands.ts';
import type { StrandUniforms } from './fur-strands.ts';
import type { Coat } from './fur-tile.ts';
import { MAX_RIM_LIGHTS } from './rim-light.ts';

/**
 * The fur shading of a body with a color map (design 4.5): only on the faces with texture points
 * (`BodyTexture`) and the finish `matte`.
 */
export const FUR_LOOK = {
  /** The "Charlie" sheen lobe of three.js (Estevez and Kulla 2017). */
  sheen: {
    /** In sRGB. */
    color: '#ffe6cc',
    /** 0 turns the sheen off. */
    strength: 1,
    roughness: 0.35,
    /**
     * The linear luma of the fur color at and above which the sheen has its full strength. Below
     * it, the sheen falls toward `floor`, so dark fur keeps a faint grazing sheen while the cream
     * fur of the rabbit (luma 0.53 and more) keeps the full sheen.
     */
    fullLuma: 0.5,
    /** The lowest sheen share on dark fur, from 0 to 1. */
    floor: 0.1,
  },
  /** 1 gives the strand relief of the Tripo bake, and 0 turns the normal map off. */
  normal: 1.5,
} as const;

/**
 * The gain of the tilts in `<name>-normal.webp`. The tilts of the source are small (the median
 * is about 0.01), so the gain keeps them above the step of 8 bits and the loss of the WebP
 * encoder. The shader divides by it.
 */
const NORMAL_MAP_GAIN = 4;

interface FurUniforms {
  /** 1 when the image of the normal map is on the GPU, and 0 before. */
  readonly bodyNormalOn: { value: number };
  /** The linear color of the sheen, times its strength. */
  readonly sheenColor: { value: Color };
  readonly sheenRoughness: { value: number };
}

/** Reads {@link FUR_LOOK} at each call, so that the look override of the dev server reaches it. */
export function createFurUniforms(normalOn: { value: number }): FurUniforms {
  const { color, strength, roughness } = FUR_LOOK.sheen;
  return {
    bodyNormalOn: normalOn,
    sheenColor: { value: new Color(color).multiplyScalar(strength) },
    sheenRoughness: { value: roughness },
  };
}

/**
 * The y factor is negative: the green of the map points to +v of OpenGL (up in the image), and
 * the texture points of a body have v from the top edge, as in glTF.
 */
export function furNormalScale(): Vector2 {
  const scale = FUR_LOOK.normal / NORMAL_MAP_GAIN;
  return new Vector2(scale, -scale);
}

const MATTE_FINISH = FINISH_ORDER.indexOf('matte');

function furMask(): string {
  const count = FINISH_ORDER.length.toFixed(1);
  const lower = MATTE_FINISH.toFixed(1);
  const upper = (MATTE_FINISH + 1).toFixed(1);
  return /* glsl */ `
float furFace = vMapUv.x >= 0.0 && vRoughnessMapUv.x * ${count} > ${lower} && vRoughnessMapUv.x * ${count} < ${upper} ? 1.0 : 0.0;
`;
}

/**
 * The web copy holds the tilts times {@link NORMAL_MAP_GAIN}, so its blue channel is no z: the
 * shader takes z = 1. A stored z of 0 gave a zero normal and NaN pixels. The sample is outside
 * the branch, because a pixel in a branch can have no derivatives.
 */
const FUR_NORMAL = /* glsl */ `
vec2 furTilt = ( texture2D( normalMap, vNormalMapUv ).xy * 2.0 - 1.0 ) * normalScale;
if ( furFace > 0.5 ) {
  normal = normalize( tbn * vec3( furTilt * step( 0.5, bodyNormalOn ) + furStrandTilt, 1.0 ) );
}
`;

function furSheenMask(): string {
  const { fullLuma, floor } = FUR_LOOK.sheen;
  return /* glsl */ `
material.sheenColor *= furFace * mix( ${floor.toFixed(3)}, 1.0, saturate( dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) ) / ${fullLuma.toFixed(3)} ) );
`;
}

/**
 * The rim lights are no lights of three.js (`rim-light.ts`), so the sheen code of three.js
 * does not see them. Their diffuse light comes from the vertices, but the sheen lobe is narrow at
 * the outline, so each fur pixel calculates it.
 */
const RIM_SHEEN = /* glsl */ `
if (furFace > 0.5) {
  for (int i = 0; i < ${MAX_RIM_LIGHTS}; i++) {
    if (i >= uRimCount) {
      break;
    }
    vec3 rimSheenToLamp = uRimPosition[i] - lightPoolWorld;
    float rimSheenDistance2 = max(dot(rimSheenToLamp, rimSheenToLamp), 1e-4);
    vec3 rimSheenDirection = rimSheenToLamp * inversesqrt(rimSheenDistance2);
    float rimSheenCone = smoothstep(uRimCone[i].x, uRimCone[i].y, dot(-rimSheenDirection, uRimAxis[i]));
    vec3 rimSheenLight = normalize((viewMatrix * vec4(rimSheenDirection, 0.0)).xyz);
    // Short fibers scatter light across the silhouette when a lamp shines toward the lens.
    float facing = dot(geometryNormal, rimSheenLight);
    float rimSheenFacing = saturate(facing);
    float edge = 1.0 - smoothstep(0.0, 0.48, abs(dot(geometryNormal, geometryViewDir)));
    float forwardLight = smoothstep(0.15, 0.95, -dot(geometryViewDir, rimSheenLight));
    float wrap = 1.0 - smoothstep(0.0, 0.55, abs(facing));
    vec3 scatter = mix(diffuseColor.rgb, material.sheenColor, 0.25);
    reflectedLight.directDiffuse += scatter * uRimColor[i] *
      (0.12 * RECIPROCAL_PI * edge * forwardLight * wrap * rimSheenCone * lightPool / rimSheenDistance2);
    vec3 rimSheenIrradiance = uRimColor[i] * (rimSheenFacing * rimSheenCone * lightPool / rimSheenDistance2);
    sheenSpecularDirect += rimSheenIrradiance * BRDF_Sheen(rimSheenLight, geometryViewDir, geometryNormal, material.sheenColor, material.sheenRoughness);
  }
}
`;

/**
 * Turns on the sheen code of three.js (`USE_SHEEN`), which a standard material shares with the
 * physical material. Call it in `onBeforeCompile`, after the patches of the shared material and
 * of the color map.
 */
export function addFurShading(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: FurUniforms,
  strands: { readonly uniforms: StrandUniforms; readonly coat: Coat },
): void {
  if (
    !shader.fragmentShader.includes('#include <normal_fragment_begin>') ||
    !shader.fragmentShader.includes('#include <normal_fragment_maps>') ||
    !shader.fragmentShader.includes('#include <lights_physical_fragment>') ||
    !shader.fragmentShader.includes('#ifdef USE_SHEEN') ||
    !ShaderChunk.normal_fragment_begin.includes('mat3 tbn = getTangentFrame(') ||
    !ShaderChunk.lights_physical_fragment.includes('material.sheenColor = sheenColor;')
  ) {
    throw new Error('The shader has no normal or sheen chunk of three.js. Update addFurShading().');
  }
  shader.uniforms['bodyNormalOn'] = uniforms.bodyNormalOn;
  shader.uniforms['sheenColor'] = uniforms.sheenColor;
  shader.uniforms['sheenRoughness'] = uniforms.sheenRoughness;
  const rim = shader.fragmentShader.includes('uniform vec3 uRimPosition[');
  if (rim && !shader.fragmentShader.includes('vec3 lightPoolWorld =')) {
    throw new Error('The rim lights need the pool of the stage lights. Update addFurShading().');
  }
  const strandMain = addStrands(shader, strands.uniforms, strands.coat);
  shader.fragmentShader = `#define USE_SHEEN\nuniform float bodyNormalOn;\n${shader.fragmentShader}`
    .replace('#include <normal_fragment_begin>', `${furMask()}#include <normal_fragment_begin>`)
    .replace('#include <normal_fragment_maps>', `${strandMain}${FUR_NORMAL}`)
    .replace(
      '#include <lights_physical_fragment>',
      `#include <lights_physical_fragment>\n${furSheenMask()}`,
    )
    .replace(
      '#include <lights_fragment_end>',
      `#include <lights_fragment_end>\n${rim ? RIM_SHEEN : ''}`,
    );
}
