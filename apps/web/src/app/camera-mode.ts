import { isClick } from './pick.ts';
import type { PointerPoint } from './pick.ts';

/** The two camera modes (design 2.5). */
export type CameraMode = 'cinematic' | 'free';

export type CameraEvent = 'drag' | 'wheel' | 'pinch' | 'click' | 'toggle' | 'reset' | 'new-piece';

/** Gives the camera mode after an event (design 2.5). */
export function nextMode(mode: CameraMode, event: CameraEvent): CameraMode {
  switch (event) {
    case 'drag':
    case 'wheel':
    case 'pinch':
    case 'reset':
      return 'free';
    case 'toggle':
      return mode === 'cinematic' ? 'free' : 'cinematic';
    case 'click':
    case 'new-piece':
      return mode;
  }
}

export const TURN_HINT_TEXT = 'Turn the phone for a larger film.';

export const DRAG_HINT_TEXT = 'Drag to look around';

/** Gives a drag or pinch event after motion past the click threshold (design 2.3, 2.5). */
export function motionEvent(
  down: PointerPoint,
  now: PointerPoint,
  pointers: number,
): CameraEvent | null {
  if (isClick(down, now)) {
    return null;
  }
  return pointers >= 2 ? 'pinch' : 'drag';
}
