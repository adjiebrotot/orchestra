import type { MidiError } from '../midi/types.ts';

/** Design 2.8, 3.3. */
export type FileError = MidiError | 'no-notes';

/** In seat order. `sound-only` holds notes with no animal (design 3.2, 3.5). */
export const SECTION_ORDER = [
  'violin',
  'viola',
  'cello',
  'contrabass',
  'harp',
  'piano',
  'flute',
  'oboe',
  'clarinet',
  'bassoon',
  'horn',
  'trumpet',
  'trombone',
  'tuba',
  'timpani',
  'percussion',
  'choir',
  'sound-only',
] as const;

export type SectionId = (typeof SECTION_ORDER)[number];

/** Design 3.5. */
export type Technique = 'normal' | 'pizzicato' | 'tremolo';

/** Design 3.7. */
export interface Seat {
  readonly section: SectionId;
  readonly sources: readonly { readonly port: number; readonly channel: number }[];
  /** From 0; selects the species variant (design 4.3). */
  readonly indexInSection: number;
  /** 0 for the sound-only seat (design 3.8). */
  readonly playerCount: number;
  /** Melodic programs, in the order of first use. */
  readonly programs: readonly number[];
  /** Rhythm-channel drum kits, in the order of first use (design 3.6). */
  readonly kits: readonly number[];
}

/** Design 3.2. */
export interface PlayerNote {
  readonly seatIndex: number;
  /** 0 is the principal player of the seat. */
  readonly player: number;
  /** 0 to 127. */
  readonly pitch: number;
  /** 1 to 127. */
  readonly velocity: number;
  readonly startSec: number;
  /** In seconds, at key release. The sustain pedal does not extend it. */
  readonly endSec: number;
  readonly technique: Technique;
  /** `port * 16 + channel` of the note on, for per-channel controllers (design 3.4, 5.3). */
  readonly synthChannel: number;
}

/** Design 3.2, 5.4. */
export interface Beat {
  readonly timeSec: number;
  /** 0 is the downbeat of the bar. */
  readonly indexInBar: number;
  readonly beatsInBar: number;
  /** `'generic'` is one down-up motion for each beat, larger on the downbeat. */
  readonly pattern: 1 | 2 | 3 | 4 | 6 | 'generic';
  /** True when the felt pulse starts here, where the sway of a player reverses (design 5.1). */
  readonly pulse: boolean;
}

/** A time signature of the file, at a song time. */
export interface Meter {
  readonly timeSec: number;
  readonly numerator: number;
  /** A power of 2, for example 8 for 6/8. */
  readonly denominator: number;
}

/** Design 3.8. */
export type SectionSize = 'auto' | 'one-per-part' | 'full';

/**
 * The player count of each seat of a section that the panel "Orchestra" sets (design 3.8). The
 * count 0 takes the players of the section off the stage, and the notes still sound. A missing
 * section keeps the rules of 3.8.
 */
export type SectionCounts = Readonly<Partial<Record<SectionId, number>>>;

/** All that the scene and the synth play of one file (design 3.2). */
export interface Score {
  /** Time of the last note-off, in seconds. */
  readonly durationSec: number;
  /** FF 03 of the first track, or `''` if missing or generic (design 8.2). */
  readonly sequenceName: string;
  /** Design 3.8. */
  readonly orchestral: boolean;
  /** Seat index of the concerto soloist, or `null` (design 3.8, 4.2). */
  readonly soloist: number | null;
  /** Choir seat index of the vocal soloists, or `null` (design 3.8, 4.5). */
  readonly vocalSoloists: number | null;
  /** Ordered by `SECTION_ORDER`, then by the first `(port, channel)`. */
  readonly seats: readonly Seat[];
  /** Sorted by `startSec`. */
  readonly notes: readonly PlayerNote[];
  /** Sorted by `timeSec` (design 5.4). */
  readonly beats: readonly Beat[];
  /**
   * The time signatures of the file in song seconds, sorted by time. The first is at 0 s. The
   * printed music of the sheets reads them (design 4.5, sheet music).
   */
  readonly meters: readonly Meter[];
  /** Sorted by `timeSec`. */
  readonly synthEvents: readonly SynthEvent[];
  /** Used presets in the order of first use. Drum kits use bank 128. */
  readonly presets: readonly ScorePreset[];
}

export type ScoreResult =
  | { readonly ok: true; readonly score: Score }
  | { readonly ok: false; readonly error: FileError };

/** Design 3.2. */
export interface SynthEvent {
  readonly timeSec: number;
  /** `port * 16 + channel` (design 3.4). */
  readonly channel: number;
  /** High nibble of the MIDI status byte. */
  readonly kind: 0x80 | 0x90 | 0xa0 | 0xb0 | 0xc0 | 0xd0 | 0xe0;
  readonly data1: number;
  readonly data2: number;
  /** Seat index for note events (including sound-only), or -1 for channel events. */
  readonly seatIndex: number;
}

export interface ScorePreset {
  /** Drum kits use bank 128. */
  readonly bank: number;
  readonly program: number;
  readonly drumKit: boolean;
}
