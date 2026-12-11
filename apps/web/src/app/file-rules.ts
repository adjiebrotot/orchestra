import { MAX_FILE_BYTES } from '@pawchestra/core/midi/parse.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import type { FileError, Score, SectionCounts, SectionSize } from '@pawchestra/core/score/types.ts';

/** The message text of each reason to refuse a file (design 2.8, 3.3). */
export const FILE_ERROR_TEXTS = {
  'not-midi': 'This file is not a valid MIDI file.',
  'format-2': 'This MIDI file uses format 2. The player supports format 0 and format 1 only.',
  'too-large': 'This file is larger than 4 MB. Select a smaller file.',
  'no-notes': 'This MIDI file has no notes.',
} as const satisfies Readonly<Record<FileError, string>>;

export const DROP_TEXT = 'Drop the MIDI file to play it.';

export const MIDI_FILE_TYPES = '.mid,.midi,audio/midi,audio/x-midi';

export interface FileSource {
  /** In bytes. */
  readonly size: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}

type FileReadResult =
  | {
      readonly ok: true;
      readonly score: Score;
      readonly bytes: Uint8Array;
    }
  | { readonly ok: false; readonly error: FileError };

/**
 * Checks the size before reading the file into memory (design 2.1, 3.3). `counts` are the player
 * counts of the panel "Orchestra".
 */
export async function readScoreFile(
  file: FileSource,
  sectionSize: SectionSize,
  counts: SectionCounts = {},
): Promise<FileReadResult> {
  if (file.size > MAX_FILE_BYTES) {
    return { ok: false, error: 'too-large' };
  }
  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    // A folder, or a file that the system removed after the drop, cannot be read.
    return { ok: false, error: 'not-midi' };
  }
  const result = buildScore(bytes, sectionSize, counts);
  return result.ok ? { ok: true, score: result.score, bytes } : result;
}

export function dragHasFiles(types: readonly string[]): boolean {
  return types.includes('Files');
}
