import abcjs from 'abcjs';
import type { TuneObject } from 'abcjs';
import { pageText, scoreLines } from '@pawchestra/core/notation/bars.ts';
import { cursorAt, cursorTable } from '@pawchestra/core/notation/cursor.ts';
import { readLayout } from '@pawchestra/core/notation/engine.ts';
import { transcribeSteps } from '@pawchestra/core/notation/from-midi.ts';
import { voiceChannels } from '@pawchestra/core/notation/to-midi.ts';
import type {
  CursorEntry,
  PageText,
  ScoreLayout,
  ScoreSystem,
} from '@pawchestra/core/notation/types.ts';
import type { assignSeatsSteps } from '@pawchestra/core/score/seats.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import type { Timeline, buildTimelineSteps } from '@pawchestra/core/score/timeline.ts';
import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import { pageAt, playLineX, shownVoices, voiceSeats } from './pages.ts';
import type { Onset } from './pages.ts';
import './sheet.css';

declare module 'abcjs' {
  /** Fields of a drawn note that the types of abcjs do not list (design 11.6). */
  interface VoiceItemNote {
    abselem?: AbsoluteElement;
  }

  interface VoiceItemBar {
    abselem?: AbsoluteElement;
  }
}

/** `aheadSec` is in song seconds, and `minWidth` is in CSS pixels (design 11.6). */
export const SHEET = { aheadSec: 1.5, minWidth: 820, scale: 0.85 } as const;

const SHEET_TOO_LONG_TEXT = 'This music is too long for the score.';

const CHIP_TEXT = 'From the MIDI file';

const CHIP_TITLE =
  'The app made this score from the MIDI file. It can differ from the printed score.';

const EDIT_TEXT = 'Edit the score';

interface SheetSource {
  /** `null` or a failed load makes the score with `transcribe()`. */
  readonly text: Promise<string | null> | null;
  readonly editable: boolean;
}

/**
 * The app gives these functions so that the chunk `sheet` imports no module of the first
 * download: such an import makes common chunks, and the first download grew by about 1.2 kB
 * (design 7.2, 10.10).
 */
export interface SheetTools {
  readonly run: <T>(steps: Steps<T>, live: () => boolean) => Promise<T | null>;
  readonly timelineSteps: typeof buildTimelineSteps;
  readonly seatSteps: typeof assignSeatsSteps;
  readonly closeIcon: () => SVGSVGElement;
}

interface PreparedScore {
  readonly text: string;
  readonly layout: ScoreLayout;
  readonly systems: readonly ScoreSystem[];
  readonly table: readonly CursorEntry[];
  readonly timeline: Timeline;
  readonly seats: readonly number[];
  readonly fromMidi: boolean;
}

export interface DrawnElement {
  readonly nodes: readonly SVGElement[];
  /** In CSS pixels. */
  readonly x: number;
}

interface DrawnPage {
  readonly key: string;
  readonly page: number;
  readonly host: HTMLElement;
  readonly line: HTMLElement;
  /** By character index in the score text. */
  readonly elements: ReadonlyMap<number, DrawnElement>;
  readonly onsets: readonly Onset[];
  readonly barsText: string;
  /** In song seconds. */
  readonly endSec: number;
}

interface SheetFrame {
  /** In seconds. */
  readonly songSec: number;
  readonly flags: readonly { readonly soloed: boolean }[];
}

/** Prepares the score of a piece in slices of the main thread (design 7.2, 11.4). */
function* prepareSteps(
  bytes: Uint8Array,
  names: readonly string[],
  tools: SheetTools,
  given: string | null,
): Steps<PreparedScore | 'too-long' | null> {
  const built = yield* tools.timelineSteps(bytes);
  if (!built.ok) {
    return null;
  }
  const timeline = built.timeline;
  const seating = yield* tools.seatSteps(timeline);
  const transcript = given === null ? yield* transcribeSteps(timeline, seating, names) : null;
  const text = given ?? transcript?.text;
  if (text === undefined) {
    return 'too-long';
  }
  yield;
  const read = readLayout(text);
  if (!read.layout) {
    console.error('The score text of the piece has problems.', read.problems.slice(0, 5));
    return null;
  }
  yield;
  const channels = voiceChannels(read.layout.header.voices);
  return {
    text,
    layout: read.layout,
    systems: scoreLines(text).systems,
    table: cursorTable(read.layout, timeline),
    timeline,
    seats: transcript?.seats ?? voiceSeats(channels, timeline.notes, seating.noteSeats),
    fromMidi: transcript !== null,
  };
}

