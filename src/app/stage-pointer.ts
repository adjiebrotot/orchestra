import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { motionEvent } from './camera-mode.ts';
import type { CameraEvent } from './camera-mode.ts';
import { isClick } from './pick.ts';
import type { PointerPoint, Ray } from './pick.ts';

/** The actions of the pointers on the stage (design 2.3, 2.5). */
export interface StagePointerActions {
  /**
   * Gets a motion of the view: a drag of more than 4 px, a pinch, or a wheel.
   *
   * @param event `drag`, `pinch`, or `wheel`.
   */
  onMotion(event: CameraEvent): void;
  /**
   * Gets a click on the stage: a press and a release of one pointer with no drag.
   *
   * @param point The point of the click on the canvas, in CSS pixels.
   */
  onClick(point: PointerPoint): void;
}

/**
 * Follows the pointers on the stage: a drag of more than 4 px, a pinch, or a wheel is a motion of
 * the view, and a press and a release of one pointer with no drag is a click (design 2.3, 2.5).
 *
 * @param canvas The canvas of the stage.
 * @param actions The actions of the motions and the clicks.
 */
export function listenToStage(canvas: HTMLCanvasElement, actions: StagePointerActions): void {
  /** The press of each pointer that is down on the stage. */
  const presses = new Map<number, PointerPoint>();
  canvas.addEventListener('pointerdown', (event) => {
    presses.set(event.pointerId, { x: event.offsetX, y: event.offsetY });
  });
  canvas.addEventListener('pointermove', (event) => {
    const press = presses.get(event.pointerId);
    if (!press) {
      return;
    }
    const motion = motionEvent(press, { x: event.offsetX, y: event.offsetY }, presses.size);
    if (motion) {
      actions.onMotion(motion);
    }
  });
  canvas.addEventListener('pointerup', (event) => {
    const press = presses.get(event.pointerId);
    const up = { x: event.offsetX, y: event.offsetY };
    if (press && presses.size === 1 && isClick(press, up)) {
      actions.onClick(up);
    }
    presses.delete(event.pointerId);
  });
  canvas.addEventListener('pointercancel', (event) => {
    presses.delete(event.pointerId);
  });
  canvas.addEventListener(
    'wheel',
    () => {
      actions.onMotion('wheel');
    },
    { passive: true },
  );
}

/**
 * Gives the ray of a click on the stage, from the camera of the view through the point.
 *
 * @param camera The camera of the view.
 * @param canvas The canvas of the stage.
 * @param point The point of the click on the canvas, in CSS pixels.
 * @returns The ray in the stage axes.
 */
export function stageRay(
  camera: PerspectiveCamera,
  canvas: HTMLCanvasElement,
  point: PointerPoint,
): Ray {
  const width = Math.max(1, canvas.clientWidth);
  const height = Math.max(1, canvas.clientHeight);
  const origin = camera.getWorldPosition(new Vector3());
  const far = new Vector3((point.x / width) * 2 - 1, 1 - (point.y / height) * 2, 0.5);
  const direction = far.unproject(camera).sub(origin).normalize();
  return { origin: origin.toArray(), direction: direction.toArray() };
}
