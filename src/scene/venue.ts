import { MathUtils } from 'three';

import type { Rgb } from '../models/mesh.ts';
import { PLAIN_VIEW } from '../shots/view.ts';
import type { VenueView } from '../shots/view.ts';
import { BEAM_LOOK } from './beam.ts';
import type { BeamPalette } from './beam.ts';
import { ENVIRONMENT } from './environment.ts';
import type { EnvironmentPalette } from './environment.ts';
import { BACK_ROW_LIGHT, FILL, KEY_LIGHT, RIM_LIGHT, SIDE_LIGHT } from './lights.ts';
import type { StageLightPalette } from './lights.ts';
import { CLEAR_COLOR, POST_LOOK, ROOM_HAZE } from './post.ts';

/** The identifiers of the venues around the stage (design 4.5). */
export const SCENE_IDS = ['hall', 'christmas-plaza', 'christmas-town'] as const;

/** The identifier of one venue around the stage (design 4.5). */
export type SceneId = (typeof SCENE_IDS)[number];

/** The default venue at page start: the dark concert hall (design 4.1). */
export const DEFAULT_SCENE: SceneId = 'hall';

/**
 * Tells if a text is a valid venue identifier.
 *
 * @param value The text.
 * @returns True for one of {@link SCENE_IDS}.
 */
export function isSceneId(value: string): value is SceneId {
  return SCENE_IDS.some((id) => id === value);
}

/** The atmospheric haze values of a venue (design 4.5). */
export interface VenueHaze {
  /** The linear color of the scattered air light. */
  readonly color: Rgb;
  /** The density of the haze, for each stage side of distance. */
  readonly density: number;
  /** The Henyey-Greenstein forward scattering factor. */
  readonly forward: number;
  /**
   * The share of the haze that clears on upward sky rays, from 0 to 1. Zero keeps the full haze
   * of an indoor hall. A higher value keeps the stars, the moon, and the aurora clear above the
   * rooftops.
   */
  readonly skyFade: number;
}

/** The lighting, environment, haze, and clear color of one venue (design 4.5). */
export interface VenueLook {
  /** The sRGB clear color behind the venue. */
  readonly clearColor: string;
  /** The direct lights and the fill light of the stage. */
  readonly lights: StageLightPalette;
  /** The color and the strength factor of the visible overhead beams. */
  readonly beam: BeamPalette;
  /** The atmospheric haze of the final pass. */
  readonly haze: VenueHaze;
  /** The fallback environment before the venue capture. */
  readonly environment: EnvironmentPalette;
  /** The change of the default view of Free mode (design 4.5, camera). */
  readonly view: VenueView;
  /**
   * The linear brightness at which the bloom starts (design 4.5, post effects). A venue in
   * daylight starts it higher than the night venues, so that its sky and sand do not glow.
   */
  readonly bloomThreshold: number;
  /**
   * The smallest far plane of the camera, in meters (design 4.5, camera), or 0 for a far plane
   * that follows the distance to the target alone. The sea of a venue reaches past the far plane
   * of the camera. Its far depth then hid the boats and the huts on it.
   */
  readonly far: number;
  /**
   * The factor of the vignette of the post effects (design 4.5, post effects): 1 for the night
   * venues. A venue in daylight takes less, because the vignette made its bright sky gray.
   */
  readonly vignette: number;
}

/**
 * The default view of the Christmas town (design 4.5, camera): 14° lower and 1.12 times farther
 * than the plain view, with a target 1.9 m higher. The top of the frame is then the horizon at
 * about the height of the ridges of the cottages, so the cottages and their snowy roofs fill the
 * frame above and beside the stage, and little empty sky or ground shows.
 */
export const TOWN_VIEW: VenueView = { lower: 14 * MathUtils.DEG2RAD, zoom: 1.12, lift: 1.9 };

/**
 * The look values of the Nordic Christmas plaza at night (design 4.5): warm golden stage and
 * building light against a deep midnight blue winter fill, cool silver-moon rim light, subtle
 * golden winter air glow, and crisp night mist that clears toward the starry sky.
 */
export const CHRISTMAS_LOOK = {
  /** The deep midnight blue behind the winter town and sky dome, in sRGB. */
  clearColor: '#040814',
  /** The key spotlight: warm festive golden lantern light on the animals and stage. */
  keyColor: '#ffcb8e',
  /** The illuminance of the key light at its aim point, in lux. */
  keyIlluminance: 5.5,
  /** The warm cross lights from the glowing buildings at the two sides of the plaza. */
  sideColor: '#ffe5cb',
  /** The illuminance of each side light, in lux. */
  sideIlluminance: 0.62,
  /** The illuminance of each back-row light, in lux. */
  backRowIlluminance: 1.55,
  /**
   * The rim light behind the orchestra: soft moonlit silver-blue that lifts the dark animal
   * silhouettes off the indigo winter night sky.
   */
  rimColor: '#c2dcff',
  /** The illuminance of each rim light, in lux. */
  rimIlluminance: 5.4,
  /** The night fill: deep Nordic midnight blue sky above and warm timber/lantern bounce below. */
  fillSky: '#1c3466',
  /** The warm bounce from the lit stage and snowy cobblestones below. */
  fillGround: '#362316',
  /** The intensity of the fill hemisphere light. */
  fillIntensity: 3.7,
  /** The warm golden color of the soft overhead festive glow cone. */
  beamColor: '#ffd99e',
  /**
   * The strength of the visible overhead beam relative to the concert hall: a whisper of warm air
   * glow above the orchestra so the starry sky, aurora, and clock tower keep deep night contrast.
   */
  beamScale: 0.11,
  /** The cool midnight winter mist color, in linear values. */
  hazeColor: [0.004, 0.0095, 0.025] as const,
  /** The winter mist density, for each stage side of distance. */
  hazeDensity: 0.052,
  /** The forward scatter of the winter mist. */
  hazeForward: 0.45,
  /** The share of winter mist that fades upward so stars and northern lights stay luminous. */
  hazeSkyFade: 0.9,
  /** The fallback environment room color before the live plaza capture, in sRGB. */
  envRoom: '#071124',
  /** The warm golden building windows around the fallback horizon, in linear values. */
  envLamp: [7.5, 4.2, 1.5] as const,
  /** The cool moonlit sky light above in the fallback environment, in linear values. */
  envTop: [0.9, 1.4, 2.5] as const,
} as const;

