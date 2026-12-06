import { ShaderChunk, Vector2, Vector3, Vector4 } from 'three';
import type { WebGLProgramParametersWithUniforms } from 'three';

import { LAMP_RIG, lampFootXs, lampFootprint } from '@pawchestra/core/models/beam.ts';
import type { LampSet } from '@pawchestra/core/models/beam.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';

/**
 * The pool of the stage lights (design 4.5, `mockup.png`, `orchestra-latest.png`). Without the
 * pool, the side lights lit the players at the sides as brightly as the players in the middle.
 */
export const LIGHT_POOL = {
  /** The center of the pool, as a part of the way from the stage center to the podium. */
  centerToPodium: 0.5,
  /**
   * In stage sides. With 0.6, the floor was an even bright amber. With 0.45, the floor at the
   * edges keeps 0.36 of the light of the pool, against 0.34 in `orchestra-latest.png`.
   */
  radiusX: 0.45,
  /** In stage sides. */
  radiusZ: 0.36,
  /**
   * The radius of the pool on the players and the props behind its center, in stage sides. Longer
   * than `radiusZ`, so the back rows keep most of the light (`orchestra-latest.png`) while the
   * floor at the back stays dark.
   */
  reachBack: 1.2,
  /** The part of the light that a place far from the pool keeps. */
  floor: 0.28,
  /**
   * The extra light of the key light at the podium center, as a part of its light. With 0.85, the
   * lit floor beside the podium had a luma of 110 and 106 and the back of the conductor 36,
   * against 191, 158, and 52 in `orchestra-latest.png`.
   */
  spotBoost: 2.5,
  /**
   * In stage sides. The pool of `orchestra-latest.png` reaches from the piano to the cellos; a
   * radius of 2 m lit only the stage near the podium.
   */
  spotRadiusX: 0.4,
  /** In stage sides. */
  spotRadiusZ: 0.2,
  /**
   * The radii of the hot spot on the players and the props, as a part of its radii on the stage.
   * The full hot spot clipped 15% of the white fur in close shots. With no hot spot, the back of
   * the conductor had a luma of 24 against 52 in `orchestra-latest.png`.
   */
  playerSpot: 0.3,
} as const;

/** A place or a size on the stage top, as (x, z), in meters. */
export type StagePair = readonly [x: number, z: number];

/** The aim of the stage lights, in meters (design 4.5). */
export interface LightAim {
  /** The center of the pool, and the aim point of the key light on the stage top. */
  readonly center: StagePair;
  readonly radius: StagePair;
  /** The radius of the pool on the players and the props behind its center (toward -z). */
  readonly reachBack: number;
  /** The center of the hot spot of the key light. */
  readonly spot: StagePair;
  readonly spotRadius: StagePair;
  /** The extra light of the key light at the center of the hot spot, or 0 for no hot spot. */
  readonly boost: number;
  /** The part of the light that a place far from the pool keeps. */
  readonly floor: number;
  /** The center of the feet of the visible beams on the stage top. */
  readonly beam: StagePair;
}

/** Gives the aim of the stage lights with no solo. `stageSide` is in meters. */
export function defaultAim(stageSide: number, podium: Vec3 | null): LightAim {
  const pool = LIGHT_POOL;
  const k = pool.centerToPodium;
  const [x, , z] = podium ?? [0, 0, 0];

  return {
    center: [x * k, z * k],
    radius: [pool.radiusX * stageSide, pool.radiusZ * stageSide],
    reachBack: pool.reachBack * stageSide,
    spot: [x, z],
    spotRadius: [pool.spotRadiusX * stageSide, pool.spotRadiusZ * stageSide],
    boost: podium ? pool.spotBoost : 0,
    floor: pool.floor,
    beam: [x * k, z * k],
  };
}

