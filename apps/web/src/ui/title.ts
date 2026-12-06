import {
  APP_NAME,
  REPOSITORY_LABEL,
  REPOSITORY_TEXT,
  REPOSITORY_URL,
} from '@pawchestra/core/contract/page-title.ts';
import { createElement, setText } from './dom.ts';
import { createIcon, createWordmark } from './icons.ts';

function createLogo(): HTMLElement {
  const logo = createElement('div', 'logo');
  const name = createElement('h1', 'name');
  name.append(createWordmark(APP_NAME));
  logo.append(createIcon('paw'), name);
  return logo;
}

function createRepositoryLink(): HTMLAnchorElement {
  const link = createElement('a', 'github');
  link.href = REPOSITORY_URL;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  link.setAttribute('aria-label', `${REPOSITORY_TEXT}: ${REPOSITORY_LABEL}`);
  link.append(createIcon('github'), createElement('span', '', REPOSITORY_TEXT));
  return link;
}

/** The top-left logo and piece title (design 2.8). */
export class Title {
  readonly element: HTMLElement;
  readonly repositoryLink = createRepositoryLink();
  readonly #logo: HTMLElement;
  readonly #title: HTMLElement;
  readonly #composer: HTMLElement;
  #share: HTMLElement | null = null;
  #hovered = false;

  /**
   * Keeps the static title of `index.html` so that the browser does not paint the title lines of
   * the default demo again (design 2.8, 7.2).
   */
  constructor(page: HTMLElement | null) {
    this.element = page ?? createElement('header', 'title');
    this.element.setAttribute('aria-live', 'polite');
    this.#logo = createLogo();
    this.#logo.append(this.repositoryLink);
    const pageLogo = this.element.querySelector(':scope > .logo');
    if (pageLogo) {
      pageLogo.replaceWith(this.#logo);
    } else {
      this.element.prepend(this.#logo);
    }
    this.#title = this.element.querySelector(':scope > h2') ?? createElement('h2');
    this.#composer = this.element.querySelector(':scope > p') ?? createElement('p');
    if (!this.#title.isConnected || !this.#composer.isConnected) {
      this.element.append(this.#title, this.#composer);
    }
    this.#trackHover(this.repositoryLink);
  }

  get logo(): HTMLElement {
    return this.#logo;
  }

  #trackHover(control: HTMLElement): void {
    control.addEventListener('pointerenter', () => {
      this.#hovered = true;
    });
    control.addEventListener('pointerleave', () => {
      this.#hovered = false;
    });
  }

  addShare(share: HTMLElement): void {
    this.#share = share;
    // The status line reads its own text, so the region of the title does not read it again.
    share.setAttribute('aria-live', 'off');
    this.#trackHover(share);
    this.element.append(share);
  }

  get hovered(): boolean {
    return this.#hovered;
  }

  get focusShown(): boolean {
    return (
      this.repositoryLink.matches(':focus-visible') ||
      this.#share?.querySelector(':focus-visible') != null
    );
  }

  show(title: string, composer: string): void {
    setText(this.#title, title);
    setText(this.#composer, composer);
    this.#composer.hidden = composer === '';
  }
}
