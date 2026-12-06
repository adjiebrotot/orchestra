import { END_BOW_SEC } from '@pawchestra/core/pose/end-bow.ts';
import { DEMO_IDS } from '@pawchestra/core/contract/demos.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import { clamp01 } from '@pawchestra/core/math.ts';

/** In seconds after the song end (design 2.8). */
const END_CARD = {
  /** Waits for the bow of the conductor (design 5.4), because an earlier card hides the bow. */
  inSec: END_BOW_SEC,
  fadeInSec: 0.8,
  countSec: 10,
} as const;

interface EndCardFrame {
  readonly ended: boolean;
  /** In seconds. */
  readonly sinceEndSec: number;
  readonly still: boolean;
}

export interface EndCardView {
  /** Opacity, from 0 to 1. */
  readonly level: number;
  /** From 0 to 1. */
  readonly countShare: number;
}

/** Calculates the end card of a frame (design 2.8). */
export function endCardView(frame: EndCardFrame): EndCardView {
  if (!frame.ended) {
    return { level: 0, countShare: 0 };
  }

  const { inSec, fadeInSec, countSec } = END_CARD;
  const t = frame.sinceEndSec - inSec;
  const countShare = clamp01(t / countSec);
  if (frame.still) {
    return { level: t >= 0 ? 1 : 0, countShare };
  }
  return { level: clamp01(t / fadeInSec), countShare };
}

export function nextDemo(id: DemoId): DemoId {
  const at = DEMO_IDS.indexOf(id);
  return DEMO_IDS[(at + 1) % DEMO_IDS.length] ?? DEMO_IDS[0];
}

export const PLAY_AGAIN_TEXT = 'Play again';

export function nextText(title: string): string {
  return `Next: ${title}`;
}
