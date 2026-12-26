import { Color, ShaderChunk, Vector3 } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

import type { ShotLamp, ShotRig } from '@pawchestra/core/shots/shot-light.ts';

/**
 * The light of a close shot at the full weight of `CameraPose.light`: diffuse-only lamps with no
 * shadow on the players and the props (design 4.5, 5.6).
 */
export const SHOT_LOOK = {
  /** In sRGB. */
  keyColor: '#fff0e0',
  /** In lux at the target. */
  key: 1.5,
  /** The illuminance of the follow-spot at the target, as a factor of the key. */
  spot: 1.3,
  /** In sRGB. */
  kickerColor: '#ffdcb8',
  /** In lux at the target. */
  kicker: 2.5,
  /** The extra exposure of a close shot, in stops. */
  exposure: 0.15,
  /** Wide shots keep `POST_LOOK.vignette`. */
  vignette: 0.42,
} as const;

/**
 * The uniforms of the shot lamps in `createMaterials()`: index 0 is the soft key, and index 1 is
 * the kicker.
 */
export interface ShotUniforms {
  /** 1 while a lamp has light, else 0, so the shader skips the lamps in a wide shot. */
  readonly uShotOn: { value: number };
  /**
   * World positions, three numbers for each lamp. A flat array lets three.js upload it with no
   * copy at each change of material.
   */
  readonly uShotPosition: { value: Float32Array };
  /** The unit axes of the cones, from each lamp to its target. */
  readonly uShotAxis: { value: Float32Array };
  /** The cosine of the half angle of each cone. */
  readonly uShotCone: { value: Float32Array };
  /** The linear color times the intensity of each lamp, as for a spotlight with decay 2. */
  readonly uShotColor: { value: Float32Array };
}

export function createShotUniforms(): ShotUniforms {
  return {
    uShotOn: { value: 0 },
    uShotPosition: { value: new Float32Array(6) },
    uShotAxis: { value: Float32Array.of(0, -1, 0, 0, -1, 0) },
    uShotCone: { value: Float32Array.of(1, 1) },
    uShotColor: { value: new Float32Array(6) },
  };
}

/** Scratch objects for {@link writeLamp}, written before each read so they hold no state. */
const lampColor = new Color();
const lampPosition = new Vector3();
const lampAxis = new Vector3();
const lampLight = new Vector3();

/**
 * Writes lamp `i` (0 for the key, 1 for the kicker) with `illuminance` in lux. It reads
 * {@link SHOT_LOOK} at each call so the look override reaches the colors.
 */
function writeLamp(uniforms: ShotUniforms, i: 0 | 1, place: ShotLamp, illuminance: number): void {
  const position = lampPosition.set(...place.position);
  const axis = lampAxis.set(...place.target).sub(position);
  const distanceSquared = axis.lengthSq();
  axis.normalize();
  position.toArray(uniforms.uShotPosition.value, i * 3);
  axis.toArray(uniforms.uShotAxis.value, i * 3);
  uniforms.uShotCone.value[i] = Math.cos(place.angle);
  const { r, g, b } = lampColor.set(i === 0 ? SHOT_LOOK.keyColor : SHOT_LOOK.kickerColor);
  const intensity = illuminance * distanceSquared;
  lampLight
    .set(r * intensity, g * intensity, b * intensity)
    .toArray(uniforms.uShotColor.value, i * 3);
}

/**
 * Sets the shot lamps for a frame from `rig`, with `light` and `spot` weights from 0 to 1 (design
 * 4.5, 5.6).
 */
export function setShotLight(
  uniforms: ShotUniforms,
  rig: ShotRig,
  light: number,
  spot: number,
): void {
  uniforms.uShotOn.value = light > 0 ? 1 : 0;
  const key = SHOT_LOOK.key * (1 + (SHOT_LOOK.spot - 1) * spot) * rig.shade;
  writeLamp(uniforms, 0, rig.key, key * light);
  writeLamp(uniforms, 1, rig.kicker, SHOT_LOOK.kicker * light);
}

const SHOT_GLSL = /* glsl */ `
if (uShotOn > 0.5) {
  vec3 shotNormal = inverseTransformDirection(geometryNormal, viewMatrix);
  for (int i = 0; i < 2; i++) {
    vec3 toLamp = uShotPosition[i] - lightPoolWorld;
    float distanceSquared = max(dot(toLamp, toLamp), 1e-4);
    vec3 direction = toLamp * inversesqrt(distanceSquared);
    float cone = smoothstep(uShotCone[i], 1.0, dot(-direction, uShotAxis[i]));
    float facing = saturate(dot(shotNormal, direction));
    vec3 irradiance = uShotColor[i] * (facing * cone * lightPool / distanceSquared);
    reflectedLight.directDiffuse += irradiance * BRDF_Lambert(material.diffuseContribution);
  }
}
`;

/**
 * Adds the shot lamps to a standard material shader in `onBeforeCompile`, after `addLightPool()`.
 */
export function addShotLight(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: ShotUniforms,
): void {
  if (!shader.fragmentShader.includes('#include <lights_fragment_end>')) {
    throw new Error('The shader has no light chunk of three.js. Update addShotLight().');
  }
  if (!ShaderChunk.lights_physical_fragment.includes('material.diffuseContribution')) {
    throw new Error('The physical material of three.js changed. Update addShotLight().');
  }
  shader.uniforms['uShotOn'] = uniforms.uShotOn;
  shader.uniforms['uShotPosition'] = uniforms.uShotPosition;
  shader.uniforms['uShotAxis'] = uniforms.uShotAxis;
  shader.uniforms['uShotCone'] = uniforms.uShotCone;
  shader.uniforms['uShotColor'] = uniforms.uShotColor;
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform float uShotOn;\nuniform vec3 uShotPosition[2];\nuniform vec3 uShotAxis[2];\nuniform float uShotCone[2];\nuniform vec3 uShotColor[2];',
    )
    .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>\n${SHOT_GLSL}`);
}
