import { MathUtils } from 'three';
import type { Vec3 } from '../models/tuples.ts';
import { smoothstep } from '../math.ts';
import type { ShotKind } from './types.ts';

/** The vertical field of view of the camera, in degrees (design 4.5, camera). */
export const FIELD_OF_VIEW = 30;

/**
 * The aspect of the frame of Cinematic mode (design 2.5, 5.6): 21:9, as a film. The app shows this
 * frame with black bars, and the shot planner tests its cameras at this aspect.
 */
export const CINEMA_ASPECT = 21 / 9;

/** In meters. */
export const NEAR = 0.1;

/**
 * The elevation of the default view (design 4.5, camera): 29° above {@link DEFAULT_TARGET}. The
 * view of 33° followed `orchestra-latest.png`: that image shows the full stage from the back heads
 * at 0.145 of its height down to the front edge, and the depth of the orchestra in the image is
 * 0.68 of its width. This view is 4° lower than 33°, a slightly lower camera. The lower camera of
 * `mockup.png` gives 25° (0.55).
 */
export const DEFAULT_ELEVATION = 29 * MathUtils.DEG2RAD;

/**
 * The target of the default view and of the wide shots (design 4.5, camera; 5.6): the point that
 * they look at and turn around: 0.25 m below the stage top and 0.7 m behind the stage center. The
 * target behind the center puts the podium near the bottom of the frame, as in
 * `orchestra-latest.png`. With the target on the stage top and the camera 24° high, the lit rim
 * of the hall stood behind the logo, and a lamp glow touched the play button of a short screen
 * (844 × 390). At 33°, a target from 0.15 to 0.35 m below the stage top and from 0.5 to 0.8 m
 * behind the center passes these tests.
 */
export const DEFAULT_TARGET: Vec3 = [0, -0.25, -0.7];

/**
 * The azimuth of the default view: 0, on the audience axis, as view 01 of `scene.png` (design
 * 4.5, camera).
 */
export const DEFAULT_AZIMUTH = 0;

/**
 * The default distance for a viewport that is as wide as it is tall, in stage sides. It is the
 * unit of the wide and high shots, of the planner, and of the beam fade of Free mode. The default
 * view stands nearer: see {@link LANDSCAPE_RULE}.
 */
const DEFAULT_DISTANCE_IN_SIDES = 3.3;

/**
 * The landscape rule of the wide views (design 4.5, camera). The view follows `mockup.png`: the
 * stage fills the free area left of the open drawer. Thus the default view stands at a part of the
 * default distance. On a narrower landscape viewport, the camera moves back with the width, so
 * that the orchestra keeps its part of the width.
 */
const LANDSCAPE_RULE = {
  /**
   * The part of the default distance at this aspect and wider. It was 0.56 with the lower view of
   * 25°. At 33°, 0.56 put the players of K. 525 from 0.00 to 0.98 of the free area.
   */
  zoom: 0.58,
  /** The aspect from which the zoom is constant: a desktop of 1440 × 900. */
  fullAspect: 1.6,
} as const;

/**
 * Calculates the zoom of the landscape rule (design 4.5, camera): 0.58 at the aspect 1.6 and
 * wider, up to 0.928 at the aspect 1 and below.
 */
export function landscapeZoom(aspect: number): number {
  const rule = LANDSCAPE_RULE;
  return Math.min(1, rule.zoom * Math.max(1, rule.fullAspect / Math.max(1, aspect)));
}

/** The view offset: half of the bar height, in CSS pixels (design 4.5, camera; 2.8). */
export const VIEW_OFFSET_Y = 34;

/** The orbit limits of the elevation, in radians (design 4.5, camera). */
export const ELEVATION_LIMITS = [10 * MathUtils.DEG2RAD, 80 * MathUtils.DEG2RAD] as const;

/**
 * The lowest near orbit limit of the distance in Free mode, in meters (design 2.5, 4.5). A close
 * shot is about 4 m from its target, so a limit of half the default distance pulled the camera
 * back at the first update of the controls. While the orbit target moves to the stage center
 * after a shot, this limit applies. Then {@link orbitMinDistance} applies.
 */
export const MIN_DISTANCE = 2;

/**
 * The space between the camera of Free mode and the box of the stage and the players, in meters
 * (design 2.5, 4.5). A zoom stops at this space, so that no player comes nearer to the camera. With
 * a limit of 2 m from the stage center, a zoom put the camera among the players and in the head of
 * the conductor, and the depth of field blurred all of them.
 */
