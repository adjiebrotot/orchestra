import { MathUtils, Mesh, Points, ShaderMaterial } from 'three';
import type { Group } from 'three';

import type { LampSet } from '@pawchestra/core/models/beam.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { ShotRoom } from '@pawchestra/core/shots/room.ts';
import type { VenueView } from '@pawchestra/core/shots/view.ts';
import { BEAM_LOOK } from './beam.ts';
import { stageLampRig } from './beam-lamp.ts';
import type { BeamPalette } from './beam.ts';
import { ENVIRONMENT } from './environment.ts';
import type { EnvironmentPalette } from './environment.ts';
import type { BackdropLens } from '@pawchestra/core/lens/focus.ts';
import { BACK_ROW_LIGHT, FILL, KEY_LIGHT, RIM_LIGHT, SIDE_LIGHT } from './lights.ts';
import type { StageLightPalette } from './lights.ts';
import { LAMP_POOL } from './light-pool.ts';
import { CLEAR_COLOR, POST_LOOK } from './post.ts';
import { HALL_FINISH, HALL_WOOD } from './hall/hall.ts';
import { hallCameraRoom } from './hall/hall-interior.ts';
import { STAGE_BAKE } from './stage-bake.ts';
import { woodHallCameraRoom } from './wood-hall/wood-hall-room.ts';

/** The identifiers of the venues around the stage (design 4.5). */
export const SCENE_IDS = ['hall', 'wood-hall', 'christmas-town', 'sunny-island'] as const;

export type SceneId = (typeof SCENE_IDS)[number];

/** The default venue at page start (design 4.1). */
export const DEFAULT_SCENE: SceneId = 'hall';

export function isSceneId(value: string): value is SceneId {
  return SCENE_IDS.some((id) => id === value);
}

interface VenueHaze {
  /** In linear values. */
  readonly color: Rgb;
  /** For each stage side of distance. */
  readonly density: number;
  /** The Henyey-Greenstein forward scattering factor. */
  readonly forward: number;
  /** The share of the haze that clears on upward sky rays, from 0 to 1. */
  readonly skyFade: number;
  /** The heights of the fade of the haze, in meters, or `null` for an even density. */
  readonly height: readonly [number, number] | null;
  /** The longest path of the haze, in stage sides, or `null` for no limit. */
  readonly reach: number | null;
}

/** The look values of one venue (design 4.5). */
export interface VenueLook {
  /** In sRGB. */
  readonly clearColor: string;
  readonly lights: StageLightPalette;
  readonly beam: BeamPalette;
  readonly haze: VenueHaze;
  readonly environment: EnvironmentPalette;
  readonly view: VenueView;
  /** The linear brightness at which the bloom starts. */
  readonly bloomThreshold: number;
  /** The smallest far plane of the camera, in meters, or 0 for none. */
  readonly far: number;
  /** From 0 to 1. */
  readonly vignette: number;
  /** From 0 to 1. */
  readonly floorGloss: number;
  /** The factor of the contact shade: 1 for most venues. */
  readonly contactShade: number;
  readonly backdrop: BackdropLens | null;
  readonly bloomStrength: number;
  /** The part of all the light that the bloom keeps below its threshold. */
  readonly bloomDiffusion: number;
  /** The tint that the final pass adds to the dark parts of the image after the grade. */
  readonly shadowTint: Rgb;
  /** The strength of the toe after the grade. */
  readonly toe: number;
  /** The darkest display value of each channel that the final pass keeps. */
  readonly black: Rgb;
  /** In display values. */
  readonly grain: number;
}

export interface VenueGlow {
  readonly bloomThreshold: number;
  readonly bloomStrength: number;
  readonly bloomDiffusion: number;
  readonly shadowTint: Rgb;
  readonly toe: number;
  readonly black: Rgb;
  readonly grain: number;
}

/**
 * The glow of the Christmas town (design 4.5, post effects). A threshold near the brightness of
 * the lit snow made the whole square milky. With no toe, the dark roofs and hills were a flat gray
 * violet beside the rich dark frames of the hall.
 */
export const TOWN_GLOW = {
  bloomThreshold: 1.6,
  bloomStrength: 0.34,
  bloomDiffusion: 0.0055,
  shadowTint: [0, 0.012, 0.045],
  toe: 0.35,
  black: [0, 0, 0],
  grain: 0.02,
} as const satisfies VenueGlow;

const NO_TINT: Rgb = [0, 0, 0];

/**
 * The air and the shadow grade of the concert hall in the final pass (design 4.5, light and
 * render).
 */
