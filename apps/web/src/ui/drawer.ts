import { sheetCloses, sheetOffset } from '../app/phone-layout.ts';
import { createButton, createElement, setAttribute } from './dom.ts';
import { createIcon } from './icons.ts';
import type { IconName } from './icons.ts';

type DrawerTab = 'demos' | 'seats' | 'settings';

const TAB_ICONS: Readonly<Record<DrawerTab, IconName>> = {
  demos: 'music',
  seats: 'seat',
  settings: 'sliders',
};

interface TabParts {
  readonly tab: HTMLButtonElement;
  readonly panel: HTMLElement;
}

/** The drawer on the right, or a bottom sheet on a phone (design 2.3, 2.8). */
export class Drawer {
  readonly element: HTMLElement;
  readonly #closeButton: HTMLButtonElement;
  readonly #tabList: HTMLElement;
  readonly #tabs = new Map<DrawerTab, TabParts>();
  #current: DrawerTab | null = null;
  #hovered = false;
  /**
   * True if the last focus into the drawer was `:focus-visible`. Chromium also shows a focus from
   * a click as `:focus-visible` after the next key press, so the drawer records the kind when it
   * comes.
   */
  #keyboardFocus = false;

  constructor(onClose: () => void) {
    this.element = createElement('aside', 'drawer');
    this.element.setAttribute('aria-label', 'Drawer');
    this.element.hidden = true;
    this.#closeButton = createButton('close-drawer', 'Close the drawer');
    this.#closeButton.append(createIcon('close'));
    this.#closeButton.addEventListener('click', onClose);
    this.#tabList = createElement('div', 'tab-list');
    this.#tabList.setAttribute('role', 'tablist');
    this.#tabList.setAttribute('aria-label', 'Drawer');
    this.#tabList.addEventListener('keydown', (event) => {
      this.#onTabKey(event);
    });
    const top = createElement('div', 'drawer-top');
    top.append(this.#tabList, this.#closeButton);
    this.element.append(this.#createHandle(), top);
    this.element.addEventListener('pointerenter', () => {
      this.#hovered = true;
    });
    this.element.addEventListener('pointerleave', () => {
      this.#hovered = false;
    });
    this.element.addEventListener('focusin', (event) => {
      this.#keyboardFocus =
        event.target instanceof Element && event.target.matches(':focus-visible');
    });
  }

  #createHandle(): HTMLElement {
    const handle = createElement('div', 'handle');
    handle.setAttribute('aria-hidden', 'true');
    let start: number | null = null;
    const move = (event: PointerEvent): number => event.clientY - (start ?? event.clientY);
    handle.addEventListener('pointerdown', (event) => {
      start = event.clientY;
      handle.setPointerCapture(event.pointerId);
      this.element.classList.add('is-dragged');
    });
    handle.addEventListener('pointermove', (event) => {
      if (start !== null) {
        this.element.style.transform = `translateY(${sheetOffset(move(event))}px)`;
      }
    });
    const end = (event: PointerEvent, cancel: boolean): void => {
      if (start === null) {
        return;
      }
      const closes = !cancel && sheetCloses(move(event), this.element.offsetHeight);
      start = null;
      this.element.classList.remove('is-dragged');
      this.element.style.transform = '';
      if (closes) {
        this.setOpen(false);
      }
    };
    handle.addEventListener('pointerup', (event) => {
      end(event, false);
    });
    handle.addEventListener('pointercancel', (event) => {
      end(event, true);
    });
    return handle;
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  setOpen(open: boolean): void {
    this.element.hidden = !open;
  }

  get focused(): boolean {
    return this.element.contains(document.activeElement);
  }

  /**
   * True while a control of the drawer shows `:focus-visible`. A focus from a click or a tap does
   * not count, so that the drawer still hides during play (design 2.3).
   */
  get focusShown(): boolean {
    return this.element.querySelector(':focus-visible') !== null;
  }

  get keyboardFocused(): boolean {
    return this.focused && this.#keyboardFocus;
  }

  get hovered(): boolean {
    return this.#hovered && this.open;
  }

  addTab(id: DrawerTab, label: string, ...content: Element[]): void {
    const tab = createButton('tab', '');
    tab.id = `tab-${id}`;
    tab.append(createIcon(TAB_ICONS[id]), label);
    tab.setAttribute('role', 'tab');
    const panel = createElement('div', 'tab-panel');
    panel.id = `panel-${id}`;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', tab.id);
    tab.setAttribute('aria-controls', panel.id);
    panel.append(...content);
    tab.addEventListener('click', () => {
      this.showTab(id);
    });
    this.#tabList.append(tab);
    this.element.append(panel);
    this.#tabs.set(id, { tab, panel });
    this.showTab(this.#current ?? id);
  }

  showTab(id: DrawerTab): void {
    const shown = this.#tabs.get(id)?.panel;
    if (id !== this.#current && shown) {
      shown.scrollTop = 0;
      for (const child of shown.children) {
        child.scrollTop = 0;
      }
    }
    this.#current = id;
    for (const [tabId, { tab, panel }] of this.#tabs) {
      const selected = tabId === id;
      setAttribute(tab, 'aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      panel.hidden = !selected;
    }
  }

  focusTab(id: DrawerTab): void {
    this.#tabs.get(id)?.tab.focus();
  }

  #onTabKey(event: KeyboardEvent): void {
    const ids = [...this.#tabs.keys()];
    const at = this.#current === null ? 0 : ids.indexOf(this.#current);
    const next = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      Home: 0,
      End: ids.length - 1,
    }[event.key];
    if (next === undefined || event.ctrlKey || event.altKey || event.metaKey) {
      return;
    }
    event.preventDefault();
    const id = ids[(next + ids.length) % ids.length];
    if (id) {
      this.showTab(id);
      this.focusTab(id);
    }
  }
}
