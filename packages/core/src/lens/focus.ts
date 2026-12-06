import type { Vec3 } from '../models/tuples.ts';
import { smoothstep } from '../math.ts';

/**
 * The lens of the depth of field of the close shots (design 4.5, post effects). Between two focus
 * distances, it changes to {@link HOLD_LENS}, so that the wide views keep each player sharp, as
 * in `scene.png`.
 */
export const LENS = {
  /**
   * In meters. At 0.025 m, a close shot at 4 m blurs the back of the hall to about 1.2% of the
   * image height. At 0.07 m, the area in focus was too small.
   */
  aperture: 0.025,
  /**
   * The aperture starts to close at the first distance and is closed at the second, in stage
   * sides. With a fixed aperture, the default view at 1.85 S blurred the near stage corner by
   * 0.4% of the image height.
   */
  closing: [1.0, 1.5],
  /** As a part of the image height. */
  maxBlur: 0.015,
  /**
   * In front of the focus, as a part of the image height: about 3.5 px at 900 px. The full limit
   * blurred the bear in front of the over-the-shoulder shot to 31 px; in view 02 of `scene.png`,
   * the bear is only a little soft.
   */
  maxNearBlur: 0.0035,
  /** Below this part of the image height (about 1 px at 900 px), the frame skips the blur passes. */
  sharpBlur: 0.0012,
} as const;

/**
 * Calculates the thin-lens blur scale as a part of the image height, so the blur disc at depth
 * `d` is `scale × |1 - focus / d|`. `focusDistance` and `aperture` are in meters, and
 * `fovDegrees` is in degrees.
 */
export function blurScale(focusDistance: number, fovDegrees: number, aperture: number): number {
  const halfFov = (fovDegrees * Math.PI) / 360;
  return aperture / (2 * focusDistance * Math.tan(halfFov));
}

/**
 * Calculates the signed blur disc as a part of the image height (design 4.5): negative in front
 * of the focus, positive behind it. `depth` (more than 0) and `focusDistance` are in meters.
 */
export function blurAt(depth: number, focusDistance: number, scale: number): number {
  const blur = scale * (1 - focusDistance / depth);
  return Math.max(-LENS.maxNearBlur, Math.min(LENS.maxBlur, blur));
}

/** The focus of one frame (design 4.5, post effects). */
export interface Focus {
  /** In meters. */
  readonly distance: number;
  /** From {@link blurScale}, as a part of the image height. */
  readonly scale: number;
  /** In front of the focus, as a part of the image height: 0 for a soft backdrop. */
  readonly nearBlur: number;
  /** When false, the frame skips the blur passes. */
  readonly active: boolean;
  readonly band: FocusBand;
  /** From 0 (the thin lens alone) to 1 (the band alone). */
  readonly bandShare: number;
}

/**
 * A focus band (design 4.5): no blur between `near` and `far`, with a smoothstep ramp in front
 * and behind. The depths and the ramps (more than 0) are in meters; the blurs are parts of the
 * image height.
 */
export interface FocusBand {
  readonly near: number;
  readonly far: number;
  readonly nearRamp: number;
  readonly farRamp: number;
  readonly nearBlur: number;
  readonly farBlur: number;
}

const NO_BAND: FocusBand = { near: 0, far: 0, nearRamp: 1, farRamp: 1, nearBlur: 0, farBlur: 0 };

/** `w` is the weight of `to`, from 0 to 1. */
function mixBand(from: FocusBand, to: FocusBand, w: number): FocusBand {
  const mix = (a: number, b: number): number => a + (b - a) * w;
  return {
    near: mix(from.near, to.near),
    far: mix(from.far, to.far),
    nearRamp: mix(from.nearRamp, to.nearRamp),
    farRamp: mix(from.farRamp, to.farRamp),
    nearBlur: mix(from.nearBlur, to.nearBlur),
    farBlur: mix(from.farBlur, to.farBlur),
  };
}

/**
 * The share of {@link HOLD_LENS}, from 0 to 1 (design 4.5). `distance` and `stageSide` are in
 * meters.
 */
export function holdShare(distance: number, stageSide: number): number {
  const [open, closed] = LENS.closing;
  return smoothstep((distance / stageSide - open) / (closed - open));
}

/** The close-shot aperture in meters (design 4.5). `distance` and `stageSide` are in meters. */
export function apertureAt(distance: number, stageSide: number): number {
  return LENS.aperture * (1 - holdShare(distance, stageSide));
}

/**
 * Mixes two focuses with weight `w` from 0 to 1 (design 2.5, 4.5). A focus with no share of a
 * band gives the band of the other focus, so the band does not move from a depth of 0.
 */