/**
 * The look values of the Christmas town on a winter evening (design 4.5): warm stage light and a
 * warm gold rim from the great tree behind the orchestra, a cool blue light from the sides and the
 * sky, and a thin blue mist that keeps the far mountains and the stars.
 */
export const TOWN_LOOK = {
  /** The deep blue behind the town, in sRGB. */
  clearColor: '#060a1c',
  /** The key spotlight: warm light on the animals and the stage. */
  keyColor: '#ffd3a3',
  /** The illuminance of the key light at its aim point, in lux. */
  keyIlluminance: 5.6,
  /** The cross lights: the cool light of the twilight sky from the two sides. */
  sideColor: '#a9bdff',
  /** The illuminance of each side light, in lux. */
  sideIlluminance: 0.75,
  /** The illuminance of each back-row light, in lux. */
  backRowIlluminance: 1.5,
  /** The rim light behind the orchestra: the warm gold of the lights of the great tree. */
  rimColor: '#ffc684',
  /** The illuminance of each rim light, in lux. */
  rimIlluminance: 6.2,
  /** The fill: the blue twilight sky above. */
  fillSky: '#26357a',
  /** The warm bounce from the lit stage and the snow below. */
  fillGround: '#3b2c26',
  /** The intensity of the fill hemisphere light. */
  fillIntensity: 3.5,
  /** The warm color of the soft overhead glow cone. */
  beamColor: '#ffe0b0',
  /** The strength of the visible overhead beam relative to the concert hall. */
  beamScale: 0.12,
  /** The color of the blue mist, in linear values. */
  hazeColor: [0.012, 0.016, 0.04] as const,
  /** The mist density, for each meter of distance. */
  hazeDensity: 0.008,
  /** The forward scatter of the mist. */
  hazeForward: 0.4,
  /** The share of the mist that fades upward, so that the stars stay clear. */
  hazeSkyFade: 0.85,
  /** The fallback environment room color before the capture of the town, in sRGB. */
  envRoom: '#0b1430',
  /** The warm lights around the fallback horizon, in linear values. */
  envLamp: [7, 4, 1.6] as const,
  /** The cool twilight sky above in the fallback environment, in linear values. */
  envTop: [0.7, 0.9, 2.0] as const,
} as const;

/** The values of a venue that daylight changes (design 4.5): the bloom, the far plane, and the vignette. */
type DaylightValues = Pick<VenueLook, 'bloomThreshold' | 'far' | 'vignette'>;

/**
 * Gives the values of a venue at night, at call time: the bloom of the concert hall, a far plane
 * that follows the distance to the target alone, and the full vignette.
 *
 * @returns The values.
 */
function nightValues(): DaylightValues {
  return { bloomThreshold: POST_LOOK.bloomThreshold, far: 0, vignette: 1 };
}

/** The look values, the default view, and the daylight values of each venue other than the hall. */
const VENUES = {
  'christmas-plaza': { look: CHRISTMAS_LOOK, view: PLAIN_VIEW, daylight: null },
  'christmas-town': { look: TOWN_LOOK, view: TOWN_VIEW, daylight: null },
} as const;

/**
 * Gives the look values of a venue at call time, so that the look override of the dev server
 * reaches each constant of the concert hall, the Christmas plaza, and the Christmas town (design
 * 4.5).
 *
 * @param scene The venue.
 * @returns The look values of the venue.
 */
export function venueLookOf(scene: SceneId): VenueLook {
  if (scene === 'hall') {
    return {
      clearColor: CLEAR_COLOR,
      lights: {
        keyColor: KEY_LIGHT.color,
        keyIlluminance: KEY_LIGHT.illuminance,
        sideColor: SIDE_LIGHT.color,
        sideIlluminance: SIDE_LIGHT.illuminance,
        backRowIlluminance: BACK_ROW_LIGHT.illuminance,
        rimColor: RIM_LIGHT.color,
        rimIlluminance: RIM_LIGHT.illuminance,
        fillSky: FILL.sky,
        fillGround: FILL.ground,
        fillIntensity: FILL.intensity,
      },
      beam: {
        color: BEAM_LOOK.color,
        strengthScale: 1,
      },
      haze: {
        color: ROOM_HAZE.color,
        density: ROOM_HAZE.density,
        forward: ROOM_HAZE.forward,
        skyFade: 0,
      },
      environment: ENVIRONMENT,
      view: PLAIN_VIEW,
      ...nightValues(),
    };
  }

  const { look: c, view, daylight } = VENUES[scene];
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
      fillSky: c.fillSky,
      fillGround: c.fillGround,
      fillIntensity: c.fillIntensity,
    },
    beam: {
      color: c.beamColor,
      strengthScale: c.beamScale,
    },
    haze: {
      color: c.hazeColor,
      density: c.hazeDensity,
      forward: c.hazeForward,
      skyFade: c.hazeSkyFade,
    },
    environment: {
      room: c.envRoom,
      lamp: c.envLamp,
      lamps: 12,
      top: c.envTop,
      intensity: ENVIRONMENT.intensity,
    },
    view,
    ...(daylight ?? nightValues()),
  };
}