/** The uniforms of the pool in a shader. Materials that share them share one pool. */
export interface PoolUniforms {
  /** The center (x, z) and the inverse radii (1 / x radius, 1 / z radius), in meters. */
  readonly uLightPool: { value: Vector4 };
  /** The center (x, z) and the inverse radii of the hot spot (1 / x radius, 1 / z radius). */
  readonly uLightPoolSpot: { value: Vector4 };
  /** The part of the light that a place far from the pool keeps, and the boost of the hot spot. */
  readonly uLightPoolLevels: { value: Vector2 };
  /** The inverse radius of the pool on the players and the props behind its center. */
  readonly uLightPoolBack: { value: number };
  /**
   * The foot (x, z) of each beam on the stage top, in meters, and the lean of the beam for each
   * meter of height.
   */
  readonly uLampFeet: { value: Vector3[] };
  /**
   * The shape of the pool of each beam: its direction on the stage top (x, z), and the inverse
   * radii along it and across it.
   */
  readonly uLampFootprint: { value: Vector4[] };
  /** The extra light of the key light in the middle of a pool, as a part of its light. */
  readonly uLampLevel: { value: number };
}

/** Creates the uniforms of a pool with no effect: each place gets the factor 1. */
export function createPoolUniforms(): PoolUniforms {
  return {
    uLightPool: { value: new Vector4(0, 0, 0, 0) },
    uLightPoolSpot: { value: new Vector4(0, 0, 0, 0) },
    uLightPoolLevels: { value: new Vector2(1, 0) },
    uLightPoolBack: { value: 0 },
    uLampFeet: { value: Array.from({ length: LAMP_COUNT }, () => new Vector3()) },
    uLampFootprint: { value: Array.from({ length: LAMP_COUNT }, () => new Vector4(0, 1, 1, 1)) },
    uLampLevel: { value: 0 },
  };
}

/** The number of pools in the shader: one for each lamp, and at least one for the array. */
const LAMP_COUNT = Math.max(1, LAMP_RIG.count);

/** The look of the lit pools that the beams make on the stage top (design 4.5). */
export const LAMP_POOL = {
  /** The extra light of the key light in the middle of a pool, as a part of its light. */
  level: 1.2,
  /**
   * The part of the radius of a pool where its light starts to fall to the edge, for a flat middle
   * and a soft edge.
   */
  core: 0.35,
} as const;

/**
 * Gives the feet of the beams on the stage top, in meters, in the order of the lamps. A solo
 * gathers them.
 */
export function lampFeet(aim: LightAim, stageSide: number): StagePair[] {
  const spread = Math.min(1, aim.radius[0] / (LIGHT_POOL.radiusX * stageSide));
  return lampFootXs(stageSide, spread).map((x): StagePair => [aim.beam[0] + x, aim.beam[1]]);
}

/**
 * Sets the pools of the beams so they share the shadows of the key light. `stageSide` is in
 * meters, and a `level` of 0 gives no pool.
 */
export function setLampPools(
  uniforms: PoolUniforms,
  feet: readonly StagePair[],
  stageSide: number,
  level: number,
  lamps?: LampSet,
): void {
  for (const [i, spot] of uniforms.uLampFeet.value.entries()) {
    const foot = feet[i] ?? feet[0] ?? [0, 0];
    const { along, across, direction, lean } = lampFootprint(stageSide, i, foot, lamps);
    spot.set(foot[0], foot[1], lean);
    uniforms.uLampFootprint.value[i]?.set(direction[0], direction[1], 1 / along, 1 / across);
  }
  uniforms.uLampLevel.value = feet.length > 0 ? level : 0;
}

export function setPoolAim(uniforms: PoolUniforms, aim: LightAim): void {
  const [cx, cz] = aim.center;
  const [rx, rz] = aim.radius;
  const [sx, sz] = aim.spot;
  const [srx, srz] = aim.spotRadius;

  uniforms.uLightPool.value.set(cx, cz, 1 / rx, 1 / rz);
  uniforms.uLightPoolSpot.value.set(sx, sz, 1 / srx, 1 / srz);
  uniforms.uLightPoolLevels.value.set(aim.floor, aim.boost);
  uniforms.uLightPoolBack.value = 1 / aim.reachBack;
}

