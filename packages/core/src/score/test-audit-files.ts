import {
  noteOff,
  noteOn,
  programChange,
  tempo,
  timeSignature,
  track,
  trackName,
} from '../midi/smf.ts';
import type { SmfEvent, SmfFile } from '../midi/smf.ts';

const Q = 480;

/** `start` and `length` are in quarter notes. */
function part(
  channel: number,
  steps: readonly (readonly [start: number, length: number, keys: readonly number[]])[],
  velocity: number,
): SmfEvent[] {
  return steps.flatMap(([start, length, keys]) =>
    keys.flatMap((key) => [
      noteOn(start * Q, channel, key, velocity),
      noteOff((start + length) * Q - 20, channel, key),
    ]),
  );
}

function bars(
  count: number,
  pattern: readonly (readonly [start: number, length: number, keys: readonly number[]])[],
  from = 0,
): [number, number, readonly number[]][] {
  return Array.from({ length: count }, (_, b) =>
    pattern.map(([start, length, keys]): [number, number, readonly number[]] => [
      (from + b) * 4 + start,
      length,
      keys,
    ]),
  ).flat();
}

const CONCERTINO_BARS = 25;

function soloMelody(): [number, number, readonly number[]][] {
  const steps: [number, number, readonly number[]][] = [];
  for (let bar = 0; bar < CONCERTINO_BARS; bar++) {
    const last = bar % 4 === 3;
    for (let eighth = 0; eighth < (last ? 6 : 8); eighth++) {
      const key = 76 + ((bar * 3 + eighth * 5) % 13);
      steps.push([bar * 4 + eighth / 2, 0.5, [key]]);
    }
  }
  return steps;
}

/**
 * A 50 s violin concertino with no sequence name, where the soloist rule gives the solo violin one
 * player.
 */
export function violinConcertinoFile(): SmfFile {
  return {
    tracks: [
      [tempo(0, 120), timeSignature(0, 4, 4)],
      track([trackName('Solo Violin'), programChange(0, 0, 40)], part(0, soloMelody(), 112)),
      track(
        [trackName('Strings'), programChange(0, 1, 48)],
        part(
          1,
          bars(CONCERTINO_BARS, [
            [0, 2, [59, 64]],
            [2, 2, [60, 67]],
          ]),
          80,
        ),
      ),
      track(
        [trackName('Viola'), programChange(0, 2, 41)],
        part(
          2,
          bars(CONCERTINO_BARS, [
            [0, 1, [55]],
            [1, 1, [57]],
            [2, 1, [55]],
            [3, 1, [53]],
          ]),
          80,
        ),
      ),
      track(
        [trackName('Cello'), programChange(0, 3, 42)],
        part(
          3,
          bars(CONCERTINO_BARS, [
            [0, 2, [36]],
            [2, 2, [43]],
          ]),
          80,
        ),
      ),
      track(
        [trackName('Flute'), programChange(0, 4, 73)],
        part(
          4,
          bars(12, [[0, 4, [72]]]).filter((_, i) => i % 2 === 0),
          80,
        ),
      ),
      track(
        [trackName('Horn'), programChange(0, 5, 60)],
        part(5, bars(CONCERTINO_BARS, [[0, 4, [55]]]), 80),
      ),
    ],
  };
}

export function pianoSoloFile(): SmfFile {
  const left = bars(25, [
    [0, 2, [48, 55, 60]],
    [2, 2, [47, 55, 62]],
  ]);
  const right = bars(25, [
    [0, 1, [72]],
    [1, 1, [74]],
    [2, 1.5, [76]],
    [3.5, 0.5, [79]],
  ]);
  return {
    tracks: [
      [trackName('Morning Study'), tempo(0, 118), timeSignature(0, 4, 4)],
      track([trackName('Piano'), programChange(0, 0, 0)], part(0, [...left, ...right], 90)),
    ],
  };
}
