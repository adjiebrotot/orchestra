import { PAGE_LINKS, pagePath } from '../app/pages.ts';
import type { AppPage } from '../app/pages.ts';
import { SESSION_EVENT } from '@pawchestra/core/contract/api.ts';
import type { SessionChange } from '@pawchestra/core/contract/api.ts';
import { createElement, setAttribute } from './dom.ts';

/** The text of the button that opens the sign-in dialog (design 10.2). */
const SIGN_IN_TEXT = 'Sign in';

/** The actions of the top nav. */
export interface TopNavActions {
  /** A plain click on a link of a page. */
  readonly onPage: (page: AppPage) => void;
  /** A click on "Sign in". The opener gets the focus again when the dialog closes. */
  readonly onSignIn: (opener: HTMLElement) => void;
}

/**
 * The top nav of a build with the server (design 2.3, 2.8): a bar of 56 px across the top of the
 * window. It holds the logo with the link to GitHub at the left, the links "Stage", "Discover",
 * and "Create", and "Share" with the place of the account at the right. The current link has
 * `aria-current="page"` and a gold line at its foot. A plain click shows the page in the app, and
 * a click with a modifier key opens the link as the browser does. "Sign in" shows at the first
 * paint, and the account button of the chunk `library` takes its place when a user is signed in.
 */
export class TopNav {
  /** The `nav` element. */
  readonly element: HTMLElement;
  /** The group at the right: "Share", "Sign in", and the account button of the chunk `library`. */
  readonly account = createElement('div', 'nav-account');
  /** The button "Sign in", which hides while a user is signed in. */
  readonly #signIn = createElement('button', 'nav-sign-in', SIGN_IN_TEXT);
  /** The link of each page. */
  readonly #links = new Map<AppPage, HTMLAnchorElement>();

  /**
   * Creates the nav, and moves the logo of the title into it.
   *
   * @param logo The logo of the title, with the link to GitHub.
   * @param base The base path of the site, with a final `/`.
   * @param actions The actions of a click on a link and on "Sign in".
   */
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
    // The library panel tells each change of the session (design 10.2, 12.6).
    document.addEventListener(SESSION_EVENT, (event) => {
      // SAFETY: the library panel dispatches this event with a `SessionChange` (design 12.6).
      const { signedIn } = (event as CustomEvent<SessionChange>).detail;
      this.#signIn.hidden = signedIn;
    });
    this.element.append(logo, links, this.account);
  }

  /**
   * Adds the button "Share" with its status line at the start of the group at the right (design
   * 2.2).
   *
   * @param share The button and its status line.
   */
  addShare(share: HTMLElement): void {
    this.account.prepend(share);
  }

  /**
   * Marks the link of the page that shows.
   *
   * @param page The page.
   */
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
