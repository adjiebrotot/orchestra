import {
  Color,
  Group,
  HemisphereLight,
  MathUtils,
  Mesh,
  Object3D,
  Points,
  ShaderMaterial,
  SpotLight,
  Vector3,
} from 'three';
import type { Frustum, Light } from 'three';

import type { ConductorPlace } from '@pawchestra/core/models/layout.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { keyLightPlace, rimLightPlace, rimLightXs } from '@pawchestra/core/models/beam.ts';
import type { BeamPalette } from './beam.ts';
import { createBeam, setBeamTier } from './beam.ts';
import type { StageLampRig } from './beam-lamp.ts';
import { LIGHT_RIGS, rigKeyPlace } from './light-rigs.ts';
import type { LightRig } from './light-rigs.ts';
import type { LightStyle } from './stage-style.ts';
import { TIER_SETTINGS } from './quality.ts';
import type { QualityTier } from './quality.ts';
import { smoothstep } from '@pawchestra/core/math.ts';

/**
 * The key light (design 4.5): the only light that casts shadows on the stage. It stands far in
 * front of the stage, high over the audience and to the left (`KEY_PLACE` of
 * `packages/core/src/models/beam.ts`).
 */
export const KEY_LIGHT = {
  /**
   * In sRGB. A warm white: white fur stays white, and the wood floor gives the scene its warmth. A
   * deeper amber turned white fur peach and orange fur salmon.
   */
  color: '#ffe0c0',
  /**
   * The aim, as a part of the way from the stage center to the podium center. At 0, the back row
   * gets about 0.7 of the key light of the first row, against 0.55 at 0.3 (`pnpm light-probe`).
   */
  aimToPodium: 0,
  /**
   * In radians. Keeps the dark stage edges of `mockup.png`: 0.6 to 0.8 at the side edges, 0.15 to
   * 0.25 at the front corners, and 0.2 to 0.4 at the back corners.
   */
  angle: 19 * MathUtils.DEG2RAD,
  penumbra: 1,
  /**
   * The illuminance at the aim point, in lux. With 9, the white fur of the front left rabbit had a
   * luma of 218 against 163 in `orchestra-latest.png`. With 6.5 and a hot spot boost of 2.1, the
   * close shot clipped 3.1% of its pixels.
   */
  illuminance: 5.8,
} as const;

/**
 * The side lights (design 4.5, 2.6): two warm cross spotlights from the front corners, with no
 * shadow on any tier. A wide, low cone of 28° lit the near section from the camera side too and
 * removed its shade side.
 */
export const SIDE_LIGHT = {
  /**
   * In sRGB. The orange `#ffd2a0` gave white fur a saturation of 0.47 against 0.30 in
   * `orchestra-latest.png`, so each species turned orange-brown (`pnpm look-lab`).
   */
  color: '#ffeedd',
  /** The position of the light at the right, in stage sides. */
  position: [1.1, 1.4, 0.7],
  /** The aim of the light at the right, in stage sides: the middle of the section at the left. */
  target: [-0.3, 0, 0.1],
  /**
   * The illuminance at the aim point, in lux. 2.7 lux made the white fur too bright once the key
   * light moved to the front; 0.6 gave the front left rabbit a luma of 188.
   */
  illuminance: 0.5,
  angle: 14 * MathUtils.DEG2RAD,
  penumbra: 0.5,
} as const;

/**
 * The back-row lights (design 4.5): two warm cross spotlights with no shadow that light the fronts
 * of the back rows and the choir risers outside the narrow cones of the side lights.
 */
export const BACK_ROW_LIGHT = {
  /**
   * The position of the light at the right, in stage sides. Lower than the side lights so the
   * floor behind the back row gets less light. From 1.7 S it got about 1.8 times as much.
   */
  position: [1.2, 1.0, 0.6],
  /** The aim of the light at the right, in stage sides: the chests of the back row at the left. */
  target: [-0.35, 0.15, -0.5],
  /**
   * The illuminance at the aim point, in lux. 1.5 lux in place of 2.9 keeps the white fur of the
   * back rows at 0.90 of the p90 of the front rows (0.98 in `orchestra-latest.png`).
   */
  illuminance: 1.5,
  /** A cone of 14° lit the second row from the back more than the first row. */
  angle: 10 * MathUtils.DEG2RAD,
  penumbra: 0.5,
} as const;

