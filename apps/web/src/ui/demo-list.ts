import { ACCOUNTS } from '../app/accounts.ts';
import { demoRowLabel } from '../app/demos.ts';
import { DEMO_IDS, demoInfo } from '@pawchestra/core/contract/demos.ts';
import type { DemoId } from '@pawchestra/core/contract/demos.ts';
import { METER_BARS } from '../app/meter.ts';
import { clockText, spokenTime } from '../app/time-text.ts';
import { createButton, createElement, setAttribute } from './dom.ts';

/** The height of a bar of the meter at the level 0, as a share of its full height. */
const METER_FLOOR = 0.15;

/**
 * The heights of the bars of a still meter, as shares of the full height (`ui.css` with reduced
 * motion).
 */
const STILL_LEVELS = [0.35, 0.55, 0.8, 0.6, 0.95, 0.7, 0.5, 0.65, 0.4] as const;

const OWN_FILE_TEXT = 'Your file';

const SAVE_FILE_TEXT = 'Save to the library';

/**
 * Shown in a build with the server so the user knows a file that only plays stays local (design
 * 10.2).
 */
const OWN_FILE_NOTE = 'This file stays on your device.';

const OWN_FILE_PARTS = '.own-file-note, .save-file, .own-file-error';

/** A demo id, the row `'file'` of an own file, or `null`. */
type DemoListRow = DemoId | null;

/** The demo list of the drawer (design 2.8, 8.2). */
export class DemoList {
  readonly element: HTMLElement;
  readonly #rows = new Map<DemoId, HTMLButtonElement>();
  readonly #onSelectFile: () => void;
  readonly #onSaveFile: ((button: HTMLButtonElement) => void) | null;
  #fileRow: HTMLButtonElement | null = null;
  /**
   * The level meter of the current row, which a library row takes when this list has none (design
   * 2.8, 10.2).
   */
  readonly meter: HTMLElement;
  readonly #bars: HTMLElement[] = [];
  readonly #shown = new Float32Array(METER_BARS).fill(-1);

  constructor(
    onSelect: (id: DemoId) => void,
    onSelectFile: () => void,
    onSaveFile: ((button: HTMLButtonElement) => void) | null,
  ) {
    this.#onSelectFile = onSelectFile;
    this.#onSaveFile = onSaveFile;
    this.element = createElement('ul', 'list');
    this.element.setAttribute('aria-label', 'Music');
    this.meter = createElement('span', 'meter');
    this.meter.setAttribute('aria-hidden', 'true');
    for (const still of STILL_LEVELS) {
      const bar = createElement('span');
      bar.style.setProperty('--still', String(still));
      this.#bars.push(bar);
      this.meter.append(bar);
    }
    for (const id of DEMO_IDS) {
      const demo = demoInfo(id);
      const row = this.#createRow(demoRowLabel(id));
      row.append(
        createElement('span', 'name', demo.title),
        createElement('span', 'length', demo.lengthSec > 0 ? clockText(demo.lengthSec) : ''),
        createElement('small', '', demo.composer),
      );
      row.addEventListener('click', () => {
        onSelect(id);
      });
      const item = createElement('li');
      item.append(row);
      this.element.append(item);
      this.#rows.set(id, row);
    }
  }

  #createRow(label: string): HTMLButtonElement {
    const row = createButton('demo', label);
    // A row with the focus gives Space to the page, so that Space plays and pauses after a
    // click on a row (design 2.4). Enter still selects the piece. The browser clicks a button
    // on the keyup of Space, so the row stops that default.
    row.dataset['focusKind'] = 'page';
    row.addEventListener('keyup', (event) => {
      if (event.key === ' ') {
        event.preventDefault();
      }
    });
    return row;
  }

  /** `lengthSec` is in whole seconds (design 2.8, 10.2). */
  showFile(title: string, second: string, lengthSec: number): void {
    const name = `${OWN_FILE_TEXT}: ${title}`;
    const label = second ? `${name}, ${second}` : name;
    const row = this.#createRow(`${label}, ${spokenTime(lengthSec)}`);
    row.classList.add('own-file');
    row.append(
      createElement('span', 'name', name),
      createElement('span', 'length', clockText(lengthSec)),
      createElement('small', '', second),
    );
    row.addEventListener('click', this.#onSelectFile);
    const parts: HTMLElement[] = [row];
    const onSave = this.#onSaveFile;
    if (ACCOUNTS && onSave) {
      const save = createButton('text-link save-file', '');
      save.textContent = SAVE_FILE_TEXT;
      save.addEventListener('click', () => {
        onSave(save);
      });
      parts.push(createElement('p', 'own-file-note', OWN_FILE_NOTE), save);
    }
    if (this.#fileRow?.parentElement) {
      this.#fileRow.parentElement.replaceChildren(...parts);
    } else {
      const item = createElement('li');
      item.append(...parts);
      this.element.prepend(item);
    }
    this.#fileRow = row;
  }

  hideSaveFile(): void {
    for (const part of this.#fileRow?.parentElement?.querySelectorAll(OWN_FILE_PARTS) ?? []) {
      part.remove();
    }
  }

  showSaveError(text: string): void {
    const save = this.#fileRow?.parentElement?.querySelector('.save-file');
    if (!save) {
      return;
    }
    const error = createElement('p', 'own-file-error', text);
    error.setAttribute('role', 'alert');
    save.replaceWith(error);
    this.#fileRow?.focus();
  }

  focusCurrent(): void {
    const rows = [...this.#rows.values()];
    const row = rows.find((r) => r.getAttribute('aria-current') === 'true') ?? rows[0];
    row?.focus();
  }

  show(current: DemoListRow): void {
    for (const [id, row] of this.#rows) {
      setAttribute(row, 'aria-current', String(id === current));
    }
    if (this.#fileRow) {
      setAttribute(this.#fileRow, 'aria-current', String(current === 'file'));
    }
    let row: HTMLButtonElement | null | undefined = null;
    if (current === 'file') {
      row = this.#fileRow;
    } else if (current !== null) {
      row = this.#rows.get(current);
    }
    if (row) {
      row.querySelector('.length')?.before(this.meter);
    } else {
      this.meter.remove();
    }
  }

  /** `levels` are from 0 to 1 (design 2.8). */
  showLevels(levels: Float32Array, started: boolean): void {
    const visibility = started ? '' : 'hidden';
    if (this.meter.style.visibility !== visibility) {
      this.meter.style.visibility = visibility;
    }
    for (const [i, bar] of this.#bars.entries()) {
      const scale = METER_FLOOR + (1 - METER_FLOOR) * (levels[i] ?? 0);
      if (Math.abs(scale - (this.#shown[i] ?? -1)) >= 0.01) {
        this.#shown[i] = scale;
        bar.style.transform = `scaleY(${scale.toFixed(2)})`;
      }
    }
  }
}
