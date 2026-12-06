import { Matrix4, PerspectiveCamera, Vector3 } from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

import { STAGE_THICKNESS } from '@pawchestra/core/models/stage.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import {
  NO_CLEAR,
  boxOnCanvas,
  clearFirstScreen,
  clearedFrame,
  fitAboveStrip,
  viewFrame,
  viewOffset,
} from '@pawchestra/core/shots/frame.ts';
import type { FrameClear, FrameCover, ScreenBox, ViewFrame } from '@pawchestra/core/shots/frame.ts';
import {
  fitViewToRoom,
  roomExcess,
  roomReach,
  zoomOutToReach,
} from '@pawchestra/core/shots/room.ts';
import type { RoomView, ShotRoom } from '@pawchestra/core/shots/room.ts';
import type { CameraPose } from '@pawchestra/core/shots/types.ts';
import {
  CINEMA_ASPECT,
  ELEVATION_LIMITS,
  FIELD_OF_VIEW,
  MAX_DISTANCE_FACTOR,
  MIN_DISTANCE,
  NEAR,
  PLAIN_VIEW,
  defaultView,
  farPlane,
  lowestElevation,
  orbitMinDistance,
} from '@pawchestra/core/shots/view.ts';
import type { VenueView } from '@pawchestra/core/shots/view.ts';

import { letterbox, mixBox } from './letterbox.ts';
import type { FrameBox } from './letterbox.ts';
import { blendShare, mix, modeBlendWeight, startOrbitBlend, stepOrbitBlend } from './mode-blend.ts';
import type { OrbitBlend, OrbitView } from './mode-blend.ts';
import { clamp01, smoothstep } from '@pawchestra/core/math.ts';

/**
 * The move of the orbit target to the stage center after a change from a close shot to Free mode
 * (design 2.5). With no move, a drag in a close shot turns the view around a point 4 m away, and
 * the camera looks lost.
 */
const FREE_TARGET_GLIDE = {
  /** The time of the move, in milliseconds. */
  durationMs: 400,
  /** A target nearer than this distance to the stage center does not move, in meters. */
  minDistance: 1,
  /**
   * In the same move, the camera moves out from the stage center to at least this part of the
   * distance of the default view. With no move out, the camera stays 4 m from the stage center
   * after a drag in a close shot, among the stands.
   */
  outShare: 0.6,
} as const;

/**
 * The glide of the frame after a change of the parts of the page over the canvas (design 2.8):
 * the frame follows its new place with this time constant, in milliseconds. It reaches 98% of
 * the move in about 200 ms, as the drawer and the first screen do. With reduced motion, it moves
 * at once.
 */
const FRAME_GLIDE_MS = 50;

/**
 * The glide of the scale of the frame that keeps the stage clear of the play button of the first
 * screen (design 2.8): its time constant, in milliseconds. After the first play, the stage grows
 * to the default view in about 0.4 s, as a short push-in. With reduced motion, it changes at once.
 */
const CLEAR_GLIDE_MS = 120;

/**
 * Moves a value toward its target in a frame: the rest of the way shrinks by `exp(-dt / time)`.
 *
 * @param value The value of the last frame.
 * @param target The target.
 * @param dtMs The time since the last frame, in milliseconds.
 * @param timeMs The time constant, in milliseconds.
 * @param rest The value is the target when less than this remains.
 * @returns The new value.
 */
function glideTo(
  value: number,
  target: number,
  dtMs: number,
  timeMs: number,
  rest: number,
): number {
  const next = target + (value - target) * Math.exp(-dtMs / timeMs);
  return Math.abs(next - target) < rest ? target : next;
}

/** A point or a direction, which `#stageBox()` and `#nearLimit()` write before they read it. */
const scratchPoint = new Vector3();

/** The camera position and the view matrix of `#stageBox()`, which it writes before it reads. */
const scratchEye = new Vector3();
const scratchView = new Matrix4();

/** The scale of the view matrix of `#stageBox()`. */
const UNIT_SCALE = new Vector3(1, 1, 1);

/** The target and the line of sight of `#keepInRoom()`, which it writes before it reads them. */
const scratchOrigin: [number, number, number] = [0, 0, 0];
const scratchSight: [number, number, number] = [0, 0, 0];

/**
 * The least change of the distance of the free camera that counts as a zoom of the orbit
 * controls, in meters. A turn of the controls keeps the distance to about 1e-14 m.
 */
