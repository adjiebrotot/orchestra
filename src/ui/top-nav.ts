import { PAGE_LINKS, pagePath } from '../app/pages.ts';
import type { AppPage } from '../app/pages.ts';
import { createElement, setAttribute } from './dom.ts';

/**
 * The top nav of a build with the server (design 2.3, 2.8): a bar of 56 px across the top of the
 * window. It holds the logo with the link to GitHub at the left, the links "Stage", "Discover",
 * and "Create", and "Share" with the place of the account at the right. The current link has
 * `aria-current="page"` and a gold line at its foot. A plain click shows the page in the app, and
 * a click with a modifier key opens the link as the browser does.
 */
export class TopNav {
  /** The `nav` element. */
  readonly element: HTMLElement;
  /** The place of the account button or of "Sign in", which the chunk `library` fills. */
  readonly account = createElement('div', 'nav-account');
  /** The link of each page. */
  readonly #links = new Map<AppPage, HTMLAnchorElement>();

  /**
   * Creates the nav, and moves the logo of the title into it.
   *
   * @param logo The logo of the title, with the link to GitHub.
   * @param base The base path of the site, with a final `/`.
   * @param onPage The action of a plain click on a link.
   */
  constructor(logo: HTMLElement, base: string, onPage: (page: AppPage) => void) {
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
        onPage(page);
      });
      this.#links.set(page, link);
      links.append(link);
    }
    this.element.append(logo, links, this.account);
  }

  /**
   * Adds the button "Share" with its status line before the place of the account (design 2.2).
   *
   * @param share The button and its status line.
   */
  addShare(share: HTMLElement): void {
    this.account.before(share);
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
