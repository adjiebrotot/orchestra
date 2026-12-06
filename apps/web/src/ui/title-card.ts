import { createElement, setText } from './dom.ts';

/** The film-style title card of Cinematic mode (design 2.8). */
export class TitleCard {
  readonly element: HTMLElement;
  readonly #composer: HTMLElement;
  readonly #title: HTMLElement;
  #level = Number.NaN;

  constructor() {
    this.element = createElement('div', 'title-card');
    this.element.setAttribute('aria-hidden', 'true');
    this.#composer = createElement('p', 'title-card-composer');
    this.#title = createElement('p', 'title-card-title');
    this.element.append(this.#composer, createElement('span', 'title-card-rule'), this.#title);
    this.show(0);
  }

  setPiece(title: string, composer: string): void {
    setText(this.#title, title);
    setText(this.#composer, composer);
    this.#composer.hidden = composer === '';
  }

  /** `level` is the opacity, from 0 to 1. */
  show(level: number): void {
    const rounded = Math.round(level * 100) / 100;
    if (rounded === this.#level) {
      return;
    }

    this.#level = rounded;
    this.element.hidden = rounded <= 0;
    this.element.style.setProperty('--card-level', String(rounded));
  }
}