const ZOOM_EPSILON = 1e-6;

/**
 * Gives the box of a frame of the aspect of the canvas.
 *
 * @param frame The frame.
 * @param width The width of the canvas, in CSS pixels.
 * @param height The height of the canvas, in CSS pixels.
 * @returns The box of the image of the camera.
 */
function boxOfFrame(frame: ViewFrame, width: number, height: number): FrameBox {
  return { x: frame.x, y: frame.y, width: width * frame.scale, height: height * frame.scale };
}

/**
 * Gives the box of the stage on the canvas from its box in the units of the view (from -1 to 1, y
 * up), for an image box of any aspect.
 *
 * @param box The box of the stage in the units of the view: left, bottom, right, and top.
 * @param image The box of the image of the camera, in CSS pixels.
 * @returns The box of the stage on the canvas.
 */
function stageOnCanvas(box: ScreenBox, image: FrameBox): ScreenBox {
  const halfWidth = image.width / 2;
  const halfHeight = image.height / 2;
  return {
    left: image.x + box.left * halfWidth,
    right: image.x + box.right * halfWidth,
    top: image.y - box.top * halfHeight,
    bottom: image.y - box.bottom * halfHeight,
  };
}

/**
 * Applies a clear of the first screen to an image box: it scales the box by the factor around the
 * fixed point, as `clearedFrame()` does for a frame.
 *
 * @param box The box.
 * @param clear The clear.
 * @returns The box with the clear.
 */
function clearedBox(box: FrameBox, clear: FrameClear): FrameBox {
  const { factor, x, y } = clear;
  return {
    x: x + (box.x - x) * factor,
    y: y + (box.y - y) * factor,
    width: box.width * factor,
    height: box.height * factor,
  };
}

/** The move of the orbit target that runs: its start point and its start time. */
interface TargetGlide {
  readonly from: Vector3;
  readonly startMs: number;
  /** The camera at the start of the move. */
  readonly position: Vector3;
  /** The distance of the camera from the stage center at the end of the move. */
  readonly outDistance: number;
}

/** The blend of the camera after a change of the mode with the toggle (design 2.5). */
interface CameraBlend {
  /** The time of the change, in milliseconds. */
  readonly startMs: number;
  /** True for a blend into Cinematic mode, false for a blend into Free mode. */
  readonly toCinematic: boolean;
  /** The blend of the camera of the last frame, or `null` before the first frame. */
  orbit: OrbitBlend | null;
}

/** The camera of one frame of a blend, and the share of the rest of the way of the frame. */
interface BlendFrame {
  readonly view: OrbitView;
  /** The share of `blendShare()`: 1 in the last frame. */
  readonly share: number;
}

/**
 * The camera and the orbit controls of the stage (design 2.5, 4.5). In Cinematic mode, the shots
 * of design 5.6 move the camera with {@link StageCamera.follow}. In Free mode, the orbit controls
 * move it with {@link StageCamera.update}, from the camera of the last frame.
 */
