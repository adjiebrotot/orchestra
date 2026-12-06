import type { ScoreSystem, VoiceInfo } from '@pawchestra/core/notation/types.ts';

export interface Onset {
  /** In seconds. */
  readonly sec: number;
  /** In CSS pixels. */
  readonly x: number;
}

/** Gives the voices that the strip shows (design 11.6). */
export function shownVoices(
  seats: readonly number[],
  flags: readonly { readonly soloed: boolean }[],
  voices: readonly VoiceInfo[],
): string[] {
  const solo = voices.filter((_, v) => flags[seats[v] ?? -1]?.soloed === true);
  return (solo.length > 0 ? solo : voices).map((voice) => voice.id);
}

/** `bar` starts at 0. */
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

/** Gives the x of the play line in CSS pixels for `songSec` in seconds (design 11.6). */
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

/** Gives the seat of each voice, or -1 for a voice with no note (design 11.4, 11.6). */
export function voiceSeats(
  channels: readonly { readonly port: number; readonly channel: number }[],
  notes: readonly { readonly port: number; readonly channel: number }[],
  noteSeats: readonly number[],
): number[] {
  return channels.map(({ port, channel }) => {
    const index = notes.findIndex((note) => note.port === port && note.channel === channel);
    return index < 0 ? -1 : (noteSeats[index] ?? -1);
  });
}
