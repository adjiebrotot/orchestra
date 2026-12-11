import { RETRY_TEXT } from '../app/messages.ts';
import { createButton, createElement, setText } from './dom.ts';
import { createIcon } from './icons.ts';

interface MessageView {
  readonly text: string;
  readonly retry: boolean;
}

interface MessageActions {
  readonly onRetry: () => void;
  readonly onClose: () => void;
  readonly focusAfterClose: () => void;
}

/** The polite live-region message box above the bar (design 2.8). */
export class MessageBox {
  readonly element: HTMLElement;
  readonly #box: HTMLElement;
  readonly #text: HTMLElement;
  readonly #retry: HTMLButtonElement;
  readonly #focusAfterClose: () => void;
  #hovered = false;

  constructor(actions: MessageActions) {
    this.#focusAfterClose = actions.focusAfterClose;
    this.element = createElement('div', 'messages');
    this.element.setAttribute('aria-live', 'polite');
    this.#box = createElement('div', 'message');
    this.#box.hidden = true;
    this.#text = createElement('span');
    this.#retry = createButton('retry', '');
    this.#retry.textContent = RETRY_TEXT;
    this.#retry.addEventListener('click', actions.onRetry);
    const close = createButton('close', 'Close the message');
    close.append(createIcon('close'));
    close.addEventListener('click', actions.onClose);
    this.#box.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation();
        actions.onClose();
      }
    });
    this.#box.addEventListener('pointerenter', () => {
      this.#hovered = true;
    });
    this.#box.addEventListener('pointerleave', () => {
      this.#hovered = false;
    });
    this.#box.append(this.#text, this.#retry, close);
    this.element.append(this.#box);
  }

  get held(): boolean {
    return !this.#box.hidden && (this.#hovered || this.#box.contains(document.activeElement));
  }

  update(view: MessageView | null): void {
    if (!view) {
      if (!this.#box.hidden) {
        const hadFocus = this.#box.contains(document.activeElement);
        this.#box.hidden = true;
        this.#hovered = false;
        setText(this.#text, '');
        if (hadFocus) {
          this.#focusAfterClose();
        }
      }
      return;
    }
    this.#box.hidden = false;
    setText(this.#text, view.text);
    this.#retry.hidden = !view.retry;
  }
}
