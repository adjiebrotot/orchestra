import { PAGE_LINKS, pagePath } from '../app/pages.ts';
import type { AppPage } from '../app/pages.ts';
import { SESSION_EVENT } from '@pawchestra/core/contract/api.ts';
import type { SessionChange } from '@pawchestra/core/contract/api.ts';
import { createElement, setAttribute } from './dom.ts';

const SIGN_IN_TEXT = 'Sign in';

export interface TopNavActions {
  readonly onPage: (page: AppPage) => void;
  readonly onSignIn: (opener: HTMLElement) => void;
}

/** The top nav bar of a build with the server (design 2.3, 2.8). */
export class TopNav {
  readonly element: HTMLElement;
  readonly account = createElement('div', 'nav-account');
  readonly #signIn = createElement('button', 'nav-sign-in', SIGN_IN_TEXT);
  readonly #links = new Map<AppPage, HTMLAnchorElement>();

  constructor(logo: HTMLElement, base: string, actions: TopNavActions) {
    this.element = createElement('nav', 'top-nav');
    this.element.setAttribute('aria-label', 'Main');
    const links = createElement('div', 'nav-links');
    for (const { page, text } of PAGE_LINKS) {
      const link = createElement('a', 'nav-link', text);
      link.href = page === 'stage' ? base : pagePath(page, base);
      link.addEventListener('click', (event) => {
        if (
          event.button !== 0 ||
          event.metaKey ||
          event.ctrlKey ||
          event.shiftKey ||
          event.altKey
        ) {
          return;
        }
        event.preventDefault();
        actions.onPage(page);
      });
      this.#links.set(page, link);
      links.append(link);
    }
    this.#signIn.type = 'button';
    this.#signIn.setAttribute('aria-haspopup', 'dialog');
    this.#signIn.addEventListener('click', () => {
      actions.onSignIn(this.#signIn);
    });
    this.account.append(this.#signIn);
    document.addEventListener(SESSION_EVENT, (event) => {
      // SAFETY: the library panel dispatches this event with a `SessionChange` (design 12.6).
      const { signedIn } = (event as CustomEvent<SessionChange>).detail;
      this.#signIn.hidden = signedIn;
    });
    this.element.append(logo, links, this.account);
  }

  addShare(share: HTMLElement): void {
    this.account.prepend(share);
  }

  show(page: AppPage): void {
    for (const [id, link] of this.#links) {
      if (id === page) {
        setAttribute(link, 'aria-current', 'page');
      } else {
        link.removeAttribute('aria-current');
      }
    }
  }
}
