import { BasicSoundBank } from 'spessasynth_core';
import type { BasicPreset } from 'spessasynth_core';

import { DRUM_KIT_BANK } from '@pawchestra/core/score/synth.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';

/** The fields of a preset that select its output file. */
type PresetPatch = Pick<BasicPreset, 'bankMSB' | 'program' | 'isGMGSDrum' | 'isDrum'>;

/**
 * Finds the output file of a preset.
 *
 * A GM or GS drum kit goes to bank 128. A melodic preset keeps its bank MSB. The XG and GM2
 * copies of the drum kits (bank MSB 120 in GeneralUser GS) get no file. The score asks for each
 * drum kit in bank 128 (design 3.2).
 *
 * @param preset The preset of the source bank.
 * @returns The target, or undefined for a drum kit that is not a GM or GS kit.
 */
export function presetTarget(preset: PresetPatch): ScorePreset | undefined {
  if (preset.isGMGSDrum) {
    return { bank: DRUM_KIT_BANK, program: preset.program, drumKit: true };
  }
  if (preset.isDrum) {
    return undefined;
  }
  return { bank: preset.bankMSB, program: preset.program, drumKit: false };
}

/**
 * Calculates the site path of the file of a preset.
 *
 * @param target The bank and program of the preset.
 * @returns The path, such as `sf/0/40.sf3`.
 */
export function presetFilePath(target: ScorePreset): string {
  return `sf/${target.bank}/${target.program}.sf3`;
}

/**
 * Writes one preset of a sound bank as a new SF3 file. The file keeps the Ogg data and the loop
 * points of the samples, with no new encode.
 *
 * @param source The parsed source bank.
 * @param preset A preset of the source bank.
 * @returns The bytes of the new file.
 */
export function splitPreset(source: BasicSoundBank, preset: BasicPreset): ArrayBuffer {
  const bank = new BasicSoundBank();
  bank.soundBankInfo = { ...source.soundBankInfo, name: preset.name };
  bank.clonePreset(preset);
  bank.flush();
  return bank.writeSF2();
}
