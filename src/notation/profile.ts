import type { Problem } from '@pawchestra/core/contract/api.ts';
import type { Clef, Meter, ScoreHeader, VoiceInfo } from './types.ts';

/** The number of bars of a system, and thus of a page of the sheet music (design 11.2, 11.6). */
export const PAGE_BARS = 4;

/**
 * The limits of a score text (design 11.3, 11.4): the characters, the bars, and the voices. The
 * characters are `LIMITS.scoreChars` of `contract/api.ts` (10.5). A symphony movement has about
 * 160,000 characters, 600 bars, and 30 voices.
 */
export const SCORE_LIMITS = { chars: 400_000, bars: 2000, voices: 64 } as const;

/** The clefs of the profile (design 11.2). */
const CLEFS: readonly Clef[] = ['treble', 'alto', 'tenor', 'bass', 'perc'];

/** The note values of a unit of the meter (design 11.2). */
const METER_UNITS: ReadonlySet<number> = new Set([2, 4, 8, 16]);

/** The unit lengths of `L:` (design 11.2). */
const UNIT_LENGTHS: ReadonlySet<number> = new Set([4, 8, 16]);

/** The limits of the tempo of `Q:`, in quarter notes for each minute (design 11.2). */
export const TEMPO_RANGE = { min: 20, max: 300 } as const;

/** One line of a text, with its place. */
export interface TextLine {
  /** The line number, from 1. */
  readonly number: number;
  /** The offset of the first character. */
  readonly start: number;
  /** The text with no line break and no carriage return. */
  readonly text: string;
}

/**
 * Splits a text into its lines.
 *
 * @param text The text.
 * @returns The lines, with a carriage return at the end of a line removed.
 */
export function textLines(text: string): TextLine[] {
  const lines: TextLine[] = [];
  let start = 0;
  for (const [i, raw] of text.split('\n').entries()) {
    lines.push({ number: i + 1, start, text: raw.endsWith('\r') ? raw.slice(0, -1) : raw });
    start += raw.length + 1;
  }
  return lines;
}

/**
 * Tells if a line of a score text is a line of the body: a comment line, or a voice line that
 * starts with `[`. The header ends at the first such line (design 11.2).
 *
 * @param text The text of the line.
 * @returns True for a line of the body.
 */
export function isBodyLine(text: string): boolean {
  return (text.startsWith('%') && !text.startsWith('%%')) || text.startsWith('[');
}

/**
 * Makes one problem of a score text.
 *
 * @param line The line, from 1.
 * @param column The column, from 1.
 * @param code The kind of the fault.
 * @param message A full sentence.
 * @returns The problem.
 */
export function problem(
  line: number,
  column: number,
  code: Problem['code'],
  message: string,
): Problem {
  return { line, column, code, message };
}

/**
 * Reads a meter such as `3/4` (design 11.2).
 *
 * @param value The text after `M:`.
 * @returns The meter, or `null` if the profile refuses it.
 */
export function readMeter(value: string): Meter | null {
  const match = /^(\d{1,2})\/(\d{1,2})$/u.exec(value.trim());
  if (!match) {
    return null;
  }
  const beats = Number(match[1]);
  const unit = Number(match[2]);
  return beats >= 1 && beats <= 12 && METER_UNITS.has(unit) ? { beats, unit } : null;
}

/**
 * Reads a tempo such as `1/4=96` (design 11.2).
 *
 * @param value The text after `Q:`.
 * @returns Quarter notes for each minute, or `null` if the profile refuses the tempo.
 */
export function readTempo(value: string): number | null {
  const match = /^1\/4=(\d{1,3})$/u.exec(value.trim());
  const tempo = Number(match?.[1] ?? Number.NaN);
  return tempo >= TEMPO_RANGE.min && tempo <= TEMPO_RANGE.max ? tempo : null;
}

/**
 * Reads a key such as `G`, `Bb`, or `F#m` (design 11.2).
 *
 * @param value The text after `K:`.
 * @returns The key, or `null` if the profile refuses it.
 */
