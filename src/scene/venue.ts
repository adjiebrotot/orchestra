import { MathUtils } from 'three';

import type { Rgb } from '../models/mesh.ts';
import { PLAIN_VIEW } from '../shots/view.ts';
import type { VenueView } from '../shots/view.ts';
import { BEAM_LOOK } from './beam.ts';
import type { BeamPalette } from './beam.ts';
import { ENVIRONMENT } from './environment.ts';
import type { EnvironmentPalette } from './environment.ts';
import type { BackdropLens } from './focus.ts';
import { BACK_ROW_LIGHT, FILL, KEY_LIGHT, RIM_LIGHT, SIDE_LIGHT } from './lights.ts';
import type { StageLightPalette } from './lights.ts';
import { CLEAR_COLOR, POST_LOOK, ROOM_HAZE } from './post.ts';

/** The identifiers of the venues around the stage (design 4.5). */
export const SCENE_IDS = ['hall', 'christmas-plaza', 'christmas-town', 'sunny-island'] as const;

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
  /**
   * The factor of the floor gloss of the post effects (design 4.5, post effects): 1 for a stage
   * with a finish, which shows a soft reflection of the players. A stage of wood with no finish
   * takes 0, because dry wood shows no reflection.
   */
  readonly floorGloss: number;
  /**
   * The soft backdrop of Free mode (design 4.5, post effects), or `null` for a venue that is
   * sharp at each distance.
   */
  readonly backdrop: BackdropLens | null;
  /**
   * The part of the bloom that the final pass adds to the scene (design 4.5, post effects): the
   * value of {@link POST_LOOK} for a venue with no glow of its own.
   */
  readonly bloomStrength: number;
  /**
   * The part of all the light that the bloom keeps below its threshold (design 4.5, post
   * effects): the value of {@link POST_LOOK} for a venue with no glow of its own.
   */
  readonly bloomDiffusion: number;
  /**
   * The cold tint that the final pass adds to the dark parts of the image after the grade, for
   * each channel (design 4.5, post effects): none for a venue with no glow of its own.
   */
  readonly shadowTint: Rgb;
}

/**
 * The glow of a night venue: the start, the strength, and the veil of its bloom, and the cold
 * tint of its shadows (design 4.5).
 */
export interface VenueGlow {
  /** The linear brightness at which the bloom starts. */
  readonly bloomThreshold: number;
  /** The part of the bloom that the final pass adds to the scene. */
  readonly bloomStrength: number;
  /** The part of all the light that the bloom keeps below its threshold. */
  readonly bloomDiffusion: number;
  /** The tint that the final pass adds to the dark parts of the image, for each channel. */
  readonly shadowTint: Rgb;
}

/**
 * The glow of the Christmas town (design 4.5, post effects). The bloom is stronger than in the
 * hall, so that each warm window, lamp, and bulb of the square has a wide soft halo in the cold
 * night air. The diffusion is smaller, so that the veil over the dark parts of the snow stays as
 * it is in the hall. A threshold near the brightness of the lit snow made the whole square milky.
 * The shadow tint moves the dark parts of the snow and of the sky toward blue, so that the warm
 * light pools have a cold contrast.
 */
export const TOWN_GLOW = {
  bloomThreshold: 1.6,
  bloomStrength: 0.34,
  bloomDiffusion: 0.0055,
  shadowTint: [0.002, 0.008, 0.024],
} as const satisfies VenueGlow;

/** The shadow tint of a venue with no glow of its own: none. */
const NO_TINT: Rgb = [0, 0, 0];

/**
 * The default view of the Christmas town (design 4.5, camera), as in `town-target.webp`: 11° lower
 * than the plain view, at 1.03 times its distance, with a target 0.9 m higher. The players are in
 * the middle of the frame, the star of the great tree is near its top, and the front edge of the
 * stage is in its lower third. The tree, the cottages, and the market stalls frame the players.
 */
export const TOWN_VIEW: VenueView = { lower: 11 * MathUtils.DEG2RAD, zoom: 1.03, lift: 0.9 };

/**
 * The soft backdrop of the Christmas town in Free mode (design 4.5, post effects), as in
 * `town-target.webp`: the stage, the tree, and the two cottages behind it are sharp, and the far
 * cottages, the forest, and the hills are soft discs of light. The blur starts a little behind
 * the far corners of the stage.
 */
export const TOWN_BACKDROP: BackdropLens = { start: 0.85, scale: 0.03 };

