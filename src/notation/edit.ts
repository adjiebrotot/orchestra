import { scoreLines } from './bars.ts';
import { abcAccidental, keyInfo, signature } from './key.ts';
import type { BarText, Clef, ScoreElement, ScoreLayout, ScoreSystem } from './types.ts';

/** The letters of the note names, from C. */
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;

/** The pitch class of each natural note of {@link LETTERS}. */
const NATURAL = [0, 2, 4, 5, 7, 9, 11] as const;

/** The shorthand decorations of ABC that can stand before a note (design 11.2). */
const DECORATION_CHARS: ReadonlySet<string> = new Set([
  '.',
  '~',
  'H',
  'L',
  'M',
  'O',
  'P',
  'S',
  'T',
  'u',
  'v',
]);

/** The dynamics marks of the profile, from soft to loud (design 11.2). */
export const DYNAMIC_MARKS = ['pp', 'p', 'mp', 'mf', 'f', 'ff'] as const;

/** One dynamics mark of the profile. */
export type DynamicMark = (typeof DYNAMIC_MARKS)[number];

/** The pitch of the middle line of each clef, for a rest that becomes a note (design 11.7). */
const CLEF_MIDDLE: Readonly<Record<Clef, number>> = {
  treble: 71,
  alto: 60,
  tenor: 57,
  bass: 50,
  perc: 60,
};

/** The shortest element of a split, in whole notes. */
const SHORTEST = 1 / 64;

/** The largest difference of two lengths that count as equal, in whole notes. */
const EPSILON = 1e-6;

/** The names of the note values, by the power of two of the length (design 11.7). */
const VALUE_NAMES: ReadonlyMap<number, string> = new Map([
  [0, 'whole note'],
  [1, 'half note'],
  [2, 'quarter note'],
  [3, 'eighth note'],
  [4, 'sixteenth note'],
  [5, 'thirty-second note'],
  [6, 'sixty-fourth note'],
]);

/** One action of the score editor on a note or a rest (design 11.7). */
export type EditAction =
  | { readonly kind: 'step'; readonly steps: 1 | -1 }
  | { readonly kind: 'octave'; readonly octaves: 1 | -1 }
  | { readonly kind: 'accidental'; readonly alter: -1 | 0 | 1 }
  | { readonly kind: 'letter'; readonly letter: (typeof LETTERS)[number] }
  | { readonly kind: 'rest' }
  | { readonly kind: 'split' }
  | { readonly kind: 'join' }
  | { readonly kind: 'tie' }
  | { readonly kind: 'staccato' }
  | { readonly kind: 'dynamics'; readonly mark: DynamicMark | null };

/**
 * The reason of a refused action: a split or a join in a tuplet, a join whose sum is no note
 * value, a split whose half is no note value, a join with no next element in the bar, a tool of
 * a note on a rest, a pitch out of the MIDI range, and an element that the editor cannot read.
 */
export type EditRefusal =
  | 'tuplet'
  | 'note-value'
  | 'split'
  | 'no-next'
  | 'rest'
  | 'range'
  | 'unknown';

/** The result of {@link editElement}: the new text with the place of the element, or a refusal. */
export type EditResult =
  | {
      readonly ok: true;
      readonly text: string;
      /** The place of the changed element in the new text: its `startChar`. */
      readonly select: number;
    }
  | { readonly ok: false; readonly reason: EditRefusal };

/** The state of the tools for one element (design 11.7). */
export interface ElementMarks {
  /** The alteration of the written accidental of the first pitch, or `null` with none. */
  readonly alter: number | null;
  /** True if the element has a tie to the next note. */
  readonly tie: boolean;
  /** True if the element has a staccato dot. */
  readonly staccato: boolean;
  /** The dynamics mark before the element, or `null` for none. */
  readonly mark: DynamicMark | null;
}

/** A written pitch: the letter, the alteration, and the octave of ABC (0 for `C` to `B`). */
interface Pitch {
  /** The index of the letter in C, D, E, F, G, A, B. */
  readonly letter: number;
  /** -2 to 2 semitones. */
  readonly alter: number;
  readonly octave: number;
}

