import type { SeatFlag, SeatFlags } from '../app/seat-flags.ts';
import { NO_FLAGS } from '../app/seat-flags.ts';
import type { SeatRowText } from '../app/seat-text.ts';
import { createButton, createElement, setAttribute } from './dom.ts';
import type { Tooltips } from './tooltip.ts';

/**
 * The least level at which a dot is full with reduced motion, so that short notes do not make it
 * flicker (design 2.8).
 */
const GLOW_ON = 0.05;

const GLOW_STEP = 0.01;

interface SeatRow {
  readonly item: HTMLLIElement;
  readonly dot: HTMLSpanElement;
  readonly mute: HTMLButtonElement;
  readonly solo: HTMLButtonElement;
}

function createToggle(text: string, label: string, onClick: () => void): HTMLButtonElement {
  const button = createButton('toggle', label);
  button.textContent = text;
  button.setAttribute('aria-pressed', 'false');
  button.addEventListener('click', onClick);
  return button;
}

/** The seat list in the "Seats" tab of the drawer (design 2.3, 2.8). */
export class SeatList {
  readonly element: HTMLUListElement;
  readonly #onFlag: (seatIndex: number, flag: SeatFlag) => void;
  readonly #tooltips: Tooltips;
  readonly #keepFocus: () => void;
  #rows: SeatRow[] = [];
  #shown = new Float32Array(0);

  constructor(
    onFlag: (seatIndex: number, flag: SeatFlag) => void,
    tooltips: Tooltips,
    keepFocus: () => void,
  ) {
    this.#onFlag = onFlag;
    this.#tooltips = tooltips;
    this.#keepFocus = keepFocus;
    this.element = createElement('ul', 'list');
    this.element.setAttribute('aria-label', 'Seats');
  }

  show(rows: readonly SeatRowText[]): void {
    const hadFocus = this.element.contains(document.activeElement);
    this.#rows = rows.map((row, seatIndex) => {
      const item = createElement('li', 'seat');
      const dot = createElement('span', row.color ? 'dot' : 'dot no-color');
      if (row.color) {
        dot.style.background = row.color;
      }
      if (row.ring) {
        dot.style.setProperty('--ring', row.ring);
      }
      const name = createElement('span', 'name', row.name);
      name.append(
        createElement('small', '', row.animals),
        createElement('small', 'source', row.source),
      );
      const mute = createToggle('Mute', `Mute ${row.name}`, () => {
        this.#onFlag(seatIndex, 'muted');
      });
      const solo = createToggle('Solo', `Solo ${row.name}`, () => {
        this.#onFlag(seatIndex, 'soloed');
      });
      for (const toggle of [mute, solo]) {
        this.#tooltips.attach(toggle, () => toggle.getAttribute('aria-label') ?? '');
      }
      item.append(dot, name, mute, solo);
      return { item, dot, mute, solo };
    });
    this.#shown = new Float32Array(this.#rows.length).fill(-1);
    this.element.replaceChildren(...this.#rows.map((row) => row.item));
    if (hadFocus) {
      this.#keepFocus();
    }
  }

  update(flags: readonly SeatFlags[], audible: readonly boolean[]): void {
    for (const [i, row] of this.#rows.entries()) {
      const seat = flags[i] ?? NO_FLAGS;
      setAttribute(row.mute, 'aria-pressed', String(seat.muted));
      setAttribute(row.solo, 'aria-pressed', String(seat.soloed));
      row.item.classList.toggle('silent', audible[i] === false);
    }
  }

  /** `levels` are from 0 to 1 (design 2.8). */
  showLevels(levels: Float32Array, inPiece: boolean): void {
    for (const [i, row] of this.#rows.entries()) {
      const level = inPiece ? (levels[i] ?? 0) : 0;
      const shown = this.#shown[i] ?? -1;
      if (Math.abs(level - shown) < GLOW_STEP && (level > 0 || shown === 0)) {
        continue;
      }
      this.#shown[i] = level;
      row.dot.style.setProperty('--glow', level.toFixed(2));
      row.dot.classList.toggle('playing', level >= GLOW_ON);
    }
  }
}
