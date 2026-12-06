import {
  noteOff,
  noteOn,
  port,
  programChange,
  tempo,
  timeSignature,
  trackName,
  writeSmf,
} from '../midi/smf.ts';
import type { SmfEvent } from '../midi/smf.ts';
import type { ScoreMidi, ScoreTune, VoiceInfo } from './types.ts';

/** Ticks of one quarter note (design 11.4). */
const SCORE_PPQ = 480;

const WHOLE_TICKS = SCORE_PPQ * 4;

/** 0 to 15 (design 3.4). */
const RHYTHM_CHANNEL = 9;

/** 0 to 15, skipping channel 9 (design 11.4). */
const MELODIC_CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15];

interface VoiceChannel {
  readonly port: number;
  readonly channel: number;
}

/**
 * Assigns a port and channel to each voice (design 11.4). A voice with the name and program of
 * the voice before it shares its channel, so the two staves of a piano or a harp are one seat
 * (design 3.7).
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

/** At the same tick, each note off comes before a note on. */
interface TimedEvent {
  readonly event: SmfEvent;
  readonly off: boolean;
}

/** Writes the format 1 MIDI bytes of a score tune (design 11.4). */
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
