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
  lock: '<rect x="5.5" y="10.5" width="13" height="9" rx="2"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/>',
  globe:
    '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.3 2.5 13.7 0 16M12 4c-2.5 2.3-2.5 13.7 0 16"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M15.5 15.5L20 20"/>',
  flag: '<path d="M6 20V4.5M6 5h11l-2.5 3.5L17 12H6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  versions: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>',
  // The icons of the pages of the top nav (design 2.3): a filled triangle for play, four bars of
  // a level meter for the piece that plays, and an arrow for a link to a page.
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  bars: '<path d="M6 15v4M10 9v10M14 5v14M18 11v8"/>',
  'arrow-right': '<path d="M5 12h14M13 6l6 6-6 6"/>',
} as const;

/**
 * The Google "G" in its standard colors, as the brand rules of Google ask
 * (`assets/google-g/README.md`). Its view box is 18 × 18.
 */
const GOOGLE_G =
  '<path fill="#4285F4" d="M17.64 9.2c0-.637-.057-1.251-.164-1.84H9v3.481h4.844c-.209 1.125-.843 2.078-1.796 2.717v2.258h2.908c1.702-1.567 2.684-3.874 2.684-6.615z"/><path fill="#34A853" d="M9 18c2.43 0 4.467-.806 5.956-2.184l-2.908-2.258c-.806.54-1.837.86-3.048.86-2.344 0-4.328-1.584-5.036-3.711H.957v2.332C2.438 15.983 5.482 18 9 18z"/><path fill="#FBBC05" d="M3.964 10.707A5.41 5.41 0 0 1 3.682 9c0-.593.102-1.17.282-1.707V4.961H.957A8.996 8.996 0 0 0 0 9c0 1.452.348 2.827.957 4.039l3.007-2.332z"/><path fill="#EA4335" d="M9 3.58c1.321 0 2.508.454 3.44 1.345l2.582-2.58C13.463.891 11.426 0 9 0 5.482 0 2.438 2.017.957 4.961L3.964 7.293C4.672 5.166 6.656 3.58 9 3.58z"/>';

/** The name of one icon of the library screens. */
type LibraryIconName = keyof typeof LIBRARY_ICONS;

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