export const HALL_AIR = {
  /**
   * The density of the room haze for each stage side of distance, above the fade. The haze covers
   * at most 1 - exp(-hazeDensity * hazeReach) of a far pixel: about 22%. At 1, the veil made the
   * hall soft. At 0.18, the haze did not show.
   */
  hazeDensity: 0.5,
  /** In linear values, before the phase. */
  hazeColor: [0.28, 0.15, 0.076],
  /**
   * The g of the Henyey-Greenstein phase. Low enough that a reverse shot toward the house also
   * sees the haze.
   */
  hazeForward: 0.15,
  /**
   * Above the stage top, in meters: no haze below the first, and the full density above the second.
   */
  hazeHeight: [2, 8],
  /**
   * The longest path of the haze, in stage sides. Without the limit, the haze hid the upper
   * balconies in a reverse shot.
   */
  hazeReach: 0.5,
  diffusion: 0.004,
  /**
   * The warm tint keeps the shadows of the hall deep brown and burgundy, and never gray or pale
   * beige.
   */
  shadowTint: [0.014, 0.004, 0.003],
  toe: 0.35,
  /** In display values: about sRGB 23, 13, 7, so no part of the hall is pure black. */
  black: [0.09, 0.05, 0.028],
} as const;

/**
 * The default view of each venue (design 4.5, camera), from `town-target.webp`. All venues use
 * this one view, so that a change of the venue keeps the camera.
 */
const VENUE_VIEW: VenueView = { lower: 11 * MathUtils.DEG2RAD, zoom: 1.03, lift: 0.9 };

/**
 * The soft backdrop of the Christmas town in Free mode (design 4.5, post effects), as in
 * `town-target.webp`.
 */
export const TOWN_BACKDROP: BackdropLens = { start: 0.85, scale: 0.03 };

/**
 * The look values of the Christmas town (design 4.5), as in `town-target.webp`. Illuminances are in
 * lux.
 */
export const TOWN_LOOK = {
  clearColor: '#0b0a1e',
  keyColor: '#ffb86e',
  keyIlluminance: 6,
  sideColor: '#c9c2f0',
  sideIlluminance: 0.65,
  backRowIlluminance: 1.5,
  rimColor: '#ffc684',
  rimIlluminance: 6.2,
  fillSky: '#3a3060',
  fillGround: '#5a3a22',
  /** A stronger fill of the sky made the amber light of the stage gray. */
  fillIntensity: 2.6,
  beamColor: '#ffe0b0',
  /** Relative to the concert hall. */
  beamScale: 0.12,
  /** In linear values. A lighter violet mist put a milky veil over the roofs and the hills. */
  hazeColor: [0.035, 0.04, 0.11] as const,
  /**
   * For each meter of distance. The far plane of the town is far ({@link TOWN_FAR}), so a much
   * larger density hid the far land in the mist.
   */
  hazeDensity: 0.008,
  hazeForward: 0.4,
  hazeSkyFade: 0.85,
  envRoom: '#11122e',
  /** In linear values. */
  envLamp: [7, 4, 1.6] as const,
  /** In linear values. */
  envTop: [0.8, 0.85, 1.7] as const,
} as const;

/** The look values of the sunny island (design 4.5). Illuminances are in lux. */
const ISLAND_LOOK = {
  /**
   * Only the capture of the environment sees this pale sky, so the stage reflections get a nearly
   * white sky light.
   */
  clearColor: '#d3e0ea',
  /** The key spotlight takes the tint of `SUN.light` of `island-mesh.ts`. */
  keyColor: '#ffebcc',
  keyIlluminance: 6.6,
  sideColor: '#dce9ff',
  sideIlluminance: 0.9,
  backRowIlluminance: 1.7,
  rimColor: '#f4f8ff',
  rimIlluminance: 3.5,
  fillSky: '#8db6ef',
  fillGround: '#cdb58e',
  fillIntensity: 1.6,
  beamColor: '#ffffff',
  beamScale: 0,
  /** In linear values. */
  hazeColor: [0.55, 0.8, 1.3] as const,
  /**
   * For each stage side of distance. The sea at the far plane ({@link ISLAND_DAYLIGHT}) gets about
   * 1.6% of the light of the haze. At 0.0015, the far plane got about 3%, and the island was not
   * crisp.
   */
  hazeDensity: 0.00075,
  hazeForward: 0.2,
  hazeSkyFade: 1,
  envRoom: '#7fb3e8',
  /** In linear values. */
  envLamp: [3, 2.7, 2.2] as const,
  /** In linear values. */
  envTop: [8, 7.2, 6] as const,
} as const;