export function mixFocus(from: Focus, to: Focus, w: number): Focus {
  return {
    distance: from.distance + (to.distance - from.distance) * w,
    scale: from.scale + (to.scale - from.scale) * w,
    nearBlur: from.nearBlur + (to.nearBlur - from.nearBlur) * w,
    active: from.active || to.active,
    band:
      from.bandShare === 0
        ? to.band
        : to.bandShare === 0
          ? from.band
          : mixBand(from.band, to.band, w),
    bandShare: from.bandShare + (to.bandShare - from.bandShare) * w,
  };
}

/**
 * Calculates the focus of a shot (design 4.5). `far`, `stageSide`, and `depth` are in meters, and
 * `fovDegrees` is in degrees. `pull` scales the focus distance without changing the aperture, and
 * `depth` overrides the focus point (such as an eye) without opening the aperture.
 */
export function focusOf(
  position: Vec3,
  target: Vec3,
  fovDegrees: number,
  far: number,
  stageSide: number,
  spots: readonly FocusSpot[],
  pull = 1,
  depth: number | null = null,
): Focus {
  const toPoint = Math.max(
    0.1,
    Math.hypot(target[0] - position[0], target[1] - position[1], target[2] - position[2]),
  );
  const distance = Math.max(0.1, depth ?? toPoint) * pull;
  const scale = blurScale(distance, fovDegrees, apertureAt(toPoint, stageSide));
  const close: Focus = {
    distance,
    scale,
    nearBlur: LENS.maxNearBlur,
    active: blurAt(far, distance, scale) > LENS.sharpBlur,
    band: NO_BAND,
    bandShare: 0,
  };
  const share = holdShare(toPoint, stageSide);
  return share > 0 ? mixFocus(close, holdFocusOf(position, target, spots), share) : close;
}

/** Design 4.5, 5.6; `camera-technique.md`. */
const EYE_FOCUS = {
  /**
   * The least cosine between the front of the head and the line to the camera (about 100°), so a
   * profile keeps the focus on its nearer eye and a head seen from behind focuses on its middle.
   */
  facing: -0.17,
  /** Eye bones nearer than this to the middle of the head, in meters, mean no eye facts. */
  eyeOffset: 0.01,
} as const;

/** In world axes. */
interface HeroHead {
  readonly eyeL: Vec3;
  readonly eyeR: Vec3;
  readonly head: Vec3;
}

export interface FocusView {
  readonly position: Vec3;
  readonly target: Vec3;
  /** The vertical field of view, in degrees. */
  readonly fov: number;
  readonly aspect: number;
}

/** Gives the view depth of `point` in meters, or `null` when out of the frame. */
function depthInFrame(view: FocusView, point: Vec3): number | null {
  const { position: c, target: t } = view;
  let fx = t[0] - c[0];
  let fy = t[1] - c[1];
  let fz = t[2] - c[2];
  const length = Math.hypot(fx, fy, fz);
  if (length <= 0) {
    return null;
  }
  fx /= length;
  fy /= length;
  fz /= length;
  // The right axis is level, as the camera of a shot has no roll: forward × up. Up is right ×
  // forward.
  const flat = Math.hypot(fx, fz) || 1;
  const rx = -fz / flat;
  const rz = fx / flat;
  const ux = -fy * rz;
  const uy = rz * fx - rx * fz;
  const uz = fy * rx;
  const dx = point[0] - c[0];
  const dy = point[1] - c[1];
  const dz = point[2] - c[2];
  const depth = dx * fx + dy * fy + dz * fz;
  const tanV = Math.tan((view.fov * Math.PI) / 360);
  const tanH = tanV * view.aspect;
  const inside =
    depth > 0 &&
    Math.abs(dx * rx + dz * rz) <= depth * tanH &&
    Math.abs(dx * ux + dy * uy + dz * uz) <= depth * tanV;
  return inside ? depth : null;
}

/**
 * Gives the view depth of the focus on the hero, in meters (design 4.5, 5.6): the nearer eye when
 * it is in the frame and turns toward the camera, else the middle of the head when `detail` is
 * false, else `null`.
 */
export function heroFocusDepth(view: FocusView, hero: HeroHead, detail: boolean): number | null {
  const { eyeL, eyeR, head } = hero;
  const c = view.position;
  const near = Math.hypot(eyeL[0] - c[0], eyeL[1] - c[1], eyeL[2] - c[2]);
  const far = Math.hypot(eyeR[0] - c[0], eyeR[1] - c[1], eyeR[2] - c[2]);
  const eye = near <= far ? eyeL : eyeR;
  const fx = (eyeL[0] + eyeR[0]) / 2 - head[0];
  const fy = (eyeL[1] + eyeR[1]) / 2 - head[1];
  const fz = (eyeL[2] + eyeR[2]) / 2 - head[2];
  const front = Math.hypot(fx, fy, fz);
  if (front >= EYE_FOCUS.eyeOffset) {
    const tx = c[0] - eye[0];
    const ty = c[1] - eye[1];
    const tz = c[2] - eye[2];
    const toCamera = Math.hypot(tx, ty, tz) || 1;
    const facing = (fx * tx + fy * ty + fz * tz) / (front * toCamera);
    const depth = facing >= EYE_FOCUS.facing ? depthInFrame(view, eye) : null;
    if (depth !== null) {
      return depth;
    }
  }
  return detail ? null : depthInFrame(view, head);
}