export function readKey(value: string): string | null {
  const key = value.trim();
  return /^[A-G][#b]?m?$/u.test(key) ? key : null;
}

/** Tells if a title or a composer holds a character that the profile refuses (design 11.2). */
function badTitle(value: string): boolean {
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code < 0x20 || code === 0x7f || char === '<' || char === '>' || char === '"') {
      return true;
    }
  }
  return false;
}

/** The result of {@link readHeader}: the header, or `null` with the problems of the header. */
interface HeaderRead {
  readonly header: ScoreHeader | null;
  readonly problems: Problem[];
}

/** The fields of the header before the voices, in their order (design 11.2). */
const FIELDS = ['X', 'T', 'C', 'M', 'L', 'Q', 'K'] as const;

/** A field of the header before the voices. */
type FieldName = (typeof FIELDS)[number];

/** The values of the header fields while the reader reads them. */
interface HeaderValues {
  title: string;
  composer: string;
  meter: Meter | null;
  unitLength: number | null;
  tempo: number | null;
  key: string | null;
}

/** A voice of the header while the reader reads its `%%MIDI` lines. */
interface VoiceDraft {
  readonly id: string;
  readonly name: string;
  readonly clef: Clef;
  readonly line: number;
  program: number | null;
  percussion: boolean;
}

/**
 * Reads the header of a score text: the fields `X:` to `K:`, and a `V:` line with its `%%MIDI`
 * lines for each voice (design 11.2). The header ends at the first line of the body.
 *
 * @param text The score text.
 * @returns The header, or `null` with the problems of the header.
 */
export function readHeader(text: string): HeaderRead {
  const problems: Problem[] = [];
  const values: HeaderValues = {
    title: '',
    composer: '',
    meter: null,
    unitLength: null,
    tempo: null,
    key: null,
  };
  const voices: VoiceDraft[] = [];
  let next = 0;
  let lastLine = 0;
  for (const line of textLines(text)) {
    if (isBodyLine(line.text)) {
      break;
    }
    lastLine = line.number;
    const fault = (code: Problem['code'], message: string): void => {
      problems.push(problem(line.number, 1, code, message));
    };
    const field = /^([A-Za-z]):(.*)$/u.exec(line.text);
    const name = field?.[1] ?? '';
    const value = field?.[2] ?? '';
    if (line.text.trim() === '') {
      fault('layout', `Line ${line.number} is empty. A score text has no empty line.`);
    } else if (line.text.startsWith('%%MIDI')) {
      readMidiLine(line.text, voices.at(-1), fault);
    } else if (line.text.startsWith('%%')) {
      fault('refused', `The line "${clip(line.text)}" is not part of the score format.`);
    } else if (name === 'V') {
      next = FIELDS.length;
      readVoiceLine(value, line.number, voices, fault);
    } else if (isField(name)) {
      const place = FIELDS.indexOf(name);
      if (place < next || voices.length > 0) {
        fault(
          'header',
          `The field ${name}: is not in its place. The order is X, T, C, M, L, Q, K, V.`,
        );
      }
      next = place + 1;
      readField(name, value, values, fault);
    } else {
      fault('refused', `The line "${clip(line.text)}" is not part of the score format.`);
    }
  }

  const missing = FIELDS.filter((name) => name !== 'C' && !hasField(text, name));
  for (const name of missing) {
    problems.push(problem(lastLine + 1, 1, 'header', `The header has no field ${name}:.`));
  }
  if (voices.length === 0) {
    problems.push(problem(lastLine + 1, 1, 'header', 'The header has no voice (V:).'));
  }
  for (const voice of voices) {
    if (voice.program === null) {
      const message = `The voice ${voice.id} has no line %%MIDI program or %%MIDI channel 10.`;
      problems.push(problem(voice.line, 1, 'header', message));
    }
  }
  const { meter, unitLength, tempo, key } = values;
  if (problems.length > 0 || !meter || unitLength === null || tempo === null || !key) {
    return { header: null, problems };
  }
  return {
    header: {
      title: values.title,
      composer: values.composer,
      meter,
      unitLength,
      tempo,
      key,
      voices: voices.map((voice): VoiceInfo => ({
        id: voice.id,
        name: voice.name,
        clef: voice.clef,
        program: voice.program ?? 0,
        percussion: voice.percussion,
        line: voice.line,
      })),
    },
    problems,
  };
}

