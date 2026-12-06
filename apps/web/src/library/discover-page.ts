import { createButton, createElement, setAttribute } from '../ui/dom.ts';
import type { DiscoverPanel } from './discover.ts';
import type { LibraryHost, PageDemo } from './host.ts';
import { libraryIcon } from './icons.ts';
import { PAGE_TEXTS, pieceCountText } from './texts.ts';

const IMAGES = {
  featured: 'pages/orchestra-wide.webp',
  make: 'pages/rabbit.webp',
} as const;

interface ClassicRow {
  readonly demo: PageDemo;
  readonly item: HTMLLIElement;
  readonly button: HTMLButtonElement;
}

interface PageSection {
  readonly section: HTMLElement;
  readonly note: HTMLElement;
}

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

function createImage(src: string, alt: string, className: string): HTMLImageElement {
  const image = createElement('img', className);
  image.src = src;
  image.alt = alt;
  image.loading = 'lazy';
  image.decoding = 'async';
  return image;
}

/** The page "Discover" of the top nav (design 2.3, 10.2). */
export class DiscoverPage {
  readonly element: HTMLElement;
  readonly #host: LibraryHost;
  readonly #rows: readonly ClassicRow[];
  readonly #classics: HTMLUListElement;
  readonly #noClassic: HTMLElement;
  readonly #count: HTMLElement;
  readonly #search: HTMLInputElement;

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