/**
 * The lens of the far views (design 4.5): a focus band over the depth range of the players,
 * because a thin lens cannot hold all the players sharp while softening the stage wall 1.5 m
 * behind the back row.
 */
export const HOLD_LENS = {
  /** As a part of the image height (2.4 px at 900 px). At 0.0045, the near frame was too soft. */
  nearBlur: 0.0027,
  /**
   * As a part of the image height (1.8 px at 900 px). At 0.0033, the far walls, the sea, and the
   * hut were too soft.
   */
  farBlur: 0.002,
  /** In meters. */
  nearRamp: 3,
  /** In meters. The stage wall, about 1.5 m behind the back row, gets about half of the far blur. */
  farRamp: 3,
  /** The radius of the column of a player around the middle of its head, in meters. */
  radius: 0.3,
} as const;

/** A player column from the stage top to the middle of its head, in meters. */
export interface FocusSpot {
  readonly x: number;
  readonly z: number;
  /** The height of the middle of the head above the stage top, in meters. */
  readonly top: number;
}

/**
 * Gives the nearest and farthest view depth of all player columns, in meters (design 4.5). The
 * range counts each player, also out of the frame, so that it changes smoothly when the camera
 * moves.
 */
export function playerDepths(
  position: Vec3,
  target: Vec3,
  spots: readonly FocusSpot[],
): readonly [number, number] | null {
  const length = Math.hypot(
    target[0] - position[0],
    target[1] - position[1],
    target[2] - position[2],
  );
  if (length <= 0 || spots.length === 0) {
    return null;
  }
  const fx = (target[0] - position[0]) / length;
  const fy = (target[1] - position[1]) / length;
  const fz = (target[2] - position[2]) / length;
  const r = HOLD_LENS.radius;
  let near = Infinity;
  let far = -Infinity;
  for (const spot of spots) {
    const flat = (spot.x - position[0]) * fx + (spot.z - position[2]) * fz;
    const foot = flat - position[1] * fy;
    const head = flat + (spot.top + r - position[1]) * fy;
    near = Math.min(near, foot, head);
    far = Math.max(far, foot, head);
  }
  return [near - r, far + r];
}

/** The focus band of {@link HOLD_LENS} over {@link playerDepths} (design 4.5). */
export function holdFocusOf(position: Vec3, target: Vec3, spots: readonly FocusSpot[]): Focus {
  const toPoint = Math.hypot(
    target[0] - position[0],
    target[1] - position[1],
    target[2] - position[2],
  );
  const [near, far] = playerDepths(position, target, spots) ?? [toPoint, toPoint];
  return {
    distance: toPoint,
    scale: 0,
    nearBlur: 0,
    active: Math.max(HOLD_LENS.nearBlur, HOLD_LENS.farBlur) > LENS.sharpBlur,
    band: {
      near,
      far,
      nearRamp: HOLD_LENS.nearRamp,
      farRamp: HOLD_LENS.farRamp,
      nearBlur: HOLD_LENS.nearBlur,
      farBlur: HOLD_LENS.farBlur,
    },
    bandShare: 1,
  };
}

/**
 * The soft backdrop of a venue in Free mode (design 4.5, post effects). A thin lens cannot give
 * this image: an aperture that blurs the far town also blurs the near players.
 */
export interface BackdropLens {
  /**
   * The distance behind the orbit target where the blur starts, in stage sides. The far corners
   * of the stage are 0.65 stage sides behind the target of the default view.
   */
  readonly start: number;
  /**
   * The blur disc at an infinite distance, as a part of the image height. A point at two times
   * the distance of the start gets half of it.
   */
  readonly scale: number;
}

/**
 * Calculates the focus of Free mode in a venue with a soft backdrop (design 4.5). The distances
 * are in meters.
 */
export function backdropFocusOf(
  orbitDistance: number,
  far: number,
  stageSide: number,
  lens: BackdropLens,
): Focus {
  const distance = orbitDistance + lens.start * stageSide;
  return {
    distance,
    scale: lens.scale,
    nearBlur: 0,
    active: blurAt(far, distance, lens.scale) > LENS.sharpBlur,
    band: NO_BAND,
    bandShare: 0,
  };
}