/**
 * The rim lights (design 4.5): back lights behind the orchestra (`RIM_PLACE` of
 * `packages/core/src/models/beam.ts`), with no shadow and diffuse light only (`rim-light.ts`).
 */
export const RIM_LIGHT = {
  /** In sRGB. */
  color: '#ffdcb8',
  /**
   * The illuminance at the aim point, in lux. With 4.5 and 6, the lit floor had a luma of 110 and
   * 113 against 118 with the key light from behind.
   */
  illuminance: 5,
  angle: 16 * MathUtils.DEG2RAD,
  penumbra: 1,
  /** The wrap of the rim light around the players, from 0 to 1, for a soft rim on fur. */
  wrap: 0.35,
  /**
   * The part of the rim light that the stage floor takes, from 0 to 1. Because the rim light casts
   * no shadow, the full rim light lifted the piano shadow to 0.57 of the lit floor, against 0.35
   * with none.
   */
  floor: 0.3,
} as const;

/**
 * The fill light (design 4.5): neutral gray sky so white and gray fur stay gray
 * (`orchestra-latest.png`), warm ground from the lit stage. The players and the props take the
 * part `players` of the fill and diffuse environment light so their shade sides stay dark.
 */
export const FILL = { sky: '#2c2c2e', ground: '#6a5038', intensity: 3.5, players: 0.857 } as const;

/**
 * The normal bias of the shadow beyond the blur radius of the tier, in shadow map texels (design
 * 2.6, 4.5). With a bias of 0.01 m, close shots showed a cross-hatch pattern on the faces.
 */
const SHADOW_BIAS_TEXELS = 2;

/** The highest item on the stage that casts a shadow, in meters above the stage top. */
export const SHADOW_TOP = 3;

/** The extra angle of the shadow map beyond the lit stage, for the blur of the edge. */
export const SHADOW_MARGIN = 3 * MathUtils.DEG2RAD;

interface ShadowFrustum {
  /** In meters along the axis of the light. */
  readonly near: number;
  /** In meters along the axis of the light. */
  readonly far: number;
  /** In radians. */
  readonly halfAngle: number;
}

/**
 * Calculates the shadow camera frustum that holds the lit stage up to {@link SHADOW_TOP} (design
 * 4.5). `stageSide` is in meters.
 */
export function keyShadowFrustum(
  stageSide: number,
  position: Vec3,
  target: Vec3,
  angle: number,
): ShadowFrustum {
  const from = new Vector3(...position);
  const axis = new Vector3(...target).sub(from).normalize();
  const half = stageSide / 2;

  let near = Infinity;
  let far = 0;
  let widest = 0;
  const point = new Vector3();
  for (const x of [-half, half]) {
    for (const z of [-half, half]) {
      for (const y of [0, SHADOW_TOP]) {
        point.set(x, y, z).sub(from);
        const depth = point.dot(axis);
        near = Math.min(near, depth);
        far = Math.max(far, depth);
        widest = Math.max(widest, point.angleTo(axis));
      }
    }
  }

  return {
    near: Math.max(0.1, near - 0.5),
    far: far + 0.5,
    halfAngle: Math.min(widest, angle) + SHADOW_MARGIN,
  };
}

/** Calculates the shadow normal bias in meters from the texel size at `distance` (design 4.5). */
function shadowNormalBias(
  distance: number,
  halfAngle: number,
  mapSize: number,
  radius: number,
): number {
  const texel = (2 * distance * Math.tan(halfAngle)) / mapSize;
  return texel * (radius + SHADOW_BIAS_TEXELS);
}

/**
 * A weak spotlight with no shadow on the face of the conductor from the orchestra side (design
 * 4.5).
 */
export const CONDUCTOR_LIGHT = {
  /** In meters above the podium top: the face of the bear. */
  aimHeight: 1.2,
  /** In meters in front of the aim point, toward the orchestra. */
  forward: 3.2,
  /** In meters above the aim point. */
  up: 2.4,
  /** In lux at the aim point. With 1.2 lux, the dark brown face stayed darker than the players. */
  illuminance: 3,
  angle: 16 * MathUtils.DEG2RAD,
  penumbra: 0.6,
} as const;

