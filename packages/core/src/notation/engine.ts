import abcjs from 'abcjs';
import type { TuneObject, VoiceItem } from 'abcjs';
import type { Problem } from '../contract/api.ts';
import { scoreLines } from './bars.ts';
import { problem, readHeader } from './profile.ts';
import type {
  BarText,
  ScoreBar,
  ScoreElement,
  ScoreHeader,
  ScoreLayout,
  ScoreNote,
  ScoreSystem,
  ScoreTune,
} from './types.ts';

/** In whole notes. */
const LENGTH_EPSILON = 1e-6;

const UNIT_NAMES: ReadonlyMap<number, string> = new Map([
  [2, 'half notes'],
  [4, 'quarter notes'],
  [8, 'eighth notes'],
  [16, 'sixteenth notes'],
]);

declare module 'abcjs' {
  /** Fields of abcjs that its types do not list (design 11.4). */
  interface VoiceItemNote {
    startTriplet?: number;
    tripletMultiplier?: number;
    endTriplet?: true;
  }

  interface TuneObject {
    /** As texts with HTML. */
    warnings?: string[];
  }
}

interface ScoreRead {
  readonly tune: ScoreTune | null;
  readonly problems: Problem[];
}

interface LayoutRead {
  readonly layout: ScoreLayout | null;
  readonly problems: Problem[];
}

interface PlacedBar {
  readonly bar: BarText;
  readonly voice: number;
  readonly index: number;
  /** From 1. */
  readonly line: number;
  readonly lineStart: number;
}

/**
 * Reads a score text with `parseOnly()` and `setUpAudio()` of abcjs (design 11.4). The text must
 * pass `readHeader()` and `scoreLines()` first.
 */
export function readScore(text: string): ScoreRead {
  const read = readLayout(text);
  const layout = read.layout;
  if (!layout) {
    return { tune: null, problems: read.problems };
  }
  const { systems } = scoreLines(text);
  const notes = soundingNotes(text, systems, placeBars(systems));
  return { tune: { ...layout, notes }, problems: [] };
}

/**
 * Reads only the drawn part with `parseOnly()` of abcjs, taking half the time of {@link readScore}
 * (design 11.6).
 */
export function readLayout(text: string): LayoutRead {
  const { header } = readHeader(text);
  const { systems } = scoreLines(text);
  if (!header) {
    return { layout: null, problems: [problem(1, 1, 'header', 'The header is not valid.')] };
  }
  const parsed = abcjs.parseOnly(text)[0];
  const syntax = syntaxProblems(parsed);
  if (syntax.length > 0) {
    return { layout: null, problems: syntax };
  }

  const placed = placeBars(systems);
  const bars = pieceBars(header, systems);
  const elements: ScoreElement[] = [];
  const sums = new Map<number, number>();
  for (const line of parsed.lines) {
    for (const staff of line.staff ?? []) {
      for (const items of staff.voices ?? []) {
        elements.push(...voiceElements(items, placed, bars, sums));
      }
    }
  }
  const problems = [
    ...countProblems(header, systems),
    ...lengthProblems(header, placed, bars, sums),
  ];
  if (problems.length > 0) {
    return { layout: null, problems };
  }

  const sorted = elements.toSorted((a, b) => a.voice - b.voice || a.startChar - b.startChar);
  return { layout: { header, bars, elements: sorted }, problems };
}

/** Drops the HTML tail of abcjs warnings, which holds raw score text (design 10.8). */
function syntaxProblems(tune: TuneObject): Problem[] {
  return (tune.warnings ?? []).map((text) => {
    const match = /^Music Line:(\d+):(\d+): (.*?):\s\s/su.exec(text);
    if (!match) {
      return problem(1, 1, 'syntax', 'abcjs could not read a part of the text.');
    }
    const message = (match[3] ?? '').replaceAll(/<[^>]*>/gu, '');
    return problem(Number(match[1]), Number(match[2]), 'syntax', `${message}.`);
  });
}

function placeBars(systems: readonly ScoreSystem[]): PlacedBar[] {
  const placed: PlacedBar[] = [];
  for (const system of systems) {
    for (const line of system.lines) {
      for (const [i, bar] of line.bars.entries()) {
        placed.push({
          bar,
          voice: line.voice,
          index: system.firstBar + i,
          line: line.line,
          lineStart: line.start,
        });
      }
    }
  }
  return placed;
}

function barAt(placed: readonly PlacedBar[], char: number): PlacedBar | undefined {
  let low = 0;
  let high = placed.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((placed[middle]?.bar.start ?? 0) <= char) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }
  const found = placed[low];
  return found && found.bar.start <= char && char < found.bar.end ? found : undefined;
}

