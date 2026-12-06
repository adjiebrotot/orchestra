import type { SectionId, Technique } from './types.ts';

/** The orchestra placement of a melodic GM program (design 3.5); 44 and 45 follow their channel. */
export type ProgramPlace =
  | { readonly kind: 'section'; readonly section: SectionId }
  | { readonly kind: 'divided'; readonly bands: PitchBands }
  | { readonly kind: 'channel' };

type PitchBands = 'strings' | 'brass';

type Band = readonly [lowestKey: number, section: SectionId];

/** Highest section first; each boundary is the lowest key of the higher instrument. */
const STRING_BANDS: readonly Band[] = [
  [55, 'violin'],
  [48, 'viola'],
  [36, 'cello'],
  [0, 'contrabass'],
];

const BRASS_BANDS: readonly Band[] = [
  [65, 'trumpet'],
  [53, 'horn'],
  [40, 'trombone'],
  [0, 'tuba'],
];

/** Inclusive GM program ranges (design 3.5). */
const SECTIONS: readonly (readonly [first: number, last: number, section: SectionId])[] = [
  [0, 8, 'piano'],
  [16, 23, 'piano'],
  [9, 15, 'percussion'],
  [112, 119, 'percussion'],
  [24, 31, 'harp'],
  [46, 46, 'harp'],
  [104, 108, 'harp'],
  [32, 39, 'contrabass'],
  [43, 43, 'contrabass'],
  [40, 40, 'violin'],
  [110, 110, 'violin'],
  [41, 41, 'viola'],
  [42, 42, 'cello'],
  [47, 47, 'timpani'],
  [52, 54, 'choir'],
  [56, 56, 'trumpet'],
  [59, 59, 'trumpet'],
  [57, 57, 'trombone'],
  [58, 58, 'tuba'],
  [60, 60, 'horn'],
  [64, 67, 'clarinet'],
  [71, 71, 'clarinet'],
  [68, 69, 'oboe'],
  [109, 109, 'oboe'],
  [111, 111, 'oboe'],
  [70, 70, 'bassoon'],
  [72, 79, 'flute'],
  [55, 55, 'sound-only'],
  [80, 87, 'sound-only'],
  [96, 103, 'sound-only'],
  [120, 127, 'sound-only'],
];

/** Design 3.5. `program` is 0 to 127. */
export function programPlace(program: number): ProgramPlace {
  if (program === 44 || program === 45) {
    return { kind: 'channel' };
  }
  if ((program >= 48 && program <= 51) || (program >= 88 && program <= 95)) {
    return { kind: 'divided', bands: 'strings' };
  }
  if (program >= 61 && program <= 63) {
    return { kind: 'divided', bands: 'brass' };
  }
  const range = SECTIONS.find(([first, last]) => program >= first && program <= last);
  return { kind: 'section', section: range?.[2] ?? 'sound-only' };
}

/** Design 3.5. `pitch` is 0 to 127. */
export function sectionByPitch(bands: PitchBands, pitch: number): SectionId {
  const list = bands === 'strings' ? STRING_BANDS : BRASS_BANDS;
  const band = list.find(([lowestKey]) => pitch >= lowestKey) ?? list.at(-1);
  return band?.[1] ?? 'sound-only';
}

/**
 * Design 3.5. Programs 32 to 39 are pizzicato because a bass guitar is plucked and MuseScore plays
 * contrabass pizzicato with program 32.
 */
export function techniqueOf(program: number): Technique {
  if (program === 44) {
    return 'tremolo';
  }
  if (program === 45 || (program >= 32 && program <= 39)) {
    return 'pizzicato';
  }
  return 'normal';
}

/**
 * True for GM programs whose held notes sustain after a seek, pause, or unmute (design 6.5). A
 * rhythm channel never restarts held notes.
 */
export function sustainsAfterSeek(program: number): boolean {
  return (
    (program >= 16 && program <= 23) ||
    (program >= 40 && program <= 44) ||
    (program >= 48 && program <= 54) ||
    (program >= 56 && program <= 95) ||
    (program >= 109 && program <= 111)
  );
}