/** Makes the score text of MIDI bytes in slices of the main thread (design 7.2, 11.3, 11.5). */
export async function transcribeBytes(
  bytes: Uint8Array,
  names: readonly string[],
  tools: SheetTools,
): Promise<string | null> {
  const prepared = await tools.run(prepareSteps(bytes, names, tools, null), () => true);
  return prepared && prepared !== 'too-long' ? prepared.text : null;
}

function textPlace(page: PageText, char: number): number {
  for (const line of page.lines) {
    if (char >= line.pageStart && char < line.pageStart + line.length) {
      return line.textStart + (char - line.pageStart);
    }
  }
  return -1;
}

/**
 * The sheet music strip above the bar (design 11.6). The song time alone gives each frame, so a
 * seek, a pause, and the speed are always correct.
 */
export class SheetMusic {
  readonly element: HTMLElement;
  readonly #barsText: HTMLElement;
  readonly #chip: HTMLElement;
  readonly #edit: HTMLButtonElement;
  readonly #message: HTMLElement;
  readonly #view: HTMLElement;
  /** One host shows, and one draws the next page out of view. */
  readonly #hosts: readonly [HTMLElement, HTMLElement];
  readonly #still: MediaQueryList;
  readonly #tools: SheetTools;
  #score: PreparedScore | 'too-long' | null = null;
  #ticket = 0;
  #shown: DrawnPage | null = null;
  #ahead: DrawnPage | null = null;
  readonly #lit = new Set<number>();
  /** In CSS pixels, from a `ResizeObserver`. */
  #width = 0;
  /** In CSS pixels, from a `ResizeObserver`. */
  #height = 0;

