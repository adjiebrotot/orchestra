/** Matches `--title-shade` in `ui.css`, from 0 to 255. */
export const SHADE_RGB = [11, 9, 8] as const;

/** Matches `--title-shade` in `ui.css` (design 2.8). */
export const SHADE_ALPHA = 0.8;

/** In CSS pixels (`tools/measure/e2e/title-shade.e2e.ts`). */
export const LINE_MARGIN = 4;

const LINEAR = Float32Array.from({ length: 256 }, (_, byte) => {
  const s = byte / 255;
  return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
});

/** Calculates the relative luminance of WCAG 2.2 (0 to 1) from sRGB bytes (0 to 255). */
export function relativeLuminance(r: number, g: number, b: number): number {
  return 0.2126 * (LINEAR[r] ?? 0) + 0.7152 * (LINEAR[g] ?? 0) + 0.0722 * (LINEAR[b] ?? 0);
}