export const ORBIT_CLEARANCE = 1;

/**
 * Calculates the near orbit limit of Free mode in one direction (design 2.5, 4.5): the distance
 * from `target` at which the camera leaves the box of the stage and the players (with
 * {@link ORBIT_CLEARANCE} on each side and on the top). `direction` is a unit vector from the
 * target to the camera, and `stageSide`, `playersTop`, and the result are in meters.
 */
export function orbitMinDistance(
  target: Vec3,
  direction: Vec3,
  stageSide: number,
  playersTop: number,
): number {
  const half = stageSide / 2 + ORBIT_CLEARANCE;
  const top = playersTop + ORBIT_CLEARANCE;
  const highs = [half, top, half];
  const lows = [-half, -Infinity, -half];

  let exit = Infinity;
  for (let k = 0; k < 3; k++) {
    const d = direction[k] ?? 0;
    const from = target[k] ?? 0;
    if (d > 0) {
      exit = Math.min(exit, ((highs[k] ?? 0) - from) / d);
    } else if (d < 0) {
      exit = Math.min(exit, ((lows[k] ?? 0) - from) / d);
    }
  }

  return Math.max(MIN_DISTANCE, Number.isFinite(exit) ? exit : MIN_DISTANCE);
}

/** The far orbit limit of the distance in Free mode, as a factor of the default distance. */
export const MAX_DISTANCE_FACTOR = 2;

interface DefaultView {
  /** The point that the camera looks at: {@link DEFAULT_TARGET}, with the lift of the venue. */
  readonly target: Vec3;
  readonly position: Vec3;
  readonly distance: number;
}

/**
 * Calculates the default distance before the portrait rule (design 4.5, camera): the unit of the
 * wide and high shots, the beam fade of Free mode, and the planner. `stageSide` is in meters.
 */
export function defaultDistance(stageSide: number, aspect: number): number {
  return DEFAULT_DISTANCE_IN_SIDES * stageSide * Math.max(1, 1 / aspect);
}

/**
 * The portrait rule of the wide views (design 4.5, camera). A portrait viewport has a lower and
 * more frontal camera, so that the orchestra fills more of a tall screen, and the stage corners
 * can leave the frame.
 */
export const PORTRAIT_RULE = {
  /** The rule applies in full at this aspect and below, and not at all at the aspect 1. */
  fullAspect: 0.6,
  /** The part of the azimuth that the full rule removes. */
  frontal: 0.8,
  /** The elevation that the full rule removes, in radians: 4°. */
  lower: 4 * MathUtils.DEG2RAD,
  /** The factor of the distance of the full rule. */
  nearer: 0.68,
} as const;

/**
 * Gives a smoothstep from 0 at the aspect 1 to 1 at the aspect 0.6, so a turn of the screen or a
 * resize changes the view with no jump.
 */
export function portraitShare(aspect: number): number {
  return smoothstep((1 - aspect) / (1 - PORTRAIT_RULE.fullAspect));
}

interface WideAngles {
  /** Radians around y, from +z (the audience) to +x. */
  readonly azimuth: number;
  /** Radians above the stage plane. */
  readonly elevation: number;
  /** A factor of the default distance. */
  readonly zoom: number;
}

/**
 * Applies the landscape rule and the portrait rule to a wide view (design 4.5, camera; 5.6). The
 * zoom of a wide variant fits the players of its angle in a landscape view, so the portrait rule
 * removes `variantZoom` and keeps the move of the shot. `azimuth` and `elevation` are in radians,
 * and `zoom` is a factor of the default distance.
 */
export function wideView(
  azimuth: number,
  elevation: number,
  zoom: number,
  variantZoom: number,
  aspect: number,
): WideAngles {
  const p = portraitShare(aspect);
  const rule = PORTRAIT_RULE;
  const landscape = landscapeZoom(aspect);
  const portrait = rule.nearer / variantZoom;
  return {
    azimuth: azimuth * (1 - rule.frontal * p),
    elevation: elevation - rule.lower * p,
    zoom: zoom * (landscape + (portrait - landscape) * p),
  };
}

/**
 * The change of the default view of Free mode for one venue (design 4.5, camera): a lower and
 * farther camera shows more of a venue around the stage, such as the houses of the Christmas town.
 * The change fades out with the portrait rule.
 */