export class StageCamera {
  readonly camera: PerspectiveCamera;
  readonly #controls: OrbitControls;
  readonly #stageSide: number;
  /** The change of the default view for the venue (design 4.5, camera). */
  readonly #venueView: VenueView;
  /**
   * The smallest far plane of the venue, in meters (design 4.5, camera): a venue with parts far
   * out on the sea keeps them in front of the far plane, so that they keep their depth.
   */
  readonly #leastFar: number;
  /**
   * The free space of the venue, or `null` for a venue with no walls (design 4.5, 5.6). The
   * default view stands inside it.
   */
  readonly #room: ShotRoom | null;
  #width = 1;
  #height = 1;
  /** True after the user or a shot moves the view. Then a resize keeps the view. */
  #moved = false;
  /** True when the last frame came from a shot. */
  #following = false;
  readonly #reducedMotion: boolean;
  #glide: TargetGlide | null = null;
  /** The parts of the page over the canvas in the last frame, as the frame shows them now. */
  #cover: FrameCover = { right: 0, lift: 0, strip: 0 };
  /** The time of the last call of {@link StageCamera.frameTo}, or `null` before the first. */
  #frameMs: number | null = null;
  #frame: ViewFrame = { scale: 1, x: 0.5, y: 0.5 };
  /**
   * The share of the fit of a close shot (design 5.6): 1 in a close shot, 0 in a wide shot. After
   * a close shot, Free mode takes it to 0 in the move of the orbit target.
   */
  #fit = 0;
  /** The share of the fit at the start of the move to Free mode, and its start time. */
  #fitGlide: { readonly from: number; readonly startMs: number } | null = null;
  /** The scale of the frame that keeps the stage clear of the play button of the first screen. */
  #clear: FrameClear = NO_CLEAR;
  /**
   * The share of the letterbox of Cinematic mode (design 2.5): 0 in Free mode, 1 in the frame of
   * the aspect `CINEMA_ASPECT`, and between them while the bars move.
   */
  #cinema = 0;
  /** The highest point of the players above the stage top, in meters. */
  readonly #stageTop: number;
  /** The blend after a change of the mode, or `null` (design 2.5). */
  #blend: CameraBlend | null = null;
  /**
   * The camera of Free mode at the last blend into Cinematic mode. A blend back into Free mode
   * ends at it.
   */
  #freeView: OrbitView | null = null;
  /** True after a drag, a pinch, or a wheel on the controls, until the next frame. */
  #input = false;
  /**
   * The distance from the target that the user chose in Free mode, before the room of the venue
   * (design 2.5), or `null` when the camera of the last frame did not come from the orbit
   * controls. A drag that brings a wall between the target and this distance moves the camera
   * nearer, and a drag back moves it out to this distance again.
   */
  #wanted: number | null = null;
  /**
   * The distance from the target at which the room put the camera in the last frame of Free mode.
   */
  #shown = 0;

  /**
   * Creates the camera and its orbit controls.
   *
   * @param canvas The element that gets the pointer events, or `null` with no events until
   *   {@link StageCamera.connect}.
   * @param stageSide The stage side `S`, in meters.
   * @param reducedMotion True if the user prefers reduced motion. Then the controls have no
   *   inertia (design 2.5).
   * @param stageTop The highest point of the players above the stage top, in meters: the top of
   *   the stage in the first screen (design 2.8). 0 for no players.
   * @param venueView The change of the default view for the venue (design 4.5, camera). The
   *   default is no change.
   * @param leastFar The smallest far plane of the venue, in meters (design 4.5, camera). The
   *   default is 0: the far plane follows the distance to the target alone.
   * @param room The free space of the venue (design 4.5, 5.6). The default is `null`: a venue
   *   with no walls.
   */
  constructor(
    canvas: HTMLElement | null,
    stageSide: number,
    reducedMotion: boolean,
    stageTop = 0,
    venueView: VenueView = PLAIN_VIEW,
    leastFar = 0,
    room: ShotRoom | null = null,
  ) {
    this.#stageSide = stageSide;
    this.#venueView = venueView;
    this.#leastFar = leastFar;
    this.#room = room;
    this.#stageTop = stageTop;
    this.#reducedMotion = reducedMotion;
    this.camera = new PerspectiveCamera(FIELD_OF_VIEW, 1, NEAR, farPlane(1, stageSide));
    const controls = new OrbitControls(this.camera, canvas);
    // Design 2.5: the controls rotate and zoom around the target of the last shot.
    controls.enablePan = false;
    controls.enableDamping = !reducedMotion;
    // The polar angle of three.js counts from the vertical, so it is 90° less the elevation.
    controls.minPolarAngle = Math.PI / 2 - ELEVATION_LIMITS[1];
    controls.maxPolarAngle = Math.PI / 2 - lowestElevation(venueView);
    controls.minDistance = MIN_DISTANCE;
    controls.addEventListener('start', () => {
      this.#moved = true;
      this.#input = true;
    });
    this.#controls = controls;
  }

