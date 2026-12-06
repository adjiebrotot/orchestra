import {
  AUTHOR_LINK,
  AUTHOR_TEXT,
  COPYRIGHT_TEXT,
  HALL_REVERB_CREDITS,
  LICENSES_TEXT,
  NOW_PLAYING_LABEL,
  OTHER_PIECES_LABEL,
  SOUNDS_LABEL,
  SOUND_CREDITS,
  creditTexts,
} from '../app/credits.ts';
import type { PieceCredit, SoundCredit } from '../app/credits.ts';
import type { CreditLink, DemoId } from '@pawchestra/core/contract/demos.ts';
import { createElement } from './dom.ts';
import { createIcon } from './icons.ts';

/** The content of the credits dialog (design 2.8, 7.3, 8.1). */
export class Credits {
  readonly element: HTMLElement;
  readonly #nowPlaying: HTMLElement;
  readonly #current: HTMLElement;
  readonly #otherPieces: HTMLUListElement;

  constructor(licensesHref: string) {
    this.element = createElement('div', 'credits');

    const card = createElement('div', 'credits-card');
    const name = createElement('p', 'credits-author');
    name.append(newTabLink(AUTHOR_LINK.text, AUTHOR_LINK.href));
    card.append(
      createElement('p', 'credits-app', 'Pawchestra'),
      createElement('p', 'credits-role', AUTHOR_TEXT),
      name,
    );

    this.#current = createElement('div', 'piece now');
    this.#nowPlaying = creditGroup(NOW_PLAYING_LABEL, this.#current);

    const sounds = createElement('dl', 'credit-rows');
    sounds.append(...[...SOUND_CREDITS, ...HALL_REVERB_CREDITS].map(soundRow));

    this.#otherPieces = createElement('ul', 'pieces');
    this.#otherPieces.setAttribute('aria-label', OTHER_PIECES_LABEL);

    const end = createElement('div', 'credits-end');
    const licenses = createElement('p');
    licenses.append(newTabLink(LICENSES_TEXT, licensesHref));
    end.append(createIcon('paw'), createElement('p', '', COPYRIGHT_TEXT), licenses);

    this.element.append(
      card,
      this.#nowPlaying,
      creditGroup(SOUNDS_LABEL, sounds),
      creditGroup(OTHER_PIECES_LABEL, this.#otherPieces),
      end,
    );
    this.show(null);
  }

  show(current: DemoId | null): void {
    const texts = creditTexts(current);
    this.#nowPlaying.hidden = texts.current === null;
    if (texts.current) {
      fillPiece(this.#current, texts.current);
    }
    this.#otherPieces.replaceChildren(
      ...texts.otherDemos.map((piece) => fillPiece(createElement('li', 'piece'), piece)),
    );
  }
}

function creditGroup(label: string, content: HTMLElement): HTMLElement {
  const group = createElement('section', 'credits-group');
  group.append(createElement('h3', '', label), content);
  return group;
}

function fillPiece<T extends HTMLElement>(element: T, piece: PieceCredit): T {
  const source = createElement('small', '', piece.credit);
  if (piece.links) {
    appendLinks(source, piece.links);
  }
  element.replaceChildren(
    createElement('span', 'piece-title', piece.title),
    createElement('span', 'piece-composer', piece.composer),
    source,
  );
  return element;
}

function soundRow(credit: SoundCredit): HTMLDivElement {
  const row = createElement('div', 'credit-row');
  const line = createElement('dd', '', credit.credit);
  appendLinks(line, credit.links);
  row.append(createElement('dt', '', credit.title), line);
  return row;
}

function appendLinks(line: HTMLElement, links: readonly CreditLink[]): void {
  line.append(' ');
  links.forEach((link, index) => {
    line.append(index > 0 ? ', ' : '', newTabLink(link.text, link.href));
  });
  line.append('.');
}

function newTabLink(text: string, href: string): HTMLAnchorElement {
  const link = createElement('a', '', text);
  link.href = href;
  link.target = '_blank';
  link.rel = 'noopener';
  return link;
}
