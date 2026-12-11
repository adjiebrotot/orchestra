import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { BasicSoundBank, SoundBankLoader } from 'spessasynth_core';

/**
 * The path of the source SoundFont, which `tools/site/src/build-soundfont.ts` writes (design 6.2).
 */
export const SOUNDFONT_PATH = join(
  import.meta.dirname,
  '..',
  '..',
  '..',
  'assets',
  'soundfont',
  'Pawchestra.sf3',
);

export async function loadSoundBank(path: string): Promise<BasicSoundBank> {
  await BasicSoundBank.isSF3DecoderReady;
  const data = await readFile(path);
  const buffer = data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength);
  return SoundBankLoader.fromArrayBuffer(buffer);
}
