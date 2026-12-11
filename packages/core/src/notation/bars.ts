import type { Problem } from '../contract/api.ts';
import {
  PAGE_BARS,
  isBodyLine,
  problem,
  readHeader,
  readKey,
  readMeter,
  readTempo,
  textLines,
} from './profile.ts';
import type { TextLine } from './profile.ts';
import type { BarFields, BarText, Meter, PageText, ScoreSystem, VoiceLine } from './types.ts';

const VOICE_START = /^\[V:([A-Za-z0-9]+)\]/u;

const VOICE_FIELD = /^V:([A-Za-z0-9]+)/u;

const BARE_VOICE = /^V:[A-Za-z0-9]+\s*$/u;

const SYSTEM_COMMENT = /^% bars\b/u;

const NO_FIELDS: BarFields = { meter: null, tempo: null, key: null, tempoPlaces: [] };

interface LineScan {
  readonly bars: BarText[];
  readonly final: boolean;
}

interface FieldDraft {
  meter: Meter | null;
  tempo: number | null;
  key: string | null;
  tempoPlaces: (readonly [number, number])[];
}

function closeAt(text: string, from: number, close: string): number {
  const at = text.indexOf(close, from);
  return at < 0 ? text.length : at + 1;
}

/** Reads the bars of one voice line after `[V:id]` (design 11.2). */
function scanVoiceLine(
  line: TextLine,
  from: number,
  fault: (column: number, code: Problem['code'], message: string) => void,
): LineScan {
  const text = line.text;
  const bars: BarText[] = [];
  let barStart = from;
  let music = false;
  let final = false;
  let fields: FieldDraft = { meter: null, tempo: null, key: null, tempoPlaces: [] };
  const refuse = (at: number, what: string): void => {
    fault(at + 1, 'refused', `${what} is not part of the score format.`);
  };
  let i = from;
  while (i < text.length) {
    const char = text[i] ?? '';
    const next = text[i + 1] ?? '';
    if (final && char !== ' ' && char !== '\t' && char !== '%') {
      fault(i + 1, 'layout', 'The final bar line |] ends the line.');
      break;
    }
    if (char === ' ' || char === '\t') {
      i++;
    } else if (char === '%') {
      break;
    } else if (char === '"') {
      music = true;
      i = closeAt(text, i + 1, '"');
    } else if (char === '!') {
      music = true;
      i = closeAt(text, i + 1, '!');
    } else if (char === '[' && /[A-Za-z]/u.test(next) && text[i + 2] === ':') {
      const end = closeAt(text, i + 1, ']');
      readInlineField(text.slice(i + 1, end - 1), i, music, fields, fault);
      if (next === 'Q') {
        fields.tempoPlaces.push([line.start + i, line.start + end]);
      }
      i = end;
    } else if (char === '[' && (next === '|' || /\d/u.test(next))) {
      refuse(i, 'A repeat or an ending');
      i += 2;
    } else if (char === '[') {
      music = true;
      i = closeAt(text, i + 1, ']');
    } else if (char === '|') {
      if (next === ':' || /\d/u.test(next)) {
        refuse(i, 'A repeat or an ending');
      }
      final = next === ']';
      bars.push({ start: line.start + barStart, end: line.start + i, fields: finish(fields) });
      fields = { meter: null, tempo: null, key: null, tempoPlaces: [] };
      music = false;
      i += next === ']' || next === '|' ? 2 : 1;
      barStart = i;
    } else if (char === ':') {
      refuse(i, 'A repeat');
      i++;
    } else if (char === '&') {
      refuse(i, 'A voice overlay &');
      i++;
    } else if (char === 'Z' || char === 'x') {
      refuse(i, `The rest ${char}`);
      i++;
    } else if (char === '>' || char === '<') {
      refuse(i, `The broken rhythm ${char}`);
      i++;
    } else if (char === '\\') {
      fault(i + 1, 'layout', 'A voice line cannot continue on the next line.');
      i++;
    } else {
      music = true;
      i++;
    }
  }
  if (music) {
    fault(text.length, 'layout', 'The line ends with no bar line.');
  }
  return { bars, final };
}

function finish(fields: FieldDraft): BarFields {
  const { meter, tempo, key, tempoPlaces } = fields;
  return meter || tempo !== null || key !== null ? { meter, tempo, key, tempoPlaces } : NO_FIELDS;
}

