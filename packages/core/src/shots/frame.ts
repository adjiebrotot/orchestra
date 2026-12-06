import { VIEW_OFFSET_Y } from './view.ts';
import { clamp01 } from '../math.ts';

/**
 * The part of the canvas that shows the frame of the camera, in CSS pixels (design 4.5, camera).
 * The frame is the image of the field of view at the aspect of the canvas. The canvas always
 * fills the window, and the camera also renders the area outside the frame, so the scene
 * continues under the bar and the drawer.
 */
export interface ViewFrame {
  /** The size of the frame divided by the size of the canvas: 1, or less to fit a free area. */
  readonly scale: number;
  /** The middle of the frame, from the left edge of the canvas. */
  readonly x: number;
  /** The middle of the frame, from the top edge of the canvas. */
  readonly y: number;
}

/** The parts of the page over the canvas that move the frame (design 2.8, 4.5). */
export interface FrameCover {
  /** The width that the open drawer of a wide window covers at the right, or 0. */
  readonly right: number;
  /** The move of the frame up above the sheet of a phone, or 0. */
  readonly lift: number;
  /**
   * The height that a strip above the bar and the bar below it cover at the bottom of the canvas:
   * the note lights (2.8) or the sheet music (11.6), or 0 for none.
   */
  readonly strip: number;
}

/** A box on the canvas, in CSS pixels. */
export interface ScreenBox {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The height that the bar covers at the bottom of the canvas, in CSS pixels (design 2.8). */
export const BAR_COVER = 2 * VIEW_OFFSET_Y;

/**
 * The width that the open drawer of a wide window covers at the right, in CSS pixels: the panel of
 * 340 px and its gap of 12 px (design 2.8).
 */
export const DRAWER_COVER = 352;

/** `share` is a share of the height, and `below` is in CSS pixels. */
const SHEET_LIFT = { share: 0.3, below: 20 } as const;

/**
 * Calculates the frame of the camera on the canvas, in CSS pixels (design 4.5, camera). `fit` is
 * the share of the fit of a close shot into the free area, from 0 to 1 (design 5.6).
 */
export function viewFrame(width: number, height: number, cover: FrameCover, fit = 0): ViewFrame {
  const freeWidth = width - cover.right;
  const freeHeight = height - BAR_COVER;
  const fitted = Math.min(1, freeWidth / width, freeHeight / height);
  return {
    scale: 1 - fit * (1 - fitted),
    x: freeWidth / 2,
    y: freeHeight / 2 - cover.lift,
  };
}

/**
 * The fit of the stage above a strip (design 2.5): the highest place of the top of the stage on
 * the canvas, below the logo and the title, in CSS pixels, and the least scale of the frame.
 */
const STRIP_FIT = { top: 136, least: 0.25 } as const;

/**
 * Fits the stage and the players above the strip of the note lights or of the sheet music, in CSS
 * pixels (design 2.5, 11.6). The strip covers the canvas from its bottom edge, or from the front
 * edge of a stage below that edge, so that a strip of 0 changes nothing.
 */
export function fitAboveStrip(
  frame: ViewFrame,
  stage: ScreenBox,
  height: number,
  strip: number,
): ViewFrame {
  const stripTop = Math.max(height, stage.bottom) - strip;
  const over = stage.bottom - stripTop;
  if (over <= 0) {
    return frame;
  }

  const lift = Math.min(over, Math.max(0, stage.top - STRIP_FIT.top));
  const top = stage.top - lift;
  const factor = Math.max(
    STRIP_FIT.least,
    Math.min(1, (stripTop - top) / (stage.bottom - stage.top)),
  );
  const middle = (stage.left + stage.right) / 2;
  return clearedFrame({ ...frame, y: frame.y - lift }, { factor, x: middle, y: top });
}

/** The space between the stage and the play button of the first screen, in CSS pixels. */
const FIRST_SCREEN_MARGIN = 12;

/**
 * Gives the move of the frame up above the sheet of a phone, in CSS pixels, so that the stage
 * shows between the title and the sheet (design 2.8). `height` is in CSS pixels.
 */
export function sheetLift(height: number): number {
  return SHEET_LIFT.share * height - SHEET_LIFT.below;
}

/**
 * Gives the arguments of `PerspectiveCamera.setViewOffset()` for a canvas in CSS pixels. The full
 * image of the camera is the frame, and the sub-view is the canvas.
 */
export function viewOffset(
  width: number,
  height: number,
  frame: ViewFrame,
): [number, number, number, number, number, number] {
  const fullWidth = width * frame.scale;
  const fullHeight = height * frame.scale;
  return [fullWidth, fullHeight, fullWidth / 2 - frame.x, fullHeight / 2 - frame.y, width, height];
}

/**
 * Gives the box on the canvas, in CSS pixels, from its box in the units of the view (from -1 to 1,
 * y up).
 */
export function boxOnCanvas(
  box: ScreenBox,
  width: number,
  height: number,
  frame: ViewFrame,
): ScreenBox {
  const halfWidth = (width * frame.scale) / 2;
  const halfHeight = (height * frame.scale) / 2;
  return {
    left: frame.x + box.left * halfWidth,
    right: frame.x + box.right * halfWidth,
    top: frame.y - box.top * halfHeight,
    bottom: frame.y - box.bottom * halfHeight,
  };
}

/** The scale of the frame that keeps the stage clear of the play button, and its fixed point. */
export interface FrameClear {
  /** The factor of the scale of the frame, from 0 to 1. */
  readonly factor: number;
  /** The point of the canvas that does not move, in CSS pixels. */
  readonly x: number;
  readonly y: number;
}

export const NO_CLEAR: FrameClear = { factor: 1, x: 0, y: 0 };

/**
 * The smallest factor of the clear of the first screen. A factor of 0 would give a frame with no
 * size, and a camera with no aspect.
 */
const MIN_CLEAR_FACTOR = 0.2;

/**
 * Calculates the scale of the frame that keeps `stage` clear of the play button `ring` on the first
 * screen, in CSS pixels (design 2.2, 2.8). On a short and wide screen the button stands to the
 * right of the stage, and in a low view of the hall the top of the stage stands below the clearance
 * line.
 */
export function clearFirstScreen(stage: ScreenBox, ring: ScreenBox): FrameClear {
  const middle = (stage.left + stage.right) / 2;
  const height = (stage.top + stage.bottom) / 2;
  if (ring.left > (middle + stage.right) / 2) {
    const room = ring.left - FIRST_SCREEN_MARGIN - stage.left;
    const factor = Math.max(MIN_CLEAR_FACTOR, clamp01(room / (stage.right - stage.left)));
    return { factor, x: stage.left, y: height };
  }
  const line = ring.top - FIRST_SCREEN_MARGIN;
  if (stage.top >= line) {
    const factor = Math.max(MIN_CLEAR_FACTOR, clamp01(line / stage.bottom));
    return { factor, x: middle, y: 0 };
  }
  const factor = Math.max(
    MIN_CLEAR_FACTOR,
    clamp01((line - stage.top) / (stage.bottom - stage.top)),
  );
  return { factor, x: middle, y: stage.top };
}

export function clearedFrame(frame: ViewFrame, clear: FrameClear): ViewFrame {
  const { factor, x, y } = clear;
  return {
    scale: frame.scale * factor,
    x: x + (frame.x - x) * factor,
    y: y + (frame.y - y) * factor,
  };
}
