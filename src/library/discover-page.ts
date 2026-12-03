import { createButton, createElement, setAttribute } from '../ui/dom.ts';
import type { DiscoverPanel } from './discover.ts';
import type { LibraryHost, PageDemo } from './host.ts';
import { libraryIcon } from './icons.ts';
import { PAGE_TEXTS, pieceCountText } from './texts.ts';

/** The images of the page, below the base path of the site (design 2.3). */
const IMAGES = {
  featured: 'pages/orchestra-wide.webp',
  make: 'pages/rabbit.webp',
} as const;

/** The row of one classic. */
interface ClassicRow {
  /** The demo of the row. */
  readonly demo: PageDemo;
  /** The list item. */
  readonly item: HTMLLIElement;
  /** The button of the row, which plays the demo. */
  readonly button: HTMLButtonElement;
}

/** A section of a page with its head line. */
interface PageSection {
  /** The section. */
  readonly section: HTMLElement;
  /** The dim note after the heading, such as the count of the classics. */
  readonly note: HTMLElement;
}

/**
 * Creates a section of the page with its head line: a heading and a dim note after it.
 *
 * @param id The id of the heading, which labels the section.
 * @param heading The text of the heading.
 * @param note The dim note after the heading.
 * @returns The section and the element of the note.
 */
function createSection(id: string, heading: string, note: string): PageSection {
  const section = createElement('section', 'page-section');
  section.setAttribute('aria-labelledby', id);
  const title = createElement('h2', 'section-title', heading);
  title.id = id;
  const noteElement = createElement('span', 'section-note', note);
  const head = createElement('div', 'section-head');
  head.append(title, noteElement);
  section.append(head);
  return { section, note: noteElement };
}

/**
 * Creates an image of the page that loads only when it comes near the view, with no text for a
 * screen reader when the text is empty.
 *
 * @param src The URL of the image.
 * @param alt The text of the image.
 * @param className The class of the image.
 * @returns The image.
 */