/** The call of three.js r186 that gives the light of one spotlight. */
const SPOT_INFO = 'getSpotLightInfo( spotLight, geometryPosition, directLight );';

/** `'players'` takes the long reach toward the back and the narrow hot spot. */
type PoolSurface = 'stage' | 'players';

/**
 * The GLSL of the pool factor and the hot spot, before the lights. `REACH_BACK` and `PLAYER_SPOT`
 * are placeholders replaced for each surface.
 */
const POOL_GLSL = /* glsl */ `
vec3 lightPoolWorld = ( vec4( - vViewPosition, 0.0 ) * viewMatrix ).xyz + cameraPosition;
vec2 lightPoolStep = lightPoolWorld.xz - uLightPool.xy;
vec2 lightPoolD = lightPoolStep * uLightPool.zw;
REACH_BACK
vec2 lightPoolS = ( lightPoolWorld.xz - uLightPoolSpot.xy ) * uLightPoolSpot.zw;
PLAYER_SPOT
float lightPool = uLightPoolLevels.x + ( 1.0 - uLightPoolLevels.x ) * exp( -dot( lightPoolD, lightPoolD ) );
float lightPoolHot = 1.0 + uLightPoolLevels.y * exp( -dot( lightPoolS, lightPoolS ) );
float lampPool = 0.0;
for ( int i = 0; i < LAMP_COUNT; i ++ ) {
  vec4 lampShape = uLampFootprint[ i ];
  vec2 lampStep = lightPoolWorld.xz - uLampFeet[ i ].xy + lampShape.xy * ( uLampFeet[ i ].z * lightPoolWorld.y );
  vec2 lampD = vec2( dot( lampStep, lampShape.xy ) * lampShape.z, dot( lampStep, vec2( - lampShape.y, lampShape.x ) ) * lampShape.w );
  lampPool += 1.0 - smoothstep( LAMP_CORE, 1.0, length( lampD ) );
}
lightPoolHot += uLampLevel * lampPool;
`;

/**
 * The GLSL after the light of one spotlight. three.js puts the spotlights with a shadow first, so
 * the hot spot goes to the key light, and on the high and medium tiers also to the side lights,
 * which cast shadows there.
 */
const SPOT_POOL_GLSL = /* glsl */ `
		directLight.color *= lightPool;
		#if ( UNROLLED_LOOP_INDEX < NUM_SPOT_LIGHT_SHADOWS )
		directLight.color *= lightPoolHot;
		#endif
`;

/**
 * The test that skips the rest of the work of one spotlight on a pixel that it cannot light: a
 * pixel outside the cone, or one that faces away from the light. The light of the cone is zero
 * there, and `RE_Direct()` scales each term by `dot(normal, direction)`, so the image is the same
 * with the test.
 */
const SPOT_GUARD_OPEN =
  '\n\t\tif ( directLight.visible && dot( geometryNormal, directLight.direction ) > 0.0 ) {';

