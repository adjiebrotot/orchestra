import type { WebGLRenderTarget } from 'three';

import { CINEMA_ASPECT } from '@pawchestra/core/shots/view.ts';

/** A box on the canvas, in CSS pixels (design 2.5, 4.5). */
export interface FrameBox {
  /** The middle of the box, from the left edge of the canvas. */
  readonly x: number;
  /** The middle of the box, from the top edge of the canvas. */
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A part of a render target in texture coordinates, from 0 to 1, with y up. */
export interface UvRect {
  readonly left: number;
  readonly bottom: number;
  readonly right: number;
  readonly top: number;
}

/**
 * Gives the frame of Cinematic mode, in CSS pixels (design 2.5): the largest box of `aspect`
 * inside the canvas above `strip`, the height covered at the bottom of the canvas. The aspect is
 * {@link CINEMA_ASPECT}, or the aspect of the video of a full-frame render, so the frame fills the
 * canvas (design 2.5, render).
 */
export function letterbox(
  width: number,
  height: number,
  strip = 0,
  aspect = CINEMA_ASPECT,
): FrameBox {
  const free = height - strip;
  const box =
    width / free > aspect
      ? { width: free * aspect, height: free }
      : { width, height: width / aspect };
  return { x: width / 2, y: Math.min(height / 2, free - box.height / 2), ...box };
}

/**
 * Gives the vertical field of view of a shot in a frame that is narrower than 21:9 (design 2.5,
 * render). The frame keeps the horizontal angle of the shot and shows more above and below it, as
 * the open matte of a film. The growth of the tangent of the half angle stops at `grow`
 * (`MATTE_GROW` of `shots/view.ts`), so a close shot in a vertical video keeps the middle of its
 * width, where its subject stands. A frame of 21:9 or wider keeps the field of view.
 *
 * @param fov The vertical field of view of the shot at the aspect {@link CINEMA_ASPECT}, in
 *   degrees.
 * @param aspect The aspect of the frame.
 * @param grow The largest factor of the tangent of the half angle. Infinity keeps the full width.
 * @returns The vertical field of view, in degrees.
 */
export function openMatteFov(fov: number, aspect: number, grow = Number.POSITIVE_INFINITY): number {
  if (aspect >= CINEMA_ASPECT) {
    return fov;
  }
  const half = (fov / 2) * (Math.PI / 180);
  const factor = Math.min(CINEMA_ASPECT / aspect, Math.max(1, grow));
  return 2 * Math.atan(Math.tan(half) * factor) * (180 / Math.PI);
}

/** Mixes two boxes by `share`, from 0 to 1. */
export function mixBox(from: FrameBox, to: FrameBox, share: number): FrameBox {
  return {
    x: from.x + (to.x - from.x) * share,
    y: from.y + (to.y - from.y) * share,
    width: from.width + (to.width - from.width) * share,
    height: from.height + (to.height - from.height) * share,
  };
}

/** Gives the part of a target that a box covers, in texture coordinates with y up. */
export function uvRectOf(box: FrameBox, width: number, height: number): UvRect {
  return {
    left: (box.x - box.width / 2) / width,
    right: (box.x + box.width / 2) / width,
    bottom: 1 - (box.y + box.height / 2) / height,
    top: 1 - (box.y - box.height / 2) / height,
  };
}

/**
 * Limits the passes into a target to a part of the canvas with the scissor, or `null` for the full
 * target (design 2.5). The target keeps its size, so a move of the bars allocates nothing.
 */
export function cropTarget(target: WebGLRenderTarget, rect: UvRect | null): void {
  if (!rect) {
    target.scissorTest = false;
    return;
  }
  const { width, height } = target;
  const left = Math.max(0, Math.floor(rect.left * width));
  const bottom = Math.max(0, Math.floor(rect.bottom * height));
  const right = Math.min(width, Math.ceil(rect.right * width));
  const top = Math.min(height, Math.ceil(rect.top * height));
  target.scissor.set(left, bottom, Math.max(1, right - left), Math.max(1, top - bottom));
  target.scissorTest = true;
}
