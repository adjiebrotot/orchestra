import { createButton, createElement, setAttribute } from './dom.ts';

/** A list of the tab "Music": the demos or the library (design 10.2). */
export type MusicView = 'demos' | 'library';

/** The texts of the switch (design 10.2). */
const SWITCH_TEXTS: Readonly<Record<MusicView, string>> = { demos: 'Demos', library: 'Library' };

/**
 * The switch "Demos" and "Library" at the top of the tab "Music" (design 10.2): a segmented
 * control of 2.8. Only a build with the server has it. "Demos" shows the demo list and the file
 * button, and "Library" the slot of the library panel, which the chunk `library` fills. The
 * switch keeps its value while the page lives.
 */
export class MusicSwitch {
  /** The segmented control. */
  readonly element: HTMLElement;
  /** The slot of the library panel. */
  readonly library = createElement('div', 'library-slot');
  readonly #buttons = new Map<MusicView, HTMLButtonElement>();
  /** The demo list and the file button. */
  readonly #demos: readonly HTMLElement[];
  readonly #onLibrary: () => void;
  #view: MusicView = 'demos';

  /**
   * Creates the switch at "Demos".
   *
   * @param demos The demo list and the file button.
   * @param onLibrary The action of each show of the library.
   */
  constructor(demos: readonly HTMLElement[], onLibrary: () => void) {
    this.#demos = demos;
    this.#onLibrary = onLibrary;
    this.element = createElement('div', 'segmented music-switch');
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'Music list');
    for (const view of ['demos', 'library'] as const) {
      const button = createButton('', '');
      button.textContent = SWITCH_TEXTS[view];
      button.addEventListener('click', () => {
        this.show(view);
      });
      this.#buttons.set(view, button);
      this.element.append(button);
    }
    this.show('demos');
  }

  /** The list that the tab shows. */
  get view(): MusicView {
    return this.#view;
  }

  /**
   * Shows a list. Each show of the library runs its action, which loads the chunk the first time.
   *
   * @param view The list.
   */
  show(view: MusicView): void {
    this.#view = view;
    for (const [id, button] of this.#buttons) {
      setAttribute(button, 'aria-pressed', String(id === view));
    }
    for (const part of this.#demos) {
      part.hidden = view !== 'demos';
    }
    this.library.hidden = view !== 'library';
    if (view === 'library') {
      this.#onLibrary();
    }
  }
}
