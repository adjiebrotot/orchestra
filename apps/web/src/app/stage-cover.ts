import { DRAWER_COVER, sheetLift } from '@pawchestra/core/shots/frame.ts';
import type { FrameCover } from '@pawchestra/core/shots/frame.ts';

interface CoverState {
  readonly phone: boolean;
  readonly drawerOpen: boolean;
  /** In CSS pixels. */
  readonly height: number;
  /** In CSS pixels. */
  readonly strip: number;
}

/** All values except `share` are in CSS pixels (design 2.8). */
export const ROLL_HEIGHT = { lane: 14, pad: 36, min: 96, share: 0.36 } as const;

/** In CSS pixels (design 2.8). */
export function noteLightsHeight(seatCount: number, height: number): number {
  const lanes = seatCount * ROLL_HEIGHT.lane + ROLL_HEIGHT.pad;
  return Math.round(Math.max(ROLL_HEIGHT.min, Math.min(lanes, ROLL_HEIGHT.share * height)));
}

/**
 * Matches `--bar-zone` in `ui.css` and `sheet.css`, in CSS pixels. Reserves space for the bar
 * so showing the bar does not move a strip over the stage.
 */
const STRIP_BASE = 80;

/** Computes the UI cover that shifts the camera frame (design 2.5, 2.8, 11.6). */
export function stageCover(state: CoverState): FrameCover {
  const strip = state.strip > 0 ? state.strip + STRIP_BASE : 0;
  if (state.phone) {
    return state.drawerOpen
      ? { right: 0, lift: sheetLift(state.height), strip: 0 }
      : { right: 0, lift: 0, strip };
  }
  return { right: state.drawerOpen ? DRAWER_COVER : 0, lift: 0, strip };
}