  constructor(target: Window, onClose: () => void, onEdit: () => void, tools: SheetTools) {
    this.#tools = tools;
    this.element = createElement('section', 'sheet');
    this.element.setAttribute('aria-label', 'Sheet music');
    this.element.hidden = true;
    const head = createElement('div', 'sheet-head');
    this.#barsText = createElement('span', 'sheet-bars');
    this.#chip = createElement('span', 'chip', CHIP_TEXT);
    this.#chip.title = CHIP_TITLE;
    this.#chip.hidden = true;
    const close = createButton('sheet-close', 'Close the score');
    close.title = 'Close the score';
    close.append(tools.closeIcon());
    close.addEventListener('click', onClose);
    this.#edit = createButton('sheet-edit', '');
    this.#edit.textContent = EDIT_TEXT;
    this.#edit.hidden = true;
    this.#edit.addEventListener('click', onEdit);
    head.append(this.#barsText, this.#chip, createElement('span', 'spacer'), this.#edit, close);
    this.#message = createElement('p', 'sheet-message');
    this.#message.hidden = true;
    this.#view = createElement('div', 'sheet-view');
    this.#hosts = [createElement('div', 'sheet-page'), createElement('div', 'sheet-page')];
    for (const host of this.#hosts) {
      host.setAttribute('role', 'img');
      host.classList.add('is-ahead');
    }
    this.#view.append(...this.#hosts);
    this.element.append(head, this.#message, this.#view);
    this.#still = target.matchMedia('(prefers-reduced-motion: reduce)');
    // A frame reads the sizes from here, so that it does not make the browser do a layout.
    new ResizeObserver((entries) => {
      this.#width = entries[0]?.contentRect.width ?? 0;
    }).observe(this.#view);
    new ResizeObserver((entries) => {
      const box = entries[0];
      this.#height = this.element.hidden ? 0 : (box?.borderBoxSize[0]?.blockSize ?? 0);
    }).observe(this.element);
  }

  /** In CSS pixels, or 0 while hidden. It reads no layout. */
  get height(): number {
    return this.element.hidden ? 0 : this.#height;
  }

  setShown(shown: boolean): void {
    this.element.hidden = !shown;
  }

  /** Prepares the score of a new piece in slices of the main thread (design 7.2, 11.6). */
  async setPiece(bytes: Uint8Array, names: readonly string[], source: SheetSource): Promise<void> {
    const ticket = ++this.#ticket;
    this.#score = null;
    this.#clearPages();
    this.#edit.hidden = !source.editable;
    const text = await (source.text ?? Promise.resolve(null)).catch((error: Error) => {
      console.error(error);
      return null;
    });
    if (ticket !== this.#ticket) {
      return;
    }
    const steps = prepareSteps(bytes, names, this.#tools, text);
    const prepared = await this.#tools.run(steps, () => ticket === this.#ticket);
    if (ticket !== this.#ticket) {
      return;
    }
    this.#score = prepared;
    const tooLong = prepared === 'too-long';
    setText(this.#message, tooLong ? SHEET_TOO_LONG_TEXT : '');
    this.#message.hidden = !tooLong;
    this.#chip.hidden = !prepared || tooLong || !prepared.fromMidi;
  }

  #clearPages(): void {
    this.#shown = null;
    this.#ahead = null;
    this.#lit.clear();
    for (const host of this.#hosts) {
      host.replaceChildren();
      host.classList.add('is-ahead');
    }
    setText(this.#barsText, '');
    this.#chip.hidden = true;
    this.#message.hidden = true;
  }

  draw(frame: SheetFrame): void {
    const score = this.#score;
    if (this.element.hidden || !score || score === 'too-long' || this.#width === 0) {
      return;
    }

    const voices = shownVoices(score.seats, frame.flags, score.layout.header.voices);
    const place = cursorAt(score.table, frame.songSec);
    const page = pageAt(score.systems, place.bar);
    const width = Math.max(SHEET.minWidth, Math.floor(this.#width));
    const key = `${page}|${voices.join(' ')}|${width}`;
    if (this.#shown?.key !== key) {
      this.#turnTo(score, page, voices, width, key);
    }
    const shown = this.#shown;
    if (!shown) {
      return;
    }

    if (frame.songSec >= shown.endSec - SHEET.aheadSec) {
      const nextKey = `${page + 1}|${voices.join(' ')}|${width}`;
      if (this.#ahead?.key !== nextKey && page + 1 < score.systems.length) {
        this.#ahead = this.#drawPage(score, page + 1, voices, width, nextKey, this.#hiddenHost());
      }
    }
    this.#light(score.table, place.first, place.end, frame.songSec, shown);
    const x = playLineX(shown.onsets, frame.songSec, this.#still.matches);
    shown.line.style.transform = `translateX(${x.toFixed(1)}px)`;
    this.#follow(x);
  }

  #hiddenHost(): HTMLElement {
    const [first, second] = this.#hosts;
    return this.#shown?.host === first ? second : first;
  }

  #turnTo(
    score: PreparedScore,
    page: number,
    voices: readonly string[],
    width: number,
    key: string,
  ): void {
    const ahead = this.#ahead;
    const next =
      ahead?.key === key
        ? ahead
        : this.#drawPage(score, page, voices, width, key, this.#hiddenHost());
    this.#ahead = null;
    this.#lit.clear();
    for (const host of this.#hosts) {
      host.classList.toggle('is-ahead', host !== next.host);
    }
    this.#shown = next;
    setText(this.#barsText, next.barsText);
    setAttribute(next.host, 'aria-label', `Score, ${next.barsText.toLowerCase()}`);
    this.#view.scrollLeft = 0;
  }

  #drawPage(
    score: PreparedScore,
    page: number,
    voices: readonly string[],
    width: number,
    key: string,
    host: HTMLElement,
  ): DrawnPage {
    const text = pageText(score.text, page, voices);
    host.replaceChildren();
    const canvas = createElement('div', 'sheet-svg');
    const line = createElement('div', 'sheet-line');
    host.append(canvas, line);
    const [tune] = abcjs.renderAbc(canvas, text.text, {
      add_classes: true,
      staffwidth: width / SHEET.scale - 4,
      paddingleft: 0,
      paddingright: 0,
      paddingtop: 4,
      paddingbottom: 4,
    });
    scaleDrawing(canvas);
    const elements = drawnElements(tune, text);
    const { firstBar, barCount } = text;
    const bars = score.layout.bars;
    const end = bars[firstBar + barCount] ?? bars.at(-1);
    const endWhole = end ? end.start + (bars[firstBar + barCount] ? 0 : end.length) : 0;
    const endSec = score.timeline.tempoMap.toSeconds(endWhole * score.timeline.ticksPerQuarter * 4);
    const onsets = pageOnsets(score.table, elements, firstBar, barCount, endSec, lastBarX(tune));
    return {
      key,
      page,
      host,
      line,
      elements,
      onsets,
      barsText: `Bars ${firstBar + 1} to ${firstBar + barCount} of ${bars.length}`,
      endSec,
    };
  }

  #light(
    table: readonly CursorEntry[],
    first: number,
    end: number,
    songSec: number,
    page: DrawnPage,
  ): void {
    const now = new Set<number>();
    for (let i = first; i < end; i++) {
      const entry = table[i];
      if (entry && entry.endSec > songSec && page.elements.has(entry.startChar)) {
        now.add(entry.startChar);
      }
    }
    for (const char of this.#lit) {
      if (!now.has(char)) {
        for (const node of page.elements.get(char)?.nodes ?? []) {
          node.classList.remove('is-now');
        }
        this.#lit.delete(char);
      }
    }
    for (const char of now) {
      if (!this.#lit.has(char)) {
        for (const node of page.elements.get(char)?.nodes ?? []) {
          node.classList.add('is-now');
        }
        this.#lit.add(char);
      }
    }
  }

  #follow(x: number): void {
    const view = this.#view;
    const width = this.#width;
    if (view.scrollWidth <= width + 1) {
      return;
    }
    const left = view.scrollLeft;
    if (x < left + width * 0.1 || x > left + width * 0.7) {
      view.scrollLeft = Math.max(0, x - width * 0.3);
    }
  }
}

/**
 * Scales the SVG with a view box so its layout box matches the drawing: the `scale` option of
 * abcjs uses a CSS transform and keeps the large box. Removes abcjs inline styles so a wide page
 * scrolls sideways.
 */
export function scaleDrawing(canvas: HTMLElement): void {
  canvas.removeAttribute('style');
  const svg = canvas.querySelector('svg');
  if (!svg) {
    return;
  }
  const width = Number(svg.getAttribute('width'));
  const height = Number(svg.getAttribute('height'));
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);
  svg.setAttribute('width', (width * SHEET.scale).toFixed(1));
  svg.setAttribute('height', (height * SHEET.scale).toFixed(1));
  // The label of the strip names the page, so a screen reader skips the drawing.
  svg.setAttribute('aria-hidden', 'true');
}

export function drawnElements(
  tune: TuneObject | undefined,
  page: PageText,
): Map<number, DrawnElement> {
  const elements = new Map<number, DrawnElement>();
  for (const line of tune?.lines ?? []) {
    for (const staff of line.staff ?? []) {
      for (const items of staff.voices ?? []) {
        for (const item of items) {
          if (item.el_type !== 'note' || !item.abselem) {
            continue;
          }
          const place = textPlace(page, item.startChar);
          if (place >= 0) {
            const nodes = item.abselem.elemset;
            elements.set(place, { nodes, x: item.abselem.x * SHEET.scale });
          }
        }
      }
    }
  }
  return elements;
}

function pageOnsets(
  table: readonly CursorEntry[],
  elements: ReadonlyMap<number, DrawnElement>,
  firstBar: number,
  barCount: number,
  endSec: number,
  endX: number | null,
): Onset[] {
  const onsets: { sec: number; x: number }[] = [];
  for (const entry of table) {
    const drawn = elements.get(entry.startChar);
    if (!drawn || entry.bar < firstBar || entry.bar >= firstBar + barCount) {
      continue;
    }
    const last = onsets.at(-1);
    if (last && entry.startSec <= last.sec + 1e-6) {
      // abcjs draws a rest of a full bar in the middle of the bar, so the leftmost element wins.
      last.x = Math.min(last.x, drawn.x);
    } else {
      onsets.push({ sec: entry.startSec, x: drawn.x });
    }
  }
  const last = onsets.at(-1);
  if (last && endX !== null && endSec > last.sec) {
    onsets.push({ sec: endSec, x: endX });
  }
  // The line never moves back: an onset of rests alone can stand right of the next onset.
  for (let i = onsets.length - 2; i >= 0; i--) {
    const onset = onsets[i];
    if (onset) {
      onset.x = Math.min(onset.x, onsets[i + 1]?.x ?? onset.x);
    }
  }
  return onsets;
}

/** In CSS pixels, or `null` for none. */
function lastBarX(tune: TuneObject | undefined): number | null {
  let x: number | null = null;
  for (const line of tune?.lines ?? []) {
    for (const item of line.staff?.[0]?.voices?.[0] ?? []) {
      if (item.el_type === 'bar' && item.abselem) {
        x = item.abselem.x * SHEET.scale;
      }
    }
  }
  return x;
}
