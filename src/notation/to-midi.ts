import {
  noteOff,
  noteOn,
  port,
  programChange,
  tempo,
  timeSignature,
  trackName,
  writeSmf,
} from '@pawchestra/core/midi/smf.ts';
import type { SmfEvent } from '@pawchestra/core/midi/smf.ts';
import type { ScoreMidi, ScoreTune, VoiceInfo } from './types.ts';

/** The ticks of one quarter note in the MIDI bytes of a score text (design 11.4). */
const SCORE_PPQ = 480;

/** The ticks of one whole note. */
const WHOLE_TICKS = SCORE_PPQ * 4;

/** The rhythm channel of each port, 0 to 15 (channel 10 of the UI, design 3.4). */
const RHYTHM_CHANNEL = 9;

/** The melodic channels of a port, 0 to 15, in their order (design 11.4). */
const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

/** The port and the channel of a voice. */
interface VoiceChannel {
  readonly port: number;
  readonly channel: number;
}

/**
 * Gives the port and the channel of each voice (design 11.4). The melodic voices take the
 * channels 1 to 9 and 11 to 16 of port 0, then of port 1. A voice with the name and the program
 * of the voice before it shares its channel: the two staves of a piano or a harp are one seat
 * (3.7). The percussion voice number `n` takes channel 10 of port `n - 1`.
 *
 * @param voices The voices of the header.
 * @returns The port and the channel of each voice.
 */
export function voiceChannels(voices: readonly VoiceInfo[]): VoiceChannel[] {
  const channels: VoiceChannel[] = [];
  let melodic = 0;
  let percussion = 0;
  for (const [i, voice] of voices.entries()) {
    const before = voices[i - 1];
    const shared = channels[i - 1];
    if (voice.percussion) {
      channels.push({ port: percussion++, channel: RHYTHM_CHANNEL });
    } else if (
      before &&
      shared &&
      !before.percussion &&
      before.name === voice.name &&
      before.program === voice.program
    ) {
      channels.push(shared);
    } else {
      const index = melodic++;
      channels.push({
        port: Math.floor(index / MELODIC_CHANNELS.length),
        channel: MELODIC_CHANNELS[index % MELODIC_CHANNELS.length] ?? 0,
      });
    }
  }
  return channels;
}

/** A note on or a note off, with its order at its tick: each note off comes first. */
interface TimedEvent {
  readonly event: SmfEvent;
  readonly off: boolean;
}

/**
 * Writes the MIDI bytes of a score text (design 11.4): a format 1 file with {@link SCORE_PPQ}
 * ticks for each quarter note. Track 0 holds the title, the tempos, and the time signatures. Each
 * voice has one track with its name, its port, its program, and its notes.
 *
 * @param tune The tune, from `readScore()`.
 * @returns The bytes, and the port and the channel of each voice.
 */
export function scoreMidi(tune: ScoreTune): ScoreMidi {
  const { header, bars } = tune;
  const tick = (wholeNotes: number): number => Math.round(wholeNotes * WHOLE_TICKS);
  const first: SmfEvent[] = [];
  if (header.title !== '') {
    first.push(trackName(header.title));
  }
  let meter = header.meter;
  let bpm = header.tempo;
  first.push(tempo(0, bpm), timeSignature(0, meter.beats, meter.unit));
  for (const bar of bars) {
    if (bar.tempo !== bpm) {
      bpm = bar.tempo;
      first.push(tempo(tick(bar.start), bpm));
    }
    if (bar.meter.beats !== meter.beats || bar.meter.unit !== meter.unit) {
      meter = bar.meter;
      first.push(timeSignature(tick(bar.start), meter.beats, meter.unit));
    }
  }

  const channels = voiceChannels(header.voices);
  const tracks = header.voices.map((voice, v): SmfEvent[] => {
    const { port: portNumber, channel } = channels[v] ?? { port: 0, channel: 0 };
    const events: TimedEvent[] = [];
    for (const note of tune.notes) {
      if (note.voice === v && note.length > 0) {
        const start = tick(note.start);
        const end = Math.max(start + 1, tick(note.start + note.length));
        events.push({ event: noteOn(start, channel, note.pitch, note.velocity), off: false });
        events.push({ event: noteOff(end, channel, note.pitch), off: true });
      }
    }
    const notes = events
      .toSorted((a, b) => a.event.tick - b.event.tick || Number(b.off) - Number(a.off))
      .map((item) => item.event);
    return [
      trackName(voice.name),
      port(portNumber),
      programChange(0, channel, voice.program),
    ].concat(notes);
  });
  return {
    bytes: writeSmf({ format: 1, ticksPerQuarter: SCORE_PPQ, tracks: [first, ...tracks] }),
    channels,
  };
}