function createImage(src: string, alt: string, className: string): HTMLImageElement {
  const image = createElement('img', className);
  image.src = src;
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

/**
 * The page "Discover" of the top nav (design 2.3, 10.2): a full-width page with the heading and
 * the search field, a featured demo with a large render of the stage, the classics (the demos) in
 * two columns, the list "Discover" of the community, a band that leads to "Create", and a footer.
 * The search field filters the classics on the page and searches the community on the server.
 * Each row plays its piece on the stage.
 */
export class DiscoverPage {
  /** The content of the page, for the element `main` of the page. */
  readonly element: HTMLElement;
  /** The parts of the app that the library uses: the demos, the stage, and the pages. */
  readonly #host: LibraryHost;
  /** The rows of the classics. */
  readonly #rows: readonly ClassicRow[];
  /** The list of the classics. */
  readonly #classics: HTMLUListElement;
  /** The line that tells that no classic has the search text. */
  readonly #noClassic: HTMLElement;
  /** The count of the classics. */
  readonly #count: HTMLElement;
  /** The search field of the community list. */
  readonly #search: HTMLInputElement;

  /**
   * Creates the page.
   *
   * @param host The parts of the app that the library uses.
   * @param discover The list "Discover" of the community.
   */
  constructor(host: LibraryHost, discover: DiscoverPanel) {
    this.#host = host;
    this.#search = discover.searchInput;
    const { pages } = host;
    this.element = createElement('div', 'page-body discover-page');

    const heading = createElement('h1', 'page-title', PAGE_TEXTS.discover);
    heading.id = 'discover-title';
    const lead = createElement('p', 'page-lead', PAGE_TEXTS.discoverLead);
    const intro = createElement('div', 'page-intro');
    intro.append(heading, lead);
    const head = createElement('div', 'page-head');
    head.append(intro, discover.search);

    const featured = this.#createFeatured();

    const classics = createSection('classics-title', PAGE_TEXTS.classics, '');
    this.#count = classics.note;
    this.#classics = createElement('ul', 'page-panel classics');
    this.#classics.setAttribute('aria-labelledby', 'classics-title');
    this.#rows = pages.demos.map((demo) => this.#createRow(demo));
    this.#classics.append(...this.#rows.map((row) => row.item));
    this.#noClassic = createElement('p', 'no-match', PAGE_TEXTS.noClassic);
    this.#noClassic.hidden = true;
    classics.section.append(this.#classics, this.#noClassic);

    const community = createSection(
      'community-title',
      PAGE_TEXTS.community,
      PAGE_TEXTS.communityNote,
    );
    discover.element.classList.add('page-panel');
    community.section.append(discover.element);

    this.element.append(
      head,
      featured,
      classics.section,
      community.section,
      this.#createMakeBand(),
      this.#createFooter(),
    );

    // The search field of the community also filters the classics. Escape clears it with no
    // input event, so the key also filters.
    const filter = (): void => {
      this.#filter();
    };
    this.#search.addEventListener('input', filter);
    this.#search.addEventListener('keyup', filter);
    this.#filter();
  }

  /**
   * Marks the row of the demo on the stage. The page calls it at each show.
   */
  show(): void {
    const current = this.#host.pages.currentDemo;
    for (const { demo, item, button } of this.#rows) {
      const now = demo.id === current;
      item.classList.toggle('is-current', now);
      if (now) {
        setAttribute(button, 'aria-current', 'true');
      } else {
        button.removeAttribute('aria-current');
      }
    }
  }

  /**
   * Creates the featured card: a large render of the stage, masked at its left so that the text
   * stands on the dark page, and the button "Play on the stage".
   *
   * @returns The card.
   */
  #createFeatured(): HTMLElement {
    const { pages, tools } = this.#host;
    const demo = pages.demos.find((item) => item.id === pages.featured);
    const card = createElement('section', 'featured');
    card.setAttribute('aria-labelledby', 'featured-title');
    if (!demo) {
      card.hidden = true;
      return card;
    }
    const title = createElement('h2', 'featured-title', demo.title);
    title.id = 'featured-title';
    const byline = createElement('p', 'featured-by', demo.composer);
    byline.append(createElement('span', '', ` · ${tools.clockText(demo.lengthSec)}`));
    const play = createButton('button-gold', '');
    play.append(libraryIcon('play', 'fill'), PAGE_TEXTS.playOnStage);
    play.addEventListener('click', () => {
      pages.playDemo(demo.id);
    });
    const text = createElement('div', 'featured-text');
    text.append(
      createElement('span', 'eyebrow', PAGE_TEXTS.featured),
      title,
      byline,
      createElement('p', 'featured-line', PAGE_TEXTS.featuredLine),
      play,
    );
    card.append(
      createImage(`${pages.base}${IMAGES.featured}`, PAGE_TEXTS.featuredAlt, 'featured-image'),
      text,
    );
    return card;
  }

  /**
   * Creates the row of a classic: a round play mark, the title and the composer, and the length.
   * The row of the demo on the stage shows four bars in place of the play mark.
   *
   * @param demo The demo.
   * @returns The row.
   */
  #createRow(demo: PageDemo): ClassicRow {
    const { pages, tools } = this.#host;
    const label = `${demo.title}, ${demo.composer}, ${tools.spokenTime(demo.lengthSec)}`;
    const button = createButton('classic', label);
    // A row with the focus gives Space to the page, as a row of the demo list does (design 2.4).
    button.dataset['focusKind'] = 'page';
    const mark = createElement('span', 'play-mark');
    mark.append(libraryIcon('play', 'fill play-icon'), libraryIcon('bars', 'bars-icon'));
    const text = createElement('span', 'classic-text');
    text.append(
      createElement('span', 'name', demo.title),
      createElement('small', '', demo.composer),
    );
    button.append(mark, text, createElement('span', 'length', tools.clockText(demo.lengthSec)));
    button.addEventListener('click', () => {
      pages.playDemo(demo.id);
    });
    const item = createElement('li', '');
    item.append(button);
    return { demo, item, button };
  }

  /**
   * Creates the band that leads to the page "Create", with a render of the strings.
   *
   * @returns The band.
   */
  #createMakeBand(): HTMLElement {
    const { pages } = this.#host;
    const band = createElement('section', 'page-band');
    band.setAttribute('aria-labelledby', 'make-title');
    const title = createElement('h2', 'band-title', PAGE_TEXTS.makeHeading);
    title.id = 'make-title';
    const link = createElement('a', 'button-outline', PAGE_TEXTS.goToCreate);
    link.href = `${pages.base}create`;
    link.append(libraryIcon('arrow-right'));
    link.addEventListener('click', (event) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      pages.showPage('create');
    });
    const text = createElement('div', 'band-text');
    text.append(title, createElement('p', '', PAGE_TEXTS.makeText), link);
    const art = createElement('div', 'band-art');
    art.append(createImage(`${pages.base}${IMAGES.make}`, PAGE_TEXTS.makeAlt, ''));
    band.append(text, art);
    return band;
  }

  /**
   * Creates the footer: the line of the app, and the links "Open source", "Credits", and
   * "Privacy".
   *
   * @returns The footer.
   */
  #createFooter(): HTMLElement {
    const { pages } = this.#host;
    const source = createElement('a', '', PAGE_TEXTS.openSource);
    source.href = pages.repositoryUrl;
    source.target = '_blank';
    source.rel = 'noopener noreferrer';
    const credits = createButton('', '');
    credits.textContent = PAGE_TEXTS.credits;
    credits.setAttribute('aria-haspopup', 'dialog');
    credits.addEventListener('click', () => {
      pages.openCredits(credits);
    });
    const privacy = createElement('a', '', PAGE_TEXTS.privacy);
    privacy.href = `${pages.base}privacy`;
    const links = createElement('nav', 'footer-links');
    links.setAttribute('aria-label', 'Footer');
    links.append(source, credits, privacy);
    const footer = createElement('footer', 'page-footer');
    footer.append(createElement('span', '', PAGE_TEXTS.footer), links);
    return footer;
  }

  /** Shows only the classics whose title or composer holds the search text. */
  #filter(): void {
    const query = this.#search.value.trim().toLowerCase();
    let shown = 0;
    for (const { demo, item } of this.#rows) {
      const match = !query || `${demo.title}\n${demo.composer}`.toLowerCase().includes(query);
      item.hidden = !match;
      shown += match ? 1 : 0;
    }
    this.#classics.hidden = shown === 0;
    this.#noClassic.hidden = shown > 0;
    this.#count.textContent = pieceCountText(shown);
  }
}