function readInlineField(
  body: string,
  at: number,
  music: boolean,
  fields: FieldDraft,
  fault: (column: number, code: Problem['code'], message: string) => void,
): void {
  const name = body[0] ?? '';
  const value = body.slice(2);
  if (name !== 'M' && name !== 'K' && name !== 'Q') {
    fault(at + 1, 'refused', `The inline field [${name}:] is not part of the score format.`);
    return;
  }
  if (music) {
    fault(at + 1, 'layout', `The field [${name}:] stands only at the start of a bar.`);
  }
  if (name === 'M') {
    fields.meter = readMeter(value);
    if (!fields.meter) {
      fault(at + 1, 'refused', `The meter [M:${value}] is not part of the score format.`);
    }
  } else if (name === 'Q') {
    fields.tempo = readTempo(value);
    if (fields.tempo === null) {
      fault(at + 1, 'refused', `The tempo [Q:${value}] is not part of the score format.`);
    }
  } else {
    fields.key = readKey(value);
    if (fields.key === null) {
      fault(at + 1, 'refused', `The key [K:${value}] is not part of the score format.`);
    }
  }
}

function headerVoiceIds(lines: readonly TextLine[]): string[] {
  const ids: string[] = [];
  for (const line of lines) {
    if (endsHeader(line.text)) {
      break;
    }
    const id = VOICE_FIELD.exec(line.text)?.[1];
    if (id !== undefined) {
      ids.push(id);
    }
  }
  return ids;
}

interface LinesRead {
  readonly systems: ScoreSystem[];
  readonly problems: Problem[];
}

interface SystemDraft {
  readonly line: TextLine;
  readonly lines: VoiceLine[];
}

/**
 * Reads the systems and the bars of each voice (design 11.2), and gives layout and refused-syntax
 * problems without checking bar lengths.
 */
export function scoreLines(text: string): LinesRead {
  const lines = textLines(text);
  const ids = headerVoiceIds(lines);
  const problems: Problem[] = [];
  const drafts: SystemDraft[] = [];
  const finals: { line: number; final: boolean }[] = [];
  const bodyStart = lines.findIndex((line) => isBodyLine(line.text));
  for (const line of bodyStart < 0 ? [] : lines.slice(bodyStart)) {
    const fault = (column: number, code: Problem['code'], message: string): void => {
      problems.push(problem(line.number, column, code, message));
    };
    const voice = VOICE_START.exec(line.text);
    const system = drafts.at(-1);
    if (line.text.trim() === '') {
      // The last line break of the text gives an empty last line.
      if (line.number !== lines.length) {
        fault(1, 'layout', `Line ${line.number} is empty. A score text has no empty line.`);
      }
    } else if (line.text.startsWith('%%')) {
      fault(1, 'refused', 'A line %% in the body is not part of the score format.');
    } else if (line.text.startsWith('%')) {
      if (SYSTEM_COMMENT.test(line.text)) {
        drafts.push({ line, lines: [] });
      }
    } else if (!voice) {
      const field = /^[A-Za-z]:/u.test(line.text);
      fault(1, field ? 'refused' : 'layout', 'Each line of the body starts with [V:id].');
    } else if (!system) {
      fault(1, 'layout', 'A comment line % bars a-b must start each system.');
    } else {
      const id = voice[1] ?? '';
      const index = ids.indexOf(id);
      const expected = ids[system.lines.length];
      if (index < 0) {
        fault(1, 'layout', `The voice ${id} has no V: line in the header.`);
      } else if (id !== expected) {
        const message = `This line must give the voice ${expected ?? id}, in the order of the header.`;
        fault(1, 'layout', message);
      }
      const scan = scanVoiceLine(line, voice[0].length, fault);
      finals.push({ line: line.number, final: scan.final });
      system.lines.push({
        voice: Math.max(0, index),
        line: line.number,
        start: line.start,
        end: line.start + line.text.length,
        bars: scan.bars,
      });
    }
  }

  const systems: ScoreSystem[] = [];
  let firstBar = 0;
  for (const draft of drafts) {
    if (draft.lines.length !== ids.length) {
      const message = `This system has ${draft.lines.length} voice lines of ${ids.length}.`;
      problems.push(problem(draft.line.number, 1, 'layout', message));
    }
    problems.push(...fieldProblems(draft.lines));
    systems.push({
      firstBar,
      line: draft.line.number,
      start: draft.line.start,
      end: draft.lines.at(-1)?.end ?? draft.line.start + draft.line.text.length,
      lines: draft.lines,
    });
    firstBar += draft.lines[0]?.bars.length ?? 0;
  }
  if (drafts.length === 0) {
    problems.push(problem(lines.length, 1, 'layout', 'The score text has no system.'));
  }
  const lastSystem = drafts.at(-1);
  for (const { line, final } of finals) {
    const last = lastSystem?.lines.some((item) => item.line === line) ?? false;
    if (final !== last) {
      const message = last
        ? 'The last bar of the piece ends with |].'
        : 'Only the last system ends with |].';
      problems.push(problem(line, 1, 'layout', message));
    }
  }
  return { systems, problems };
}

