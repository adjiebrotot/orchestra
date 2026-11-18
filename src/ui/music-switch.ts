import { createButton, createElement, setAttribute } from './dom.ts';

/** A list of the tab "Music": the demos, the list "Discover", or the library (design 10.2). */
export type MusicView = 'demos' | 'discover' | 'library';

/** The lists, in the order of the switch. */
const MUSIC_VIEWS: readonly MusicView[] = ['demos', 'discover', 'library'];

/** The texts of the switch (design 10.2). */
const SWITCH_TEXTS: Readonly<Record<MusicView, string>> = {
  demos: 'Demos',
  discover: 'Discover',
  library: 'Library',
};

/**
 * The switch "Demos", "Discover", and "Library" at the top of the tab "Music" (design 10.2): a
 * segmented control of 2.8. Only a build with the server has it. "Demos" shows the demo list and
 * the buttons below it. "Discover" and "Library" show the slots that the chunk `library` fills.
 * The switch keeps its value while the page lives.
 */
export class MusicSwitch {
  /** The segmented control. */
  readonly element: HTMLElement;
  /** The slot of the list "Discover". */
  readonly discover = createElement('div', 'library-slot');
  /** The slot of the library panel. */
  readonly library = createElement('div', 'library-slot');
  readonly #buttons = new Map<MusicView, HTMLButtonElement>();
  /** The demo list and the buttons below it. */
  readonly #demos: readonly HTMLElement[];
  readonly #onServerView: (view: 'discover' | 'library') => void;
  #view: MusicView = 'demos';

  /**
   * Creates the switch at "Demos".
   *
   * @param demos The demo list and the buttons below it.
   * @param onServerView The action of each show of "Discover" or of "Library".
   */
  constructor(demos: readonly HTMLElement[], onServerView: (view: 'discover' | 'library') => void) {
    this.#demos = demos;
    this.#onServerView = onServerView;
    this.element = createElement('div', 'segmented music-switch');
    this.element.setAttribute('role', 'group');
    this.element.setAttribute('aria-label', 'Music list');
    for (const view of MUSIC_VIEWS) {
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
   * Shows a list. Each show of "Discover" or of "Library" runs its action, which loads the chunk
   * the first time.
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
    this.discover.hidden = view !== 'discover';
    this.library.hidden = view !== 'library';
    if (view !== 'demos') {
      this.#onServerView(view);
    }
  }
}
