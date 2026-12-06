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
  /** The fields of a drawn note of abcjs that its types do not list (design 11.6). */
  interface VoiceItemNote {
    /** The drawn element, after `renderAbc()`. */
    abselem?: AbsoluteElement;
  }

  /** The fields of a drawn bar line of abcjs that its types do not list. */
  interface VoiceItemBar {
    /** The drawn element, after `renderAbc()`. */
    abselem?: AbsoluteElement;
  }
}

/**
 * The values of the strip (design 11.6): the time before a page turn at which the strip draws
 * the next page in a hidden element, in song seconds, the least width of a page in CSS pixels,
 * and the scale of the drawing of abcjs.
 */
export const SHEET = { aheadSec: 1.5, minWidth: 820, scale: 0.85 } as const;

/** The text of a file above `SCORE_LIMITS` (design 11.6). */
const SHEET_TOO_LONG_TEXT = 'This music is too long for the score.';

/** The text of the chip of a score that the app made from a MIDI file (design 11.6). */
const CHIP_TEXT = 'From the MIDI file';

/** The tooltip of the chip (design 11.6). */
const CHIP_TITLE =
  'The app made this score from the MIDI file. It can differ from the printed score.';

/** The text of the button that opens the score editor for the owner (design 11.6). */
const EDIT_TEXT = 'Edit the score';

/** Where the score text of a piece comes from (design 11.6). */
interface SheetSource {
  /**
   * The score text of the bytes, from the server or from the editor, or `null` to make it with
   * `transcribe()`. A failed load also makes it with `transcribe()`.
   */
  readonly text: Promise<string | null> | null;
  /** True if the user owns the piece of a library: the head line shows "Edit the score". */
  readonly editable: boolean;
}

/**
 * The functions of the first download that the strip uses. The app gives them, so that the chunk
 * `sheet` imports no module of the first download: such an import makes common chunks, and the
 * first download grew by about 1.2 kB (design 7.2, 10.10).
 */
export interface SheetTools {
  /** Runs steps in slices of the main thread: `runSliced()` of `scene/slices.ts`. */
  readonly run: <T>(steps: Steps<T>, live: () => boolean) => Promise<T | null>;
  /** Builds the timeline of MIDI bytes in steps: `buildTimelineSteps()` of `score/timeline.ts`. */
  readonly timelineSteps: typeof buildTimelineSteps;
  /** Gives the seats of a timeline in steps: `assignSeatsSteps()` of `score/seats.ts`. */
  readonly seatSteps: typeof assignSeatsSteps;
  /** Makes the icon of the button "Close the score": `createIcon('close')` of `ui/icons.ts`. */
  readonly closeIcon: () => SVGSVGElement;
}

/** The score of the current piece, ready to draw. */
interface PreparedScore {
  readonly text: string;
  readonly layout: ScoreLayout;
  readonly systems: readonly ScoreSystem[];
  readonly table: readonly CursorEntry[];
  readonly timeline: Timeline;
  /** The seat of each voice. */
  readonly seats: readonly number[];
  /** True for a text of `transcribe()`: the head line shows the chip "From the MIDI file". */
  readonly fromMidi: boolean;
}

/** One drawn note or rest of a page. */
export interface DrawnElement {
  /** The SVG groups of the element, which get the class `is-now`. */
  readonly nodes: readonly SVGElement[];
  /** The x of the element in the page, in CSS pixels. */
  readonly x: number;
}

/** One drawn page: a system of the shown voices. */
interface DrawnPage {
  /** The page, the shown voices, and the width: a change of one draws the page again. */
  readonly key: string;
  readonly page: number;
  /** The element that holds the SVG and the play line. */
  readonly host: HTMLElement;
  readonly line: HTMLElement;
  /** The drawn elements by their place in the score text. */
  readonly elements: ReadonlyMap<number, DrawnElement>;
  /** The onsets of the page, with the x of each, sorted by time. */
  readonly onsets: readonly Onset[];
  /** The text of the head line. */
  readonly barsText: string;
  /** The start of the bar after the page, or the end of the piece, in song seconds. */
  readonly endSec: number;
}

/** The state of the page that one frame of the strip shows. */
interface SheetFrame {
  /** The song time of `Player.now()`, in seconds. */
  readonly songSec: number;
  /** The solo flag of each seat (design 6.6). A missing entry has no solo. */
  readonly flags: readonly { readonly soloed: boolean }[];
}

/**
 * Prepares the score of a piece in steps (design 7.2): the timeline and the seats of the bytes,
 * the score text, its layout, and the cursor table. A given text gives the seat of each voice
 * from its channel (design 11.4). With no text, `transcribe()` makes the text and the seats.
 *
 * @returns The steps, which return the score, `too-long` above `SCORE_LIMITS`, or `null` for
 *   bytes that the file rules refuse.
 */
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

/**
 * Makes the score text of MIDI bytes with `transcribe()`, in slices of the main thread (design
 * 7.2, 11.3). The score editor opens a revision of the kind `midi` with it (11.5).
 *
 * @param bytes The MIDI bytes.
 * @param names The name of each seat, as in the seat list.
 * @param tools The functions of the first download.
 * @returns The text, or `null` above `SCORE_LIMITS` and for bytes that the file rules refuse.
 */