function fieldProblems(lines: readonly VoiceLine[]): Problem[] {
  const problems: Problem[] = [];
  const first = lines[0];
  for (const line of lines) {
    for (const [i, bar] of line.bars.entries()) {
      const column = bar.start - line.start + 1;
      if (line.voice !== 0 && bar.fields.tempo !== null) {
        problems.push(
          problem(line.line, column, 'layout', 'A field [Q:] stands only in the first voice.'),
        );
      }
      const meter = bar.fields.meter;
      const expected = first?.bars[i]?.fields.meter ?? null;
      const same = meter?.beats === expected?.beats && meter?.unit === expected?.unit;
      if (line !== first && !same) {
        const message = `Bar ${i + 1} of this system needs the same field [M:] in each voice.`;
        problems.push(problem(line.line, column, 'layout', message));
      }
    }
  }
  return problems;
}

interface InEffect {
  readonly meter: Meter;
  readonly tempo: number;
  readonly key: string;
}

/** Gives the meter, the tempo, and the key in effect at the start of system `index`. */
function inEffect(text: string, systems: readonly ScoreSystem[], index: number): InEffect | null {
  const header = readHeader(text).header;
  if (!header) {
    return null;
  }
  const melodic = header.voices.findIndex((voice) => !voice.percussion);
  let { meter, tempo, key } = header;
  for (const system of systems.slice(0, index)) {
    for (const line of system.lines) {
      for (const bar of line.bars) {
        if (line.voice === 0) {
          meter = bar.fields.meter ?? meter;
          tempo = bar.fields.tempo ?? tempo;
        }
        if (line.voice === melodic) {
          key = bar.fields.key ?? key;
        }
      }
    }
  }
  return { meter, tempo, key };
}

/**
 * Makes the text of system `page` (from 0) for `voices` (design 11.6). The page has no title, no
 * composer, and no tempo, so that abcjs draws only the staves.
 */
export function pageText(text: string, page: number, voices: readonly string[]): PageText {
  const { systems } = scoreLines(text);
  const system = systems[page];
  const effect = inEffect(text, systems, page);
  if (!system || !effect) {
    return { text: '', lines: [], firstBar: 0, barCount: 0 };
  }

  const lines = textLines(text);
  const header = readHeader(text).header;
  const unitLength = header?.unitLength ?? 8;
  const shown = new Set(voices);
  const out: string[] = [
    'X:1',
    `M:${effect.meter.beats}/${effect.meter.unit}`,
    `L:1/${unitLength}`,
    `K:${effect.key}`,
    '%%barnumbers 1',
    `%%setbarnb ${system.firstBar + 1}`,
    '%%stretchlast 1',
  ];
  const copied: { pageStart: number; textStart: number; length: number }[] = [];
  let pageStart = out.reduce((sum, line) => sum + line.length + 1, 0);
  const copy = (line: TextLine): void => {
    out.push(line.text);
    copied.push({ pageStart, textStart: line.start, length: line.text.length });
    pageStart += line.text.length + 1;
  };
  for (const line of lines) {
    if (isBodyLine(line.text)) {
      break;
    }
    const id = VOICE_FIELD.exec(line.text)?.[1];
    if (id !== undefined && shown.has(id)) {
      copy(line);
    }
  }
  const comment = lines[system.line - 1];
  if (comment) {
    copy(comment);
  }
  for (const voiceLine of system.lines) {
    const line = lines[voiceLine.line - 1];
    const id = header?.voices[voiceLine.voice]?.id;
    if (line && id !== undefined && shown.has(id)) {
      copy(line);
    }
  }
  return {
    text: `${out.join('\n')}\n`,
    lines: copied,
    firstBar: system.firstBar,
    barCount: system.lines[0]?.bars.length ?? 0,
  };
}

function headerAt(text: string, systems: readonly ScoreSystem[], index: number): string[] {
  const effect = inEffect(text, systems, index);
  const header: string[] = [];
  for (const line of textLines(text)) {
    if (isBodyLine(line.text)) {
      break;
    }
    if (effect && line.text.startsWith('M:')) {
      header.push(`M:${effect.meter.beats}/${effect.meter.unit}`);
    } else if (effect && line.text.startsWith('Q:')) {
      header.push(`Q:1/4=${effect.tempo}`);
    } else if (effect && line.text.startsWith('K:')) {
      header.push(`K:${effect.key}`);
    } else {
      header.push(line.text);
    }
  }
  return header;
}

