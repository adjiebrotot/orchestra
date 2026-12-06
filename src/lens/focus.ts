import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { smoothstep } from '@pawchestra/core/math.ts';

/**
 * The lens of the depth of field of the close shots (design 4.5, post effects). The focus follows
 * the nearer eye of the hero of a shot, else the point that the camera looks at. A close camera
 * has the full aperture and a shallow depth of field. Between two focus distances, the lens
 * changes to the lens of the far views ({@link HOLD_LENS}), so that the wide views keep each
 * player sharp, as in `scene.png`.
 */
export const LENS = {
  /**
   * The diameter of the full aperture, in meters. With 0.025 m, a close shot at 4 m blurs the
   * back of the hall to a disc of about 1.2% of the image height. An aperture of 0.07 m copies the
   * close shots of `scene.png`, but its area in focus is too small.
   */
  aperture: 0.025,
  /**
   * The aperture starts to close at this focus distance, and it is closed at the second one, in
   * stage sides. Over the same range, the lens of the far views takes over ({@link holdShare}).
   * The close shots stand at 0.4 to 0.6 S from their subject, and the default view at 1.85 S.
   * With a fixed aperture, the default view blurred the near stage corner by 0.4% of the image
   * height.
   */
  closing: [1.0, 1.5],
  /** The largest diameter of the blur disc, as a part of the image height. */
  maxBlur: 0.015,
  /**
   * The largest diameter of the blur disc in front of the focus, as a part of the image height:
   * about 3.5 px at the height 900 px. The over-the-shoulder conductor shot focuses on the middle
   * of the orchestra, and the full limit blurred the bear in front to a disc of 31 px. In view 02
   * of `scene.png`, the bear in front is only a little soft.
   */
  maxNearBlur: 0.0035,
  /**
   * A blur disc below this part of the image height counts as sharp, and the frame skips the
   * blur passes. 0.0012 is about 1 px at the height 900 px.
   */
  sharpBlur: 0.0012,
} as const;

/**
 * Calculates the blur scale of a thin lens. The diameter of the blur disc at the view depth `d`,
 * as a part of the image height, is `scale × |1 - focus / d|`.
 *
 * The thin lens gives the disc `A × f / (s - f) × |1 - s / d|` on the sensor, for the aperture
 * `A`, the focal length `f`, and the focus distance `s`. The sensor height is
 * `2 × f × tan(fov / 2)`, and `f` is much smaller than `s`.
 *
 * @param focusDistance The distance from the camera to the point in focus, in meters.
 * @param fovDegrees The vertical field of view, in degrees.
 * @param aperture The diameter of the aperture, in meters.
 * @returns The blur scale, as a part of the image height.
 */
export function blurScale(focusDistance: number, fovDegrees: number, aperture: number): number {
  const halfFov = (fovDegrees * Math.PI) / 360;
  return aperture / (2 * focusDistance * Math.tan(halfFov));
}

/**
 * Calculates the signed blur of a point at a view depth (design 4.5). A point nearer than the
 * focus gets a negative value, and a point farther gets a positive value. The size is limited to
 * {@link LENS}.maxNearBlur in front of the focus and to {@link LENS}.maxBlur behind it.
 *
 * @param depth The view depth of the point, in meters. It is more than 0.
 * @param focusDistance The distance of the focus, in meters.
 * @param scale The blur scale of {@link blurScale}.
 * @returns The diameter of the blur disc, as a signed part of the image height.
 */
export function blurAt(depth: number, focusDistance: number, scale: number): number {
  const blur = scale * (1 - focusDistance / depth);
  return Math.max(-LENS.maxNearBlur, Math.min(LENS.maxBlur, blur));
}

/** The focus of one frame (design 4.5, post effects). */
export interface Focus {
  /** The distance from the camera to the point that it looks at, in meters. */
  readonly distance: number;
  /** The blur scale of {@link blurScale}, as a part of the image height. */
  readonly scale: number;
  /**
   * The largest diameter of the blur disc in front of the focus, as a part of the image height:
   * {@link LENS}.maxNearBlur for a lens, and 0 for a soft backdrop ({@link backdropFocusOf}).
   */
  readonly nearBlur: number;
  /**
   * True if a point at the far plane gets a blur disc larger than {@link LENS}.sharpBlur. Else
   * the frame skips the blur passes. The near side does not count, because a far camera has
   * nothing near it. A focus band counts when one of its two blurs is larger.
   */
  readonly active: boolean;
  /** The focus band of the far views ({@link holdFocusOf}). */
  readonly band: FocusBand;
  /**
   * The share of the focus band in the blur, from 0 to 1: 0 for the thin lens alone, and 1 for
   * the band alone.
   */
  readonly bandShare: number;
}

/**
 * A focus band (design 4.5), as the Gaussian depth of field of a game engine: no blur between two
 * view depths, and a blur that ramps up in front of the band and behind it with a smoothstep.
 */
