import { MathUtils } from 'three';

import { rowLamps } from '@pawchestra/core/models/beam.ts';
import type { LampSet } from '@pawchestra/core/models/beam.ts';
import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { ShotRoom } from '@pawchestra/core/shots/room.ts';
import type { VenueView } from '@pawchestra/core/shots/view.ts';
import { BEAM_LOOK } from './beam.ts';
import type { BeamPalette } from './beam.ts';
import { ENVIRONMENT } from './environment.ts';
import type { EnvironmentPalette } from './environment.ts';
import type { BackdropLens } from '@pawchestra/core/lens/focus.ts';
import { BACK_ROW_LIGHT, FILL, KEY_LIGHT, RIM_LIGHT, SIDE_LIGHT } from './lights.ts';
import type { StageLightPalette } from './lights.ts';
import { LAMP_POOL } from './light-pool.ts';
import { CLEAR_COLOR, POST_LOOK } from './post.ts';
import { HALL_FINISH, HALL_WOOD, hallRoom } from './hall.ts';
import { hallCameraRoom } from './hall-interior.ts';
import { slotLamps } from './hall-slots.ts';
import { STAGE_BAKE } from './stage-bake.ts';

/** The identifiers of the venues around the stage (design 4.5). */
export const SCENE_IDS = ['hall', 'christmas-town', 'sunny-island'] as const;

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
interface VenueHaze {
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
  /**
   * The heights of the fade of the haze, in meters: no haze below the first height, and the full
   * density above the second (`HazeFrame.height`), or `null` for an even density.
   */
  readonly height: readonly [number, number] | null;
  /**
   * The longest path of the haze, in stage sides (`HazeFrame.reach`), or `null` for no limit. A
   * long view down the room then gets no thicker veil than the far end of a short view.
   */
  readonly reach: number | null;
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
   * The factor of the contact shade of the post effects (design 4.5): 1 for most venues. The hall
   * takes more, because its feet and its chairs need a visible soft shade on the polished boards.
   */
  readonly contactShade: number;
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
  /**
   * The strength of the toe that the final pass adds after the grade (design 4.5, post effects):
   * 0 for a venue with no toe of its own.
   */
  readonly toe: number;
  /**
   * The darkest display value of each channel that the final pass keeps (design 4.5, post
   * effects): [0, 0, 0] for a venue with no floor of its own.
   */
  readonly black: Rgb;
  /** The size of the film grain, in display values. */
  readonly grain: number;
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
  /** The strength of the toe that the final pass adds after the grade. */
  readonly toe: number;
  /** The darkest display value of each channel that the final pass keeps. */
  readonly black: Rgb;
  /** The size of the film grain, in display values. */
  readonly grain: number;
}

/**
 * The glow of the Christmas town (design 4.5, post effects). The bloom is stronger than in the
 * hall, so that each warm window, lamp, and bulb of the square has a wide soft halo in the cold
 * night air. The diffusion is smaller, so that the veil over the dark parts of the snow stays as
 * it is in the hall. A threshold near the brightness of the lit snow made the whole square milky.
 * The shadow tint moves the dark parts of the snow and of the sky toward blue, so that the warm
 * light pools have a cold contrast. The toe makes the deep shadows of the night deeper, as in the
 * hall, and the lit square keeps its values. With no toe, the dark roofs and hills were a flat
 * gray violet beside the rich dark frames of the hall.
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

/** The shadow tint of a venue with no glow of its own: none. */
const NO_TINT: Rgb = [0, 0, 0];

/**
 * The air of the concert hall in the final pass (design 4.5, light and render). Fine dust and the
 * warmth of the room hold a thin haze in the upper volume, lit by the lamps. It gives the upper
 * wall, the organ, the far boxes, and the back of the room a faint aerial depth: their darks lift
 * a little, and they stay crisp.
 * The haze starts behind the subject and fades out toward the floor, so no veil lies over the
 * stage, the players, or the stalls. The bloom keeps only a small part of all light below its
 * threshold.
 */
