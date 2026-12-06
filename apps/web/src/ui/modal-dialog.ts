import { createButton, createElement } from './dom.ts';
import { createIcon } from './icons.ts';

export const CLOSE_DIALOG_LABEL = 'Close the dialog';

const openDialogs = new Set<HTMLDialogElement>();

/** A modal `<dialog>` that restores focus to its opener on close (design 2.8). */
export class ModalDialog {
  readonly element: HTMLDialogElement;
  #opener: HTMLElement | null = null;
  #pressOnBackdrop = false;

  constructor(className: string, heading: string, closeLabel: string, ...content: Element[]) {
    const headingId = `${className}-heading`;
    this.element = createElement('dialog', `modal ${className}`);
    this.element.setAttribute('aria-labelledby', headingId);

    const title = createElement('h2', '', heading);
    title.id = headingId;
    const close = createButton('close', closeLabel);
    close.append(createIcon('close'));
    close.addEventListener('click', () => {
      this.close();
    });
    const header = createElement('div', 'modal-header');
    header.append(title, close);
    const body = createElement('div', 'modal-body');
    body.append(...content);
    this.element.append(header, body);

    // The header and the body fill the box of the dialog, so a press with the dialog as its
    // target is a press on the backdrop.
    this.element.addEventListener('pointerdown', (event) => {
      this.#pressOnBackdrop = event.target === this.element;
    });
    this.element.addEventListener('click', (event) => {
      if (event.target === this.element && this.#pressOnBackdrop) {
        this.close();
      }
      this.#pressOnBackdrop = false;
    });
    this.element.addEventListener('close', () => {
      openDialogs.delete(this.element);
      this.#opener?.focus();
      this.#opener = null;
    });
  }

  get open(): boolean {
    return this.element.open;
  }

  /** True while a dialog is open; page keys do not act then (design 2.8, 10.2). */
  static get anyOpen(): boolean {
    return openDialogs.size > 0;
  }

  show(opener: HTMLElement): void {
    if (this.element.open) {
      return;
    }

    this.#opener = opener;
    this.element.showModal();
    openDialogs.add(this.element);
  }

  close(): void {
    if (this.element.open) {
      this.element.close();
    }
  }
}
