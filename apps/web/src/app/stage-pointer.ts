import { Vector3 } from 'three';
import type { PerspectiveCamera } from 'three';
import { motionEvent } from './camera-mode.ts';
import type { CameraEvent } from './camera-mode.ts';
import { isClick } from './pick.ts';
import type { PointerPoint, Ray } from './pick.ts';

interface StagePointerActions {
  onMotion(event: CameraEvent): void;
  /** `point` is in CSS pixels on the canvas. */
  onClick(point: PointerPoint): void;
}

/** Tracks drag, pinch, wheel, and single-pointer clicks on the stage (design 2.3, 2.5). */
export function listenToStage(canvas: HTMLCanvasElement, actions: StagePointerActions): void {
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

/** Gives the ray in stage axes for a click at `point` in CSS pixels. */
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