export interface VenueView {
  /** The angle that the camera goes down from {@link DEFAULT_ELEVATION}, in radians. */
  readonly lower: number;
  /** A factor of the default distance. */
  readonly zoom: number;
  /** The height that the target goes up from {@link DEFAULT_TARGET}, in meters. */
  readonly lift: number;
}

export const PLAIN_VIEW: VenueView = { lower: 0, zoom: 1, lift: 0 };

/**
 * Gives the lowest elevation of the orbit of Free mode in radians (design 4.5, camera), so the
 * controls keep a default view that is lower than {@link ELEVATION_LIMITS}.
 */
export function lowestElevation(venue: VenueView): number {
  return Math.min(ELEVATION_LIMITS[0], DEFAULT_ELEVATION - venue.lower);
}

/**
 * Calculates the default view (design 4.5, camera; view 01 of `scene.png`). `stageSide` is in
 * meters.
 */
export function defaultView(
  stageSide: number,
  width: number,
  height: number,
  venue: VenueView = PLAIN_VIEW,
): DefaultView {
  const aspect = width / height;
  // A portrait viewport already shows the venue above the stage, so the change of the venue
  // fades out with the portrait rule.
  const share = 1 - portraitShare(aspect);
  const angles = wideView(
    DEFAULT_AZIMUTH,
    DEFAULT_ELEVATION - venue.lower * share,
    1 + (venue.zoom - 1) * share,
    1,
    aspect,
  );
  const distance = defaultDistance(stageSide, aspect) * angles.zoom;
  const flat = Math.cos(angles.elevation) * distance;
  const [x, low, z] = DEFAULT_TARGET;
  const y = low + venue.lift * share;
  return {
    target: [x, y, z],
    position: [
      x + Math.sin(angles.azimuth) * flat,
      y + Math.sin(angles.elevation) * distance,
      z + Math.cos(angles.azimuth) * flat,
    ],
    distance,
  };
}

/**
 * Adds `3 × stageSide` to `distance`, in meters, so that a full zoom-out still shows the stage
 * (design 4.5, camera).
 */
export function farPlane(distance: number, stageSide: number): number {
  return distance + 3 * stageSide;
}

/**
 * The largest growth of the vertical field of view of a shot in a frame that is narrower than
 * 21:9, for each kind of shot (design 2.5, render): the factor of the tangent of the half angle.
 * The open matte keeps the horizontal angle of the 21:9 shot, but in a vertical video of 9:16 it
 * needs a factor of 4.15: the field of view became 96°, and the orchestra of a wide shot filled
 * about a tenth of the height, between a large hall and a dark floor. A wide shot shows the stage
 * in about the middle quarter of its 21:9 width, so a wide and a high shot keep about the middle
 * half of the width of a 9:16 frame and all the width of a 4:5 frame. A close shot grows less and
 * keeps the middle of its width, where `thirdShareOf()` puts its subject. Each factor is at least
 * 1.31, the factor of a 16:9 video, so a 16:9 video keeps the full width of each shot.
 */
export const MATTE_GROW = {
  wide: 2.2,
  high: 2.2,
  // The conductor shot frames the bear and the podium.
  conductor: 1.7,
  // A side shot shows a large part of the orchestra.
  side: 2.6,
  section: 2.1,
  solo: 1.6,
  insert: 1.5,
} as const satisfies Record<ShotKind, number>;

/**
 * The vertical frame of a render for a phone (design 2.5, render). A close shot puts its subject
 * on a third line of the 21:9 frame, but a vertical frame keeps only the middle of the width
 * (`MATTE_GROW`), so a subject on a third line stood at the edge or out of the frame. A frame
 * narrower than this aspect thus puts the subject in the middle of its width. The eyes keep the
 * upper third line.
 */
export const VERTICAL_FRAME = {
  /** The widest aspect of a vertical frame: a square frame and wider keep the third lines. */
  aspect: 1,
} as const;

/**
 * Gives the share of the third line of a close shot in a frame (design 2.5, render).
 *
 * @param frameAspect The aspect of the frame.
 * @returns 1 for the third line, or 0 for the middle of the width in a vertical frame.
 */
export function thirdShareOf(frameAspect: number): number {
  return frameAspect < VERTICAL_FRAME.aspect ? 0 : 1;
}
