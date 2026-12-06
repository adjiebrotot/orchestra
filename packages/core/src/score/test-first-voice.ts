import { noteOff, noteOn, programChange, tempo, timeSignature, track } from '../midi/smf.ts';
import type { SmfEvent, SmfFile } from '../midi/smf.ts';

const Q = 480;

const BAR = 4 * Q;

const BARS = 32;

const STRINGS_BAR = 4;

function firstVoice(): SmfEvent[] {
  const events: SmfEvent[] = [];
  for (let bar = 0; bar < BARS; bar++) {
    for (const beat of bar === 0 ? [2] : [0, 2]) {
      const start = bar * BAR + beat * Q;
      const key = 76 + ((bar + beat) % 6);
      events.push(noteOn(start, 4, key, 90), noteOff(start + 2 * Q - 20, 4, key));
    }
  }

  return track([programChange(0, 4, 68)], events);
}

function strings(channel: number, program: number, key: number): SmfEvent[] {
  const events: SmfEvent[] = [];
  for (let bar = STRINGS_BAR; bar < BARS; bar++) {
    events.push(noteOn(bar * BAR, channel, key, 30), noteOff(bar * BAR + BAR - 10, channel, key));
  }

  return track([programChange(0, channel, program)], events);
}

/**
 * A test file for the first-voice entry rule (design 5.6): an oboe enters at 1 s and four soft
 * string seats enter at bar 4 (8 s).
 */
export function firstVoiceFile(): SmfFile {
  return {
    tracks: [
      [tempo(0, 120), timeSignature(0, 4, 4)],
      firstVoice(),
      strings(0, 40, 55),
      strings(1, 41, 50),
      strings(2, 42, 43),
      strings(3, 43, 36),
    ],
  };
}