export const HALL_AIR = {
  /**
   * The density of the room haze for each stage side of distance, above the fade. The light of the
   * haze covers at most 1 - exp(-hazeDensity * hazeReach) of a far pixel: about 22%. At 1 (39%),
   * the darks of the upper wall lifted by about 8 of 255, and the veil over the organ and the
   * boxes made the hall soft. At 0.18, the lift was about 1 of 255, and the haze did not show.
   */
  hazeDensity: 0.5,
  /**
   * The light of the haze in all directions, in linear values, before the phase: a warm brown
   * with the hue of the wood of the hall, so that a dark red wall keeps its hue in the haze.
   */
  hazeColor: [0.28, 0.15, 0.076],
  /**
   * The g of the Henyey-Greenstein phase. The lamps of the hall light the air from all sides, so
   * the haze scatters less forward than the default room haze (`ROOM_HAZE` of `scene/post.ts`),
   * and a reverse shot toward the house also sees it.
   */
  hazeForward: 0.15,
  /**
   * The heights of the fade of the haze above the stage top, in meters: no haze below the first,
   * above the heads of the players, and the full density above the second, at the boxes.
   */
  hazeHeight: [2, 8],
  /**
   * The longest path of the haze, in stage sides. The wall behind the stage of the default view is
   * about this far behind the subject. A reverse shot looks about two stage sides down the room,
   * and without the limit the haze hid the upper balconies.
   */
  hazeReach: 0.5,
  /** The part of all the light that the bloom keeps below its threshold. */
  diffusion: 0.004,
  /**
   * The warm tint that the final pass adds to the dark parts of the image, for each channel. The
   * shadows of the hall are a deep brown and burgundy, and never gray or pale beige.
   */
  shadowTint: [0.014, 0.004, 0.003],
  /** The strength of the toe of the hall: the deep shadows go deeper, and the lights stay. */
  toe: 0.35,
  /**
   * The darkest value of the picture of the hall, in display values: a deep warm brown, about
   * sRGB 23, 13, 7. The letterbox bars stay black. No part of the hall is pure black.
   */
  black: [0.09, 0.05, 0.028],
} as const;

/**
 * The default view of each venue (design 4.5, camera): 11° lower than the plain view, at 1.03
 * times its distance, with a target 0.9 m higher. All venues use this one view, so that a change
 * of the venue keeps the camera. The view comes from `town-target.webp`: the players are in the
 * middle of the frame, the front edge of the stage is in its lower third, and the venue shows
 * around and behind the stage.
 */
export const VENUE_VIEW: VenueView = { lower: 11 * MathUtils.DEG2RAD, zoom: 1.03, lift: 0.9 };

/**
 * The soft backdrop of the Christmas town in Free mode (design 4.5, post effects), as in
 * `town-target.webp`: the stage, the tree, and the two cottages behind it are sharp, and the far
 * cottages, the forest, and the hills are soft discs of light. The blur starts a little behind
 * the far corners of the stage.
 */
export const TOWN_BACKDROP: BackdropLens = { start: 0.85, scale: 0.03 };

