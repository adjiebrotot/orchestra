/** Generic sequence names written by LilyPond, MuseScore, and DAWs (design 8.2). */
const GENERIC_NAME = /^(?:control track|conductor|untitled|sequence|track ?\d+)$/i;

const LETTER = /\p{L}/u;

/** Returns `name` if it is a usable title, else `''` so the file name is used (design 8.2). */
export function titleSequenceName(name: string): string {
  return LETTER.test(name) && !GENERIC_NAME.test(name) ? name : '';
}
