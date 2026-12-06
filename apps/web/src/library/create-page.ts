import { createElement } from '../ui/dom.ts';
import type { LibraryHost } from './host.ts';
import { LIBRARY_TEXTS, PAGE_TEXTS } from './texts.ts';

/** The images of the page, below the base path of the site (design 2.3). */
const IMAGES = {
  intro: 'pages/fox-red.webp',
  ai: 'pages/brass.webp',
  steps: ['pages/cat.webp', 'pages/orchestra-wide.webp', 'pages/brass.webp'],
} as const;

/** The parts of the library panel that the page "Create" lays out (design 2.3, 10.2). */
export interface CreateParts {
  /** The line of the load and of a failed load, with "Try again". */
  readonly status: HTMLElement;
  /** The button "Sign in to start" of the signed-out page. */
  readonly signIn: HTMLButtonElement;
  /** The button "Upload a MIDI file" with its help line, and its hidden file input. */
  readonly upload: readonly [HTMLButtonElement, HTMLInputElement];
  /** The search field of the library. */
  readonly search: HTMLElement;
  /** The rows of the library. */
  readonly list: HTMLUListElement;
  /** The text of an empty library. */
  readonly empty: HTMLElement;
  /** The line that tells that no piece has the search text. */
  readonly noMatch: HTMLElement;
  /** The status line of the actions of the rows. */
  readonly statusLine: HTMLElement;
  /** The count of the pieces, for example "6 of 100". */
  readonly count: HTMLElement;
}

/** A view of the page: the load, the signed-out page, or the page of a user. */
export type CreateView = 'status' | 'signed-out' | 'signed-in';

/**
 * Creates an image of the page that loads only when it comes near the view.
 *
 * @param src The URL of the image.
 * @param alt The text of the image.
 * @returns The image.
 */
function createImage(src: string, alt: string): HTMLImageElement {
  const image = createElement('img', '');
  image.src = src;
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

/**
 * The page "Create" of the top nav (design 2.3, 10.2, 11.8). A user with no session sees what
 * Create does, "Sign in to start", and the three steps of "How it works". A user sees the heading,
 * the card "Make music with AI" with a render of the brass, the button "Upload a MIDI file", and
 * "Your library" with its count, its search field, and its rows. The library panel gives the
 * controls, and the form of the AI comes into {@link CreatePage.aiSlot} when the chunk `editor`
 * loads.
 */
export class CreatePage {
  /** The content of the page, for the element `main` of the page. */
  readonly element: HTMLElement;
  /** The place of the form "Make music with AI" in its card. */
  readonly aiSlot = createElement('div', 'ai-slot');
  /** The line of the load and of a failed load, from the library panel. */
  readonly #status: HTMLElement;
  /** The view of a user with no session: the intro and "How it works". */
  readonly #signedOut: HTMLElement;
  /** The view of a user: the heading, the AI card, the upload, and "Your library". */
  readonly #signedIn: HTMLElement;

  /**
   * Creates the page.
   *
   * @param host The parts of the app that the library uses.
   * @param parts The controls of the library panel.
   */
  constructor(host: LibraryHost, parts: CreateParts) {
    this.element = createElement('div', 'page-body create-page');
    this.#status = parts.status;
    this.#signedOut = this.#createSignedOut(host, parts.signIn);

    const heading = createElement('h1', 'page-title', PAGE_TEXTS.create);
    const intro = createElement('div', 'page-intro');
    intro.append(heading, createElement('p', 'page-lead', PAGE_TEXTS.createLead));

    const art = createElement('div', 'card-art');
    art.append(createImage(`${host.pages.base}${IMAGES.ai}`, PAGE_TEXTS.brassAlt));
    const card = createElement('div', 'ai-card');
    card.append(this.aiSlot, art);
    const make = createElement('div', 'page-section');
    make.append(card, ...parts.upload);

    const library = createElement('section', 'page-section');
    library.setAttribute('aria-labelledby', 'library-title');
    const title = createElement('h2', 'section-title', LIBRARY_TEXTS.heading);
    title.id = 'library-title';
    parts.count.classList.add('section-note');
    const named = createElement('div', 'section-head');
    named.append(title, parts.count);
    const libraryHead = createElement('div', 'library-bar');
    libraryHead.append(named, parts.search);
    // The head of the columns is only for the eye: each row button names its own facts.
    const columns = createElement('div', 'table-head');
    columns.setAttribute('aria-hidden', 'true');
    columns.append(
      createElement('span', ''),
      ...PAGE_TEXTS.columns.map((text) => createElement('span', '', text)),
    );
    // The table hides with its list (library.css): an empty library shows no table.
    const table = createElement('div', 'page-panel library-table');
    table.append(columns, parts.list);
    parts.empty.classList.add('page-panel');
    library.append(
      libraryHead,
      table,
      parts.empty,
      parts.noMatch,
      parts.statusLine,
      createElement('p', 'page-foot', LIBRARY_TEXTS.uploadHint),
    );

    this.#signedIn = createElement('div', 'page-view');
    this.#signedIn.append(intro, make, library);
    this.element.append(this.#status, this.#signedOut, this.#signedIn);
    this.show('status');
  }

  /**
   * Shows a view of the page.
   *
   * @param view The view.
   */
  show(view: CreateView): void {
    this.#status.hidden = view !== 'status';
    this.#signedOut.hidden = view !== 'signed-out';
    this.#signedIn.hidden = view !== 'signed-in';
  }

  /**
   * Creates the page of a user with no session: the intro with "Sign in to start" and a render of
   * the strings, then the three steps of "How it works", each with a render.
   *
   * @param host The parts of the app that the library uses.
   * @param signIn The button "Sign in to start" of the library panel.
   * @returns The view.
   */
  #createSignedOut(host: LibraryHost, signIn: HTMLButtonElement): HTMLElement {
    const { base } = host.pages;
    const heading = createElement('h1', 'hero-title', PAGE_TEXTS.createHeading);
    heading.id = 'create-intro';
    const text = createElement('div', 'hero-text');
    text.append(
      createElement('span', 'eyebrow', PAGE_TEXTS.create),
      heading,
      createElement('p', 'hero-lead', PAGE_TEXTS.createIntro),
      signIn,
      createElement('span', 'hero-note', PAGE_TEXTS.privateNote),
    );
    const art = createElement('div', 'card-art');
    art.append(createImage(`${base}${IMAGES.intro}`, PAGE_TEXTS.introAlt));
    const hero = createElement('section', 'hero');
    hero.setAttribute('aria-labelledby', heading.id);
    hero.append(text, art);

    const how = createElement('section', 'page-section');
    how.setAttribute('aria-labelledby', 'how-title');
    const howTitle = createElement('h2', 'section-title', PAGE_TEXTS.howItWorks);
    howTitle.id = 'how-title';
    const steps = createElement('ol', 'steps');
    PAGE_TEXTS.steps.forEach((step, index) => {
      const number = createElement('span', 'step-number', String(index + 1));
      number.setAttribute('aria-hidden', 'true');
      const head = createElement('div', 'step-head');
      head.append(number, createElement('h3', '', step.title));
      const body = createElement('div', 'step-body');
      body.append(head, createElement('p', '', step.text));
      const item = createElement('li', 'step');
      item.append(createImage(`${base}${IMAGES.steps[index] ?? IMAGES.ai}`, step.alt), body);
      steps.append(item);
    });
    how.append(howTitle, steps);

    const view = createElement('div', 'page-view');
    view.append(hero, how);
    return view;
  }
}
