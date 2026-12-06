import type { Score } from './types.ts';

/** CC 64 (MIDI 1.0). */
const SUSTAIN = 64;

/** CC 121 lifts the sustain pedal. */
const RESET_ALL = 121;

/** MIDI 1.0: 0 to 63 is up, 64 to 127 is down. */
const DOWN = 64;

const CONTROL_CHANGE = 0xb0;

/** The changes of the sustain pedal of one seat, sorted by time (design 5.3). */
export interface PedalTrack {
  /** In song seconds. */
  readonly times: Float64Array;
  /** 1 for down, 0 for up. */
  readonly down: Uint8Array;
}

export const NO_PEDAL: PedalTrack = { times: new Float64Array(0), down: new Uint8Array(0) };

/**
 * Reads the sustain pedal of each seat from CC 64 and CC 121, in the order of `score.seats`. A
 * merged seat holds the pedal down while any of its channels holds it down.
 */
export function sustainPedals(score: Score): PedalTrack[] {
  return score.seats.map((seat): PedalTrack => {
    const channels = new Set(seat.sources.map((s) => s.port * 16 + s.channel));
    const held = new Set<number>();
    const times: number[] = [];
    const down: number[] = [];
    for (const event of score.synthEvents) {
      if (event.kind !== CONTROL_CHANGE || !channels.has(event.channel)) {
        continue;
      }
      if (event.data1 === SUSTAIN && event.data2 >= DOWN) {
        held.add(event.channel);
      } else if (event.data1 === SUSTAIN || event.data1 === RESET_ALL) {
        held.delete(event.channel);
      } else {
        continue;
      }

      const now = held.size > 0 ? 1 : 0;
      if (now !== (down.at(-1) ?? 0)) {
        times.push(event.timeSec);
        down.push(now);
      }
    }
    return times.length === 0
      ? NO_PEDAL
      : { times: Float64Array.from(times), down: Uint8Array.from(down) };
  });
}
