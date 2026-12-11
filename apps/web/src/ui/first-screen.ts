import { INTRO_TEXT, SELECT_PIECE_TEXT, WATCH_FILM_TEXT } from '../app/play-control.ts';
import type { ScreenBox } from '@pawchestra/core/shots/frame.ts';
import { createButton, createElement, setAttribute, setText } from './dom.ts';
import { createIcon, createRing, setIcon } from './icons.ts';
import type { ProgressRing } from './icons.ts';

/** In CSS pixels. */
const RING_MARGIN = 6;

export interface FirstScreenView {
  readonly shown: boolean;
  readonly loading: boolean;
  readonly waiting: boolean;
  readonly pending: boolean;
  readonly intro: boolean;
  readonly playLabel: 'Play' | 'Pause';
  /** From 0 to 1. */
  readonly loadShare: number;
  readonly loadText: string;
  /** A text below the button when no load runs, or none. */
  readonly note?: string;
}

/** The center play button, load ring, and intro actions of the first screen (design 2.2, 2.8). */
export class FirstScreen {
  readonly element: HTMLElement;
  readonly #button: HTMLButtonElement;
  readonly #icon: SVGSVGElement;
  readonly #ring: ProgressRing;
  readonly #status: HTMLElement;
  readonly #intro: HTMLElement;
  readonly #focusAfterHide: () => void;

  constructor(
    onPlay: () => void,
    onSelectPiece: () => void,
    onWatchFilm: () => void,
    focusAfterHide: () => void,
  ) {
    this.#focusAfterHide = focusAfterHide;
    this.element = createElement('div', 'first-screen');
    const button = createButton('play', 'Play');
    button.addEventListener('click', onPlay);
    this.#button = button;
    this.#icon = createIcon('play', 'icon');
    this.#ring = createRing('ring', 84, 40);
    this.#ring.done.setAttribute('stroke-dashoffset', this.#ring.length.toFixed(1));
    button.append(this.#ring.svg, this.#icon);
    this.#status = createElement('div', 'status');
    this.#status.setAttribute('aria-live', 'polite');
    this.#intro = createElement('div', 'intro');
    const line = createElement('p', '', INTRO_TEXT);
    const selectPiece = createButton('select-piece', '');
    selectPiece.textContent = SELECT_PIECE_TEXT;
    selectPiece.addEventListener('click', onSelectPiece);
    const watchFilm = createButton('select-piece watch-film', '');
    watchFilm.textContent = WATCH_FILM_TEXT;
    watchFilm.addEventListener('click', onWatchFilm);
    const actions = createElement('div', 'intro-actions');
    actions.append(watchFilm, selectPiece);
    this.#intro.append(line, actions);
    this.element.append(button, this.#status, this.#intro);
  }

  /** In CSS pixels, or `null` while hidden or not visible (design 2.8). */
  get ringBox(): ScreenBox | null {
    if (this.element.hidden || !this.#button.checkVisibility({ visibilityProperty: true })) {
      return null;
    }
    const box = this.#button.getBoundingClientRect();
    return {
      left: box.left - RING_MARGIN,
      top: box.top - RING_MARGIN,
      right: box.right + RING_MARGIN,
      bottom: box.bottom + RING_MARGIN,
    };
  }

  /**
   * Moves keyboard focus to `focusAfterHide()` when hiding. Pointer focus goes to the page so
   * that the bar can hide during play (design 2.8).
   */
  update(view: FirstScreenView): void {
    if (!view.shown && !this.element.hidden) {
      const keyboardFocus = this.element.querySelector(':focus-visible') !== null;
      this.element.hidden = true;
      if (keyboardFocus) {
        this.#focusAfterHide();
      }
    }
    this.element.hidden = !view.shown;
    this.element.classList.toggle('is-waiting', view.waiting);
    this.element.classList.toggle('is-pending', view.pending);
    this.#intro.hidden = !view.intro;
    setAttribute(this.#button, 'aria-label', view.playLabel);
    if (this.#icon.dataset['shown'] !== view.playLabel) {
      this.#icon.dataset['shown'] = view.playLabel;
      setIcon(this.#icon, view.playLabel === 'Play' ? 'play' : 'pause');
    }
    this.#ring.svg.style.visibility = view.loading ? '' : 'hidden';
    const offset = (this.#ring.length * (1 - view.loadShare)).toFixed(1);
    setAttribute(this.#ring.done, 'stroke-dashoffset', offset);
    setText(this.#status, view.loading ? view.loadText : (view.note ?? ''));
  }
}