type DaylightValues = Pick<
  VenueLook,
  'bloomThreshold' | 'far' | 'vignette' | 'floorGloss' | 'contactShade'
>;

const ISLAND_DAYLIGHT = {
  /**
   * In linear brightness. With the threshold of the hall, the sky and the sand made a milky veil.
   */
  bloomThreshold: 4.5,
  /** In meters, past the boats and the far shore. */
  far: 320,
  /** A light vignette, because the full vignette made the bright sky gray. */
  vignette: 0.4,
  /**
   * With the gloss of the hall, each player in the sun had a pale reflection on the dry boards,
   * and the deck looked wet.
   */
  floorGloss: 0,
  contactShade: 1,
} as const satisfies DaylightValues;

/**
 * In meters (design 4.5, camera). With the far plane of the hall, the parts past it had one depth,
 * and a far cottage showed its back walls through its front.
 */
const TOWN_FAR = 220;

/** `far` is the smallest far plane, in meters, or 0 for none. */
function nightValues(far = 0): DaylightValues {
  return {
    bloomThreshold: POST_LOOK.bloomThreshold,
    far,
    vignette: 1,
    floorGloss: 1,
    contactShade: 1,
  };
}

/**
 * The look values of the wood hall (design 4.5, wood hall). Each other value of its look is the
 * value of the concert hall, so the light on the players is the same in the two halls.
 */
export const WOOD_HALL_LOOK = {
  clearColor: '#0d0a08',
  /** In sRGB. A near-white light of about 5000 K, so that the wood gives its own color. */
  keyColor: '#ffe6cf',
  /** In sRGB. A mid brown in place of the gray of the concert hall, so that the shade stays brown. */
  fillSky: '#46372a',
  /** In linear values. It lifts the walnut of the stage boards to a light maple. */
  stageTint: [1.8, 2.9, 3.6],
  /** In linear values. It makes the dark skirt read as the maple steps of the stage edge. */
  stepTone: [3.6, 3.1, 2.5],
  /** In linear values, before the phase. A pale warm gray, so that the far wood stays clean. */
  hazeColor: [0.3, 0.24, 0.17],
  /** For each stage side of distance. A thin haze, so that the far wood keeps its hue. */
  hazeDensity: 0.02,
  /** The factor of the vignette of the frame. A weak vignette, so that the corners stay light. */
  vignette: 0.45,
  /** Relative to the concert hall. The light of this hall is calm and even. */
  beamScale: 0.5,
  floorGloss: 1.4,
  /** In linear values. */
  shadowTint: [0.012, 0.006, 0.003],
  /** The strength of the toe of the grade. A low value keeps the shade of the room warm and open. */
  toe: 0.12,
  /** In display values. */
  black: [0.07, 0.045, 0.028],
} as const;

const VENUES = {
  'christmas-town': {
    look: TOWN_LOOK,
    daylight: null,
    backdrop: TOWN_BACKDROP,
    glow: TOWN_GLOW,
  },
  'sunny-island': {
    look: ISLAND_LOOK,
    daylight: ISLAND_DAYLIGHT,
    backdrop: null,
    glow: null,
  },
} as const;

/**
 * Gives the lamps of the visible beams of a venue (design 4.5): the lamp fixtures over the stage of
 * `stageLampRig()`, in each venue, so each beam has a visible source. The slots of the hall
 * ceiling stay a part of the ceiling and light no beam. `stageSide` is in meters.
 */
export function lampsOf(scene: SceneId, stageSide: number): LampSet {
  return stageLampRig(scene, stageSide).lamps;
}

/** `stageSide` is in meters (design 5.6). Returns `null` for a venue with no walls. */
export function cameraRoomOf(scene: SceneId, stageSide: number): ShotRoom | null {
  if (scene === 'hall') {
    return hallCameraRoom(stageSide);
  }
  return scene === 'wood-hall' ? woodHallCameraRoom(stageSide) : null;
}

/**
 * Sets `uTime` and `uPixels` on each shader material of a venue group, when it has them. `pixels`
 * is the drawing buffer height in pixels, and `timeSec` is the effect time in seconds.
 */
export function setVenueFrame(venue: Group, pixels: number, timeSec: number): void {
  for (const child of venue.children) {
    if (
      (child instanceof Mesh || child instanceof Points) &&
      child.material instanceof ShaderMaterial
    ) {
      const uniforms = child.material.uniforms;
      if (uniforms['uTime']) {
        uniforms['uTime'].value = timeSec;
      }
      if (uniforms['uPixels']) {
        uniforms['uPixels'].value = pixels;
      }
    }
  }
}

