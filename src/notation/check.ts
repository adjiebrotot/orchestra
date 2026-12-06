import { buildScore } from '@pawchestra/core/score/score.ts';
import { checkScoreWith } from './score-check.ts';
import type { ScoreCheck } from './types.ts';

/**
 * Checks a score text and makes its MIDI bytes (design 11.4), with `buildScore()` as the check of
 * the bytes. The server and the tools use this function. The chunk `editor` calls
 * `checkScoreWith()` with the same check, which the app gives it, so that the chunk imports no
 * module of the first download (design 7.2).
 *
 * @param text The score text.
 * @returns The tune and its bytes, or the problems.
 */
export function checkScore(text: string): ScoreCheck {
  return checkScoreWith(text, (bytes) => {
    const built = buildScore(bytes, 'auto');
    return built.ok ? null : built.error;
  });
}