function createConductorLight(
  conductor: ConductorPlace,
  color: string = KEY_LIGHT.color,
): SpotLight {
  const c = CONDUCTOR_LIGHT;
  const [x, y, z] = conductor.position;
  const aimY = y + c.aimHeight;
  // The front of the bear is (-sin f, 0, -cos f).
  const frontX = -Math.sin(conductor.facing);
  const frontZ = -Math.cos(conductor.facing);
  const distanceSquared = c.forward * c.forward + c.up * c.up;

  const light = new SpotLight(color, c.illuminance * distanceSquared);
  light.position.set(x + frontX * c.forward, aimY + c.up, z + frontZ * c.forward);
  light.target.position.set(x, aimY, z);
  light.angle = c.angle;
  light.penumbra = c.penumbra;
  light.decay = 2;
  light.castShadow = false;
  light.name = CONDUCTOR_NAME;
  return light;
}

/** The name of the light on the face of the conductor in the group of {@link createLights}. */
const CONDUCTOR_NAME = 'conductor';
const KEY_NAME = 'key';
const SIDE_NAME = 'side';
const BACK_ROW_NAME = 'back-row';
const RIM_NAME = 'rim';

/**
 * The names of the spotlights in {@link createLights}, for `pnpm light-probe`. Kept as module
 * constants because exported constants grew the first download by 5 B after gzip.
 */
export const LIGHT_NAMES = {
  key: KEY_NAME,
  side: SIDE_NAME,
  backRow: BACK_ROW_NAME,
  rim: RIM_NAME,
} as const;

/**
 * Sets the shadow map size and the blur radius of the key light for a quality tier (design 2.6).
 */
function setKeyTier(spot: SpotLight, tier: QualityTier): void {
  const settings = TIER_SETTINGS[tier];
  const shadow = spot.shadow;
  if (shadow.mapSize.x !== settings.shadowMapSize) {
    shadow.mapSize.set(settings.shadowMapSize, settings.shadowMapSize);
    shadow.map?.dispose();
    shadow.map = null;
  }
  const fit = keyFits.get(spot);
  if (fit) {
    fit.tierRadius = settings.shadowRadius;
  }
  fitShadow(spot);
}

/**
 * The diameter of the blur disc of the key shadow in a close shot, in meters (design 4.5), so a
 * paw or a bow casts a soft shadow that reads.
 */
const CLOSE_SHADOW_WIDTH = 0.025;

interface KeyFit {
  /** In meters. */
  stageSide: number;
  /** In texels, for the map of the whole stage. */
  tierRadius: number;
  /** The center and the radius, in meters. A radius of 0 is none. */
  readonly sphere: [number, number, number, number];
  /** The shadow camera target for a sphere. It is in no scene. */
  readonly aim: Object3D;
}

const keyFits = new WeakMap<SpotLight, KeyFit>();

/**
 * Attaches a {@link KeyFit} to the key light (design 4.5). For a sphere, the shadow camera aims at
 * the middle of the sphere in place of `light.target`, so the light keeps its cone and its aim.
 */
function addKeyFit(spot: SpotLight, stageSide: number): KeyFit {
  const fit: KeyFit = { stageSide, tierRadius: 1, sphere: [0, 0, 0, 0], aim: new Object3D() };
  const shadow = spot.shadow;
  const update = shadow.updateMatrices.bind(shadow);
  shadow.updateMatrices = (light: Light): void => {
    if (fit.sphere[3] <= 0 || !(light instanceof SpotLight)) {
      update(light);
      return;
    }
    const target = light.target;
    light.target = fit.aim;
    update(light);
    light.target = target;
  };
  keyFits.set(spot, fit);
  return fit;
}

/**
 * Fits the shadow camera of the key light to the stage or to its close-shot sphere (design 4.5).
 * With a sphere, the stage near plane still keeps each caster between the light and the sphere.
 */
