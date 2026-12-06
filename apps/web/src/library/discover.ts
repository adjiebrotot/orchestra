import { createButton, createElement, setAttribute, setText } from '../ui/dom.ts';
import { DISCOVER } from '@pawchestra/core/contract/api.ts';
import type { DiscoverPiece } from '@pawchestra/core/contract/api.ts';
import { listDiscover } from './client.ts';
import { textButton } from './dialogs.ts';
import type { LibraryHost } from './host.ts';
import { libraryIcon } from './icons.ts';
import { Menu } from './menu.ts';
import { StatusLine } from './status-line.ts';
import { DISCOVER_TEXTS, LIBRARY_TEXTS, moreText, noMatchText, sharedText } from './texts.ts';

/** In milliseconds. */
const SEARCH_DELAY_MS = 250;

type DiscoverState = 'idle' | 'loading' | 'ready' | 'failed';

interface DiscoverActions {
  /** Returns false if the piece is not public now, so the list loads again. */
  readonly play: (piece: DiscoverPiece) => Promise<boolean>;
  readonly copyLink: (piece: DiscoverPiece) => void;
  readonly report: (piece: DiscoverPiece, opener: HTMLElement) => void;
  readonly canReport: (piece: DiscoverPiece) => boolean;
}

/** The community list "Discover" (design 10.2). */
export class DiscoverPanel {
  readonly element: HTMLElement;
  readonly status = new StatusLine();
  /** The search field with its icon, which the page "Discover" puts into its header (design 2.3). */
  readonly search: HTMLElement;
  readonly #host: LibraryHost;
  readonly #actions: DiscoverActions;
  readonly searchInput: HTMLInputElement;
  readonly #notice: HTMLElement;
  readonly #noticeText: HTMLElement;
  readonly #noticeHelp: HTMLElement;
  readonly #retry: HTMLButtonElement;
  readonly #list: HTMLUListElement;
  readonly #more: HTMLButtonElement;
  readonly #menu: Menu;
  readonly #reportItem: HTMLButtonElement;
  readonly #rows = new Map<string, HTMLLIElement>();
  #state: DiscoverState = 'idle';
  #pieces: DiscoverPiece[] = [];
  #query = '';
  #next: string | null = null;
  #stale = false;
  /** The number of the last request, so that an older answer does not replace a newer one. */
  #request = 0;
  #searchTimer: ReturnType<typeof setTimeout> | undefined;
  #menuPiece: DiscoverPiece | null = null;
  #current: string | null = null;
  #takesMeter = false;

  constructor(host: LibraryHost, actions: DiscoverActions) {
    this.#host = host;
    this.#actions = actions;
    this.element = createElement('div', 'library discover');

    const search = createElement('div', 'search');
    this.search = search;
    this.searchInput = createElement('input', 'text-input');
    this.searchInput.type = 'search';
    this.searchInput.maxLength = DISCOVER.queryChars;
    this.searchInput.placeholder = DISCOVER_TEXTS.search;
    this.searchInput.setAttribute('aria-label', DISCOVER_TEXTS.search);
    this.searchInput.autocomplete = 'off';
    this.searchInput.addEventListener('input', () => {
      clearTimeout(this.#searchTimer);
      this.#searchTimer = setTimeout(() => {
        this.#load(false, false).catch(reportError);
      }, SEARCH_DELAY_MS);
    });
    this.searchInput.addEventListener('keydown', (event) => {
      // The page does not get the keys of the text field. Escape clears a search text first.
      event.stopPropagation();
      if (event.key === 'Escape' && this.searchInput.value) {
        event.preventDefault();
        this.searchInput.value = '';
        this.#load(false, false).catch(reportError);
      }
    });
    search.append(libraryIcon('search'), this.searchInput);