/**
 * The default view of the sunny island (design 4.5, camera): 22.5° lower than the plain view, at
 * the same distance, with a target 0.75 m higher. This low view follows `island-target.webp`: the
 * horizon is at a quarter of the frame, so the sky, the far island, the boats, the house, and the
 * pier show behind the players, and the plants beside the boardwalk frame the stage.
 */
export const ISLAND_VIEW: VenueView = { lower: 22.5 * MathUtils.DEG2RAD, zoom: 1, lift: 0.75 };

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
 * The look values of the Christmas town at a warm winter dusk (design 4.5), as in
 * `town-target.webp`: amber stage light and a warm gold rim from the great tree behind the
 * orchestra, a soft violet light from the sides and the sky, and a violet mist that makes the far
 * land a soft blue violet. The cold blue stays in the far land alone, as a contrast to the warm
 * square.
 */
export const TOWN_LOOK = {
  /** The deep blue violet behind the town, in sRGB. */
  clearColor: '#0b0a1e',
  /** The key spotlight: amber light on the animals and the stage. */
  keyColor: '#ffb86e',
  /** The illuminance of the key light at its aim point, in lux. */
  keyIlluminance: 6,
  /** The cross lights: the soft violet light of the dusk sky from the two sides. */
  sideColor: '#c9c2f0',
  /** The illuminance of each side light, in lux. */
  sideIlluminance: 0.65,
  /** The illuminance of each back-row light, in lux. */
  backRowIlluminance: 1.5,
  /** The rim light behind the orchestra: the warm gold of the lights of the great tree. */
  rimColor: '#ffc684',
  /** The illuminance of each rim light, in lux. */
  rimIlluminance: 6.2,
  /** The fill: the violet dusk sky above. */
  fillSky: '#3a3060',
  /** The warm bounce from the lit stage and the snow below. */
  fillGround: '#5a3a22',
  /**
   * The intensity of the fill hemisphere light. A stronger fill of the sky made the amber light of
   * the stage gray.
   */
  fillIntensity: 2.6,
  /** The warm color of the soft overhead glow cone. */
  beamColor: '#ffe0b0',
  /** The strength of the visible overhead beam relative to the concert hall. */
  beamScale: 0.12,
  /**
   * The color of the violet mist, in linear values: lighter than the sky at the horizon, so that
   * the far forest and the far hills are a soft blue violet behind the warm square.
   */
  hazeColor: [0.085, 0.075, 0.17] as const,
  /**
   * The mist density, for each meter of distance. The far plane of the town is far
   * ({@link TOWN_FAR}), so a much larger density hid the far land in the mist.
   */
  hazeDensity: 0.008,
  /** The forward scatter of the mist. */
  hazeForward: 0.4,
  /** The share of the mist that fades upward, so that the stars stay clear. */
  hazeSkyFade: 0.85,
  /** The fallback environment room color before the capture of the town, in sRGB. */
  envRoom: '#11122e',
  /** The warm lights around the fallback horizon, in linear values. */
  envLamp: [7, 4, 1.6] as const,
  /** The dusk sky above in the fallback environment, in linear values. */
  envTop: [0.8, 0.85, 1.7] as const,
} as const;

/**
 * The look values of the sunny island on a clear day (design 4.5): a warm white sun from the front
 * left as the key light, the blue sky as the fill and the cross lights, and a bright warm bounce
 * from the sand below. The beam of the hall does not show in daylight, and a thin blue haze keeps
 * the sky clear.
 */
export const ISLAND_LOOK = {
  /**
   * The pale sky behind the sky dome, in sRGB. Only the capture of the environment sees it, so it
   * gives the reflections of the stage a soft, nearly white sky light.
   */
  clearColor: '#d3e0ea',
  /** The key spotlight: the warm white sun. */
  keyColor: '#fff0dc',
  /** The illuminance of the key light at its aim point, in lux. */
  keyIlluminance: 6.6,
  /** The cross lights: the cool light of the blue sky from the two sides. */
  sideColor: '#dce9ff',
  /** The illuminance of each side light, in lux. */
  sideIlluminance: 0.9,
  /** The illuminance of each back-row light, in lux. */
  backRowIlluminance: 1.7,
  /** The rim light behind the orchestra: the bright light of the sky over the sea. */
  rimColor: '#f4f8ff',
  /** The illuminance of each rim light, in lux. */
  rimIlluminance: 3.5,
  /** The fill: the blue sky above. */
  fillSky: '#8db6ef',
  /** The warm bounce from the white sand below. */
  fillGround: '#cdb58e',
  /** The intensity of the fill hemisphere light. */
  fillIntensity: 1.6,
  /** The color of the beam, which does not show. */
  beamColor: '#ffffff',
  /** The strength of the visible overhead beam relative to the concert hall: none in daylight. */
  beamScale: 0,
  /** The color of the thin blue haze of the air, in linear values. */
  hazeColor: [0.55, 0.8, 1.3] as const,
  /** The haze density, for each stage side of distance. */
  hazeDensity: 0.0015,
  /** The forward scatter of the haze. */
  hazeForward: 0.2,
  /** The share of the haze that fades upward, so that the sky stays clear. */
  hazeSkyFade: 1,
  /** The fallback environment sky color before the capture of the island, in sRGB. */
  envRoom: '#7fb3e8',
  /** The bright sand and sea around the fallback horizon, in linear values. */
  envLamp: [3, 2.7, 2.2] as const,
  /** The sun above in the fallback environment, in linear values. */
  envTop: [8, 7.2, 6] as const,
} as const;

