import { createButton, createElement, setAttribute } from '../ui/dom.ts';

/** In CSS pixels. */
const MENU_GAP = 4;

/**
 * A WAI-ARIA menu button menu (design 10.2). It is a child of the body, because the blur of the
 * drawer makes a containing block for each fixed child.
 */
export class Menu {
  readonly element: HTMLElement;
  readonly #items: HTMLButtonElement[] = [];
  #button: HTMLButtonElement | null = null;
  readonly #onPress = (event: PointerEvent): void => {
    const target = event.target;
    if (target instanceof Node && !this.element.contains(target) && target !== this.#button) {
      this.close(false);
    }
  };

  constructor(label: string) {
    this.element = createElement('div', 'menu');
    this.element.setAttribute('role', 'menu');
    this.element.setAttribute('aria-label', label);
    this.element.hidden = true;
    this.element.addEventListener('keydown', (event) => {
      this.#onKey(event);
    });
    this.element.addEventListener('focusout', (event) => {
      const next = event.relatedTarget;
      if (next instanceof Node && !this.element.contains(next)) {
        this.close(false);
      }
    });
    document.body.append(this.element);
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  addHead(...parts: readonly HTMLElement[]): void {
    const head = createElement('div', 'menu-head');
    head.append(...parts);
    this.element.append(head);
  }

  addSeparator(): void {
    const line = createElement('hr');
    line.setAttribute('role', 'separator');
    this.element.append(line);
  }

  addItem(
    text: string,
    action: () => void,
    icon: SVGSVGElement | null = null,
    danger = false,
  ): HTMLButtonElement {
    const item = createButton(danger ? 'menu-item danger' : 'menu-item', '');
    item.setAttribute('role', 'menuitem');
    item.tabIndex = -1;
    if (icon) {
      item.append(icon);
    }
    item.append(text);
    item.addEventListener('click', () => {
      this.close(true);
      action();
    });
    this.#items.push(item);
    this.element.append(item);
    return item;
  }

  attach(button: HTMLButtonElement): void {
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    button.addEventListener('click', () => {
      if (this.#button === button) {
        this.close(true);
      } else {
        this.show(button);
      }
    });
  }

  show(button: HTMLButtonElement): void {
    if (this.#button) {
      this.close(false);
    }
    this.#button = button;
    setAttribute(button, 'aria-expanded', 'true');
    this.element.hidden = false;
    const box = button.getBoundingClientRect();
    const view = button.ownerDocument.documentElement;
    const style = this.element.style;
    style.right = `${Math.max(MENU_GAP, view.clientWidth - box.right)}px`;
    const below = view.clientHeight - box.bottom;
    if (below >= this.element.offsetHeight + MENU_GAP || below >= box.top) {
      style.top = `${box.bottom + MENU_GAP}px`;
      style.bottom = '';
    } else {
      style.top = '';
      style.bottom = `${view.clientHeight - box.top + MENU_GAP}px`;
    }
    document.addEventListener('pointerdown', this.#onPress, true);
    this.#items[0]?.focus();
  }

  close(refocus: boolean): void {
    const button = this.#button;
    if (!button) {
      return;
    }
    this.#button = null;
    this.element.hidden = true;
    setAttribute(button, 'aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.#onPress, true);
    if (refocus && button.isConnected) {
      button.focus();
    }
  }

  /** Stops Escape from also closing the drawer. */
  #onKey(event: KeyboardEvent): void {
    const items = this.#items.filter((item) => !item.hidden);
    const at = items.findIndex((item) => item === document.activeElement);
    const next = {
      ArrowDown: at + 1,
      ArrowUp: at - 1,
      Home: 0,
      End: items.length - 1,
    }[event.key];
    if (event.key === 'Escape') {
      this.close(true);
    } else if (event.key === 'Tab') {
      // The focus goes back to the button, and the Tab moves on from there.
      this.close(true);
      return;
    } else if (next !== undefined) {
      items[(next + items.length) % items.length]?.focus();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
