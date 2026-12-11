import { ShaderChunk, SpotLight, Vector2, Vector3 } from 'three';
import type { Group, WebGLProgramParametersWithUniforms } from 'three';

import { BODY_BONES } from '@pawchestra/core/models/body-format.ts';
import { LIGHT_NAMES, RIM_LIGHT } from './lights.ts';

/**
 * The most rim lights that the shaders take (`RIM_PLACE.count` of
 * `packages/core/src/models/beam.ts`).
 */
export const MAX_RIM_LIGHTS = 3;

/**
 * The uniforms of the rim lights (design 4.5). Their spotlights are invisible so three.js skips
 * them, and the vertex shader adds their diffuse light instead, because a three.js spotlight and
 * the same term for each pixel cost about 0.3 ms of GPU time in `perf-60.mid`.
 */
export interface RimUniforms {
  readonly uRimCount: { value: number };
  /**
   * World positions, three numbers for each light. A flat array lets three.js upload it with no
   * copy at each change of material.
   */
  readonly uRimPosition: { value: Float32Array };
  /** The unit axis of the cone of each rim light, from the light to its target. */
  readonly uRimAxis: { value: Float32Array };
  /** The cosine of the outer and of the inner angle of the cone of each rim light. */
  readonly uRimCone: { value: Float32Array };
  /** The linear color times the intensity of each rim light. */
  readonly uRimColor: { value: Float32Array };
  /** The part of the rim light that the stage floor takes ({@link RIM_LIGHT}). */
  readonly uRimFloor: { value: number };
}

export function createRimUniforms(): RimUniforms {
  const list = (...item: readonly number[]): Float32Array =>
    Float32Array.from(
      { length: MAX_RIM_LIGHTS * item.length },
      (_, i) => item[i % item.length] ?? 0,
    );
  return {
    uRimCount: { value: 0 },
    uRimPosition: { value: list(0, 0, 0) },
    uRimAxis: { value: list(0, -1, 0) },
    uRimCone: { value: list(1, 1) },
    uRimColor: { value: list(0, 0, 0) },
    uRimFloor: { value: 1 },
  };
}

/** Scratch vectors for {@link setRimLights}, written before each read. */
const rimAxis = new Vector3();
const rimCone = new Vector2();
const rimColor = new Vector3();

/** Writes the rim lights of `lights` into `uniforms`. Call after `aimRimLights()`. */
export function setRimLights(uniforms: RimUniforms, lights: Group, floor: number): void {
  uniforms.uRimFloor.value = floor;
  const rims = lights.children
    .filter((child): child is SpotLight => child instanceof SpotLight)
    .filter((light) => light.name === LIGHT_NAMES.rim)
    .slice(0, MAX_RIM_LIGHTS);
  uniforms.uRimCount.value = rims.length;
  for (const [i, rim] of rims.entries()) {
    rim.position.toArray(uniforms.uRimPosition.value, i * 3);
    rimAxis.subVectors(rim.target.position, rim.position).normalize();
    rimAxis.toArray(uniforms.uRimAxis.value, i * 3);
    rimCone.set(Math.cos(rim.angle), Math.cos(rim.angle * (1 - rim.penumbra)));
    rimCone.toArray(uniforms.uRimCone.value, i * 2);
    const { r, g, b } = rim.color;
    rimColor.set(r * rim.intensity, g * rim.intensity, b * rim.intensity);
    rimColor.toArray(uniforms.uRimColor.value, i * 3);
  }
}

/** `'stage'` multiplies the rim light by `stageBake.g * uRimFloor`. */
type RimSurface = 'stage' | 'players';

const RIM_UNIFORMS = /* glsl */ `
uniform int uRimCount;
uniform vec3 uRimPosition[${MAX_RIM_LIGHTS}];
uniform vec3 uRimAxis[${MAX_RIM_LIGHTS}];
uniform vec2 uRimCone[${MAX_RIM_LIGHTS}];
uniform vec3 uRimColor[${MAX_RIM_LIGHTS}];
uniform float uRimFloor;
varying vec3 vRimLight;
`;