/**
 * The look values of the Christmas town at a warm winter dusk (design 4.5), as in
 * `town-target.webp`: amber stage light and a warm gold rim from the great tree behind the
 * orchestra, a soft violet light from the sides and the sky, and a deep blue mist that makes the
 * far land a soft night blue. The cold blue stays in the far land alone, as a contrast to the warm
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
   * The color of the night mist, in linear values: a deep blue near the sky at the horizon, so
   * that the far forest and the far hills are a soft night blue behind the warm square. A lighter
   * violet mist put a milky veil over the roofs and the hills behind the square.
   */
  hazeColor: [0.035, 0.04, 0.11] as const,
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
const ISLAND_LOOK = {
  /**
   * The pale sky behind the sky dome, in sRGB. Only the capture of the environment sees it, so it
   * gives the reflections of the stage a soft, nearly white sky light.
   */
  clearColor: '#d3e0ea',
  /** The key spotlight: the warm sun, with the tint of `SUN.light` of `scene/island-mesh.ts`. */
  keyColor: '#ffebcc',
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
  /**
   * The haze density, for each stage side of distance. The sea at the far plane
   * ({@link ISLAND_DAYLIGHT}) gets about 1.6% of the light of the haze, and the top edge of the
   * default view about 0.7%. At 0.0015, the far plane got about 3%, and the user wanted a crisper
   * island.
   */
  hazeDensity: 0.00075,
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
type DaylightValues = Pick<
  VenueLook,
  'bloomThreshold' | 'far' | 'vignette' | 'floorGloss' | 'contactShade'
>;

/**
 * The bloom, the far plane, the vignette, and the floor gloss of the sunny island in daylight
 * (design 4.5).
 */
const ISLAND_DAYLIGHT = {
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
  /** The factor of the contact shade: the default. */
  contactShade: 1,
} as const satisfies DaylightValues;

/**
 * The smallest far plane of the camera of the Christmas town, in meters (design 4.5, camera): past
 * the hills, the forest, and the far cottages around the town. With the far plane of the hall, the
 * parts past it had one depth, and a far cottage showed its back walls through its front.
 */
const TOWN_FAR = 220;

/**
 * Gives the values of a venue at night, at call time: the bloom of the concert hall, a far plane
 * that follows the distance to the target alone, the full vignette, and the full floor gloss.
 *
 * @param far The smallest far plane of the venue, in meters, or 0 for none.
 * @returns The values.
 */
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
 * The look values, the default view, the daylight values, and the glow of each venue other than
 * the hall.
 */
const VENUES = {
  'christmas-town': {
    look: TOWN_LOOK,
    view: VENUE_VIEW,
    daylight: null,
    backdrop: TOWN_BACKDROP,
    glow: TOWN_GLOW,
  },
  'sunny-island': {
    look: ISLAND_LOOK,
    view: VENUE_VIEW,
    daylight: ISLAND_DAYLIGHT,
    backdrop: null,
    glow: null,
  },
} as const;

/**
 * Gives the lamps of a venue: the places and the cones of its visible beams (design 4.5). The hall
 * hangs them in slots of the ceiling. Each other venue has the row of `LAMP_RIG` over the stage.
 *
 * @param scene The venue.
 * @param stageSide The stage side `S`, in meters.
 * @returns The lamps.
 */
export function lampsOf(scene: SceneId, stageSide: number): LampSet {
  return scene === 'hall' ? slotLamps(hallRoom(stageSide), stageSide) : rowLamps(stageSide);
}

/**
 * Gives the free space of the film camera of a venue (design 5.6). The concert hall has walls, so
 * the shots of Cinematic mode stand inside it. The town and the island have no walls.
 *
 * @param scene The venue.
 * @param stageSide The stage side `S`, in meters.
 * @returns The free space, or `null` for a venue with no walls.
 */
export function cameraRoomOf(scene: SceneId, stageSide: number): ShotRoom | null {
  return scene === 'hall' ? hallCameraRoom(stageSide) : null;
}

/**
 * Gives the look values of a venue at call time, so that the look override of the dev server
 * reaches each constant of the concert hall, the Christmas town, and the sunny island (design 4.5).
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
        rimFloor: RIM_LIGHT.floor,
        lampPool: LAMP_POOL.level,
        keyContact: STAGE_BAKE.keyContact,
        stageTint: HALL_WOOD.stageTint,
        stepTone: HALL_WOOD.stepTone,
        fillSky: FILL.sky,
        fillGround: FILL.ground,
        fillIntensity: FILL.intensity,
      },
      beam: {
        color: BEAM_LOOK.ceiling.color,
        strengthScale: 1,
        floorFade: BEAM_LOOK.floorFade,
        growth: BEAM_LOOK.ceiling,
      },
      haze: {
        color: HALL_AIR.hazeColor,
        density: HALL_AIR.hazeDensity,
        forward: HALL_AIR.hazeForward,
        skyFade: 0,
        height: HALL_AIR.hazeHeight,
        reach: HALL_AIR.hazeReach,
      },
      environment: ENVIRONMENT,
      view: VENUE_VIEW,
      ...nightValues(),
      floorGloss: HALL_FINISH.floorGloss,
      contactShade: HALL_FINISH.contactShade,
      backdrop: null,
      bloomStrength: POST_LOOK.bloomStrength,
      bloomDiffusion: HALL_AIR.diffusion,
      shadowTint: HALL_AIR.shadowTint,
      toe: HALL_AIR.toe,
      black: HALL_AIR.black,
      grain: POST_LOOK.grain,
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
    view,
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