/** Tells if a field name is a field of the header before the voices. */
function isField(name: string): name is FieldName {
  return FIELDS.some((field) => field === name);
}

/** Tells if the header of a text has a line of a field. */
function hasField(text: string, name: FieldName): boolean {
  for (const line of textLines(text)) {
    if (isBodyLine(line.text)) {
      return false;
    }
    if (line.text.startsWith(`${name}:`)) {
      return true;
    }
  }
  return false;
}

/** Shortens a line for a message. */
function clip(text: string): string {
  return text.length > 40 ? `${text.slice(0, 40)}...` : text;
}

/** Reads the value of a field of the header before the voices. */
function readField(
  name: FieldName,
  value: string,
  values: HeaderValues,
  fault: (code: Problem['code'], message: string) => void,
): void {
  switch (name) {
    case 'X':
      if (value.trim() !== '1') {
        fault('header', 'The first line must be X:1.');
      }
      break;
    case 'T':
    case 'C':
      if (badTitle(value)) {
        fault('header', `The field ${name}: holds a character that the format refuses.`);
      }
      if (name === 'T') {
        values.title = value.trim();
      } else {
        values.composer = value.trim();
      }
      break;
    case 'M':
      values.meter = readMeter(value);
      if (!values.meter) {
        fault('header', 'The meter M: must be n/d, with n from 1 to 12 and d 2, 4, 8, or 16.');
      }
      break;
    case 'L': {
      const match = /^1\/(\d{1,2})$/u.exec(value.trim());
      const unit = Number(match?.[1] ?? Number.NaN);
      values.unitLength = UNIT_LENGTHS.has(unit) ? unit : null;
      if (values.unitLength === null) {
        fault('header', 'The unit length L: must be 1/4, 1/8, or 1/16.');
      }
      break;
    }
    case 'Q':
      values.tempo = readTempo(value);
      if (values.tempo === null) {
        fault('header', 'The tempo Q: must be 1/4=n, with n from 20 to 300.');
      }
      break;
    case 'K':
      values.key = readKey(value);
      if (!values.key) {
        fault('header', 'The key K: must be a major or a minor key, such as G, Bb, or F#m.');
      }
      break;
  }
}

/** Reads a `V:` line of the header (design 11.2). */
function readVoiceLine(
  value: string,
  line: number,
  voices: VoiceDraft[],
  fault: (code: Problem['code'], message: string) => void,
): void {
  const match = /^([A-Za-z0-9]+) name="([^"]*)" clef=([a-z]+)$/u.exec(value.trim());
  const id = match?.[1] ?? '';
  const name = match?.[2] ?? '';
  const clef = CLEFS.find((item) => item === match?.[3]);
  if (!match || !clef) {
    fault(
      'header',
      'A voice line must be V:id name="..." clef=treble, alto, tenor, bass, or perc.',
    );
    return;
  }
  if (badTitle(name)) {
    fault('header', `The name of the voice ${id} holds a character that the format refuses.`);
  }
  if (voices.some((voice) => voice.id === id)) {
    fault('header', `The voice ${id} has two V: lines.`);
  }
  voices.push({ id, name, clef, line, program: null, percussion: false });
}

/** Reads a `%%MIDI` line of the header, which belongs to the voice before it (design 11.2). */
function readMidiLine(
  text: string,
  voice: VoiceDraft | undefined,
  fault: (code: Problem['code'], message: string) => void,
): void {
  const program = /^%%MIDI program (\d{1,3})$/u.exec(text);
  const channel = /^%%MIDI channel (\d{1,2})$/u.exec(text);
  if (!voice) {
    fault('header', 'A line %%MIDI must follow a V: line.');
  } else if (program) {
    const value = Number(program[1]);
    if (value > 127) {
      fault('header', 'The program of %%MIDI program must be from 0 to 127.');
    }
    voice.program = Math.min(127, value);
  } else if (channel?.[1] === '10' && !voice.percussion && voice.program === null) {
    voice.percussion = true;
    voice.program = 0;
  } else {
    fault('refused', 'Only %%MIDI program n and %%MIDI channel 10 are part of the score format.');
  }
}
