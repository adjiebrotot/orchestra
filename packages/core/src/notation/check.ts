import { buildScore } from '../score/score.ts';
import { checkScoreWith } from './score-check.ts';
import type { ScoreCheck } from './types.ts';

/**
 * Checks a score text and makes its MIDI bytes with `buildScore()` (design 11.4). The chunk
 * `editor` calls `checkScoreWith()` instead, so that it imports no module of the first download
 * (design 7.2).
 */
export function checkScore(text: string): ScoreCheck {
  return checkScoreWith(text, (bytes) => {
    const built = buildScore(bytes, 'auto');
    return built.ok ? null : built.error;
  });
}
