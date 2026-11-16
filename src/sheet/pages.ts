import type { ScoreSystem, VoiceInfo } from '../notation/types.ts';

/** One onset of a drawn page: a time at which an element starts, and its x on the page. */
export interface Onset {
  /** The song time, in seconds. */
  readonly sec: number;
  /** The x on the page, in CSS pixels. */
  readonly x: number;
}

/**
 * Gives the voices that the strip shows (design 11.6): each voice, or only the voices of the
 * seats with a solo while one or more seats have a solo.
 *
 * @param seats The seat of each voice.
 * @param flags The solo flag of each seat.
 * @param voices The voices of the header.
 * @returns The ids of the shown voices, in the order of the header.
 */
export function shownVoices(
  seats: readonly number[],
  flags: readonly { readonly soloed: boolean }[],
  voices: readonly VoiceInfo[],
): string[] {
  const solo = voices.filter((_, v) => flags[seats[v] ?? -1]?.soloed === true);
  return (solo.length > 0 ? solo : voices).map((voice) => voice.id);
}

/**
 * Gives the page that holds a bar: the last system that starts at or before it.
 *
 * @param systems The systems of the score text.
 * @param bar The bar, from 0.
 * @returns The index of the page.
 */
export function pageAt(systems: readonly ScoreSystem[], bar: number): number {
  let low = 0;
  let high = systems.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((systems[middle]?.firstBar ?? 0) <= bar) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  return Math.max(0, low);
}

/**
 * Gives the x of the play line at a song time (design 11.6). The line moves between the x of two
 * onsets with the song time. With reduced motion, it jumps from onset to onset.
 *
 * @param onsets The onsets of the page, sorted by time. The last one can be the end of the page.
 * @param songSec The song time, in seconds.
 * @param still True with reduced motion.
 * @returns The x, in CSS pixels.
 */
export function playLineX(onsets: readonly Onset[], songSec: number, still: boolean): number {
  let low = 0;
  let high = onsets.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((onsets[middle]?.sec ?? 0) <= songSec) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const from = onsets[low];
  const to = onsets[low + 1];
  if (!from) {
    return 0;
  }
  if (still || !to || songSec <= from.sec) {
    return from.x;
  }
  const share = Math.min(1, (songSec - from.sec) / (to.sec - from.sec));
  return from.x + (to.x - from.x) * share;
}
