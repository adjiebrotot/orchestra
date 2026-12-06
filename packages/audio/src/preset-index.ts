import { DRUM_KIT_BANK } from '@pawchestra/core/score/synth.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';

/** From the site root (design 6.2). */
export const INDEX_FILE = 'sf/index.json';

/** One entry of `sf/index.json` (design 6.2). */
export interface PresetFileEntry extends ScorePreset {
  /** Relative to the site root, such as `sf/0/40.sf3`. */
  readonly file: string;
  /** In bytes. */
  readonly size: number;
}

/**
 * Finds the unique preset files in `index`, in the order of `presets` (design 6.2). A preset with
 * no file falls back to its program in bank 0, and a drum kit falls back to kit 0.
 */
export function resolvePresetFiles(
  index: readonly PresetFileEntry[],
  presets: readonly ScorePreset[],
): PresetFileEntry[] {
  const find = (bank: number, program: number): PresetFileEntry | undefined =>
    index.find((entry) => entry.bank === bank && entry.program === program);
  const files = new Map<string, PresetFileEntry>();
  for (const preset of presets) {
    const entry =
      find(preset.bank, preset.program) ??
      (preset.drumKit ? find(DRUM_KIT_BANK, 0) : find(0, preset.program));
    if (!entry) {
      throw new Error(
        `sf/index.json has no file for bank ${preset.bank}, program ${preset.program}.`,
      );
    }
    files.set(entry.file, entry);
  }
  return [...files.values()];
}
