import { createButton, createElement, setAttribute } from '../ui/dom.ts';

/** The gap between a menu button and its menu, in CSS pixels. */
const MENU_GAP = 4;

/**
 * A menu of the menu button pattern of WAI-ARIA (design 10.2): the row menu and the account
 * menu. The button has `aria-haspopup="menu"` and `aria-expanded`. The menu opens at its button
 * with the focus on the first item. The arrow keys, Home, and End move between the items, and
 * Escape and Tab close it. Escape gives the focus back to the button. The menu is a child of the
 * body, because the blur of the drawer makes a box for each fixed child.
 */
export class Menu {
  /** The `role="menu"` element. */
  readonly element: HTMLElement;
  /** The items, in their order. */
  readonly #items: HTMLButtonElement[] = [];
  /** The button that opened the menu, or `null` while it is closed. */
  #button: HTMLButtonElement | null = null;
  /** Closes the menu at a press outside it. */
  readonly #onPress = (event: PointerEvent): void => {
    const target = event.target;
    if (target instanceof Node && !this.element.contains(target) && target !== this.#button) {
      this.close(false);
    }
  };

  /**
   * Creates the closed menu, and adds it to the body.
   *
   * @param label The accessible name of the menu.
   */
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

  /** True while the menu is open. */
  get open(): boolean {
    return !this.element.hidden;
  }

  /**
   * Adds the head of the menu: a line that is no item, such as the name and the email address.
   *
   * @param parts The lines of the head.
   */
  addHead(...parts: readonly HTMLElement[]): void {
    const head = createElement('div', 'menu-head');
    head.append(...parts);
    this.element.append(head);
  }

  /** Adds a line between two groups of items. */
  addSeparator(): void {
    const line = createElement('hr');
    line.setAttribute('role', 'separator');
    this.element.append(line);
  }

  /**
   * Adds an item at the end of the menu. A click closes the menu, gives the focus back to its
   * button, and then runs the action.
   *
   * @param text The text of the item.
   * @param action The action.
   * @param icon The icon before the text, or `null` for none.
   * @param danger True for an item that deletes, in `--danger`.
   * @returns The item.
   */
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

  /**
   * Makes a button the menu button of this menu: a click opens or closes the menu.
   *
   * @param button The button.
   */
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

  /**
   * Opens the menu below its button, or above it when the window has no room below, with the
   * focus on the first item.
   *
   * @param button The menu button.
   */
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

  /**
   * Closes the menu.
   *
   * @param refocus True to give the focus back to the menu button.
   */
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

  /**
   * Moves the focus with the arrow keys, Home, and End, and closes the menu with Escape or Tab.
   * The page does not get these keys, so that Escape does not also close the drawer.
   *
   * @param event The key event in the menu.
   */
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