function fitShadow(spot: SpotLight): void {
  const fit = keyFits.get(spot);
  if (!fit) {
    return;
  }
  const shadow = spot.shadow;
  const frustum = keyShadowFrustum(
    fit.stageSide,
    spot.position.toArray(),
    spot.target.position.toArray(),
    spot.angle,
  );
  const [x, y, z, radius] = fit.sphere;
  let halfAngle = frustum.halfAngle;
  let far = frustum.far;
  let distance = spot.position.distanceTo(spot.target.position);
  let blur = fit.tierRadius;
  if (radius > 0) {
    fit.aim.position.set(x, y, z);
    fit.aim.updateMatrixWorld();
    distance = spot.position.distanceTo(fit.aim.position);
    halfAngle = Math.asin(Math.min(0.99, radius / distance));
    far = distance + radius + 0.5;
    const texel = (2 * distance * Math.tan(halfAngle)) / shadow.mapSize.x;
    blur = Math.max(1, CLOSE_SHADOW_WIDTH / (2 * texel));
  }
  shadow.focus = halfAngle / spot.angle;
  shadow.camera.near = frustum.near;
  shadow.camera.far = far;
  shadow.radius = blur;
  // three.js updates the projection for a new angle or far plane, but not for a new near plane.
  shadow.camera.updateProjectionMatrix();
  shadow.normalBias = shadowNormalBias(distance, halfAngle, shadow.mapSize.x, blur);
}

/**
 * Fits the shadow map of the key light to a sphere `[x, y, z, radius]` in meters, or to the whole
 * stage when `null` or when the radius is 0 (design 4.5). It does nothing when the sphere does
 * not change, so the map does not swim.
 */
export function fitKeyShadow(
  lights: Group,
  sphere: readonly [number, number, number, number] | null,
): void {
  for (const child of lights.children) {
    if (!(child instanceof SpotLight)) {
      continue;
    }
    const fit = keyFits.get(child);
    if (!fit) {
      continue;
    }
    const now = fit.sphere;
    const next = sphere && sphere[3] > 0 ? sphere : null;
    if (next ? next.every((value, i) => value === now[i]) : now[3] === 0) {
      continue;
    }
    for (let i = 0; i < 4; i++) {
      now[i] = next ? (next[i] ?? 0) : 0;
    }
    fitShadow(child);
  }
}

/** Aims the key light at `(x, 0, z)` in meters and refits its shadow camera (design 2.4, 4.5). */
export function aimKeyLight(lights: Group, stageSide: number, x: number, z: number): void {
  for (const child of lights.children) {
    if (child instanceof SpotLight && child.name === KEY_NAME) {
      child.target.position.set(x, 0, z);
      const fit = keyFits.get(child);
      if (fit) {
        fit.stageSide = stageSide;
      }
      fitShadow(child);
    }
  }
}

/** Aims the rim lights at `(x, 0, z)` in meters plus each lamp offset (design 2.4, 4.5). */
export function aimRimLights(lights: Group, stageSide: number, x: number, z: number): void {
  const xs = rimLightXs(stageSide);
  const rims = lights.children.filter(
    (child): child is SpotLight => child instanceof SpotLight && child.name === RIM_NAME,
  );
  for (const [i, rim] of rims.entries()) {
    rim.target.position.set(x + (xs[i] ?? 0), 0, z);
  }
}

/**
 * Gives the shadow frustum of the key light and writes its world position to `place` (design 4.5,
 * 9.7), or returns `null` without changing `place` when it casts no shadow.
 */
export function keyShadowView(lights: Group, place: Vector3): Frustum | null {
  for (const child of lights.children) {
    if (child instanceof SpotLight && child.name === KEY_NAME && child.castShadow) {
      child.updateWorldMatrix(true, false);
      child.target.updateWorldMatrix(true, false);
      child.shadow.updateMatrices(child);
      place.setFromMatrixPosition(child.matrixWorld);
      return child.shadow.getFrustum();
    }
  }
  return null;
}

/** Sets the key light shadow and the visible beams for a new quality tier (design 2.6). */
export function setLightsTier(lights: Group, tier: QualityTier): void {
  for (const child of lights.children) {
    if (child instanceof SpotLight && child.name === KEY_NAME) {
      setKeyTier(child, tier);
    } else if (child instanceof Group) {
      setBeamTier(child, tier);
    }
  }
}

/**
 * Creates a spotlight with no shadow that gives `illuminance` in lux at `target`. `color` is in
 * sRGB.
 */
