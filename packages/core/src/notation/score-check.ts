import type { Problem } from '../contract/api.ts';
import type { FileError } from '../score/types.ts';
import { scoreLines } from './bars.ts';
import { readScore } from './engine.ts';
import { SCORE_LIMITS, problem, readHeader } from './profile.ts';
import { scoreMidi } from './to-midi.ts';
import type { ScoreCheck } from './types.ts';

const FILE_MESSAGES: Readonly<Record<FileError, string>> = {
  'not-midi': 'The music of the score does not make a valid MIDI file.',
  'format-2': 'The music of the score does not make a valid MIDI file.',
  'too-large': 'The music of the score makes a MIDI file that is too large.',
  'no-notes': 'The score has no notes.',
};

/** Checks the MIDI bytes with the file rules of design 3.3, returning `null` if valid. */
export type BytesCheck = (bytes: Uint8Array) => FileError | null;

/**
 * Checks a score text and makes its MIDI bytes (design 11.4). The page and the server run the
 * same checks, stopping at the first failed stage.
 */
export function checkScoreWith(text: string, checkBytes: BytesCheck): ScoreCheck {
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
  const error = checkBytes(midi.bytes);
  if (error !== null) {
    return { ok: false, problems: [problem(1, 1, 'file', FILE_MESSAGES[error])] };
  }
  return { ok: true, tune: read.tune, midi };
}