/** One pitch of the text of a bar, with the alteration that sounds. */
interface PitchToken extends Pitch {
  /** The offset of the accidental, or of the letter with no accidental. */
  readonly start: number;
  /** The offset of the letter. */
  readonly letterAt: number;
  /** The offset after the octave marks. */
  readonly end: number;
  /** The alteration of the written accidental, or `null` with none. */
  readonly written: number | null;
}

/** The parts of the text of one element: decorations, the body, the length, and the rest. */
interface Span {
  readonly start: number;
  /** The start of the note, the chord, or the rest. */
  readonly body: number;
  /** The end of the body, and the start of the length. */
  readonly length: number;
  /** The end of the length. */
  readonly after: number;
  readonly end: number;
  /** The kind of the body. */
  readonly kind: 'note' | 'chord' | 'rest';
  /** The places of the staccato dots before the body. */
  readonly dots: readonly number[];
  /** The places of the dynamics marks before the body, as [start, end]. */
  readonly marks: readonly (readonly [number, number])[];
}

/**
 * Gives the offset after the character that closes a part, such as a string.
 *
 * @returns The offset after the closing character, or `limit` with none.
 */
function closeAt(text: string, from: number, close: string, limit: number): number {
  const at = text.indexOf(close, from);
  return at < 0 || at >= limit ? limit : at + 1;
}

/** Tells if a character is a letter of a note name. */
function isNoteLetter(char: string): boolean {
  return /^[A-Ga-g]$/u.test(char);
}

/**
 * Gives the MIDI key of a pitch.
 *
 * @param pitch The pitch.
 * @returns The MIDI key: `C` of ABC is 60.
 */
function midiOf(pitch: Pitch): number {
  return 60 + pitch.octave * 12 + (NATURAL[pitch.letter] ?? 0) + pitch.alter;
}

/**
 * Writes a pitch in ABC with an explicit accidental.
 *
 * @param pitch The pitch.
 * @param accidental True to write the accidental.
 * @returns The text, such as `^f'`.
 */
function writePitch(pitch: Pitch, accidental: boolean): string {
  const letter = LETTERS[pitch.letter] ?? 'C';
  const name =
    pitch.octave >= 1
      ? `${letter.toLowerCase()}${"'".repeat(pitch.octave - 1)}`
      : `${letter}${','.repeat(-pitch.octave)}`;
  return `${accidental ? abcAccidental(pitch.alter) : ''}${name}`;
}

/**
 * Reads the pitches of a part of the text, such as a bar, with the alterations that sound: the
 * written accidental, else the accidental of the same letter and octave earlier in the part, else
 * the key signature (design 11.3). The scan skips the strings, the decorations, and the inline
 * fields.
 *
 * @param text The score text.
 * @param start The start of the part.
 * @param end The end of the part.
 * @param keySignature The alteration of each letter in the key.
 * @returns The pitches, in the order of the text.
 */
function readPitches(
  text: string,
  start: number,
  end: number,
  keySignature: readonly number[],
): PitchToken[] {
  const tokens: PitchToken[] = [];
  const barAlters = new Map<string, number>();
  let i = start;
  while (i < end) {
    const char = text[i] ?? '';
    if (char === '"' || char === '!') {
      i = closeAt(text, i + 1, char, end);
      continue;
    }
    if (char === '[' && /[A-Za-z]/u.test(text[i + 1] ?? '') && text[i + 2] === ':') {
      i = closeAt(text, i + 1, ']', end);
      continue;
    }
    let letterAt = i;
    while (letterAt < end && '^_='.includes(text[letterAt] ?? 'x')) {
      letterAt++;
    }
    const letter = text[letterAt] ?? '';
    if (!isNoteLetter(letter)) {
      i = Math.max(i + 1, letterAt);
      continue;
    }
    const marks = text.slice(i, letterAt);
    const written = marks === '' ? null : accidentalAlter(marks);
    let after = letterAt + 1;
    let octave = letter === letter.toLowerCase() ? 1 : 0;
    while (after < end && (text[after] === "'" || text[after] === ',')) {
      octave += text[after] === "'" ? 1 : -1;
      after++;
    }
    const index = LETTERS.indexOf(letterOf(letter));
    const key = `${index}:${octave}`;
    if (written !== null) {
      barAlters.set(key, written);
    }
    const alter = written ?? barAlters.get(key) ?? keySignature[index] ?? 0;
    tokens.push({ start: i, letterAt, end: after, written, letter: index, alter, octave });
    i = after;
  }
  return tokens;
}