/**
 * The values of a venue that an open place in daylight changes (design 4.5): the bloom, the far
 * plane, the vignette, and the floor gloss.
 */
type DaylightValues = Pick<VenueLook, 'bloomThreshold' | 'far' | 'vignette' | 'floorGloss'>;

/**
 * The bloom, the far plane, the vignette, and the floor gloss of the sunny island in daylight
 * (design 4.5).
 */
export const ISLAND_DAYLIGHT = {
  /**
   * The linear brightness at which the bloom starts: only the clouds, the foam, and the glints of
   * the sun glow. With the threshold of the hall, the sky and the sand made a milky veil.
   */
  bloomThreshold: 4.5,
  /** The smallest far plane of the camera, in meters: past the boats and the far shore. */
  far: 320,
  /** The factor of the vignette: a light vignette, so that the sky stays clear blue. */
  vignette: 0.4,
  /**
   * The factor of the floor gloss: none. The boards of the deck are dry wood with no finish, as the
   * planks of a pier. With the gloss of the hall, each player in the sun had a pale reflection on
   * the boards, and the deck looked wet.
   */
  floorGloss: 0,
} as const satisfies DaylightValues;

/**
 * The smallest far plane of the camera of the Christmas town, in meters (design 4.5, camera): past
 * the hills, the forest, and the far cottages around the town. With the far plane of the hall, the
 * parts past it had one depth, and a far cottage showed its back walls through its front.
 */
export const TOWN_FAR = 220;

/**
 * Gives the values of a venue at night, at call time: the bloom of the concert hall, a far plane
 * that follows the distance to the target alone, the full vignette, and the full floor gloss.
 *
 * @param far The smallest far plane of the venue, in meters, or 0 for none.
 * @returns The values.
 */
function nightValues(far = 0): DaylightValues {
  return { bloomThreshold: POST_LOOK.bloomThreshold, far, vignette: 1, floorGloss: 1 };
}

/**
 * The look values, the default view, the daylight values, and the glow of each venue other than
 * the hall.
 */
const VENUES = {
  'christmas-plaza': {
    look: CHRISTMAS_LOOK,
    view: PLAIN_VIEW,
    daylight: null,
    backdrop: null,
    glow: null,
  },
  'christmas-town': {
    look: TOWN_LOOK,
    view: TOWN_VIEW,
    daylight: null,
    backdrop: TOWN_BACKDROP,
    glow: TOWN_GLOW,
  },
  'sunny-island': {
    look: ISLAND_LOOK,
    view: ISLAND_VIEW,
    daylight: ISLAND_DAYLIGHT,
    backdrop: null,
    glow: null,
  },
} as const;

/**
 * Gives the look values of a venue at call time, so that the look override of the dev server
 * reaches each constant of the concert hall, the Christmas plaza, the Christmas town, and the
 * sunny island (design 4.5).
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
      backdrop: null,
      bloomStrength: POST_LOOK.bloomStrength,
      bloomDiffusion: POST_LOOK.diffusion,
      shadowTint: NO_TINT,
    };
  }

  const { look: c, view, daylight, backdrop, glow } = VENUES[scene];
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
    ...values,
    bloomThreshold: glow?.bloomThreshold ?? values.bloomThreshold,
    bloomStrength: glow?.bloomStrength ?? POST_LOOK.bloomStrength,
    bloomDiffusion: glow?.bloomDiffusion ?? POST_LOOK.diffusion,
    shadowTint: glow?.shadowTint ?? NO_TINT,
    backdrop,
  };
}
