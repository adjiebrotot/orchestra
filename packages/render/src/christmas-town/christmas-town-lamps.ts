import { Vector3, Vector4 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { MOON } from './christmas-town-mesh.ts';
import type { BakeLight } from './christmas-town-mesh.ts';
import { glslFloat } from './christmas-town-snow.ts';

/**
 * The lamp layer of the Christmas town (design 4.5, venues). The bake puts the pools of the lamps
 * into the vertex colors, and a pool has no direction, so the shaders read a short list of the
 * strongest lights for the relief of the snow and the streaks on the damp stones.
 */
export const LAMP_LOOK = {
  /**
   * The light of the lamps at a point below which the relief still takes its light from the moon
   * and the stage.
   */
  share: 0.06,
  /** The factor of the streaks of the lamps on damp stones. */
  gloss: 0.7,
  /** A low power gives a wide, soft streak, so that the cobbles do not sparkle. */
  power: 14,
  /**
   * The tilt of the normal of the stones and of the snow, as a factor of the slope of the height.
   */
  tilt: 1,
  /** In linear values. */
  sheen: [0.055, 0.088, 0.15],
} as const satisfies { share: number; gloss: number; power: number; tilt: number; sheen: Rgb };

interface LampUniforms {
  /** The place and the reach of each lamp: x, y, z, reach. */
  readonly uLamps: { value: Vector4[] };
  /** In linear values. */
  readonly uLampColor: { value: Vector3[] };
  /** 1 when the shaders use the lamps, and 0 on the low tier. */
  readonly uLampOn: { value: number };
  /** In linear values. */
  readonly uSheen: { value: Vector3 };
}

interface LampLayer {
  readonly uniforms: LampUniforms;
  /** The number of lights, which is the define `LAMPS` of the shaders. */
  readonly count: number;
}

export function lampUniforms(lights: readonly BakeLight[]): LampLayer {
  return {
    uniforms: {
      uLamps: { value: lights.map(({ at, reach }) => new Vector4(...at, reach)) },
      uLampColor: { value: lights.map(({ color }) => new Vector3(...color)) },
      uLampOn: { value: 1 },
      uSheen: { value: new Vector3(...LAMP_LOOK.sheen) },
    },
    count: lights.length,
  };
}

const SHEEN_GLSL = /* glsl */ `
uniform vec3 uSheen;

// The pale sheen of the sky on snow: it grows toward a flat view angle (Schlick, power 4).
float skySheen(vec3 normal, vec3 view) {
  float grazing = 1.0 - clamp(dot(normal, view), 0.0, 1.0);
  float square = grazing * grazing;
  return 0.04 + 0.96 * square * square;
}
`;

/**
 * The define `LAMPS` gives the number of lights. The falloff of a light is the falloff of the
 * bake (`lightAt()` of `christmas-town-mesh.ts`), so that the layer and the baked pools agree on
 * the reach of each lamp.
 */
export const LAMP_GLSL = /* glsl */ `
${SHEEN_GLSL}
uniform vec4 uLamps[LAMPS];
uniform vec3 uLampColor[LAMPS];
uniform float uLampOn;

float lampFalloff(float squared, float reach) {
  float x = 1.0 + squared / (reach * reach);
  return 1.0 / (x * x);
}

// The light of the lamps at a point: the unit direction toward them, weighted by their light
// (xyz), and the share of the lamps in the light of the point (w). Under a lamp the horizontal
// part of the direction is zero, as the light comes from above and rakes nothing.
vec4 lampLight(vec3 world) {
  if (uLampOn < 0.5) {
    return vec4(0.0);
  }
  vec3 rake = vec3(0.0);
  float sum = 0.0;
  for (int i = 0; i < LAMPS; i++) {
    vec3 to = uLamps[i].xyz - world;
    float squared = dot(to, to);
    float weight = dot(uLampColor[i], vec3(0.3, 0.59, 0.11)) * lampFalloff(squared, uLamps[i].w);
    rake += to * inversesqrt(max(squared, 1e-4)) * weight;
    sum += weight;
  }
  return vec4(rake / max(sum, 1e-4), sum / (sum + ${glslFloat(LAMP_LOOK.share)}));
}

// The direction toward the light that rakes the relief of a place: the lamps in a pool of lamp
// light, and the moon elsewhere.
vec3 reliefLight(vec3 world) {
  vec4 lamps = lampLight(world);
  return mix(vec3(${MOON.direction.map((v) => glslFloat(v)).join(', ')}), lamps.xyz, lamps.w);
}

// The streaks of the lamps on a smooth surface: a soft lobe of each lamp, with its falloff.
vec3 lampGloss(vec3 world, vec3 normal, vec3 view) {
  if (uLampOn < 0.5) {
    return vec3(0.0);
  }
  vec3 sum = vec3(0.0);
  for (int i = 0; i < LAMPS; i++) {
    vec3 to = uLamps[i].xyz - world;
    float squared = dot(to, to);
    vec3 middle = normalize(to * inversesqrt(max(squared, 1e-4)) + view);
    float lobe = pow(max(dot(normal, middle), 0.0), ${glslFloat(LAMP_LOOK.power)});
    sum += uLampColor[i] * lampFalloff(squared, uLamps[i].w) * lobe;
  }
  return sum * ${glslFloat(LAMP_LOOK.gloss)};
}
`;
