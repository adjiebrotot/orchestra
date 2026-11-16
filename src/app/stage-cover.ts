import { DRAWER_COVER, sheetLift } from '../shots/frame.ts';
import type { FrameCover } from '../shots/frame.ts';

/** The state of the page that moves the frame of the camera (design 2.8). */
interface CoverState {
  /** True in the phone layout (`PHONE_LAYOUT_QUERY`): the drawer is a sheet above the bar. */
  readonly phone: boolean;
  readonly drawerOpen: boolean;
  /** The height of the canvas, in CSS pixels. */
  readonly height: number;
  /**
   * The height of the strip above the bar, in CSS pixels, or 0 for none: the roll of the note
   * lights (2.8), or the sheet music (11.6). The page shows at most one of the two.
   */
  readonly strip: number;
}

/**
 * The height of the roll of the note lights (design 2.8): the height of the lane of one seat,
 * the free height above and below the lanes for the lights, the least height, and the largest
 * height as a share of the height of the window. All but the share are in CSS pixels.
 */
export const ROLL_HEIGHT = { lane: 14, pad: 36, min: 96, share: 0.36 } as const;

/**
 * Gives the height of the roll of the note lights (design 2.8): one lane for each seat, up to a
 * share of the height of the window. The lanes of a large orchestra are then lower.
 *
 * @param seatCount The number of seats of the piece.
 * @param height The height of the window, in CSS pixels.
 * @returns The height of the roll, in CSS pixels.
 */
export function noteLightsHeight(seatCount: number, height: number): number {
  const lanes = seatCount * ROLL_HEIGHT.lane + ROLL_HEIGHT.pad;
  return Math.round(Math.max(ROLL_HEIGHT.min, Math.min(lanes, ROLL_HEIGHT.share * height)));
}

/**
 * Gives the parts of the page over the canvas that move the frame (design 2.8). The open drawer
 * of a wider screen covers 352 px at the right, so the frame moves 176 px to the left. Above the
 * sheet of a phone, the frame moves up by 30% of the height less 20 px. The sheet covers the note
 * lights. Else the strip of the note lights or of the sheet music moves the frame up by half of
 * its height (11.6).
 *
 * @param state The state of the page.
 * @returns The cover.
 */
export function stageCover(state: CoverState): FrameCover {
  // The stage stays in the middle of the free area above the strip.
  const lift = state.strip / 2;
  if (state.phone) {
    return { right: 0, lift: state.drawerOpen ? sheetLift(state.height) : lift };
  }
  return { right: state.drawerOpen ? DRAWER_COVER : 0, lift };
}
