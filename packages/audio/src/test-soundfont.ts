// The source SoundFont for the tests and the tools in Node (design 6.2).
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';

/** The path of the source SoundFont, which `tools/site/src/build-soundfont.ts` writes (design 6.2). */
export const SOUNDFONT_PATH = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'assets',
  'soundfont',
  'Pawchestra.sf3',
);

/**
 * Parses an SF3 file.
 *
 * @param path The path of the file.
 * @returns The parsed bank.
 */
export async function loadSoundBank(path: string): Promise<BasicSoundBank> {
  await BasicSoundBank.isSF3DecoderReady;
  const data = await readFile(path);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  return SoundBankLoader.fromArrayBuffer(buffer);
}