export interface FocusBand {
  /** The nearest view depth with no blur, in meters. */
  readonly near: number;
  /** The farthest view depth with no blur, in meters. */
  readonly far: number;
  /** The length of the ramp in front of the band, in meters. More than 0. */
  readonly nearRamp: number;
  /** The length of the ramp behind the band, in meters. More than 0. */
  readonly farRamp: number;
  /** The full diameter of the blur disc in front of the band, as a part of the image height. */
  readonly nearBlur: number;
  /** The full diameter of the blur disc behind the band, as a part of the image height. */
  readonly farBlur: number;
}

/** The band of a focus with no band: its share is 0, so its values have no effect. */
const NO_BAND: FocusBand = { near: 0, far: 0, nearRamp: 1, farRamp: 1, nearBlur: 0, farBlur: 0 };

/**
 * Mixes two focus bands linearly.
 *
 * @param from The first band.
 * @param to The second band.
 * @param w The weight of the second band, from 0 to 1.
 * @returns The mixed band.
 */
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
 * Calculates the share of the lens of the far views in the focus of a shot (design 4.5): 0 up to
 * the first distance of {@link LENS}.closing, 1 from the second, with a smoothstep between.
 *
 * @param distance The distance from the camera to the point that it looks at, in meters.
 * @param stageSide The stage side `S`, in meters.
 * @returns The share, from 0 to 1.
 */
export function holdShare(distance: number, stageSide: number): number {
  const [open, closed] = LENS.closing;
  return smoothstep((distance / stageSide - open) / (closed - open));
}

/**
 * Calculates the aperture of the lens of the close shots for a focus distance (design 4.5): the
 * full aperture up to the first distance of {@link LENS}.closing, closed from the second, with a
 * smoothstep between.
 *
 * @param distance The focus distance, in meters.
 * @param stageSide The stage side `S`, in meters.
 * @returns The diameter of the aperture, in meters.
 */
export function apertureAt(distance: number, stageSide: number): number {
  return LENS.aperture * (1 - holdShare(distance, stageSide));
}

/**
 * Mixes two focuses (design 2.5, 4.5): the distance, the scale, the near limit, and the share of
 * the band go linearly from the first to the second. A focus with no share of a band gives the
 * band of the other focus, so the band does not move from a depth of 0. The mix is active when
 * one of the two is active.
 *
 * @param from The first focus.
 * @param to The second focus.
 * @param w The weight of the second focus, from 0 to 1.
 * @returns The mixed focus.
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
 * Calculates the focus of a shot from the camera and the point that it looks at (design 4.5). A
 * close camera has the thin lens of {@link LENS} on the point or on the eye of the hero. A far
 * camera has the lens of the far views ({@link holdFocusOf}), and a camera between the two
 * distances of {@link LENS}.closing mixes them ({@link holdShare}).
 *
 * @param position The camera position.
 * @param target The point that the camera looks at.
 * @param fovDegrees The vertical field of view, in degrees.
 * @param far The far plane, in meters.
 * @param stageSide The stage side `S`, in meters.
 * @param spots The players and the conductor, for the lens of the far views.
 * @param pull The factor of the focus distance of a focus pull, 1 on the point. The aperture
 *   follows the distance to the point, so a pull does not open or close it.
 * @param depth The view depth of the point in focus, such as an eye of the hero
 *   ({@link heroFocusDepth}), or `null` for the point that the camera looks at. The aperture
 *   follows the distance to the point that the camera looks at, so the eye does not open it.
 * @returns The focus.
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

/**
 * The rule of the focus on an eye (design 4.5, 5.6). A focus puller keeps the eyes of a face in a
 * close shot sharp, and with a shallow depth of field the eye nearer to the camera
 * (`camera-technique.md`).
 */
const EYE_FOCUS = {
  /**
   * An eye shows when the front of the head turns at most about 100° away from the camera: the
   * cosine between the front of the head and the line from the eye to the camera is at least this
   * value. Thus a profile keeps the focus on its nearer eye, and a head seen from behind focuses on
   * the middle of the head.
   */
  facing: -0.17,
  /**
   * A body whose eye bones lie nearer than this to the middle of its head, in meters, has no eye
   * facts. Its focus goes to the middle of the head.
   */
  eyeOffset: 0.01,
} as const;

/** The middles of the eyes and of the head of a posed hero, in world axes. */
interface HeroHead {
  /** The middle of the left eye. */
  readonly eyeL: Vec3;
  /** The middle of the right eye. */
  readonly eyeR: Vec3;
  /** The middle of the head. */
  readonly head: Vec3;
}

/** The view of a camera for {@link heroFocusDepth}. */
export interface FocusView {
  /** The camera position. */
  readonly position: Vec3;
  /** The point that the camera looks at. */
  readonly target: Vec3;
  /** The vertical field of view, in degrees. */
  readonly fov: number;
  /** The width of the frame divided by its height. */
  readonly aspect: number;
}

