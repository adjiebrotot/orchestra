import { createElement, setAttribute } from './dom.ts';

/**
 * The Settings menu of the bar (design 2.3, 2.8): a panel above the right end of the bar with the
 * settings and the link "Credits". The button "Settings" of the bar opens and closes it. A click
 * outside the menu and its button, or the Escape key, closes it, and the Escape key gives the
 * focus back to the button. The menu is a dialog that is not modal, so that the stage and the bar
 * still take the pointer.
 */
export class SettingsMenu {
  readonly element: HTMLElement;
  /** The button of the bar that opens the menu. */
  readonly #button: HTMLButtonElement;
  /** True while the pointer is over the menu. */
  #hovered = false;

  /**
   * Creates the closed menu, and connects its button.
   *
   * @param button The button "Settings" of the bar.
   * @param target The window of the page, which gets the clicks outside the menu.
   * @param content The content of the menu, in order.
   */
  constructor(button: HTMLButtonElement, target: Window, ...content: Element[]) {
    this.#button = button;
    this.element = createElement('div', 'settings-menu');
    this.element.id = 'settings-menu';
    this.element.setAttribute('role', 'dialog');
    this.element.setAttribute('aria-label', 'Settings');
    this.element.hidden = true;
    this.element.append(...content);
    button.setAttribute('aria-haspopup', 'dialog');
    button.setAttribute('aria-controls', this.element.id);
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      this.setOpen(!this.open);
    });
    this.element.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && !event.ctrlKey && !event.altKey && !event.metaKey) {
        event.preventDefault();
        event.stopPropagation();
        this.close();
      }
    });
    this.element.addEventListener('pointerenter', () => {
      this.#hovered = true;
    });
    this.element.addEventListener('pointerleave', () => {
      this.#hovered = false;
    });
    target.addEventListener(
      'pointerdown',
      (event) => {
        const inside =
          event.target instanceof Node &&
          (this.element.contains(event.target) || button.contains(event.target));
        if (this.open && !inside) {
          this.setOpen(false);
        }
      },
      true,
    );
  }

  /** True while the menu is open. */
  get open(): boolean {
    return !this.element.hidden;
  }

  /** True while the pointer is over the open menu. */
  get hovered(): boolean {
    return this.#hovered && this.open;
  }

  /** True while a control of the menu shows the focus of the keyboard (`:focus-visible`). */
  get focusShown(): boolean {
    return this.element.querySelector(':focus-visible') !== null;
  }

  /**
   * Opens or closes the menu.
   *
   * @param open True to open it.
   */
  setOpen(open: boolean): void {
    this.element.hidden = !open;
    setAttribute(this.#button, 'aria-expanded', String(open));
    if (!open) {
      this.#hovered = false;
    }
  }

  /**
   * Closes the menu. The button "Settings" gets the focus that the menu held, so that the focus
   * does not fall back to the page.
   */
  close(): void {
    const refocus = this.element.contains(document.activeElement);
    this.setOpen(false);
    if (refocus) {
      this.#button.focus();
    }
  }
}
