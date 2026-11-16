import { DRAWER_COVER, sheetLift } from '../shots/frame.ts';
import type { FrameCover } from '../shots/frame.ts';

/** The state of the page that moves the frame of the camera (design 2.8). */
interface CoverState {
  /** True in the phone layout (`PHONE_LAYOUT_QUERY`): the drawer is a sheet above the bar. */
  readonly phone: boolean;
  readonly drawerOpen: boolean;
  /** The height of the canvas, in CSS pixels. */
  readonly height: number;
  /** True while the note lights show above the bar (design 2.8). */
  readonly noteLights: boolean;
}

/** The limits of the height of the roll of the note lights, as `--note-lights-height` of `ui.css`. */
const ROLL_HEIGHT = { min: 104, share: 0.2, max: 184 } as const;

/**
 * Gives the move of the frame up above the note lights (design 2.8): half of the height of their
 * roll, so that the stage stays in the middle of the free area above it.
 *
 * @param height The height of the window, in CSS pixels.
 * @returns The move up, in CSS pixels.
 */
function noteLightsLift(height: number): number {
  return Math.min(ROLL_HEIGHT.max, Math.max(ROLL_HEIGHT.min, ROLL_HEIGHT.share * height)) / 2;
}

/**
 * Gives the parts of the page over the canvas that move the frame (design 2.8). The open drawer
 * of a wider screen covers 352 px at the right, so the frame moves 176 px to the left. Above the
 * sheet of a phone, the frame moves up by 30% of the height less 20 px. The sheet covers the note
 * lights. Else the note lights move the frame up by half of the height of their roll.
 *
 * @param state The state of the page.
 * @returns The cover.
 */
export function stageCover(state: CoverState): FrameCover {
  const lift = state.noteLights ? noteLightsLift(state.height) : 0;
  if (state.phone) {
    return { right: 0, lift: state.drawerOpen ? sheetLift(state.height) : lift };
  }
  return { right: state.drawerOpen ? DRAWER_COVER : 0, lift };
}
