import type { Problem } from '../contract/api.ts';

/** Design 11.2. */
export type Clef = 'treble' | 'alto' | 'tenor' | 'bass' | 'perc';

/** Design 11.2. */
export interface Meter {
  /** 1 to 12. */
  readonly beats: number;
  /** 2, 4, 8, or 16. */
  readonly unit: number;
}

/** One staff of a score text (design 11.2). */
export interface VoiceInfo {
  readonly id: string;
  readonly name: string;
  readonly clef: Clef;
  /** The GM program, or the drum kit of a percussion voice. */
  readonly program: number;
  readonly percussion: boolean;
  /** From 1. */
  readonly line: number;
}

/** Design 11.2. */
export interface ScoreHeader {
  readonly title: string;
  readonly composer: string;
  readonly meter: Meter;
  /** 4, 8, or 16. */
  readonly unitLength: number;
  /** In quarter notes for each minute. */
  readonly tempo: number;
  readonly key: string;
  readonly voices: readonly VoiceInfo[];
}

/** Inline fields at the start of a bar (design 11.2). */
export interface BarFields {
  readonly meter: Meter | null;
  readonly tempo: number | null;
  readonly key: string | null;
  /** `[start, end]` character offsets of the `[Q:]` fields. */
  readonly tempoPlaces: readonly (readonly [number, number])[];
}

export interface BarText {
  /** The offset of the first character of the bar, after the bar line before it. */
  readonly start: number;
  /** The offset of the bar line that ends the bar. */
  readonly end: number;
  readonly fields: BarFields;
}

/** Design 11.2. */
export interface VoiceLine {
  readonly voice: number;
  /** From 1. */
  readonly line: number;
  readonly start: number;
  readonly end: number;
  readonly bars: readonly BarText[];
}

export interface ScoreSystem {
  /** From 0. */
  readonly firstBar: number;
  /** The line of the comment `% bars a-b`, from 1. */
  readonly line: number;
  readonly start: number;
  readonly end: number;
  readonly lines: readonly VoiceLine[];
}

/** One bar shared by all voices (design 11.9). */
export interface ScoreBar {
  /** In whole notes from the start of the piece. */
  readonly start: number;
  /** In whole notes. */
  readonly length: number;
  readonly meter: Meter;
  /** In quarter notes for each minute at the start of the bar. */
  readonly tempo: number;
}

/** One drawn note or rest (design 11.9). */
export interface ScoreElement {
  readonly voice: number;
  /** From 0. */
  readonly bar: number;
  /** In whole notes from the start of the bar. */
  readonly offset: number;
  /** In whole notes, after the tuplet. */
  readonly length: number;
  readonly kind: 'note' | 'rest';
  readonly startChar: number;
  readonly endChar: number;
  readonly tuplet: boolean;
}

/** One sounding note, with its ties joined (design 11.9). */
export interface ScoreNote {
  readonly voice: number;
  /** 0 to 127. */
  readonly pitch: number;
  /** 1 to 127. */
  readonly velocity: number;
  /** In whole notes from the start of the piece. */
  readonly start: number;
  /** In whole notes. */
  readonly length: number;
  /** The offset in the score text, or `null` for a grace note. */
  readonly startChar: number | null;
}

export interface ScoreLayout {
  readonly header: ScoreHeader;
  readonly bars: readonly ScoreBar[];
  /** In the order of the voices, then of the text. */
  readonly elements: readonly ScoreElement[];
}

export interface ScoreTune extends ScoreLayout {
  readonly notes: readonly ScoreNote[];
}

/** Design 11.4. */
export interface ScoreMidi {
  readonly bytes: Uint8Array;
  readonly channels: readonly { readonly port: number; readonly channel: number }[];
}

/** Design 11.4. */
export type ScoreCheck =
  | { readonly ok: true; readonly tune: ScoreTune; readonly midi: ScoreMidi }
  | { readonly ok: false; readonly problems: readonly Problem[] };

/** Design 11.3. */
export interface Transcript {
  readonly text: string;
  /** The seat index of each voice. */
  readonly seats: readonly number[];
}

/** One sheet music page with the offsets of each copied line in the score text (design 11.6). */
export interface PageText {
  readonly text: string;
  readonly lines: readonly {
    readonly pageStart: number;
    readonly textStart: number;
    readonly length: number;
  }[];
  /** From 0. */
  readonly firstBar: number;
  readonly barCount: number;
}

/** Design 11.6. */
export interface CursorEntry {
  /** In song seconds. */
  readonly startSec: number;
  /** In song seconds. */
  readonly endSec: number;
  /** The latest end of this entry and of each entry before it, in song seconds. */
  readonly reachSec: number;
  readonly startChar: number;
  readonly voice: number;
  /** From 0. */
  readonly bar: number;
}

/** Design 11.6. */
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
