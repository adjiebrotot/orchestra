import { chord, note, programChange, tempo, track } from '../midi/smf.ts';
import type { SmfEvent, SmfFile } from '../midi/smf.ts';

const Q = 480;

export const ORCHESTRA: readonly SmfEvent[][] = [
  track(
    [programChange(0, 0, 40)],
    ...Array.from({ length: 64 }, (_, b) => note(b * Q, 0, 67, b * Q + Q - 20)),
  ),
  track(
    [programChange(0, 1, 42)],
    ...Array.from({ length: 64 }, (_, b) => note(b * Q, 1, 48, b * Q + Q - 20)),
  ),
  track(
    [programChange(0, 2, 47)],
    ...Array.from({ length: 16 }, (_, b) => note(b * 4 * Q, 2, 43, b * 4 * Q + Q)),
  ),
];

/** One-voice recitative in bars 0 to 3, then a four-voice quartet in bars 4 to 7. */
export const SOLOISTS: SmfEvent[] = track(
  [programChange(0, 8, 52)],
  ...Array.from({ length: 16 }, (_, b) => note(b * Q, 8, 50 + (b % 5), b * Q + Q - 20)),
  ...Array.from({ length: 4 }, (_, b) =>
    chord((16 + 4 * b) * Q, 8, [72, 67, 60, 48], (20 + 4 * b) * Q - 20),
  ),
);

/** Four-voice choir for 8 bars starting at bar `from`. */
export function choir(from: number): SmfEvent[] {
  return track(
    [programChange(0, 10, 52)],
    ...Array.from({ length: 8 }, (_, b) =>
      chord((from + b) * 4 * Q, 10, [74, 69, 62, 50], (from + b + 1) * 4 * Q - 20),
    ),
  );
}

/** Test file with four vocal soloists beside a choir (design 3.8). */
export function vocalSoloistsFile(): SmfFile {
  return { tracks: [[tempo(0, 120)], ...ORCHESTRA, SOLOISTS, choir(8)] };
}
