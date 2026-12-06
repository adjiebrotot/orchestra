/** The reasons why `parseMidi()` refuses a file (design 2.8, 3.3). */
export type MidiError = 'not-midi' | 'format-2' | 'too-large';

/** The high nibble of the status byte of a channel message. */
export type ChannelKind = 0x80 | 0x90 | 0xa0 | 0xb0 | 0xc0 | 0xd0 | 0xe0;

/** The high nibble of a note off message. */
export const NOTE_OFF = 0x80;

/** The high nibble of a note on message. */
export const NOTE_ON = 0x90;

/** The high nibble of a control change message. */
export const CONTROL_CHANGE = 0xb0;

/** The high nibble of a program change message. */
export const PROGRAM_CHANGE = 0xc0;

/** The high nibble of a pitch bend message. */
export const PITCH_BEND = 0xe0;

/** Controller 7: channel volume. */
export const VOLUME = 7;

/** Controller 11: expression. */
export const EXPRESSION = 11;

/** Controller 64: sustain pedal. */
export const SUSTAIN = 64;

/** Controller 121: reset all controllers. */
export const RESET_ALL = 121;

export interface MidiChannelEvent {
  readonly type: 'channel';
  /** In ticks from the start of the track. */
  readonly tick: number;
  readonly kind: ChannelKind;
  /** 0 to 15. Channel 10 of the UI is 9. */
  readonly channel: number;
  readonly data1: number;
  /** 0 for a message with one data byte. */
  readonly data2: number;
  /** The byte offset of `data1` in the file; `applyPatch()` changes programs there. */
  readonly dataOffset: number;
}

interface MidiTempoEvent {
  readonly type: 'tempo';
  readonly tick: number;
  /** Above 0. */
  readonly microsecondsPerQuarter: number;
}

interface MidiTimeSignatureEvent {
  readonly type: 'time-signature';
  readonly tick: number;
  /** Above 0. */
  readonly numerator: number;
  /** A power of 2. */
  readonly denominator: number;
}

/** The track name (FF 03) and the port (FF 21) are fields of {@link MidiTrack}. */
export type MidiEvent = MidiChannelEvent | MidiTempoEvent | MidiTimeSignatureEvent;

export interface MidiTrack {
  /** The text of the first FF 03 event, or '' if the track has none. */
  readonly name: string;
  /** The port number of the first FF 21 event, or 0 if the track has none. */
  readonly port: number;
  /** The tick of FF 2F, or the tick of the last event with no FF 2F. */
  readonly endTick: number;
  /** In file order, so the ticks do not decrease. */
  readonly events: readonly MidiEvent[];
}

export interface MidiFile {
  readonly format: 0 | 1;
  /** Above 0. The parser refuses SMPTE time division. */
  readonly ticksPerQuarter: number;
  /** At least one track. */
  readonly tracks: readonly MidiTrack[];
}

export type MidiParseResult =
  | { readonly ok: true; readonly file: MidiFile }
  | { readonly ok: false; readonly error: MidiError };