/** The rim glow through the `ear_L` and `ear_R` bones of a body (design 4.5). */
const EAR_GLOW = {
  /**
   * The part of the rim light that reaches the back of an ear. Kept moderate because the rabbit
   * has white fur near the shoulder of the tone curve.
   */
  strength: 0.45,
  /** In linear values. */
  tint: [1, 0.62, 0.45],
} as const;

const EAR_WEIGHT = /* glsl */ `
#ifdef USE_SKINNING
float rimEar = dot(
  skinWeight,
  vec4(equal(skinIndex, vec4(${BODY_BONES.indexOf('ear_L')}.0))) +
    vec4(equal(skinIndex, vec4(${BODY_BONES.indexOf('ear_R')}.0)))
);
#else
float rimEar = 0.0;
#endif
`;

/**
 * The vertex GLSL of the rim lights and ear glow, matching three.js r186 spotlights. The light
 * falls off slowly over a face, so the vertices give it.
 */
const RIM_VERTEX = /* glsl */ `
vec3 rimPosition = (modelMatrix * vec4(transformed, 1.0)).xyz;
vec3 rimNormal = inverseTransformDirection(transformedNormal, viewMatrix);
RIM_EAR_WEIGHT
vRimLight = vec3(0.0);
for (int i = 0; i < ${MAX_RIM_LIGHTS}; i++) {
  if (i >= uRimCount) {
    break;
  }
  vec3 toLamp = uRimPosition[i] - rimPosition;
  float distanceSquared = max(dot(toLamp, toLamp), 1e-4);
  vec3 direction = toLamp * inversesqrt(distanceSquared);
  float cone = smoothstep(uRimCone[i].x, uRimCone[i].y, dot(-direction, uRimAxis[i]));
  float facing = saturate((dot(rimNormal, direction) + RIM_WRAP) / (1.0 + RIM_WRAP));
  vec3 through = RIM_EAR * saturate(-dot(rimNormal, direction));
  vRimLight += uRimColor[i] * ((vec3(facing) + through) * cone / distanceSquared);
}
`;

const RIM_FRAGMENT = /* glsl */ `
reflectedLight.directDiffuse += vRimLight * (lightPool * RIM_SKY) * BRDF_Lambert(material.diffuseContribution);
`;

/**
 * Adds the rim lights to a standard or physical material shader in `onBeforeCompile`, after
 * `addLightPool()`.
 */
export function addRimLight(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: RimUniforms,
  surface: RimSurface,
): void {
  if (
    !shader.fragmentShader.includes('#include <lights_fragment_end>') ||
    !shader.vertexShader.includes('#include <worldpos_vertex>')
  ) {
    throw new Error('The shader has no light chunk of three.js. Update addRimLight().');
  }
  if (!ShaderChunk.lights_physical_fragment.includes('material.diffuseContribution')) {
    throw new Error('The physical material of three.js changed. Update addRimLight().');
  }
  shader.uniforms['uRimCount'] = uniforms.uRimCount;
  shader.uniforms['uRimPosition'] = uniforms.uRimPosition;
  shader.uniforms['uRimAxis'] = uniforms.uRimAxis;
  shader.uniforms['uRimCone'] = uniforms.uRimCone;
  shader.uniforms['uRimColor'] = uniforms.uRimColor;
  shader.uniforms['uRimFloor'] = uniforms.uRimFloor;
  const fragment = RIM_FRAGMENT.replace(
    'RIM_SKY',
    surface === 'stage' ? 'stageBake.g * uRimFloor' : '1.0',
  );
  // The floor gets no wrap: it is no fur, and the wrap would light the stage behind each lamp.
  const wrap = surface === 'players' ? RIM_LIGHT.wrap : 0;
  const tint = EAR_GLOW.tint.map((part) => (part * EAR_GLOW.strength).toFixed(3)).join(', ');
  const ear = surface === 'players' ? `rimEar * vec3(${tint})` : 'vec3(0.0)';
  const vertex = RIM_VERTEX.replaceAll('RIM_WRAP', wrap.toFixed(3))
    .replace('RIM_EAR_WEIGHT', surface === 'players' ? EAR_WEIGHT : '')
    .replace('RIM_EAR', ear);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${RIM_UNIFORMS}`)
    .replace('#include <worldpos_vertex>', `#include <worldpos_vertex>\n${vertex}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${RIM_UNIFORMS}`)
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${fragment}`);
}