export async function transcribeBytes(
  bytes: Uint8Array,
  names: readonly string[],
  tools: SheetTools,
): Promise<string | null> {
  const prepared = await tools.run(prepareSteps(bytes, names, tools, null), () => true);
  return prepared && prepared !== 'too-long' ? prepared.text : null;
}

/**
 * Maps a place of a page text to its place in the score text.
 *
 * @param page The page text.
 * @param char The place in the page text.
 * @returns The place in the score text, or -1 for a line that the page made.
 */
function textPlace(page: PageText, char: number): number {
  for (const line of page.lines) {
    if (char >= line.pageStart && char < line.pageStart + line.length) {
      return line.textStart + (char - line.pageStart);
    }
  }
  return -1;
}

/**
 * The sheet music (design 11.6): a strip above the bar that shows one system of the score of the
 * current piece, with a play cursor. abcjs draws a page at a time. In each frame, the notes that
 * sound get the class `is-now`, and a play line moves between the onsets with the song time.
 * The song time alone gives each frame, so a seek, a pause, and the speed are always correct.
 */
export class SheetMusic {
  /** The strip, which the app puts on the page. */
  readonly element: HTMLElement;
  readonly #barsText: HTMLElement;
  readonly #chip: HTMLElement;
  /** The button "Edit the score", which only the owner of a piece of a library sees. */
  readonly #edit: HTMLButtonElement;
  readonly #message: HTMLElement;
  /** The scroll area of the pages. */
  readonly #view: HTMLElement;
  /** The two hosts of the pages: one shows, and one draws the next page out of view. */
  readonly #hosts: readonly [HTMLElement, HTMLElement];
  /** The media query of reduced motion. */
  readonly #still: MediaQueryList;
  readonly #tools: SheetTools;
  /** The score of the piece, `too-long`, or `null` while it is not ready. */
  #score: PreparedScore | 'too-long' | null = null;
  /** The ticket of the last preparation: a new piece replaces an older one. */
  #ticket = 0;
  /** The page that shows, and the page in the hidden host. */
  #shown: DrawnPage | null = null;
  #ahead: DrawnPage | null = null;
  /** The places of the elements with the class `is-now`. */
  readonly #lit = new Set<number>();
  /** The width of the scroll area, in CSS pixels, from a `ResizeObserver`. */
  #width = 0;
  /** The height of the strip, in CSS pixels, from a `ResizeObserver`. */
  #height = 0;

  /**
   * Creates the hidden strip.
   *
   * @param target The window of the page.
   * @param onClose The action of the button "Close the score".
   * @param onEdit The action of the button "Edit the score".
   * @param tools The functions of the first download that the strip uses.
   */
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

  /** The height of the strip, in CSS pixels, or 0 while it hides. It reads no layout. */
  get height(): number {
    return this.element.hidden ? 0 : this.#height;
  }

  /**
   * Shows or hides the strip.
   *
   * @param shown True to show it.
   */
  setShown(shown: boolean): void {
    this.element.hidden = !shown;
  }

  /**
   * Prepares the score of a new piece in slices of the main thread (design 7.2). The text of a
   * `score` revision comes from the server, and each other text from `transcribe()` of the bytes
   * that play (design 11.6).
   *
   * @param bytes The bytes of the piece.
   * @param names The name of each seat, as in the seat list.
   * @param source The text of the bytes, or `null` for none, and the owner flag.
   * @returns A promise that ends when the score is ready, or when a later piece replaced it.
   */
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

  /** Removes the drawn pages of the old piece. */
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

  /**
   * Draws the frame of a song time. A hidden strip draws nothing.
   *
   * @param frame The song time and the solo flags of the seats.
   */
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

  /** Gives the host that does not show. */
  #hiddenHost(): HTMLElement {
    const [first, second] = this.#hosts;
    return this.#shown?.host === first ? second : first;
  }

  /**
   * Shows a page: the page that the hidden host drew before the turn, or a new drawing.
   */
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

  /**
   * Draws one page with `renderAbc()` of abcjs (design 11.6), and maps each drawn element to its
   * place in the score text and its time.
   */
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

  /** Marks the drawn elements that sound at a song time, and unmarks the others. */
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

  /** Scrolls a page that is wider than the strip, so that the play line stays in view. */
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
 * Scales the SVG of abcjs by {@link SHEET} with a view box, so that its layout box has the size of
 * the drawing. The option `scale` of abcjs scales with a CSS transform and keeps the large box.
 * abcjs also gives its element the height of the drawing and no overflow, so the element loses
 * that style: it takes the size of the scaled drawing, and a wide page scrolls sideways.
 *
 * @param canvas The element of the drawing.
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

/**
 * Gives the drawn notes and rests of a page by their place in the score text.
 *
 * @param tune The tune of `renderAbc()`.
 * @param page The page text.
 * @returns The drawn elements.
 */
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

/**
 * Gives the onsets of a page with their x, and an onset at the end of the page: the x of the last
 * bar line and the start of the next bar.
 */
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

/** Gives the x of the last bar line of a drawn page, in CSS pixels, or `null` for none. */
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