/** Gives the alteration of the accidental marks of ABC, such as `^^` or `=`. */
function accidentalAlter(marks: string): number {
  if (marks.includes('=')) {
    return 0;
  }
  return [...marks].reduce((sum, mark) => sum + (mark === '^' ? 1 : -1), 0);
}

/** Narrows a letter of a note name to an upper case letter of {@link LETTERS}. */
function letterOf(char: string): (typeof LETTERS)[number] {
  const upper = char.toUpperCase();
  return LETTERS.find((letter) => letter === upper) ?? 'C';
}

/**
 * Reads the text of one element: the decorations, the body, the length, and the rest.
 *
 * @param text The score text.
 * @param start The start of the element.
 * @param end The end of the element.
 * @returns The parts, or `null` for a text that the editor cannot read.
 */
function readSpan(text: string, start: number, end: number): Span | null {
  const dots: number[] = [];
  const marks: (readonly [number, number])[] = [];
  let i = start;
  while (i < end) {
    const char = text[i] ?? '';
    const next = text[i + 1] ?? '';
    if (char === ' ' || char === '\t') {
      i++;
    } else if (char === '"') {
      i = closeAt(text, i + 1, '"', end);
    } else if (char === '!') {
      const close = closeAt(text, i + 1, '!', end);
      const name = text.slice(i + 1, close - 1);
      if (DYNAMIC_MARKS.some((mark) => mark === name)) {
        // The space after the mark goes with it, so a removal leaves no double space.
        marks.push([i, text[close] === ' ' && close < end ? close + 1 : close]);
      }
      i = close;
    } else if (char === '{') {
      i = closeAt(text, i + 1, '}', end);
    } else if (char === '[' && /[A-Za-z]/u.test(next) && text[i + 2] === ':') {
      i = closeAt(text, i + 1, ']', end);
    } else if (char === '(') {
      i++;
      while (i < end && /[\d:]/u.test(text[i] ?? '')) {
        i++;
      }
    } else if (DECORATION_CHARS.has(char)) {
      if (char === '.') {
        dots.push(i);
      }
      i++;
    } else {
      break;
    }
  }

  const body = i;
  const char = text[body] ?? '';
  let kind: Span['kind'];
  if (char === '[') {
    kind = 'chord';
    i = closeAt(text, body + 1, ']', end);
  } else if (char === 'z') {
    kind = 'rest';
    i = body + 1;
  } else {
    kind = 'note';
    while (i < end && '^_='.includes(text[i] ?? 'x')) {
      i++;
    }
    if (!isNoteLetter(text[i] ?? '')) {
      return null;
    }
    i++;
    while (i < end && (text[i] === "'" || text[i] === ',')) {
      i++;
    }
  }
  const length = i;
  while (i < end && /[\d/]/u.test(text[i] ?? '')) {
    i++;
  }
  return { start, body, length, after: i, end, kind, dots, marks };
}

/**
 * Writes a length in units of `L:` as the length of ABC: nothing for one unit, `3`, `/2`, or `3/2`.
 *
 * @param whole The length, in whole notes.
 * @param unitLength The unit length of `L:`: 4, 8, or 16.
 * @returns The text.
 */
function writeLength(whole: number, unitLength: number): string {
  let numerator = whole * unitLength;
  let denominator = 1;
  while (Math.abs(numerator - Math.round(numerator)) > EPSILON && denominator < 256) {
    numerator *= 2;
    denominator *= 2;
  }
  const count = Math.round(numerator);
  if (denominator === 1) {
    return count === 1 ? '' : String(count);
  }
  return `${count === 1 ? '' : count}/${denominator}`;
}

