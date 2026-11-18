import { createElement, setText } from '../ui/dom.ts';

/** The time that a status stays, in milliseconds, as the status of "Copy link" (design 2.8). */
const STATUS_MS = 4000;

/**
 * A status line at the bottom of a list of the library (design 10.2): a polite live region that
 * shows the result of an action with no dialog, such as "Link copied", for a short time.
 */
export class StatusLine {
  /** The line. It takes no room while it is empty. */
  readonly element: HTMLElement;
  #timer: ReturnType<typeof setTimeout> | undefined;

  /** Creates the empty line. */
  constructor() {
    this.element = createElement('p', 'list-status');
    this.element.setAttribute('role', 'status');
  }

  /**
   * Shows a text, and clears it after {@link STATUS_MS}.
   *
   * @param text The text.
   */
  show(text: string): void {
    clearTimeout(this.#timer);
    setText(this.element, text);
    this.#timer = setTimeout(() => {
      setText(this.element, '');
    }, STATUS_MS);
  }
}
