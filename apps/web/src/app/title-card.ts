import { smoothstep } from '@pawchestra/core/math.ts';

/** In song seconds (design 2.8). */
const TITLE_CARD = {
  /** A play reads song time 0 for one frame before its count-in, so the card starts after 0. */
  inSec: 0.3,
  fadeInSec: 1.2,
  outSec: 5.5,
  fadeOutSec: 1.5,
} as const;

interface TitleCardFrame {
  readonly cinematic: boolean;
  readonly played: boolean;
  /** In song seconds. */
  readonly songSec: number;
  readonly still: boolean;
}

/** Returns opacity from 0 to 1 (design 2.8). */
export function titleCardLevel(frame: TitleCardFrame): number {
  if (!frame.cinematic || !frame.played) {
    return 0;
  }

  const { inSec, fadeInSec, outSec, fadeOutSec } = TITLE_CARD;
  const t = frame.songSec;
  if (frame.still) {
    return t >= inSec && t < outSec + fadeOutSec / 2 ? 1 : 0;
  }
  return Math.min(smoothstep((t - inSec) / fadeInSec), 1 - smoothstep((t - outSec) / fadeOutSec));
}