    this.#notice = createElement('div', 'empty');
    this.#noticeText = createElement('p', 'strong');
    this.#noticeText.setAttribute('role', 'status');
    this.#noticeHelp = createElement('p', '');
    this.#retry = textButton('button-line', LIBRARY_TEXTS.tryAgain);
    this.#retry.addEventListener('click', () => {
      this.#load(false, true).catch(reportError);
    });
    this.#notice.append(libraryIcon('globe'), this.#noticeText, this.#noticeHelp, this.#retry);

    this.#list = createElement('ul', 'list');
    this.#list.setAttribute('aria-label', 'Discover');
    this.#more = textButton('button-line', DISCOVER_TEXTS.showMore);
    this.#more.addEventListener('click', () => {
      this.#load(true, false).catch(reportError);
    });
    const moreRow = createElement('div', 'more-row');
    moreRow.append(this.#more);
    const scroll = createElement('div', 'scroll');
    scroll.append(this.#list, moreRow);

    this.element.append(search, this.#notice, scroll, this.status.element);

    this.#menu = new Menu('');
    this.#menu.addItem(
      LIBRARY_TEXTS.copyLink,
      () => {
        if (this.#menuPiece) {
          actions.copyLink(this.#menuPiece);
        }
      },
      libraryIcon('link'),
    );
    this.#reportItem = this.#menu.addItem(
      DISCOVER_TEXTS.report,
      () => {
        const piece = this.#menuPiece;
        const opener = piece ? this.#rows.get(piece.id)?.querySelector<HTMLElement>('.more') : null;
        if (piece && opener) {
          actions.report(piece, opener);
        }
      },
      libraryIcon('flag'),
    );
    this.#render();
  }

  has(id: string): boolean {
    return this.#rows.has(id);
  }

  show(): void {
    if (this.#state === 'idle' || this.#state === 'failed' || this.#stale) {
      this.#load(false, this.#stale).catch(reportError);
    }
  }

  markStale(): void {
    this.#stale = true;
  }

  showCurrent(id: string | null, takesMeter: boolean): void {
    this.#current = id;
    this.#takesMeter = takesMeter;
    for (const [rowId, item] of this.#rows) {
      const row = item.querySelector<HTMLElement>('.demo');
      if (row) {
        setAttribute(row, 'aria-current', String(rowId === id));
      }
    }
    if (id !== null && takesMeter) {
      this.#rows.get(id)?.querySelector('.length')?.before(this.#host.meter);
    }
  }

  async #load(more: boolean, fresh: boolean): Promise<void> {
    const request = ++this.#request;
    const query = this.searchInput.value.trim();
    const before = more ? this.#next : null;
    if (!more) {
      this.#state = 'loading';
      this.#render();
    }
    this.#more.disabled = true;
    const page = await listDiscover(query, before, fresh).catch((error: Error) => {
      console.error(error);
      return null;
    });
    if (request !== this.#request) {
      return;
    }
    this.#more.disabled = false;
    if (!page) {
      // A failed "Show more" keeps the rows, and the button loads again.
      if (more) {
        this.status.show(DISCOVER_TEXTS.loadFailed);
        return;
      }
      this.#state = 'failed';
      this.#render();
      return;
    }
    this.#stale = false;
    this.#state = 'ready';
    this.#query = query;
    this.#pieces = more ? [...this.#pieces, ...page.pieces] : page.pieces;
    this.#next = page.next;
    this.#render();
  }

  #render(): void {
    const ready = this.#state === 'ready';
    const items: HTMLLIElement[] = [];
    this.#rows.clear();
    if (ready) {
      // The piece of a link is the first row when the list does not hold it: a public piece that
      // its owner did not list, or a piece of a later page. A search shows only its results.
      const linked = this.#host.linkedPiece;
      const held = linked !== null && this.#pieces.some((piece) => piece.id === linked.id);
      const first = linked && !held && !this.#query ? [linked] : [];
      for (const piece of [...first, ...this.#pieces]) {
        const item = this.#createRow(piece);
        this.#rows.set(piece.id, item);
        items.push(item);
      }
    }
    this.#list.replaceChildren(...items);
    this.#list.hidden = items.length === 0;
    this.#more.hidden = !ready || this.#next === null;

    let text = '';
    let help = '';
    if (this.#state === 'loading') {
      text = DISCOVER_TEXTS.loading;
    } else if (this.#state === 'failed') {
      text = DISCOVER_TEXTS.loadFailed;
    } else if (ready && items.length === 0) {
      text = this.#query ? noMatchText(this.#query) : DISCOVER_TEXTS.empty;
      help = this.#query ? '' : DISCOVER_TEXTS.emptyHelp;
    }
    this.#notice.hidden = text === '';
    setText(this.#noticeText, text);
    setText(this.#noticeHelp, help);
    this.#noticeHelp.hidden = help === '';
    this.#retry.hidden = this.#state !== 'failed';
    this.showCurrent(this.#current, this.#takesMeter);
  }

  #createRow(piece: DiscoverPiece): HTMLLIElement {
    const { tools } = this.#host;
    const item = createElement('li', 'library-row');
    const line = sharedText(piece.composer, piece.sharedBy);
    const spoken = tools.spokenTime(piece.durationSec);
    const label = line ? `${piece.title}, ${line}, ${spoken}` : `${piece.title}, ${spoken}`;
    const row = createButton('demo', label);
    // A row with the focus gives Space to the page, as a row of the demo list does (design 2.4).
    row.dataset['focusKind'] = 'page';
    row.append(
      createElement('span', 'name', piece.title),
      createElement('small', '', line),
      createElement('span', 'length', tools.clockText(piece.durationSec)),
    );
    row.addEventListener('click', () => {
      this.#actions
        .play(piece)
        .then((shown) => {
          if (!shown) {
            this.status.show(DISCOVER_TEXTS.gone);
            return this.#load(false, true);
          }
          return undefined;
        })
        .catch(reportError);
    });
    const more = createButton('more', moreText(piece.title));
    more.append(libraryIcon('more', 'fill'));
    more.setAttribute('aria-haspopup', 'menu');
    more.setAttribute('aria-expanded', 'false');
    more.addEventListener('click', () => {
      if (this.#menu.open && this.#menuPiece?.id === piece.id) {
        this.#menu.close(true);
        return;
      }
      this.#menuPiece = piece;
      this.#reportItem.hidden = !this.#actions.canReport(piece);
      this.#menu.element.setAttribute('aria-label', moreText(piece.title));
      this.#menu.show(more);
    });
    item.append(row, more);
    return item;
  }
}
