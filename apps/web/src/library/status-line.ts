import { createElement, setText } from '../ui/dom.ts';

/** In milliseconds (design 2.8). */
const STATUS_MS = 4000;

/** A polite live region at the bottom of a library list (design 10.2). */
export class StatusLine {
  readonly element: HTMLElement;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(tag: 'p' | 'span' = 'p', className = 'list-status') {
    this.element = createElement(tag, className);
    this.element.setAttribute('role', 'status');
  }

  show(text: string): void {
    this.keep(text);
    this.#timer = setTimeout(() => {
      setText(this.element, '');
    }, STATUS_MS);
  }

  /** Shows a text until the next text, with no timer. */
  keep(text: string): void {
    clearTimeout(this.#timer);
    setText(this.element, text);
  }
}
