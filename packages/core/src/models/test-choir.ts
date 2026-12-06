import { chord, note, programChange, tempo, timeSignature, track } from '../midi/smf.ts';
import type { SmfEvent, SmfFile } from '../midi/smf.ts';

const Q = 480;

const BARS = 12;

const PHRASE: readonly (readonly [start: number, length: number])[] = [
  [0, 1],
  [1, 1],
  [2, 2],
  [4, 0.5],
  [4.5, 0.5],
  [5, 0.5],
  [5.5, 0.5],
  [6, 1.5],
];

const MELODY: readonly number[] = [0, 2, 4, 2, 0, 0, -1, 0];

const PHRASE_STARTS: readonly number[] = [0, 8, 20, 28, 40];

const VOICES: readonly (readonly [channel: number, program: number, key: number, delay: number])[] =
  [
    [8, 52, 72, 0],
    [10, 52, 67, 0],
    [11, 53, 60, 1],
    [12, 54, 48, 2],
  ];

/** Ends the third soprano phrase with a two-note chord to trigger divisi (design 3.8). */
function voice(channel: number, key: number, delay: number): SmfEvent[][] {
  return PHRASE_STARTS.flatMap((phraseStart, phrase) =>
    PHRASE.map(([start, length], i) => {
      const tick = (phraseStart + delay + start) * Q;
      const end = tick + length * Q;
      const pitch = key + (MELODY[i] ?? 0) + phrase;
      if (channel === 8 && phrase === 2 && i === PHRASE.length - 1) {
        return chord(tick, channel, [pitch, pitch - 4], end);
      }
      return note(tick, channel, pitch, end);
    }),
  );
}

function quarters(channel: number, keys: readonly number[], every = 1): SmfEvent[][] {
  return Array.from({ length: (BARS * 4) / every }, (_, i) => {
    const tick = i * every * Q;
    return chord(tick, channel, keys, tick + Q * 0.9);
  });
}

/** Builds a synthetic choral-orchestra test file with 32 Auto-sized choir singers (design 4.5). */
export function choirFile(): SmfFile {
  const melodic = (channel: number, program: number, ...lists: SmfEvent[][]): SmfEvent[] =>
    track([programChange(0, channel, program)], ...lists);
  return {
    tracks: [
      [tempo(0, 120), timeSignature(0, 4, 4)],
      melodic(0, 68, ...voice(0, 72, 0)),
      melodic(1, 70, ...voice(1, 48, 2)),
      melodic(2, 56, ...quarters(2, [72, 67], 2)),
      melodic(3, 47, ...quarters(3, [43], 2)),
      melodic(4, 40, ...quarters(4, [76])),
      melodic(5, 40, ...quarters(5, [72])),
      melodic(6, 41, ...quarters(6, [64])),
      melodic(7, 42, ...quarters(7, [48])),
      ...VOICES.map(([channel, program, key, delay]) =>
        melodic(channel, program, ...voice(channel, key, delay)),
      ),
    ],
  };
}
