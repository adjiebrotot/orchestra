import { BasicSoundBank } from 'spessasynth_core';
import type { BasicPreset } from 'spessasynth_core';

import { DRUM_KIT_BANK } from '@pawchestra/core/score/synth.ts';
import type { ScorePreset } from '@pawchestra/core/score/types.ts';

type PresetPatch = Pick<BasicPreset, 'bankMSB' | 'program' | 'isGMGSDrum' | 'isDrum'>;

/**
 * Finds the output target of a preset, or undefined for a drum kit that is not a GM or GS kit.
 * The XG and GM2 copies of the drum kits (bank MSB 120 in GeneralUser GS) get no file, because
 * the score asks for each drum kit in bank 128 (design 3.2).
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

export function presetFilePath(target: ScorePreset): string {
  return `sf/${target.bank}/${target.program}.sf3`;
}

/**
 * Writes one preset as a new SF3 file. The file keeps the Ogg data and the loop points of the
 * samples, with no new encode.
 */
export function splitPreset(source: BasicSoundBank, preset: BasicPreset): ArrayBuffer {
  const bank = new BasicSoundBank();
  bank.soundBankInfo = { ...source.soundBankInfo, name: preset.name };
  bank.clonePreset(preset);
  bank.flush();
  return bank.writeSF2();
}
