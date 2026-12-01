import { Vector3, Vector4 } from 'three';

import type { BakeLight } from './christmas-town-mesh.ts';
import { glslFloat } from './christmas-town-snow.ts';

/**
 * The lamp layer of the Christmas town (design 4.5, venues). The bake puts the pools of the lamps
 * into the vertex colors, and a pool has no direction. The shaders of the ground read a short
 * list of the strongest lights, so that the relief of the snow takes its light from the lamps and
 * the damp stones show the lamps as soft streaks. The values are in meters, unless a comment
 * says more.
 */
export const LAMP_LOOK = {
  /**
   * The light of the lamps in the sum of the light at a point, below which the relief still takes
   * its light from the moon and the stage. The share of the lamps is the sum divided by the sum
   * plus this value.
   */
  share: 0.06,
  /**
   * The factor of the streaks of the lamps on damp stones. The streaks have no extra light of
   * their own: the light of each lamp, with its falloff, times this factor.
   */
  gloss: 1.3,
  /**
   * The power of the lobe of a streak. A low power gives a wide, soft streak, so that the
   * cobbles do not sparkle.
   */
  power: 10,
  /** The tilt of the normal of the stones and of the snow, as a factor of the slope of the height. */
  tilt: 1,
} as const satisfies { share: number; gloss: number; power: number; tilt: number };

/** The uniforms of the lamp layer. The shaders of the town share them. */
export interface LampUniforms {
  /** The place and the reach of each lamp: x, y, z, reach. */
  readonly uLamps: { value: Vector4[] };
  /** The linear color of the light of each lamp. */
  readonly uLampColor: { value: Vector3[] };
  /** 1 when the shaders use the lamps, and 0 on the low tier. */
  readonly uLampOn: { value: number };
}

/** The lamp layer of one town: its uniforms, and the number of its lights. */
export interface LampLayer {
  /** The uniforms, which the shaders of the town share. */
  readonly uniforms: LampUniforms;
  /** The number of lights, which is the define `LAMPS` of the shaders. */
  readonly count: number;
}

/**
 * Makes the lamp layer from the strongest lights of the bake.
 *
 * @param lights The lights.
 * @returns The lamp layer.
 */
export function lampUniforms(lights: readonly BakeLight[]): LampLayer {
  return {
    uniforms: {
      uLamps: { value: lights.map(({ at, reach }) => new Vector4(...at, reach)) },
      uLampColor: { value: lights.map(({ color }) => new Vector3(...color)) },
      uLampOn: { value: 1 },
    },
    count: lights.length,
  };
}

/**
 * The GLSL of the lamp layer. The define `LAMPS` gives the number of lights. The falloff of a
 * light is the falloff of the bake (`lightAt()` of `christmas-town-mesh.ts`), so that the layer
 * and the baked pools agree on the reach of each lamp.
 */
export const LAMP_GLSL = /* glsl */ `
uniform vec4 uLamps[LAMPS];
uniform vec3 uLampColor[LAMPS];
uniform float uLampOn;

float lampFalloff(float squared, float reach) {
  float x = 1.0 + squared / (reach * reach);
  return 1.0 / (x * x);
}

// The light of the lamps at a point: the direction toward them in the plane of the floor,
// weighted by their light (xy), and the share of the lamps in the light of the point (z). Under a
// lamp the direction is zero, as the light comes from above and rakes nothing.
vec3 lampRake(vec3 world) {
  if (uLampOn < 0.5) {
    return vec3(0.0);
  }
  vec2 rake = vec2(0.0);
  float sum = 0.0;
  for (int i = 0; i < LAMPS; i++) {
    vec3 to = uLamps[i].xyz - world;
    float squared = dot(to, to);
    float weight = dot(uLampColor[i], vec3(0.3, 0.59, 0.11)) * lampFalloff(squared, uLamps[i].w);
    rake += to.xz * inversesqrt(max(squared, 1e-4)) * weight;
    sum += weight;
  }
  return vec3(rake / max(sum, 1e-4), sum / (sum + ${glslFloat(LAMP_LOOK.share)}));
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