function spotlight(color: string, position: Vec3, target: Vec3, illuminance: number): SpotLight {
  const light = new SpotLight(color);
  light.position.set(...position);
  light.target.position.set(...target);
  light.intensity = illuminance * light.position.distanceToSquared(light.target.position);
  light.decay = 2;
  light.castShadow = false;
  return light;
}

/**
 * Calculates direct spotlight illuminance in lux at `point` (in meters) with a unit `normal`,
 * matching three.js r186 for `pnpm light-probe` (without color, pool, or shadow).
 */
export function spotIlluminance(spot: SpotLight, point: Vec3, normal: Vec3): number {
  const axis = new Vector3().subVectors(spot.target.position, spot.position);
  const to = new Vector3(...point).sub(spot.position);
  const distanceSquared = to.lengthSq();
  const angleCos = to.clone().normalize().dot(axis.normalize());
  const outer = Math.cos(spot.angle);
  const inner = Math.cos(spot.angle * (1 - spot.penumbra));
  const cone = smoothstep((angleCos - outer) / (inner - outer));
  const facing = Math.max(0, -to.normalize().dot(new Vector3(...normal)));
  return (spot.intensity * cone * facing) / distanceSquared;
}

/** A pair of cross lights, in stage sides. */
interface CrossPair {
  /** The light at the right. */
  readonly position: Vec3;
  /** The aim of the light at the right. */
  readonly target: Vec3;
  /** In lux at the aim point. */
  readonly illuminance: number;
  readonly angle: number;
  readonly penumbra: number;
}

/** The colors and intensities of the lights of one venue (design 4.5). */
export interface StageLightPalette {
  /** In sRGB, also used for the conductor light. */
  readonly keyColor: string;
  /** In lux at the aim point. */
  readonly keyIlluminance: number;
  /** In sRGB, also used for the back-row lights. */
  readonly sideColor: string;
  /** In lux at the aim point. */
  readonly sideIlluminance: number;
  /** In lux at the aim point. */
  readonly backRowIlluminance: number;
  /** In sRGB. */
  readonly rimColor: string;
  /** In lux at the aim point. */
  readonly rimIlluminance: number;
  /** From 0 to 1 ({@link RIM_LIGHT}). */
  readonly rimFloor: number;
  /** The extra part of the key light in the pools of the beams ({@link LAMP_POOL}). */
  readonly lampPool: number;
  /** From 0 to 1 ({@link STAGE_BAKE}). */
  readonly keyContact: number;
  /** In linear values: `[1, 1, 1]` leaves the boards as they are. */
  readonly stageTint: readonly [number, number, number];
  /** In linear values: `[1, 1, 1]` leaves the skirt of the choir risers as it is. */
  readonly stepTone: readonly [number, number, number];
  /** In sRGB. */
  readonly fillSky: string;
  /** In sRGB. */
  readonly fillGround: string;
  readonly fillIntensity: number;
}

/**
 * Creates a right cross light and its left mirror, with `stageSide` in meters and `color` in sRGB.
 */
function crossPair(
  stageSide: number,
  pair: CrossPair,
  name: string,
  color: string = SIDE_LIGHT.color,
  illuminance: number = pair.illuminance,
): SpotLight[] {
  const [px, py, pz] = pair.position;
  const [tx, ty, tz] = pair.target;
  return [1, -1].map((sign) => {
    const light = spotlight(
      color,
      [sign * px * stageSide, py * stageSide, pz * stageSide],
      [sign * tx * stageSide, ty * stageSide, tz * stageSide],
      illuminance,
    );
    light.name = name;
    light.angle = pair.angle;
    light.penumbra = pair.penumbra;
    return light;
  });
}

/**
 * Gives the position of the key light in meters (`KEY_PLACE` of
 * `packages/core/src/models/beam.ts`).
 */
export function keyLightPosition(stageSide: number): Vec3 {
  return keyLightPlace(stageSide);
}

