import type { Problem } from '@pawchestra/core/contract/api.ts';

/** The clef of a voice of a score text (design 11.2). */
export type Clef = 'treble' | 'alto' | 'tenor' | 'bass' | 'perc';

/** A meter of a score text, such as 3/4 (design 11.2). */
export interface Meter {
  /** The number of units in a bar, from 1 to 12. */
  readonly beats: number;
  /** The note value of a unit: 2, 4, 8, or 16. */
  readonly unit: number;
}

/** One voice of a score text: one staff (design 11.2). */
export interface VoiceInfo {
  /** The id of the `V:` line: letters and digits. */
  readonly id: string;
  /** The name at the left of the staff, such as "Violins 1". */
  readonly name: string;
  readonly clef: Clef;
  /** The GM program, or the drum kit of a percussion voice. */
  readonly program: number;
  /** True for a voice with the line `%%MIDI channel 10`. */
  readonly percussion: boolean;
  /** The line of the `V:` field in the text, from 1. */
  readonly line: number;
}

/** The header of a score text (design 11.2). */
export interface ScoreHeader {
  readonly title: string;
  /** The composer, or '' for none. */
  readonly composer: string;
  readonly meter: Meter;
  /** The unit length of `L:`: 4, 8, or 16. */
  readonly unitLength: number;
  /** Quarter notes for each minute. */
  readonly tempo: number;
  /** The key of `K:`, such as `G`, `Bb`, or `F#m`. */
  readonly key: string;
  readonly voices: readonly VoiceInfo[];
}

/** The inline fields at the start of a bar of a voice line (design 11.2). */
export interface BarFields {
  /** The meter of `[M:n/d]`, or `null` for none. */
  readonly meter: Meter | null;
  /** The tempo of `[Q:1/4=n]`, or `null` for none. */
  readonly tempo: number | null;
  /** The key of `[K:key]`, or `null` for none. */
  readonly key: string | null;
  /** The places of the `[Q:]` fields in the text, as start and end offsets. */
  readonly tempoPlaces: readonly (readonly [number, number])[];
}

/** One bar of one voice line, with its place in the text. */
export interface BarText {
  /** The offset of the first character of the bar, after the bar line before it. */
  readonly start: number;
  /** The offset of the bar line that ends the bar. */
  readonly end: number;
  readonly fields: BarFields;
}

/** One line of one voice in a system (design 11.2). */
export interface VoiceLine {
  /** The index of the voice in the header. */
  readonly voice: number;
  /** The line of the text, from 1. */
  readonly line: number;
  /** The offset of the first character of the line. */
  readonly start: number;
  /** The offset after the last character of the line, with no line break. */
  readonly end: number;
  readonly bars: readonly BarText[];
}

/** One system of a score text: the comment line `% bars a-b` and one line for each voice. */
export interface ScoreSystem {
  /** The index of the first bar of the system in the piece, from 0. */
  readonly firstBar: number;
  /** The line of the comment `% bars a-b`, from 1. */
  readonly line: number;
  /** The offset of the first character of the comment line. */
  readonly start: number;
  /** The offset after the last voice line, with no line break. */
  readonly end: number;
  /** The voice lines, in the order of the text. */
  readonly lines: readonly VoiceLine[];
}

/** One bar of the piece. All voices share it (design 11.9). */
export interface ScoreBar {
  /** Whole notes from the start of the piece. */
  readonly start: number;
  /** The length of the bar, in whole notes. */
  readonly length: number;
  readonly meter: Meter;
  /** Quarter notes for each minute at the start of the bar. */
  readonly tempo: number;
}

/** One drawn note or rest (design 11.9). */
export interface ScoreElement {
  /** The index of the voice in the header. */
  readonly voice: number;
  /** The index of the bar in the piece, from 0. */
  readonly bar: number;
  /** Whole notes from the start of the bar. */
  readonly offset: number;
  /** The length, in whole notes, after the tuplet. */
  readonly length: number;
  readonly kind: 'note' | 'rest';
  /** The offset of the element in the score text. */
  readonly startChar: number;
  /** The offset after the element in the score text. */
  readonly endChar: number;
  /** True for an element of a tuplet. */
  readonly tuplet: boolean;
}

/** One sounding note, with its ties joined (design 11.9). */
export interface ScoreNote {
  /** The index of the voice in the header. */
  readonly voice: number;
  /** MIDI key, 0 to 127. */
  readonly pitch: number;
  /** 1 to 127. */
  readonly velocity: number;
  /** Whole notes from the start of the piece. */
  readonly start: number;
  /** The sounding length, in whole notes. */
  readonly length: number;
  /** The place in the score text, or `null` for a grace note. */
  readonly startChar: number | null;
}

/** The drawn part of a score text after the reader: its header, its bars, and its elements. */
export interface ScoreLayout {
  readonly header: ScoreHeader;
  readonly bars: readonly ScoreBar[];
  /** In the order of the voices, then of the text. */
  readonly elements: readonly ScoreElement[];
}

/** A score text after the reader: its layout and its sounding notes. */
export interface ScoreTune extends ScoreLayout {
  readonly notes: readonly ScoreNote[];
}

/** The MIDI bytes of a score text (design 11.4). */
export interface ScoreMidi {
  readonly bytes: Uint8Array;
  /** The port and the channel of each voice (11.4). */
  readonly channels: readonly { readonly port: number; readonly channel: number }[];
}

/** The result of `checkScore()`: the tune and its bytes, or the problems (design 11.4). */
export type ScoreCheck =
  | { readonly ok: true; readonly tune: ScoreTune; readonly midi: ScoreMidi }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** The score text of a MIDI file, from `transcribe()` (design 11.3). */
export interface Transcript {
  readonly text: string;
  /** The index of the seat of each voice (11.3). */
  readonly seats: readonly number[];
}

/** The text of one page, and the place of each of its lines in the score text (11.6). */
export interface PageText {
  readonly text: string;
  /**
   * The lines that the page copies from the score text: the offset of the line in the page, the
   * offset of the line in the score text, and the length of the line.
   */
  readonly lines: readonly {
    readonly pageStart: number;
    readonly textStart: number;
    readonly length: number;
  }[];
  /** The index of the first bar of the page in the piece, from 0. */
  readonly firstBar: number;
  /** The number of bars of the page. */
  readonly barCount: number;
}

/** The time of one drawn element (design 11.6). */
export interface CursorEntry {
  /** The start of the element, in song seconds. */
  readonly startSec: number;
  /** The end of the element, in song seconds. */
  readonly endSec: number;
  /** The latest end of this entry and of each entry before it, in song seconds. */
  readonly reachSec: number;
  /** The offset of the element in the score text. */
  readonly startChar: number;
  /** The index of the voice in the header. */
  readonly voice: number;
  /** The index of the bar in the piece, from 0. */
  readonly bar: number;
}

/** The place of a song time in the cursor table (design 11.6). */
export interface CursorPlace {
  /**
   * The first entry that can sound at the time. Each entry from `first` to `end` (excluded) with
   * `endSec` after the time sounds.
   */
  readonly first: number;
  /** The first entry that starts after the time. */
  readonly end: number;
  /** The bar of the last entry that starts at or before the time, or 0 before the first. */
  readonly bar: number;
}
