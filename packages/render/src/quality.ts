/**
 * A quality tier of the renderer (design 2.6). `medium-125` and `medium-100` are the steps of the
 * automatic tier between the medium and the low tier: the medium tier with the largest pixel ratio
 * 1.25 and 1.0. The setting "Quality" has no button for them. The automatic tier never takes
 * `studio`, which is for a 4K screen, a 4K video, and a still.
 */
export type QualityTier = 'studio' | 'high' | 'medium' | 'medium-125' | 'medium-100' | 'low';

/** MSAA is on in all tiers. */
interface TierSettings {
  /** In texels. */
  readonly shadowMapSize: number;
  /**
   * The blur radius of the `PCFShadowMap` filter, in texels. three.js r186 replaces
   * `PCFSoftShadowMap` with `PCFShadowMap`, so a larger radius makes the soft shadows of the high
   * tier.
   */
  readonly shadowRadius: number;
  readonly maxPixelRatio: number;
  /**
   * The number of levels of the bloom, from half size down, for an image that is 1080 pixels high
   * (`bloomLevelsAt()` of `post.ts`). 0 turns the bloom off.
   */
  readonly bloomLevels: number;
  /** The number of samples of the depth of field for each pixel. 0 turns it off. */
  readonly blurSamples: number;
  readonly motes: number;
  readonly beamSamples: number;
  /**
   * The number of samples of the contact shade for each pixel of the surface pass (`CONTACT_SHADE`
   * of `surface.ts`). 0 turns it off.
   */
  readonly contactSamples: number;
  /**
   * The size of the surface pass: 1 for half the size of the canvas, 2 for a quarter. A quarter
   * reads the depth for a quarter of the pixels of the half size.
   */
  readonly surfaceLevel: 1 | 2;
  /** True for the floor gloss of the surface pass (`FLOOR_GLOSS` of `surface.ts`). */
  readonly floorGloss: boolean;
  /**
   * The scale of the side of each color map and normal map of a body on the GPU
   * (`body-texture.ts`): 1 for the size of the file, 0.5 for half the side and a quarter of the
   * memory.
   */
  readonly bodyMapScale: 1 | 0.5;
  /**
   * The size at which a player shows its fine body (`fine-bodies.ts`), in pixels for each meter.
   * `Infinity` keeps the coarse bodies and builds no fine ones.
   */
  readonly fineBodyPixels: number;
  /** True for the fine strands of the coats in a close view (`fur-strands.ts`). */
  readonly fineStrands: boolean;
}

const MEDIUM_TIER = {
  shadowMapSize: 1024,
  shadowRadius: 1,
  maxPixelRatio: 1.5,
  bloomLevels: 5,
  blurSamples: 16,
  motes: 70,
  beamSamples: 3,
  contactSamples: 6,
  surfaceLevel: 2,
  floorGloss: false,
  bodyMapScale: 0.5,
  fineBodyPixels: Infinity,
  fineStrands: false,
} as const satisfies TierSettings;

/**
 * The values of each tier (design 2.6). The low tier keeps the final pass of the post effects
 * (the tone mapping, the color grade, the vignette, and the grain), because it costs one sample
 * for each pixel. It drops the bloom, the depth of field, and the dust motes.
 * The high tier has the surface pass of the contact shade and the floor gloss at half size. The
 * medium tier has only a cheap contact shade, at a quarter size with fewer samples, so that a
 * phone does not look flat. The floor gloss traces a ray for each floor pixel, so it stays on the
 * high tier. The medium and the low tiers load the body maps at half size: the maps of a large
 * cast at full size can take so much GPU memory that a phone loses the WebGL context, and a head
 * of a close shot on a phone is small, so half size is enough.
 * No tier has the shadows of the side lights: they cost GPU time in each frame, and they changed
 * only small shadows on the players.
 * The steps `medium-125` and `medium-100` lower only the pixel ratio of the medium tier, because
 * the pixel count is a smooth lever, and the post effects make the look of the film.
 */
export const TIER_SETTINGS = {
  studio: {
    shadowMapSize: 4096,
    shadowRadius: 8,
    // A 4K screen has the ratio 1.5 to 2.
    maxPixelRatio: 2,
    bloomLevels: 6,
    blurSamples: 64,
    motes: 140,
    beamSamples: 6,
    contactSamples: 16,
    surfaceLevel: 1,
    floorGloss: true,
    bodyMapScale: 1,
    fineBodyPixels: 220,
    fineStrands: true,
  },
  high: {
    shadowMapSize: 2048,
    // 5 in place of 3: with 3, the shadow of an arm on the white trunk of the rabbit shows black
    // wedges with the steps of the map.
    shadowRadius: 5,
    // 1.5 in place of 2: the GPU time grows with the pixels, and 2 cost about 2.8 ms more of each
    // frame of `perf-60.mid` on a Retina screen (design 9.7). The image is a little softer.
    maxPixelRatio: 1.5,
    bloomLevels: 6,
    blurSamples: 32,
    motes: 140,
    beamSamples: 4,
    contactSamples: 10,
    surfaceLevel: 1,
    floorGloss: true,
    bodyMapScale: 1,
    // At this size, the corners of the coarse outline of an arm stand half a pixel off its curve.
    fineBodyPixels: 300,
    fineStrands: true,
  },
  medium: MEDIUM_TIER,
  'medium-125': { ...MEDIUM_TIER, maxPixelRatio: 1.25 },
  'medium-100': { ...MEDIUM_TIER, maxPixelRatio: 1 },
  low: {
    shadowMapSize: 512,
    shadowRadius: 1,
    maxPixelRatio: 1,
    bloomLevels: 0,
    blurSamples: 0,
    motes: 0,
    beamSamples: 2,
    contactSamples: 0,
    surfaceLevel: 1,
    floorGloss: false,
    bodyMapScale: 0.5,
    fineBodyPixels: Infinity,
    fineStrands: false,
  },
} as const satisfies Readonly<Record<QualityTier, TierSettings>>;

/** In CSS pixels (design 2.6). */
const SMALL_SCREEN_SIDE = 600;

/**
 * Selects the tier at start from the device (design 2.6). `viewportWidth` and `viewportHeight`
 * are in CSS pixels.
 */
export function startTier(
  coarsePointer: boolean,
  viewportWidth: number,
  viewportHeight: number,
): QualityTier {
  if (coarsePointer || Math.min(viewportWidth, viewportHeight) < SMALL_SCREEN_SIDE) {
    return 'medium';
  }
  return 'high';
}

export interface DeviceSource {
  readonly innerWidth: number;
  readonly innerHeight: number;
  matchMedia(query: string): { readonly matches: boolean };
}

/**
 * Selects the tier at start from a window (design 2.6). A laptop with a touch screen has a fine
 * primary pointer, so `(pointer: coarse)` starts it at the high tier.
 */
export function startTierOf(source: DeviceSource): QualityTier {
  const coarse = source.matchMedia('(pointer: coarse)').matches;
  return startTier(coarse, source.innerWidth, source.innerHeight);
}

export function tierPixelRatio(tier: QualityTier, devicePixelRatio: number): number {
  return Math.min(devicePixelRatio, TIER_SETTINGS[tier].maxPixelRatio);
}