function createKeyLight(
  stageSide: number,
  tier: QualityTier,
  conductor: ConductorPlace | null,
  color: string = KEY_LIGHT.color,
  illuminance: number = KEY_LIGHT.illuminance,
): SpotLight {
  const key = KEY_LIGHT;
  const position = keyLightPosition(stageSide);
  const target: Vec3 = conductor
    ? [conductor.position[0] * key.aimToPodium, 0, conductor.position[2] * key.aimToPodium]
    : [0, 0, 0];

  const spot = spotlight(color, position, target, illuminance);
  spot.name = KEY_NAME;
  spot.angle = key.angle;
  spot.penumbra = key.penumbra;
  spot.castShadow = true;

  spot.shadow.bias = -0.0005;
  addKeyFit(spot, stageSide);
  setKeyTier(spot, tier);
  return spot;
}

interface LightOptions {
  /** The default is true. The gallery passes false. */
  readonly beam?: boolean;
  /** The default is true. The gallery passes false. */
  readonly backRows?: boolean;
  readonly palette?: StageLightPalette;
  readonly beamPalette?: BeamPalette;
  /**
   * The lamps of the visible beams with their fixtures (`stageLampRig()`), or none for the row of
   * `LAMP_RIG` with no fixture.
   */
  readonly lamps?: StageLampRig;
}

/** The light setup of the user, with the controls that change the stage lights. */
export interface LightRigSettings {
  /** The light setup: the place of the key light and the gain of each kind of light. */
  readonly rig: LightRig;
  /** The factor of the user for the light of the visible beams (design 4.5, light controls). */
  readonly beams: number;
  /** False turns off the center light: the rim lights, their beams, and their lamps. */
  readonly center: boolean;
}

/** The light setup of the stage as {@link createLights} builds it: "Concert", with all lights on. */
const BUILT_RIG: LightRigSettings = { rig: LIGHT_RIGS.concert, beams: 1, center: true };

/** The color and the intensity of a light at its build, before a style or a setup changed it. */
interface BuiltLight {
  readonly color: Color;
  readonly ground: Color | null;
  readonly intensity: number;
}

const BUILT_LIGHTS = new WeakMap<object, BuiltLight>();

/** Gives the color and the intensity of a light at its build, read at the first call. */
function builtLight(light: SpotLight | HemisphereLight): BuiltLight {
  let built = BUILT_LIGHTS.get(light);
  if (!built) {
    built = {
      color: light.color.clone(),
      ground: light instanceof HemisphereLight ? light.groundColor.clone() : null,
      intensity: light.intensity,
    };
    BUILT_LIGHTS.set(light, built);
  }
  return built;
}

/** Gives the color of the haze of a beam at its build, read at the first call. */
function builtBeamColor(color: Color): Color {
  let built = BUILT_LIGHTS.get(color);
  if (!built) {
    built = { color: color.clone(), ground: null, intensity: 1 };
    BUILT_LIGHTS.set(color, built);
  }
  return built.color;
}

/**
 * Sets the stage lights of a stage style and of a light setup (design 4.5, stage style, light
 * setups). The palette of the venue gives the colors at the build (design 4.5, light). A stage
 * style with its own colors (`style`) replaces them, and `null` keeps the colors of the venue. Each
 * spotlight takes its intensity at the build times the gain of the style and the gain of its kind
 * in the setup. The fill light and the visible beams take their gains too. With the center light
 * off, the rim lights give no light, and the beams and their lamps hide. The rim uniforms of the
 * materials read the rim lights, so the caller writes them again (`setRimLights()`). The key light
 * keeps its place: call {@link placeKeyLight} for the place of the setup.
 */