/**
 * Gives the power of two and the dot of a length that is one note value (design 11.7): a whole
 * note to a sixty-fourth note, with or without a dot.
 *
 * @param whole The length, in whole notes.
 * @returns The power (0 for a whole note) and the dot, or `null` for no note value.
 */
function noteValue(whole: number): { readonly power: number; readonly dotted: boolean } | null {
  for (const [power] of VALUE_NAMES) {
    const plain = 2 ** -power;
    if (Math.abs(whole - plain) < EPSILON) {
      return { power, dotted: false };
    }
    if (Math.abs(whole - plain * 1.5) < EPSILON) {
      return { power, dotted: true };
    }
  }
  return null;
}

/** The bar of one element: its text, and the key signature in effect. */
interface ElementBar {
  readonly bar: BarText;
  readonly keySignature: readonly number[];
}

/**
 * Finds the bar of the text that holds a place in a voice, with the key in effect there: the key
 * of the header, after each inline `[K:]` field of the voice (design 11.2).
 *
 * @param systems The systems of the text.
 * @param headerKey The key of the header.
 * @param voice The voice.
 * @param char The place in the text.
 * @returns The bar, or `null` if no bar holds the place.
 */
function barOf(
  systems: readonly ScoreSystem[],
  headerKey: string,
  voice: number,
  char: number,
): ElementBar | null {
  let key = headerKey;
  for (const system of systems) {
    for (const line of system.lines) {
      if (line.voice !== voice) {
        continue;
      }
      for (const bar of line.bars) {
        key = bar.fields.key ?? key;
        if (char >= bar.start && char < bar.end) {
          return { bar, keySignature: signature(keyInfo(key).fifths) };
        }
      }
    }
  }
  return null;
}

/**
 * Writes the accidentals of a bar again after an edit (design 11.7). A pitch in the edited part
 * keeps the alteration of its written accidental and gets an accidental only when the bar and the
 * key would give a different one. A pitch after the edited part keeps the alteration that sounded
 * before the edit, so an edit never changes a different note.
 *
 * @param text The new score text.
 * @param bar The start and the end of the bar in the new text.
 * @param edited The start and the end of the edited part in the new text.
 * @param keySignature The key signature of the bar.
 * @param later The alterations that sounded after the edited part, in their order.
 * @returns The text with the accidentals of the bar.
 */
function spellBar(
  text: string,
  bar: readonly [number, number],
  edited: readonly [number, number],
  keySignature: readonly number[],
  later: readonly number[],
): string {
  const tokens = readPitches(text, bar[0], bar[1], keySignature);
  const after = tokens.filter((token) => token.start >= edited[1]);
  const barAlters = new Map<string, number>();
  const changes: { readonly start: number; readonly end: number; readonly text: string }[] = [];
  for (const token of tokens) {
    const key = `${token.letter}:${token.octave}`;
    const implied = barAlters.get(key) ?? keySignature[token.letter] ?? 0;
    let wanted = token.written ?? implied;
    let write = token.written !== null;
    if (token.start >= edited[0] && token.start < edited[1]) {
      write = wanted !== implied;
    } else if (token.start >= edited[1]) {
      wanted = later[after.indexOf(token)] ?? token.alter;
      write = token.written === null ? wanted !== implied : true;
    }
    if (write) {
      barAlters.set(key, wanted);
    }
    const spelled = write ? abcAccidental(wanted) : '';
    if (spelled !== text.slice(token.start, token.letterAt)) {
      changes.push({ start: token.start, end: token.letterAt, text: spelled });
    }
  }
  let result = text;
  for (const change of changes.toReversed()) {
    result = `${result.slice(0, change.start)}${change.text}${result.slice(change.end)}`;
  }
  return result;
}

