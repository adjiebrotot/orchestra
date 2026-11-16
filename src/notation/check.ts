import type { Problem } from '../library/api.ts';
import { buildScore } from '../score/score.ts';
import type { FileError } from '../score/types.ts';
import { scoreLines } from './bars.ts';
import { readScore } from './engine.ts';
import { SCORE_LIMITS, problem, readHeader } from './profile.ts';
import { scoreMidi } from './to-midi.ts';
import type { ScoreCheck } from './types.ts';

/** The message of each reason of `buildScore()` to refuse the bytes of a score text. */
const FILE_MESSAGES: Readonly<Record<FileError, string>> = {
  'not-midi': 'The music of the score does not make a valid MIDI file.',
  'format-2': 'The music of the score does not make a valid MIDI file.',
  'too-large': 'The music of the score makes a MIDI file that is too large.',
  'no-notes': 'The score has no notes.',
};

/**
 * Checks a score text and makes its MIDI bytes (design 11.4). The page and the server run the
 * same function, so a text that the editor accepts also saves. The checks run in this order, and
 * a failed step ends the run: the size, the profile, the syntax and the bars, and the file.
 *
 * @param text The score text.
 * @returns The tune and its bytes, or the problems.
 */
export function checkScore(text: string): ScoreCheck {
  if (text.length > SCORE_LIMITS.chars) {
    const message = `The score text has ${text.length} characters. The limit is ${SCORE_LIMITS.chars}.`;
    return { ok: false, problems: [problem(1, 1, 'size', message)] };
  }

  const header = readHeader(text);
  const lines = scoreLines(text);
  const profile: Problem[] = [...header.problems, ...lines.problems];
  if (profile.length > 0) {
    return { ok: false, problems: profile };
  }

  const read = readScore(text);
  if (!read.tune) {
    return { ok: false, problems: read.problems };
  }

  const midi = scoreMidi(read.tune);
  const built = buildScore(midi.bytes, 'auto');
  if (!built.ok) {
    return { ok: false, problems: [problem(1, 1, 'file', FILE_MESSAGES[built.error])] };
  }
  return { ok: true, tune: read.tune, midi };
}