export function styleLights(
  lights: Group,
  style: LightStyle | null,
  setup: LightRigSettings = BUILT_RIG,
): void {
  const { rig, beams, center } = setup;
  const rim = center ? rig.rim : 0;
  const gain = style?.gain ?? 1;
  const kinds = new Map([
    [KEY_NAME, { color: style?.key, gain: rig.key }],
    [CONDUCTOR_NAME, { color: style?.key, gain: rig.key }],
    [SIDE_NAME, { color: style?.side, gain: rig.side }],
    [BACK_ROW_NAME, { color: style?.backRow, gain: rig.backRow }],
    [RIM_NAME, { color: style?.rim, gain: rim }],
  ]);
  for (const child of lights.children) {
    // The group of the beams holds the haze, the motes, and the lamps.
    if (child instanceof Group) {
      child.visible = rim > 0;
    }
  }
  lights.traverse((object) => {
    if (object instanceof SpotLight) {
      const kind = kinds.get(object.name);
      if (kind !== undefined) {
        const built = builtLight(object);
        object.color.copy(built.color);
        if (kind.color) {
          object.color.set(kind.color);
        }
        object.intensity = built.intensity * gain * kind.gain;
      }
    } else if (object instanceof HemisphereLight) {
      const built = builtLight(object);
      object.color.copy(built.color);
      object.groundColor.copy(built.ground ?? built.color);
      if (style) {
        object.color.set(style.fill.sky);
        object.groundColor.set(style.fill.ground);
      }
      object.intensity = built.intensity * rig.fill;
    } else if (
      (object instanceof Mesh || object instanceof Points) &&
      object.material instanceof ShaderMaterial
    ) {
      const uniform = object.material.uniforms['uColor'];
      // The haze of each beam and its motes share the beam color. The glow of a lamp has its own
      // color uniform, with no `uSpan`.
      if (uniform?.value instanceof Color && object.material.uniforms['uSpan']) {
        const built = builtBeamColor(uniform.value);
        uniform.value.copy(built);
        if (style) {
          uniform.value.set(style.beam);
        }
        uniform.value.multiplyScalar(gain * beams * rim);
      }
    }
  });
}

/**
 * Puts the key light of a stage at the place of a light setup (design 4.5, light setups). Each
 * setup keeps the distance of the light from the stage center, so the light keeps its intensity.
 * The shadow camera fits the new place. The bake of the static props holds the shadows of the
 * old place until the next bake (`StageScene.relightSteps()`).
 */
export function placeKeyLight(lights: Group, stageSide: number, rig: LightRig): void {
  for (const child of lights.children) {
    if (child instanceof SpotLight && child.name === KEY_NAME) {
      child.position.set(...rigKeyPlace(stageSide, rig));
      fitShadow(child);
    }
  }
}

/**
 * Creates the stage lights, targets, and visible beams scaled to `stageSide` in meters (design
 * 4.5).
 */
export function createLights(
  stageSide: number,
  tier: QualityTier,
  conductor: ConductorPlace | null,
  options: LightOptions = {},
): Group {
  const palette = options.palette;
  const keyColor = palette?.keyColor ?? KEY_LIGHT.color;
  const sideColor = palette?.sideColor ?? SIDE_LIGHT.color;
  const rimColor = palette?.rimColor ?? RIM_LIGHT.color;
  const rimIlluminance = palette?.rimIlluminance ?? RIM_LIGHT.illuminance;
  const group = new Group();

  const key = createKeyLight(
    stageSide,
    tier,
    conductor,
    keyColor,
    palette?.keyIlluminance ?? KEY_LIGHT.illuminance,
  );
  group.add(key, key.target);

  group.add(
    new HemisphereLight(
      palette?.fillSky ?? FILL.sky,
      palette?.fillGround ?? FILL.ground,
      palette?.fillIntensity ?? FILL.intensity,
    ),
  );

  for (const light of crossPair(
    stageSide,
    SIDE_LIGHT,
    SIDE_NAME,
    sideColor,
    palette?.sideIlluminance ?? SIDE_LIGHT.illuminance,
  )) {
    group.add(light, light.target);
  }
  if (options.backRows ?? true) {
    for (const light of crossPair(
      stageSide,
      BACK_ROW_LIGHT,
      BACK_ROW_NAME,
      sideColor,
      palette?.backRowIlluminance ?? BACK_ROW_LIGHT.illuminance,
    )) {
      group.add(light, light.target);
    }
  }
  for (const x of rimLightXs(stageSide)) {
    const rim = RIM_LIGHT;
    const light = spotlight(rimColor, rimLightPlace(stageSide, x), [x, 0, 0], rimIlluminance);
    light.name = RIM_NAME;
    light.angle = rim.angle;
    light.penumbra = rim.penumbra;
    // three.js does not render an invisible light. The materials add its diffuse light
    // (`rim-light.ts`), because a spotlight of three.js cost 0.3 ms of GPU time.
    light.visible = false;
    group.add(light, light.target);
  }

  if (options.beam ?? true) {
    group.add(createBeam(stageSide, tier, options.beamPalette, options.lamps));
  }
  if (conductor) {
    const light = createConductorLight(conductor, keyColor);
    group.add(light, light.target);
  }
  return group;
}