/**
 * Returns the look values at call time, so that the look override of the dev server reaches each
 * constant (design 4.5).
 */
export function venueLookOf(scene: SceneId): VenueLook {
  if (scene === 'hall' || scene === 'wood-hall') {
    const wood = scene === 'wood-hall' ? WOOD_HALL_LOOK : null;
    return {
      clearColor: wood?.clearColor ?? CLEAR_COLOR,
      lights: {
        keyColor: wood?.keyColor ?? KEY_LIGHT.color,
        keyIlluminance: KEY_LIGHT.illuminance,
        sideColor: SIDE_LIGHT.color,
        sideIlluminance: SIDE_LIGHT.illuminance,
        backRowIlluminance: BACK_ROW_LIGHT.illuminance,
        rimColor: wood?.keyColor ?? RIM_LIGHT.color,
        rimIlluminance: RIM_LIGHT.illuminance,
        rimFloor: RIM_LIGHT.floor,
        lampPool: LAMP_POOL.level,
        keyContact: STAGE_BAKE.keyContact,
        stageTint: wood?.stageTint ?? HALL_WOOD.stageTint,
        stepTone: wood?.stepTone ?? HALL_WOOD.stepTone,
        fillSky: wood?.fillSky ?? FILL.sky,
        fillGround: FILL.ground,
        fillIntensity: FILL.intensity,
      },
      // The beams come from the lamps over the stage (`stageLampRig()`), not from the far slots
      // of the ceiling, so they are short, and they are brightest at the lens with no growth.
      beam: {
        color: BEAM_LOOK.color,
        strengthScale: wood?.beamScale ?? 1,
        floorFade: BEAM_LOOK.floorFade,
        growth: null,
      },
      haze: {
        color: wood?.hazeColor ?? HALL_AIR.hazeColor,
        density: wood?.hazeDensity ?? HALL_AIR.hazeDensity,
        forward: HALL_AIR.hazeForward,
        skyFade: 0,
        height: HALL_AIR.hazeHeight,
        reach: HALL_AIR.hazeReach,
      },
      environment: ENVIRONMENT,
      view: VENUE_VIEW,
      ...nightValues(),
      vignette: wood?.vignette ?? 1,
      floorGloss: wood?.floorGloss ?? HALL_FINISH.floorGloss,
      contactShade: HALL_FINISH.contactShade,
      backdrop: null,
      bloomStrength: POST_LOOK.bloomStrength,
      bloomDiffusion: HALL_AIR.diffusion,
      shadowTint: wood?.shadowTint ?? HALL_AIR.shadowTint,
      toe: wood?.toe ?? HALL_AIR.toe,
      black: wood?.black ?? HALL_AIR.black,
      grain: POST_LOOK.grain,
    };
  }

  const { look: c, daylight, backdrop, glow } = VENUES[scene];
  const values = daylight ?? nightValues(scene === 'christmas-town' ? TOWN_FAR : 0);
  return {
    clearColor: c.clearColor,
    lights: {
      keyColor: c.keyColor,
      keyIlluminance: c.keyIlluminance,
      sideColor: c.sideColor,
      sideIlluminance: c.sideIlluminance,
      backRowIlluminance: c.backRowIlluminance,
      rimColor: c.rimColor,
      rimIlluminance: c.rimIlluminance,
      rimFloor: 1,
      lampPool: 0,
      keyContact: 0,
      stageTint: [1, 1, 1],
      stepTone: [1, 1, 1],
      fillSky: c.fillSky,
      fillGround: c.fillGround,
      fillIntensity: c.fillIntensity,
    },
    beam: {
      color: c.beamColor,
      strengthScale: c.beamScale,
      floorFade: 0,
      growth: null,
    },
    haze: {
      color: c.hazeColor,
      density: c.hazeDensity,
      forward: c.hazeForward,
      skyFade: c.hazeSkyFade,
      height: null,
      reach: null,
    },
    environment: {
      room: c.envRoom,
      lamp: c.envLamp,
      lamps: 12,
      top: c.envTop,
      intensity: ENVIRONMENT.intensity,
    },
    view: VENUE_VIEW,
    ...values,
    bloomThreshold: glow?.bloomThreshold ?? values.bloomThreshold,
    bloomStrength: glow?.bloomStrength ?? POST_LOOK.bloomStrength,
    bloomDiffusion: glow?.bloomDiffusion ?? POST_LOOK.diffusion,
    shadowTint: glow?.shadowTint ?? NO_TINT,
    toe: glow?.toe ?? 0,
    black: glow?.black ?? NO_TINT,
    grain: glow?.grain ?? POST_LOOK.grain,
    backdrop,
  };
}
