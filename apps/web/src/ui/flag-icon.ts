/** The size of a flag icon of the tab "Music", in CSS pixels (design 2.8). */
const ICON_WIDTH = 21;

const ICON_HEIGHT = 14;

/** The device pixels of an icon for each CSS pixel. */
const ICON_SCALE = 2;

/**
 * Gives a small flag of the built-in flags (design 2.8, 4.5). The icon is empty at first, and it
 * gets its flag when it comes into view: the flag code and its artwork load only then, so the
 * first download holds none of them (design 7.2).
 */
export class FlagIcons {
  readonly #observer: IntersectionObserver;
  readonly #codes = new WeakMap<Element, string>();

  constructor(root: Element) {
    this.#observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            this.#observer.unobserve(entry.target);
            this.#draw(entry.target);
          }
        }
      },
      { root, rootMargin: '200px 0px' },
    );
  }

  /**
   * Makes the icon of a flag.
   *
   * @param code The code of the flag of `country-flags.ts`.
   * @returns The icon, which is decorative: the text beside it names the country.
   */
  create(code: string): HTMLElement {
    const icon = document.createElement('span');
    icon.className = 'flag-icon';
    icon.setAttribute('aria-hidden', 'true');
    this.#codes.set(icon, code);
    this.#observer.observe(icon);
    return icon;
  }

  #draw(icon: Element): void {
    const code = this.#codes.get(icon);
    if (code === undefined) {
      return;
    }
    import('@pawchestra/render/country-flags.ts')
      .then(async ({ drawFlag, loadFlagArt }) => {
        await loadFlagArt([code]);
        const canvas = drawFlag(code, ICON_WIDTH * ICON_SCALE, ICON_HEIGHT * ICON_SCALE, false);
        icon.replaceChildren(canvas);
      })
      .catch(() => {
        // The icon stays empty: the name beside it still names the country.
      });
  }
}