/** The first call of `RE_Direct()` after the spotlight info in the light chunk of three.js r186. */
const SPOT_DIRECT = /(getSpotLightInfo\([\s\S]*?\n\t\tRE_Direct\([^;]*;)/;

const DIRECT_CALL = /\n\t\t(RE_Direct\([^;]*;)$/;

const REACH_BACK_GLSL =
  'lightPoolD.y = lightPoolStep.y < 0.0 ? lightPoolStep.y * uLightPoolBack : lightPoolD.y;';

/**
 * Calculates the pool factor at `(x, z)` in meters, matching {@link POOL_GLSL} for
 * `pnpm light-probe`.
 */
export function poolFactor(aim: LightAim, x: number, z: number, surface: PoolSurface): number {
  const dx = (x - aim.center[0]) / aim.radius[0];
  const step = z - aim.center[1];
  const dz = step / (surface === 'players' && step < 0 ? aim.reachBack : aim.radius[1]);
  return aim.floor + (1 - aim.floor) * Math.exp(-(dx * dx + dz * dz));
}

/** Calculates the hot spot factor at `(x, z)` in meters, matching {@link POOL_GLSL}. */
export function hotSpotFactor(
  aim: LightAim,
  x: number,
  z: number,
  surface: PoolSurface = 'stage',
): number {
  const scale = surface === 'players' ? LIGHT_POOL.playerSpot : 1;
  const dx = (x - aim.spot[0]) / (aim.spotRadius[0] * scale);
  const dz = (z - aim.spot[1]) / (aim.spotRadius[1] * scale);
  return 1 + aim.boost * Math.exp(-(dx * dx + dz * dz));
}

/** Adds the light pool and the hot spot to a standard material shader in `onBeforeCompile`. */
export function addLightPool(
  shader: WebGLProgramParametersWithUniforms,
  uniforms: PoolUniforms,
  surface: PoolSurface,
): void {
  const chunk = ShaderChunk.lights_fragment_begin;
  if (!chunk.includes(SPOT_INFO)) {
    throw new Error('The light chunk of three.js changed. Update addLightPool().');
  }

  shader.uniforms['uLightPool'] = uniforms.uLightPool;
  shader.uniforms['uLightPoolSpot'] = uniforms.uLightPoolSpot;
  shader.uniforms['uLightPoolLevels'] = uniforms.uLightPoolLevels;
  shader.uniforms['uLightPoolBack'] = uniforms.uLightPoolBack;
  shader.uniforms['uLampFeet'] = uniforms.uLampFeet;
  shader.uniforms['uLampFootprint'] = uniforms.uLampFootprint;
  shader.uniforms['uLampLevel'] = uniforms.uLampLevel;
  const players = surface === 'players';
  const pool = POOL_GLSL.replace('REACH_BACK', players ? REACH_BACK_GLSL : '')
    .replace('PLAYER_SPOT', players ? `lightPoolS /= ${LIGHT_POOL.playerSpot.toFixed(4)};` : '')
    .replaceAll('LAMP_COUNT', String(LAMP_COUNT))
    .replaceAll('LAMP_CORE', LAMP_POOL.core.toFixed(4));
  // The players and the props skip all of the work of a light that cannot reach the pixel. The
  // stage reads the share of its key light after the lights (scene/stage.ts), so the share and
  // the factors of each light run on each pixel, and the test skips only `RE_Direct()`. In the
  // hall, the stage fills the room, and most of its pixels are outside the narrow cones of the
  // side lights, the back-row lights, and the light of the conductor.
  const spots = players
    ? chunk
        .replace(SPOT_INFO, SPOT_INFO + SPOT_GUARD_OPEN + SPOT_POOL_GLSL)
        .replace(SPOT_DIRECT, '$1\n\t\t}')
    : chunk
        .replace(SPOT_INFO, SPOT_INFO + SPOT_POOL_GLSL)
        .replace(SPOT_DIRECT, (block: string) =>
          block.replace(DIRECT_CALL, `${SPOT_GUARD_OPEN}\n\t\t$1\n\t\t}`),
        );
  shader.fragmentShader = shader.fragmentShader
    .replace(
      '#include <common>',
      '#include <common>\nuniform vec4 uLightPool;\nuniform vec4 uLightPoolSpot;\nuniform vec2 uLightPoolLevels;\nuniform float uLightPoolBack;' +
        `\nuniform vec3 uLampFeet[ ${LAMP_COUNT} ];\nuniform vec4 uLampFootprint[ ${LAMP_COUNT} ];\nuniform float uLampLevel;`,
    )
    .replace('#include <lights_fragment_begin>', pool + spots);
}