/**
 * Gives the view depth of a point, and tells if the point is in the frame of a camera.
 *
 * @param view The camera.
 * @param point The point.
 * @returns The depth along the view axis, in meters, or `null` for a point out of the frame.
 */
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
 * Gives the view depth of the focus on the hero of a shot (design 4.5, 5.6), as a focus puller
 * focuses on the eye nearer to the camera:
 *
 * 1. The nearer eye, when it is in the frame and the front of the head turns toward the camera
 *    ({@link EYE_FOCUS}).
 * 2. Else, out of a detail insert, the middle of the head when it is in the frame: a head seen
 *    from behind, or a body with no eye facts.
 * 3. Else `null`: the focus stays on the point that the camera looks at, such as the detail of an
 *    insert.
 *
 * The front of the head goes from the middle of the head to the middle of the eyes, so the rule
 * reads only the eye places of the body.
 *
 * @param view The camera of the frame.
 * @param hero The posed head of the hero.
 * @param detail True in a detail insert.
 * @returns The view depth, in meters, or `null`.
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
 * The lens of the far views (design 4.5): each view of Free mode, and the wide and the high shots
 * of Cinematic mode. A camera operator holds all the players in focus. A thin lens cannot also
 * soften the stage wall, 1.5 m behind the back row, so the far views use a focus band in its
 * place, as the Gaussian depth of field of a game engine: no blur in the depth range of the
 * players, and a blur that ramps up in front of it and behind it. Thus each player stays sharp,
 * and the near frame, the floor in front of the stage, and the far walls soften, as in a film of
 * a real concert.
 */
export const HOLD_LENS = {
  /**
   * The full blur disc in front of the players, as a part of the image height: 2.4 px at the
   * height 900 px. The near frame of a far view is the hall, the floor, or a plant, and no player.
   * At 0.0045, the near frame was too soft, and the user wanted a crisper depth.
   */
  nearBlur: 0.0027,
  /**
   * The full blur disc behind the players, as a part of the image height: 1.8 px at 900 px. At
   * 0.0033, the far walls, the sea, and the hut were too soft.
   */
  farBlur: 0.002,
  /** The length of the ramp from the nearest player to the full near blur, in meters. */
  nearRamp: 3,
  /**
   * The length of the ramp from the farthest player to the full far blur, in meters. The stage
   * wall, about 1.5 m behind the back row, gets about half of the far blur.
   */
  farRamp: 3,
  /**
   * The radius of the column of a player around the middle of its head, in meters: the body and
   * the instrument around the head.
   */
  radius: 0.3,
} as const;

/** The place of one player for the lens of the far views: a column from the stage top to its head. */
export interface FocusSpot {
  /** The x of the middle of the head, in meters. */
  readonly x: number;
  /** The z of the middle of the head, in meters. */
  readonly z: number;
  /** The height of the middle of the head above the stage top, in meters. */
  readonly top: number;
}

/**
 * Gives the depth range of the players in the view of a camera (design 4.5): the nearest and the
 * farthest view depth of the column of each player, from the stage top to the head, with the
 * radius {@link HOLD_LENS}.radius. The range counts each player, also out of the frame, so that it
 * changes smoothly when the camera moves.
 *
 * @param position The camera position.
 * @param target The point that the camera looks at.
 * @param spots The players and the conductor.
 * @returns The nearest and the farthest view depth, in meters, or `null` with no player or no
 *   view axis.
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

/**
 * Calculates the focus of the lens of the far views (design 4.5, {@link HOLD_LENS}): a focus band
 * over the depth range of the players ({@link playerDepths}).
 *
 * @param position The camera position.
 * @param target The point that the camera looks at.
 * @param spots The players and the conductor. With no player, the band is the depth of the point.
 * @returns The focus.
 */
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
 * The soft backdrop of a venue in Free mode (design 4.5, post effects): the parts of the venue
 * behind the stage get a blur that grows with their distance, and the stage and the players stay
 * sharp. A thin lens cannot give this image: an aperture that blurs the far town also blurs the
 * near players.
 */
export interface BackdropLens {
  /**
   * The distance behind the orbit target at which the blur starts, in stage sides. The far
   * corners of the stage are 0.65 stage sides behind the target of the default view.
   */
  readonly start: number;
  /**
   * The diameter of the blur disc of a point at an infinite distance, as a part of the image
   * height. A point at two times the distance of the start gets half of it.
   */
  readonly scale: number;
}

/**
 * Calculates the focus of a frame of Free mode in a venue with a soft backdrop (design 4.5). The
 * blur starts behind the stage and grows with the distance, and no point in front of the start
 * gets a blur.
 *
 * @param orbitDistance The distance from the camera to the orbit target, in meters.
 * @param far The far plane, in meters.
 * @param stageSide The stage side `S`, in meters.
 * @param lens The soft backdrop of the venue.
 * @returns The focus.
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
