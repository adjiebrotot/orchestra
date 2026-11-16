/** The namespace of SVG elements. */
const SVG_NS = 'http://www.w3.org/2000/svg';

/**
 * The inner SVG markup of each icon of the library screens (design 10.2), from the prototype
 * `docs/prototype/library.html`. They follow the icon rules of 2.8: a view box of 24 × 24, a stroke
 * width of 1.75, and `currentColor`. The icons of the first download stay in `ui/icons.ts`.
 */
const LIBRARY_ICONS = {
  upload: '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M5 19h14"/>',
  share: '<path d="M12 15V4M8 8l4-4 4 4M6 12v7h12v-7"/>',
  rename: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19h14"/>',
  delete: '<path d="M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7"/>',
  more: '<circle cx="6" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="18" cy="12" r="1.6"/>',
  'chevron-down': '<path d="M6 9.5l6 6 6-6"/>',
  'chevron-left': '<path d="M14.5 6l-6 6 6 6"/>',
  'chevron-right': '<path d="M9.5 6l6 6-6 6"/>',
  undo: '<path d="M8 5L4 9l4 4"/><path d="M4 9h10a5 5 0 0 1 0 10h-3"/>',
  redo: '<path d="M16 5l4 4-4 4"/><path d="M20 9H10a5 5 0 0 0 0 10h3"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="M13.5 6.5l4 4"/>',
  sparkle:
    '<path d="M12 3c.9 4.4 3.1 6.6 7.5 7.5-4.4.9-6.6 3.1-7.5 7.5-.9-4.4-3.1-6.6-7.5-7.5C8.9 9.6 11.1 7.4 12 3z"/>',
} as const;

/**
 * The Google "G" in its standard colors, as the brand rules of Google ask
 * (`assets/google-g/README.md`). Its view box is 18 × 18.
 */
const GOOGLE_G =
  '<path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"/><path fill="#FBBC05" d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.961L3.964 7.293C4.672 5.166 6.656 3.58 9 3.58z"/>';

/** The name of one icon of the library screens. */
export type LibraryIconName = keyof typeof LIBRARY_ICONS;

/**
 * Creates an SVG element that a screen reader skips.
 *
 * @param viewBox The view box.
 * @param markup The inner markup.
 * @param className The class, or '' for none.
 * @returns The SVG element.
 */
function createSvg(viewBox: string, markup: string, className: string): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg');
  svg.setAttribute('viewBox', viewBox);
  svg.setAttribute('aria-hidden', 'true');
  if (className) {
    svg.setAttribute('class', className);
  }
  svg.innerHTML = markup;
  return svg;
}

/**
 * Creates an icon of the library screens.
 *
 * @param name The icon.
 * @param className The class, or '' for none.
 * @returns The SVG element.
 */
export function libraryIcon(name: LibraryIconName, className = ''): SVGSVGElement {
  return createSvg('0 0 24 24', LIBRARY_ICONS[name], className);
}

/**
 * Creates the Google "G" of the sign-in button (design 10.2).
 *
 * @returns The SVG element.
 */
export function googleMark(): SVGSVGElement {
  return createSvg('0 0 18 18', GOOGLE_G, 'google');
}