/**
 * Changes the pitches of the body of an element, and writes each with an explicit accidental.
 *
 * @returns The new text of the body, or `null` for a pitch out of the MIDI range.
 */
function writeBody(
  text: string,
  span: Span,
  tokens: readonly PitchToken[],
  change: (pitch: Pitch) => Pitch,
): string | null {
  let body = '';
  let at = span.body;
  for (const token of tokens) {
    if (token.start < span.body || token.start >= span.length) {
      continue;
    }
    const pitch = change(token);
    const midi = midiOf(pitch);
    if (midi < 0 || midi > 127) {
      return null;
    }
    body += `${text.slice(at, token.start)}${writePitch(pitch, true)}`;
    at = token.end;
  }
  return `${body}${text.slice(at, span.length)}`;
}

/**
 * Gives the pitch of a letter in the octave nearest to a MIDI key, with the alteration of the key.
 *
 * @param letter The index of the letter.
 * @param keySignature The key signature.
 * @param near The MIDI key.
 * @returns The pitch.
 */
function nearestPitch(letter: number, keySignature: readonly number[], near: number): Pitch {
  const alter = keySignature[letter] ?? 0;
  const base = midiOf({ letter, alter, octave: 0 });
  const octave = Math.round((near - base) / 12);
  return { letter, alter, octave };
}

/**
 * Gives the next element of the same voice in the same bar.
 *
 * @param layout The layout of the text.
 * @param element The element.
 * @returns The next element, or `null` for none.
 */
function nextInBar(layout: ScoreLayout, element: ScoreElement): ScoreElement | null {
  const index = layout.elements.findIndex(
    (item) => item.voice === element.voice && item.startChar === element.startChar,
  );
  const next = layout.elements[index + 1];
  return index >= 0 && next && next.voice === element.voice && next.bar === element.bar
    ? next
    : null;
}

/** Removes the parts of a text at the given places, which must not overlap. */
function removeAt(text: string, places: readonly (readonly [number, number])[]): string {
  let result = text;
  for (const [start, end] of places.toSorted((a, b) => b[0] - a[0])) {
    result = `${result.slice(0, start)}${result.slice(end)}`;
  }
  return result;
}

/**
 * Changes the score text at one drawn note or rest (design 11.7). Each action keeps the length of
 * its bar, so no action makes a bar that the checks refuse. A changed accidental can act on a
 * later note of the bar, so the function writes the accidentals of the bar again, and each other
 * note keeps its sound.
 *
 * @param text The score text, which passed `readLayout()`.
 * @param layout The layout of the text.
 * @param element The element, from the layout.
 * @param action The action.
 * @returns The new text with the place of the element, or the reason of a refusal.
 */