function pieceBars(header: ScoreHeader, systems: readonly ScoreSystem[]): ScoreBar[] {
  const bars: ScoreBar[] = [];
  let { meter, tempo } = header;
  let start = 0;
  for (const system of systems) {
    const line = system.lines.find((item) => item.voice === 0);
    for (const bar of line?.bars ?? []) {
      meter = bar.fields.meter ?? meter;
      tempo = bar.fields.tempo ?? tempo;
      const length = meter.beats / meter.unit;
      bars.push({ start, length, meter, tempo });
      start += length;
    }
  }
  return bars;
}

/** Accumulates bar length sums into `sums` at key `voice * bars.length + bar`. */
function voiceElements(
  items: readonly VoiceItem[],
  placed: readonly PlacedBar[],
  bars: readonly ScoreBar[],
  sums: Map<number, number>,
): ScoreElement[] {
  const elements: ScoreElement[] = [];
  let multiplier = 1;
  let tuplet = false;
  for (const item of items) {
    if (item.el_type !== 'note') {
      continue;
    }
    if (item.startTriplet !== undefined && item.tripletMultiplier !== undefined) {
      multiplier = item.tripletMultiplier;
      tuplet = true;
    }
    const length = item.duration * multiplier;
    const place = barAt(placed, item.startChar);
    const bar = place ? bars[place.index] : undefined;
    if (place && bar && length > 0) {
      const key = place.voice * bars.length + place.index;
      const offset = sums.get(key) ?? 0;
      sums.set(key, offset + length);
      elements.push({
        voice: place.voice,
        bar: place.index,
        offset,
        length,
        kind: item.rest ? 'rest' : 'note',
        startChar: item.startChar,
        endChar: item.endChar,
        tuplet,
      });
    }
    if (item.endTriplet) {
      multiplier = 1;
      tuplet = false;
    }
  }
  return elements;
}

function countProblems(header: ScoreHeader, systems: readonly ScoreSystem[]): Problem[] {
  const problems: Problem[] = [];
  for (const system of systems) {
    const count = system.lines[0]?.bars.length ?? 0;
    for (const line of system.lines) {
      if (line.bars.length !== count) {
        const id = header.voices[line.voice]?.id ?? '';
        const message = `The voice ${id} has ${line.bars.length} bars in this system, and the first voice has ${count}.`;
        problems.push(problem(line.line, 1, 'bar-count', message));
      }
    }
  }
  return problems;
}

function lengthProblems(
  header: ScoreHeader,
  placed: readonly PlacedBar[],
  bars: readonly ScoreBar[],
  sums: ReadonlyMap<number, number>,
): Problem[] {
  return placed.flatMap((place): Problem[] => {
    const bar = bars[place.index];
    const sum = sums.get(place.voice * bars.length + place.index) ?? 0;
    if (!bar || Math.abs(sum - bar.length) <= LENGTH_EPSILON) {
      return [];
    }
    const id = header.voices[place.voice]?.id ?? '';
    const unit = bar.meter.unit;
    const has = formatCount(sum * unit);
    const message = `Bar ${place.index + 1} of the voice ${id} has ${has} ${UNIT_NAMES.get(unit) ?? 'units'} of ${bar.meter.beats}.`;
    const column = place.bar.start - place.lineStart + 1;
    return [problem(place.line, column, 'bar-length', message)];
  });
}

function formatCount(value: number): string {
  return Number.isInteger(Math.round(value * 100) / 100)
    ? String(Math.round(value))
    : (Math.round(value * 100) / 100).toString();
}

/**
 * Replaces each `[Q:]` field with spaces before calling `setUpAudio()` (design 11.4), because
 * abcjs scales the times after a tempo change; spaces preserve character offsets.
 */
function soundingNotes(
  text: string,
  systems: readonly ScoreSystem[],
  placed: readonly PlacedBar[],
): ScoreNote[] {
  let copy = text;
  for (const system of systems) {
    for (const line of system.lines) {
      for (const bar of line.bars) {
        for (const [start, end] of bar.fields.tempoPlaces) {
          copy = `${copy.slice(0, start)}${' '.repeat(end - start)}${copy.slice(end)}`;
        }
      }
    }
  }
  const audio = abcjs.parseOnly(copy)[0].setUpAudio({ chordsOff: true });
  const notes: ScoreNote[] = [];
  for (const track of audio.tracks) {
    const items = track.filter((item) => item.cmd === 'note');
    const first = items.find((item) => item.startChar >= 0);
    const voice = first ? (barAt(placed, first.startChar)?.voice ?? 0) : 0;
    for (const item of items) {
      const gap = Math.min(item.gap, (item.duration * 2) / 3);
      const placedChar = Number.isFinite(item.startChar) && item.startChar >= 0;
      notes.push({
        voice,
        pitch: Math.max(0, Math.min(127, Math.round(item.pitch))),
        velocity: Math.max(1, Math.min(127, Math.round(item.volume))),
        start: item.start,
        length: Math.max(0, item.duration - gap),
        startChar: placedChar ? item.startChar : null,
      });
    }
  }
  return notes.toSorted((a, b) => a.start - b.start || a.voice - b.voice || a.pitch - b.pitch);
}
