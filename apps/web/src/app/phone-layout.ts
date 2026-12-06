/** Matches `ui.css` (design 2.8). */
export const PHONE_LAYOUT_QUERY = '(max-width: 699px)';

const SHEET_CLOSE_SHARE = 0.25;

/** In CSS pixels. */
const SHEET_CLOSE_PX = 80;

/** In CSS pixels, down positive (design 2.8). */
export function sheetOffset(dragPx: number): number {
  return Math.max(0, dragPx);
}

/** In CSS pixels (design 2.8). */
export function sheetCloses(dragPx: number, sheetPx: number): boolean {
  return dragPx > Math.min(SHEET_CLOSE_PX, sheetPx * SHEET_CLOSE_SHARE);
}
