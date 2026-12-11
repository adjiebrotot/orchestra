import { RHYTHM_CHANNEL } from './drum-map.ts';
import type { Note, Timeline } from './timeline.ts';
import type { ScorePreset, SynthEvent } from './types.ts';

/** The bank of the drum kits in the preset list and in the split SoundFont (design 3.2, 6.2). */
export const DRUM_KIT_BANK = 128;

/**
 * Maps timeline events to synth events, preserving order (design 3.2). Non-note events get seat -1.
 */
export function buildSynthEvents(timeline: Timeline, noteSeats: readonly number[]): SynthEvent[] {
  return timeline.events.map((event) => ({
    timeSec: event.timeSec,
    channel: event.synthChannel,
    kind: event.kind,
    data1: event.data1,
    data2: event.data2,
    seatIndex: event.note < 0 ? -1 : (noteSeats[event.note] ?? -1),
  }));
}

/** Lists each used preset once, in the order of first use (design 3.2). */
export function listPresets(notes: readonly Note[]): ScorePreset[] {
  const presets = new Map<number, ScorePreset>();
  for (const note of notes) {
    const drumKit = note.channel === RHYTHM_CHANNEL;
    const bank = drumKit ? DRUM_KIT_BANK : note.bank;
    const key = bank * 128 + note.program;
    if (!presets.has(key)) {
      presets.set(key, { bank, program: note.program, drumKit });
    }
  }
  return [...presets.values()];
}
