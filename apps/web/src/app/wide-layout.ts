/** In CSS pixels (design 2.8). */
const WIDE_MIN_WIDTH_PX = 1200;

const WIDE_MIN_ASPECT = [3, 2] as const;

/** Matches `ui.css` so the load state stands beside the drawer that opens at start (design 2.8). */
export const WIDE_LAYOUT_QUERY = `(min-width: ${WIDE_MIN_WIDTH_PX}px) and (min-aspect-ratio: ${WIDE_MIN_ASPECT[0]}/${WIDE_MIN_ASPECT[1]})`;

/** In CSS pixels (design 2.3, 2.8). */
export function isWideLayout(width: number, height: number): boolean {
  const [aspectWidth, aspectHeight] = WIDE_MIN_ASPECT;
  return width >= WIDE_MIN_WIDTH_PX && width * aspectHeight >= height * aspectWidth;
}
