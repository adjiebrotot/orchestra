import { parseMidi } from './parse.ts';
import { writeSmf } from './smf.ts';
import type { SmfFile } from './smf.ts';
import type { MidiFile } from './types.ts';

/**
 * Parses a test file with the real parser. It stands apart from `writeSmf()`, so that a lazy chunk
 * that writes MIDI bytes, such as the chunk `editor` (design 11.9), imports no parser of the first
 * download.
 *
 * @param file The file as events.
 * @returns The parsed file.
 * @throws Error if `parseMidi()` refuses the file.
 */
export function parseTestFile(file: SmfFile): MidiFile {
  const result = parseMidi(writeSmf(file));
  if (!result.ok) {
    throw new Error(`The test file was refused: ${result.error}.`);
  }
  return result.file;
}