export function editElement(
  text: string,
  layout: ScoreLayout,
  element: ScoreElement,
  action: EditAction,
): EditResult {
  const { header } = layout;
  const span = readSpan(text, element.startChar, element.endChar);
  const place = barOf(scoreLines(text).systems, header.key, element.voice, element.startChar);
  if (!span || !place) {
    return { ok: false, reason: 'unknown' };
  }
  const { bar, keySignature } = place;
  const tokens = readPitches(text, bar.start, bar.end, keySignature);
  const rest = span.kind === 'rest';
  let end = span.end;
  let replacement: string;

  switch (action.kind) {
    case 'step':
    case 'octave':
    case 'accidental': {
      if (rest) {
        return { ok: false, reason: 'rest' };
      }
      const body = writeBody(text, span, tokens, (pitch) => {
        if (action.kind === 'octave') {
          return { ...pitch, octave: pitch.octave + action.octaves };
        }
        if (action.kind === 'accidental') {
          return { ...pitch, alter: action.alter };
        }
        const index = pitch.letter + action.steps;
        const letter = (index + 7) % 7;
        const octave = pitch.octave + Math.floor(index / 7);
        return { letter, octave, alter: keySignature[letter] ?? 0 };
      });
      if (body === null) {
        return { ok: false, reason: 'range' };
      }
      replacement = `${text.slice(span.start, span.body)}${body}${text.slice(span.length, end)}`;
      break;
    }
    case 'letter': {
      const first = tokens.find((token) => token.start >= span.body && token.start < span.length);
      const voice = header.voices[element.voice];
      const near = first ? midiOf(first) : CLEF_MIDDLE[voice?.clef ?? 'treble'];
      const pitch = nearestPitch(LETTERS.indexOf(action.letter), keySignature, near);
      const midi = midiOf(pitch);
      if (midi < 0 || midi > 127) {
        return { ok: false, reason: 'range' };
      }
      const tail = text.slice(span.length, end);
      replacement = `${text.slice(span.start, span.body)}${writePitch(pitch, true)}${tail}`;
      break;
    }
    case 'rest': {
      const lengthText = text.slice(span.length, span.after);
      const prefix = removeAt(
        text.slice(span.start, span.body),
        span.dots.map((dot) => [dot - span.start, dot - span.start + 1] as const),
      );
      const suffix = text.slice(span.after, end).replace(/^-/u, '');
      replacement = `${prefix}z${lengthText}${suffix}`;
      break;
    }
    case 'split': {
      if (element.tuplet) {
        return { ok: false, reason: 'tuplet' };
      }
      const half = element.length / 2;
      if (half < SHORTEST - EPSILON || !noteValue(half)) {
        return { ok: false, reason: 'split' };
      }
      const lengthText = writeLength(half, header.unitLength);
      const body = text.slice(span.body, span.length).replaceAll('-', '');
      const prefix = text.slice(span.start, span.body);
      replacement = `${prefix}${body}${lengthText}${body}${lengthText}${text.slice(span.after, end)}`;
      break;
    }
    case 'join': {
      const next = nextInBar(layout, element);
      if (element.tuplet || next?.tuplet) {
        return { ok: false, reason: 'tuplet' };
      }
      if (!next) {
        return { ok: false, reason: 'no-next' };
      }
      const nextSpan = readSpan(text, next.startChar, next.endChar);
      const sum = element.length + next.length;
      if (!nextSpan) {
        return { ok: false, reason: 'unknown' };
      }
      if (!noteValue(sum)) {
        return { ok: false, reason: 'note-value' };
      }
      const head = text.slice(span.start, span.length);
      const lengthText = writeLength(sum, header.unitLength);
      // The tie of the next element stays only when the joined element has its pitches.
      const same =
        text.slice(span.body, span.length) === text.slice(nextSpan.body, nextSpan.length);
      const tail = text.slice(nextSpan.after, nextSpan.end);
      replacement = `${head}${lengthText}${same ? tail : tail.replace(/^-/u, '')}`;
      end = nextSpan.end;
      break;
    }
    case 'tie': {
      if (rest) {
        return { ok: false, reason: 'rest' };
      }
      const body = text.slice(span.body, span.length);
      const suffix = text.slice(span.after, end);
      const tied = body.includes('-') || suffix.startsWith('-');
      const lengthText = text.slice(span.length, span.after);
      replacement = tied
        ? `${text.slice(span.start, span.body)}${body.replaceAll('-', '')}${lengthText}${suffix.replace(/^-/u, '')}`
        : `${text.slice(span.start, span.after)}-${suffix}`;
      break;
    }
    case 'staccato': {
      if (rest) {
        return { ok: false, reason: 'rest' };
      }
      const prefix = text.slice(span.start, span.body);
      const tail = text.slice(span.body, end);
      replacement =
        span.dots.length > 0
          ? `${removeAt(
              prefix,
              span.dots.map((dot) => [dot - span.start, dot - span.start + 1] as const),
            )}${tail}`
          : `${prefix}.${tail}`;
      break;
    }
    case 'dynamics': {
      const prefix = removeAt(
        text.slice(span.start, span.body),
        span.marks.map(([from, to]) => [from - span.start, to - span.start] as const),
      );
      const mark = action.mark === null ? '' : `!${action.mark}!`;
      replacement = `${prefix}${mark}${text.slice(span.body, end)}`;
      break;
    }
  }

  const later = tokens.filter((token) => token.start >= end).map((token) => token.alter);
  const changed = `${text.slice(0, span.start)}${replacement}${text.slice(end)}`;
  const shift = replacement.length - (end - span.start);
  const spelled = spellBar(
    changed,
    [bar.start, bar.end + shift],
    [span.start, span.start + replacement.length],
    keySignature,
    later,
  );
  return { ok: true, text: spelled, select: element.startChar };
}