  /**
   * Sets the size of the viewport. Before the view moves, the camera takes the default view of
   * the new size.
   *
   * @param width The width of the canvas, in CSS pixels.
   * @param height The height of the canvas, in CSS pixels.
   */
  resize(width: number, height: number): void {
    this.#width = width;
    this.#height = height;
    this.camera.aspect = width / height;
    this.#applyFrame();
    const { distance } = defaultView(this.#stageSide, width, height, this.#venueView);
    this.#controls.maxDistance = MAX_DISTANCE_FACTOR * distance;
    if (this.#moved) {
      this.camera.updateProjectionMatrix();
    } else {
      this.reset();
    }
  }

  /**
   * Moves the frame to the free area of the page (design 2.8, 4.5): above the bar, left of the
   * open drawer of a wide window, and above the sheet of a phone. A strip above the bar fits the
   * stage between the top of the page and the strip (design 2.5). The canvas fills the window,
   * and the camera also renders the area under the bar and the drawer. The frame glides to a new
   * place in about 200 ms, at once with reduced motion and at the first call. While the play
   * button of the first screen shows in Free mode, the frame shrinks until the stage is clear of
   * it (design 2.2, 2.8). After the first play, it grows back to the default view in about 0.4 s.
   * Cinematic mode does not shrink the frame, so its film starts with no zoom.
   *
   * In Cinematic mode, the frame is the letterbox of the aspect `CINEMA_ASPECT` above the strip
   * (design 2.5). The bar and the drawer do not move it. While the bars move, the frame moves from
   * the frame of Free mode to the letterbox by the share.
   *
   * @param cover The parts of the page over the canvas.
   * @param ring The box of the load ring of the play button of the first screen, in CSS pixels,
   *   or `null` while it does not show.
   * @param nowMs The time of the frame, in milliseconds.
   * @param cinema The share of the letterbox, from 0 (Free mode) to 1 (Cinematic mode).
   */
  frameTo(cover: FrameCover, ring: ScreenBox | null, nowMs: number, cinema = 0): void {
    const dtMs = this.#frameMs === null || this.#reducedMotion ? Infinity : nowMs - this.#frameMs;
    this.#frameMs = nowMs;
    this.#cover = {
      right: glideTo(this.#cover.right, cover.right, dtMs, FRAME_GLIDE_MS, 0.01),
      lift: glideTo(this.#cover.lift, cover.lift, dtMs, FRAME_GLIDE_MS, 0.01),
      strip: glideTo(this.#cover.strip, cover.strip, dtMs, FRAME_GLIDE_MS, 0.01),
    };
    this.#cinema = cinema;
    let factor = 1;
    const stage = ring ? this.#stageBox() : null;
    if (ring && stage) {
      const base = this.#freeFrame();
      const onCanvas =
        cinema > 0
          ? stageOnCanvas(stage, this.#imageBox(base))
          : boxOnCanvas(stage, this.#width, this.#height, base);
      const clear = clearFirstScreen(onCanvas, ring);
      // Cinematic mode keeps the full letterbox frame: the play button shows over the film for a
      // moment, and the film starts at full size, with no zoom at the first play. While the bars
      // move, the shrink follows the share of Free mode.
      factor = 1 + (clear.factor - 1) * (1 - cinema);
      this.#clear = { ...clear, factor };
    }
    this.#clear = {
      ...this.#clear,
      factor: glideTo(this.#clear.factor, factor, dtMs, CLEAR_GLIDE_MS, 1e-4),
    };
    this.#applyFrame();
    this.camera.updateProjectionMatrix();
  }

  /**
   * Gives the box of the stage and the players in the units of the full view (from -1 to 1, y
   * up), with no frame: the 8 corners of the stage slab, up to the highest head. The box is the
   * view of a camera in the current direction at the distance of the default view from the orbit
   * target. Thus a zoom does not change the box, and the clear of the first screen keeps the zoom
   * (design 2.5). A turn of the view changes the box, and only by the turn.
   *
   * @returns The box, or `null` when a corner stands behind the camera.
   */
  #stageBox(): ScreenBox | null {
    const camera = this.camera;
    const target = this.#controls.target;
    // The default distance follows the aspect of the image: the letterbox in Cinematic mode. In a
    // venue with walls, it is the distance of the default view inside the room. The box keeps
    // this distance in each direction, so a turn changes the box only by the turn. A fit in the
    // current direction brought the camera of the box near the stage at the sides of the hall,
    // and the frame of the first screen shrank to 0.2 and moved off the stage.
    const view = defaultView(this.#stageSide, camera.aspect, 1);
    const { distance } = this.#room ? fitViewToRoom(this.#room, view) : view;
    scratchEye.subVectors(camera.position, target).setLength(distance).add(target);
    scratchView.compose(scratchEye, camera.quaternion, UNIT_SCALE).invert();
    const tanV = Math.tan(((camera.fov / 2) * Math.PI) / 180);
    const tanH = tanV * camera.aspect;
    const half = this.#stageSide / 2;
    let left = Infinity;
    let right = -Infinity;
    let bottom = Infinity;
    let top = -Infinity;
    for (let c = 0; c < 8; c++) {
      scratchPoint
        .set(c & 1 ? half : -half, c & 2 ? this.#stageTop : -STAGE_THICKNESS, c & 4 ? half : -half)
        .applyMatrix4(scratchView);
      const depth = -scratchPoint.z;
      if (depth <= camera.near) {
        return null;
      }
      const x = scratchPoint.x / depth / tanH;
      const y = scratchPoint.y / depth / tanV;
      left = Math.min(left, x);
      right = Math.max(right, x);
      bottom = Math.min(bottom, y);
      top = Math.max(top, y);
    }
    return { left, right, bottom, top };
  }

  /**
   * The frame of the camera on the canvas, in CSS pixels. In Cinematic mode, its scale is the
   * height of the image of the camera divided by the height of the canvas.
   */
  get frame(): ViewFrame {
    return this.#frame;
  }

  /** The width of the view divided by its height. */
  get aspect(): number {
    return this.#width / this.#height;
  }

  /** The point that the camera looks at, and that the orbit controls turn around. */
  get target(): Vec3 {
    const { x, y, z } = this.#controls.target;
    return [x, y, z];
  }

  /**
   * True after the view left the default view: a drag, a wheel, or a pinch, a shot of Cinematic
   * mode, or a blend. A reset makes it false (design 2.5).
   */
  get moved(): boolean {
    return this.#moved;
  }

  /** Returns to the default view with the field of view of 4.5 ("Reset view", design 2.5). */
  reset(): void {
    const view = this.#restView();
    this.camera.position.set(...view.position);
    this.camera.fov = FIELD_OF_VIEW;
    this.#controls.target.set(...view.target);
    this.#controls.update();
    this.#moved = false;
    this.#following = false;
    this.#glide = null;
    this.#wanted = null;
    this.#fit = 0;
    this.#fitGlide = null;
    this.#blend = null;
    this.#applyFrame();
    this.#updateFar();
  }

  /**
   * Starts the blend of a change of the mode with the toggle (design 2.5): from the camera on the
   * screen to the camera of the new mode, in `MODE_BLEND` of `mode-blend.ts`. A blend into
   * Cinematic mode goes to the live camera of the shots, and a blend into Free mode goes back to
   * the camera of Free mode at the last change into Cinematic mode. A change during a blend
   * starts a new blend from the camera on the screen. With reduced motion, the change is a hard
   * cut.
   *
   * @param nowMs The time of the frame of the change, in milliseconds.
   * @param toCinematic True for a change into Cinematic mode.
   */
  startBlend(nowMs: number, toCinematic: boolean): void {
    if (this.#reducedMotion) {
      this.#blend = null;
      return;
    }

    // A blend into Free mode that a toggle stops keeps its end, so the next one comes back to it.
    if (toCinematic && this.#blend?.toCinematic !== false) {
      this.#freeView = this.#shownView();
    }
    this.#blend = { startMs: nowMs, toCinematic, orbit: null };
  }

  /**
   * Stops the blend of a change of the mode, at the camera on the screen: a drag, a pinch, a
   * wheel, or "Reset view" changes the mode with no blend (design 2.5).
   */
  stopBlend(): void {
    this.#blend = null;
  }

  /**
   * Shows the camera of a shot (Cinematic mode, design 5.6). It also moves the target of the
   * orbit controls, so that a change to Free mode continues from this camera with no jump. In
   * the blend of a change into Cinematic mode, the camera on the screen goes from the camera of
   * the change to the camera of the shot, which moves too. Each frame moves the camera a part of
   * the rest of the way toward the camera of the shot (`stepOrbitBlend()` of `mode-blend.ts`), so
   * a cut in the blend does not jump.
   *
   * @param pose The camera from `cameraAt()`.
   * @param nowMs The time of the frame, in milliseconds.
   */
  follow(pose: CameraPose, nowMs = performance.now()): void {
    // Each frame of Cinematic mode clears the input, because a press in it changes no camera.
    this.#input = false;
    // A blend into Free mode ends in Cinematic mode.
    const blend = this.#blend?.toCinematic ? this.#blend : null;
    const { view, share } = blend ? this.#stepBlend(blend, pose, nowMs) : { view: pose, share: 1 };
    if (share >= 1) {
      this.#blend = null;
    }
    this.camera.position.set(...view.position);
    this.#controls.target.set(...view.target);
    this.camera.lookAt(this.#controls.target);
    this.camera.fov = view.fov;
    this.#moved = true;
    this.#following = true;
    this.#glide = null;
    this.#wanted = null;
    // A cut changes the fit at once, and a blend joins two close shots.
    const fit = pose.close ? 1 : 0;
    this.#fit = mix(this.#fit, fit, share);
    this.#fitGlide = null;
    this.#applyFrame();
    this.#updateFar();
  }

  /**
   * Shows the frame of the blend of a change into Free mode (design 2.5): the camera goes from
   * the camera of the change to the last camera of Free mode, or to the default view, and the fit
   * of a close shot goes to 0.
   *
   * @param blend The blend.
   * @param nowMs The time of the frame, in milliseconds.
   * @returns True at the end of the blend.
   */
  #blendToFree(blend: CameraBlend, nowMs: number): boolean {
    const { view, share } = this.#stepBlend(blend, this.#freeView ?? this.#defaultOrbit(), nowMs);
    this.camera.position.set(...view.position);
    this.#controls.target.set(...view.target);
    this.camera.lookAt(this.#controls.target);
    this.camera.fov = view.fov;
    this.#moved = true;
    this.#following = false;
    this.#glide = null;
    this.#wanted = null;
    this.#fit = mix(this.#fit, 0, share);
    this.#fitGlide = null;
    this.#applyFrame();
    return share >= 1;
  }

  /**
   * Moves a blend of a change of the mode to a frame (`stepOrbitBlend()`). The first frame starts
   * the blend from the camera on the screen.
   *
   * @param blend The blend.
   * @param live The live camera of the new mode.
   * @param nowMs The time of the frame, in milliseconds.
   * @returns The camera on the screen, and the share of the frame for the other values.
   */
  #stepBlend(blend: CameraBlend, live: OrbitView, nowMs: number): BlendFrame {
    const w = modeBlendWeight(nowMs - blend.startMs);
    const orbit = blend.orbit ?? startOrbitBlend(this.#shownView(), live, this.#room);
    const share = blendShare(orbit.weight, w);
    const step = stepOrbitBlend(orbit, live, w);
    blend.orbit = step.blend;
    return { view: step.view, share };
  }

  /**
   * Gives the camera on the screen.
   *
   * @returns The position, the point that the camera looks at, and the field of view.
   */
  #shownView(): OrbitView {
    const { x, y, z } = this.camera.position;
    return { position: [x, y, z], target: this.target, fov: this.camera.fov };
  }

  /**
   * Gives the default view of the stage at the current size of the canvas, with the field of
   * view of design 4.5.
   *
   * @returns The camera.
   */
  #defaultOrbit(): OrbitView {
    const view = this.#restView();
    return { position: view.position, target: view.target, fov: FIELD_OF_VIEW };
  }

  /**
   * Gives the default view of the stage at the current size of the canvas (design 4.5, camera).
   * In a venue with walls, a camera behind a wall or above the ceiling, as the default view of a
   * tall window in the hall, comes along its line of sight into the room ({@link fitViewToRoom}).
   *
   * @returns The camera and its target.
   */
  #restView(): RoomView {
    const view = defaultView(this.#stageSide, this.#width, this.#height, this.#venueView);
    return this.#room ? fitViewToRoom(this.#room, view) : view;
  }

  /**
   * Applies the inertia of the controls (Free mode), and keeps the far plane behind the stage.
   * At the first frame after a close shot, the orbit target starts to move to the stage center
   * in 0.4 s, at once with reduced motion. The camera turns to the new target, and moves out
   * from the stage center to at least 0.6 of the default distance and out of the box of the
   * stage and the players, so a drag turns the view around the stage (design 2.5). After the
   * move, a zoom stops at the near limit of {@link orbitMinDistance}. In a venue with walls, the
   * camera of each frame then stays inside the room (`#keepInRoom()`).
   *
   * In the blend of a change into Free mode, the blend moves the camera in place of the
   * controls. A drag, a pinch, or a wheel stops the blend, and the controls continue from the
   * camera on the screen.
   *
   * @param nowMs The time of the frame, in milliseconds.
   */
  update(nowMs = performance.now()): void {
    const blend = this.#blend;
    if (blend && (blend.toCinematic || this.#input)) {
      this.#blend = null;
    } else if (blend && !this.#blendToFree(blend, nowMs)) {
      this.#updateFar();
      return;
    } else if (blend) {
      this.#blend = null;
    }
    this.#input = false;

    const target = this.#controls.target;
    if (this.#following) {
      this.#following = false;
      const center = new Vector3(...defaultView(this.#stageSide, 1, 1, this.#venueView).target);
      const position = this.camera.position;
      const inside = position.distanceTo(center) < this.#nearLimit(center, position);
      if (inside || target.distanceTo(center) >= FREE_TARGET_GLIDE.minDistance) {
        const { distance } = defaultView(
          this.#stageSide,
          this.#width,
          this.#height,
          this.#venueView,
        );
        this.#glide = {
          from: target.clone(),
          startMs: nowMs,
          position: position.clone(),
          outDistance: Math.max(
            position.distanceTo(center),
            FREE_TARGET_GLIDE.outShare * distance,
            this.#nearLimit(center, position),
          ),
        };
      }
    }
    const gliding = this.#glide !== null;
    if (this.#glide) {
      const center = defaultView(this.#stageSide, 1, 1, this.#venueView).target;
      const t = this.#reducedMotion
        ? 1
        : clamp01((nowMs - this.#glide.startMs) / FREE_TARGET_GLIDE.durationMs);
      const u = smoothstep(t);
      const { from, position, outDistance } = this.#glide;
      target.set(
        from.x + (center[0] - from.x) * u,
        from.y + (center[1] - from.y) * u,
        from.z + (center[2] - from.z) * u,
      );
      // The camera moves out on the ray from the stage center through its start point.
      const ray = position.clone().sub(new Vector3(...center));
      const start = ray.length();
      ray.multiplyScalar((start + (outDistance - start) * u) / start);
      this.camera.position.set(center[0] + ray.x, center[1] + ray.y, center[2] + ray.z);
      if (t >= 1) {
        this.#glide = null;
      }
    }

    this.#glideFit(nowMs);
    // The move of the target sets the camera itself, so only the lowest limit applies in it.
    this.#controls.minDistance = this.#glide
      ? MIN_DISTANCE
      : this.#nearLimit(target, this.camera.position);
    this.#controls.update();
    this.#keepInRoom(gliding);
    this.#updateFar();
  }

  /**
   * Keeps the camera of Free mode inside the room of the venue (design 2.5), as a game camera
   * at a wall. The camera comes along its line of sight toward the target, up to the first wall
   * ({@link roomReach}). When the wall is no longer in the way, it goes back out to the distance
   * that the user chose. The room is convex and holds the target, so the reach changes
   * continuously with the direction, and a drag moves the camera with no jump. A zoom in starts
   * from the camera on the screen, so it moves the camera at once. A zoom out slows down before
   * the wall and stops at it ({@link zoomOutToReach}). It does nothing while the room holds the
   * camera nearer than the distance that the user chose. A venue with no walls keeps the camera
   * of the controls.
   *
   * The orbit controls also move the camera in their event handlers, so the distance of the
   * camera on the screen changes only by a zoom or by a limit of the controls.
   *
   * @param glide True when the move of the orbit target set the camera in this frame. Its
   *   distance is then the distance that the user chose.
   */
  #keepInRoom(glide: boolean): void {
    const room = this.#room;
    const target = this.#controls.target;
    target.toArray(scratchOrigin);
    if (!room || roomExcess(room, scratchOrigin) > 0) {
      return;
    }

    const position = this.camera.position;
    const distance = position.distanceTo(target);
    scratchSight[0] = (position.x - target.x) / distance;
    scratchSight[1] = (position.y - target.y) / distance;
    scratchSight[2] = (position.z - target.z) / distance;
    const reach = roomReach(room, scratchOrigin, scratchSight);
    const shown = this.#shown;
    let wanted = this.#wanted;
    if (glide || wanted === null) {
      wanted = distance;
    } else if (distance < shown - ZOOM_EPSILON) {
      wanted = distance;
    } else if (distance > shown + ZOOM_EPSILON && shown >= wanted - ZOOM_EPSILON) {
      wanted = zoomOutToReach(shown, distance, reach);
    }

    const next = Math.min(wanted, reach);
    if (next !== distance) {
      position.set(
        target.x + scratchSight[0] * next,
        target.y + scratchSight[1] * next,
        target.z + scratchSight[2] * next,
      );
    }
    this.#wanted = wanted;
    this.#shown = next;
  }

  /**
   * Gives the near orbit limit in the direction from a target to a camera position (design 2.5).
   *
   * @param target The orbit target.
   * @param position The camera position.
   * @returns The distance from the target, in meters.
   */
  #nearLimit(target: Vector3, position: Vector3): number {
    const direction = scratchPoint.subVectors(position, target).normalize();
    return orbitMinDistance(target.toArray(), direction.toArray(), this.#stageSide, this.#stageTop);
  }

  /**
   * Takes the fit of a close shot to 0 in Free mode, with the move of the orbit target: in 0.4 s
   * with a smoothstep, at once with reduced motion. Thus the change to Free mode does not jump.
   *
   * @param nowMs The time of the frame, in milliseconds.
   */
  #glideFit(nowMs: number): void {
    if (this.#fit <= 0) {
      return;
    }
    this.#fitGlide ??= { from: this.#fit, startMs: nowMs };
    const { from, startMs } = this.#fitGlide;
    const t = this.#reducedMotion ? 1 : clamp01((nowMs - startMs) / FREE_TARGET_GLIDE.durationMs);
    this.#fit = from * (1 - smoothstep(t));
    if (t >= 1) {
      this.#fit = 0;
      this.#fitGlide = null;
    }
    this.#applyFrame();
  }

  /**
   * Connects the orbit controls to the element that gets the pointer events. A camera that comes
   * with no element gets the events only after this call.
   *
   * @param element The canvas of the page.
   */
  connect(element: HTMLElement): void {
    this.#controls.connect(element);
  }

  /** Removes the event listeners of the orbit controls from the canvas. */
  dispose(): void {
    if (this.#controls.domElement) {
      this.#controls.dispose();
    }
  }

  /**
   * Gives the box of the image of the camera before the clear of the first screen: the frame of
   * Free mode mixed with the letterbox by the share of Cinematic mode.
   *
   * @param frame The frame of Free mode.
   * @returns The box, in CSS pixels.
   */
  #imageBox(frame: ViewFrame): FrameBox {
    const free = boxOfFrame(frame, this.#width, this.#height);
    return mixBox(free, this.cinemaBox, this.#cinema);
  }

  /**
   * The frame of Cinematic mode on the canvas: the letterbox above the strip of the page (design
   * 2.5), in CSS pixels.
   */
  get cinemaBox(): FrameBox {
    return letterbox(this.#width, this.#height, this.#cover.strip);
  }

  /**
   * Gives the frame of Free mode before the clear of the first screen: the free area of the page,
   * with the stage fitted above the strip of the note lights or of the sheet music (design 2.5).
   *
   * @returns The frame.
   */
  #freeFrame(): ViewFrame {
    const frame = viewFrame(this.#width, this.#height, this.#cover, this.#fit);
    const stage = this.#cover.strip > 0 && this.#cinema < 1 ? this.#stageBox() : null;
    if (!stage) {
      return frame;
    }
    const onCanvas = boxOnCanvas(stage, this.#width, this.#height, frame);
    return fitAboveStrip(frame, onCanvas, this.#height, this.#cover.strip);
  }

  /**
   * Sets the aspect and the view offset of the frame. The caller updates the projection matrix.
   * In Free mode, the image has the aspect of the canvas. In Cinematic mode, it has the aspect
   * `CINEMA_ASPECT`, and the canvas shows the image and the scene around it (design 2.5).
   */
  #applyFrame(): void {
    const frame = this.#freeFrame();
    if (this.#cinema <= 0) {
      this.#frame = clearedFrame(frame, this.#clear);
      this.camera.aspect = this.#width / this.#height;
      this.camera.setViewOffset(...viewOffset(this.#width, this.#height, this.#frame));
      return;
    }

    const box = clearedBox(this.#imageBox(frame), this.#clear);
    this.#frame = { x: box.x, y: box.y, scale: box.height / this.#height };
    this.camera.aspect = this.#cinema >= 1 ? CINEMA_ASPECT : box.width / box.height;
    this.camera.setViewOffset(
      box.width,
      box.height,
      box.width / 2 - box.x,
      box.height / 2 - box.y,
      this.#width,
      this.#height,
    );
  }

  #updateFar(): void {
    const distance = this.camera.position.distanceTo(this.#controls.target);
    this.camera.far = Math.max(farPlane(distance, this.#stageSide), this.#leastFar);
    this.camera.updateProjectionMatrix();
  }
}
