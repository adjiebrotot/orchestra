import type { Rgb } from '../models/mesh.ts';
import { BEAM_LOOK } from './beam.ts';
import type { BeamPalette } from './beam.ts';
import { ENVIRONMENT } from './environment.ts';
import type { EnvironmentPalette } from './environment.ts';
import { BACK_ROW_LIGHT, FILL, KEY_LIGHT, RIM_LIGHT, SIDE_LIGHT } from './lights.ts';
import type { StageLightPalette } from './lights.ts';
import { CLEAR_COLOR, ROOM_HAZE } from './post.ts';

/** The identifiers of the venues around the stage (design 4.5). */
export const SCENE_IDS = ['hall', 'christmas-plaza', 'island'] as const;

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
}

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
 * The look values of the sunlit small island at sea (design 4.5): warm golden-hour sunlight on the
 * orchestra and timber stage, luminous cerulean coastal sky fill, warm sunlit rim light, a faint
 * sunlit air beam, and clear coastal mist that opens cleanly to the horizon and sky.
 */
export const ISLAND_LOOK = {
  /** The deep coastal sea-blue clear color behind the island and ocean, in sRGB. */
  clearColor: '#12365d',
  /** The key spotlight: warm golden late-afternoon sunlight on the animals and stage. */
  keyColor: '#ffd496',
  /** The illuminance of the key light at its aim point, in lux. */
  keyIlluminance: 5.8,
  /** The warm sunlit sand and sky bounce from the two sides of the island. */
  sideColor: '#ffe8c9',
  /** The illuminance of each side light, in lux. */
  sideIlluminance: 0.72,
  /** The illuminance of each back-row light, in lux. */
  backRowIlluminance: 1.5,
  /**
   * The rim light behind the orchestra: warm golden-hour sunlight outlining the furry silhouettes
   * against the sparkling turquoise sea.
   */
  rimColor: '#ffe0a8',
  /** The illuminance of each rim light, in lux. */
  rimIlluminance: 5.6,
  /** The coastal fill: clear sunlit cerulean sky above and warm golden sand bounce below. */
  fillSky: '#3b79bc',
  /** The warm sunlit sand and oak terrace bounce from below. */
  fillGround: '#54422a',
  /** The intensity of the fill hemisphere light. */
  fillIntensity: 4.0,
  /** The warm golden color of the faint overhead sunlit air glow. */
  beamColor: '#ffe2ad',
  /**
   * The strength of the visible overhead beam relative to the concert hall: zero keeps the open
   * sea air and coastal sky completely free of indoor theater dust motes and shafts.
   */
  beamScale: 0,
  /** The deep coastal twilight marine mist color, in linear values. */
  hazeColor: [0.006, 0.018, 0.044] as const,
  /** The coastal mist density, for each stage side of distance. */
  hazeDensity: 0.013,
  /** The forward scatter of the coastal mist toward the golden sun. */
  hazeForward: 0.52,
  /** The share of mist that fades upward so the azure sky and clouds stay luminous. */
  hazeSkyFade: 0.96,
  /** The fallback environment color before the live island and ocean capture, in sRGB. */
  envRoom: '#1d4c7f',
  /** The warm golden horizon sun bounce around the fallback environment, in linear values. */
  envLamp: [8.8, 5.8, 2.5] as const,
  /** The bright coastal sky above in the fallback environment, in linear values. */
  envTop: [1.6, 2.8, 4.9] as const,
} as const;

/**
 * Gives the look values of a venue at call time, so that the look override of the dev server
 * reaches each constant of the concert hall, the Christmas plaza, and the sea island (design 4.5).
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
    };
  }

  const c = scene === 'island' ? ISLAND_LOOK : CHRISTMAS_LOOK;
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
  };
}