/** Gives the systems that hold a bar of a range, as indexes of the first and after the last. */
function systemRange(systems: readonly ScoreSystem[], from: number, to: number): [number, number] {
  // The first system whose next system starts at the bar `from` or later, else the last system.
  const next = systems.findIndex((system, i) => i > 0 && system.firstBar >= from);
  const first = next < 0 ? systems.length - 1 : next - 1;
  let end = first < 0 ? systems.length : first;
  while (end < systems.length && (systems[end]?.firstBar ?? 0) < to) {
    end++;
  }
  return [Math.max(0, first), end];
}

/**
 * Gives the header (with the state in effect) and the systems that hold bars `from` to `to` (from
 * 1, design 11.8).
 */
export function sliceBars(text: string, from: number, to: number): string {
  const { systems } = scoreLines(text);
  const [first, end] = systemRange(systems, from, to);
  const start = systems[first]?.start ?? text.length;
  const stop = systems[end - 1]?.end ?? start;
  return `${headerAt(text, systems, first).join('\n')}\n${text.slice(start, stop)}\n`;
}

/**
 * Replaces the systems that hold bars `from` to `to` (from 1) with the body of `excerpt`, in the
 * layout of {@link normalizeScore} (design 11.8).
 */
export function spliceBars(text: string, from: number, to: number, excerpt: string): string {
  const { systems } = scoreLines(text);
  const [first, end] = systemRange(systems, from, to);
  const start = systems[first]?.start ?? text.length;
  const stop = systems[end - 1]?.end ?? start;
  const excerptLines = textLines(excerpt);
  const bodyStart = excerptLines.find((line) => isBodyLine(line.text))?.start ?? excerpt.length;
  const body = excerpt.slice(bodyStart).replace(/\s+$/u, '');
  return normalizeScore(`${text.slice(0, start)}${body}${text.slice(stop)}`);
}

function endsHeader(text: string): boolean {
  const music = text.trim() !== '' && !text.startsWith('%') && !/^[A-Za-z]:/u.test(text);
  return isBodyLine(text) || BARE_VOICE.test(text) || music;
}

interface BarSplit {
  readonly bars: string[];
  readonly rest: string;
}

function splitBars(music: string): BarSplit {
  const bars: string[] = [];
  let start = 0;
  let i = 0;
  while (i < music.length) {
    const char = music[i];
    if (char === '"' || char === '!') {
      i = closeAt(music, i + 1, char);
    } else if (char === '[' && music[i + 1] !== '|') {
      i = closeAt(music, i + 1, ']');
    } else if (char === '%') {
      break;
    } else if (char === '|') {
      bars.push(music.slice(start, i).trim());
      i += music[i + 1] === ']' || music[i + 1] === '|' ? 2 : 1;
      start = i;
    } else {
      i++;
    }
  }
  return { bars, rest: music.slice(start, i).trim() };
}

/**
 * Regroups a score text into systems of {@link PAGE_BARS} bars (design 11.2), or returns `text`
 * unchanged if it has no voice line.
 */
export function normalizeScore(text: string): string {
  const lines = textLines(text);
  const bodyStart = lines.findIndex((line) => endsHeader(line.text));
  const headerLines = (bodyStart < 0 ? lines : lines.slice(0, bodyStart))
    .map((line) => line.text)
    .filter((line) => line.trim() !== '');
  const order = headerVoiceIds(lines);
  const bars = new Map<string, string[]>();
  const rests = new Map<string, string>();
  let current: string | null = null;
  for (const line of bodyStart < 0 ? [] : lines.slice(bodyStart)) {
    const voice = VOICE_START.exec(line.text);
    const field = voice ? null : VOICE_FIELD.exec(line.text);
    let music = '';
    if (voice) {
      current = voice[1] ?? null;
      music = line.text.slice(voice[0].length);
    } else if (field) {
      current = field[1] ?? null;
    } else if (!line.text.startsWith('%') && line.text.trim() !== '') {
      music = line.text;
    }
    if (current === null || music.trim() === '') {
      continue;
    }
    if (!order.includes(current)) {
      order.push(current);
    }
    const split = splitBars(`${rests.get(current) ?? ''} ${music}`);
    bars.set(current, [...(bars.get(current) ?? []), ...split.bars]);
    rests.set(current, split.rest);
  }
  if (bars.size === 0) {
    return text;
  }

  const count = Math.max(...[...bars.values()].map((list) => list.length));
  const out = [...headerLines];
  for (let first = 0; first < count; first += PAGE_BARS) {
    const last = Math.min(count, first + PAGE_BARS);
    out.push(`% bars ${first + 1}-${last}`);
    for (const id of order) {
      const list = (bars.get(id) ?? []).slice(first, last);
      const end = last === count ? ' |]' : ' |';
      out.push(`[V:${id}] ${list.join(' | ')}${end}`);
    }
  }
  return `${out.join('\n')}\n`;
}