/**
 * Gives the state of the tools for one element (design 11.7): the alteration of its first pitch,
 * the tie, the staccato dot, and the dynamics mark.
 *
 * @param text The score text.
 * @param layout The layout of the text.
 * @param element The element.
 * @returns The state, or `null` for an element that the editor cannot read.
 */
export function elementMarks(
  text: string,
  layout: ScoreLayout,
  element: ScoreElement,
): ElementMarks | null {
  const span = readSpan(text, element.startChar, element.endChar);
  const place = barOf(
    scoreLines(text).systems,
    layout.header.key,
    element.voice,
    element.startChar,
  );
  if (!span || !place) {
    return null;
  }
  const tokens = readPitches(text, place.bar.start, place.bar.end, place.keySignature);
  const first = tokens.find((token) => token.start >= span.body && token.start < span.length);
  const body = text.slice(span.body, span.length);
  const [markStart] = span.marks[0] ?? [0];
  const name = /^!([a-z]+)!/u.exec(text.slice(markStart))?.[1] ?? '';
  return {
    alter: first?.written ?? null,
    tie: body.includes('-') || text.slice(span.after, span.end).startsWith('-'),
    staccato: span.dots.length > 0,
    mark: DYNAMIC_MARKS.find((mark) => mark === name) ?? null,
  };
}

/**
 * Writes the name of a pitch for a person, such as `G5`, `F♯4`, or `B♭3`.
 *
 * @param pitch The pitch.
 * @returns The name.
 */
function pitchName(pitch: Pitch): string {
  const sign = ['♭♭', '♭', '', '♯', '♯♯'][pitch.alter + 2] ?? '';
  return `${LETTERS[pitch.letter] ?? 'C'}${sign}${pitch.octave + 4}`;
}

/**
 * Gives the name of a length for a person, such as "dotted quarter note" (design 11.7). The
 * written length of an element of a triplet is 3/2 of the length that sounds.
 *
 * @param element The element.
 * @returns The name.
 */
function valueName(element: ScoreElement): string {
  const written = element.tuplet ? element.length * 1.5 : element.length;
  const value = noteValue(written);
  const name = value ? VALUE_NAMES.get(value.power) : undefined;
  if (!value || !name) {
    return `${Math.round(element.length * 64)} sixty-fourths of a whole note`;
  }
  const text = value.dotted ? `dotted ${name}` : name;
  return element.tuplet ? `${text} of a tuplet` : text;
}

/**
 * Names a drawn element for a screen reader (design 11.7): "{voice}, bar {n}, note {pitch},
 * {note value}". A chord names each pitch, and a rest says "rest".
 *
 * @param text The score text.
 * @param layout The layout of the text.
 * @param element The element.
 * @returns The label.
 */
export function elementLabel(text: string, layout: ScoreLayout, element: ScoreElement): string {
  const voice = layout.header.voices[element.voice]?.name ?? '';
  const start = `${voice}, bar ${element.bar + 1}`;
  const value = valueName(element);
  const span = readSpan(text, element.startChar, element.endChar);
  const place = barOf(
    scoreLines(text).systems,
    layout.header.key,
    element.voice,
    element.startChar,
  );
  if (element.kind === 'rest' || !span || !place) {
    return `${start}, rest, ${value}`;
  }
  const tokens = readPitches(text, place.bar.start, place.bar.end, place.keySignature).filter(
    (token) => token.start >= span.body && token.start < span.length,
  );
  const names = tokens.map(pitchName).join(' ');
  return `${start}, ${tokens.length > 1 ? 'chord' : 'note'} ${names}, ${value}`;
}
