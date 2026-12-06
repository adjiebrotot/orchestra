import { DEFAULT_DEMO, DEMOS } from './demos.ts';
import type { TitleLines } from './file-title.ts';

/** Design 2.8. */
export const APP_NAME = 'Pawchestra';

/**
 * The canonical URL of the start page on the main host (design 7.4). Each build names it, also
 * the build for GitHub Pages.
 */
export const SITE_URL = 'https://www.pawchestra.com/';

/** The title of the start page, kept while the default demo shows (design 7.4). */
export const SITE_TITLE = `${APP_NAME}: 3D animal orchestra MIDI player in the browser`;

interface ShareImage {
  /** From the root of the site. */
  readonly path: string;
  /** In pixels: a large card of Open Graph. */
  readonly width: number;
  /** In pixels. */
  readonly height: number;
  readonly alt: string;
}

/** The share image of the start page, which `pnpm share-image` writes (design 7.4). */
export const SHARE_IMAGE: ShareImage = {
  path: 'share.jpg',
  width: 1200,
  height: 630,
  alt: 'The Pawchestra logo and the line "A web-based MIDI player with an animal orchestra." above an orchestra of animals on a wooden stage. A bear conducts them, and the view is from above and behind the bear.',
};

/** At most 155 characters. */
export const SITE_DESCRIPTION =
  'An orchestra of animals plays classical music on a 3D stage in your browser. Play a demo by Bach, Mozart, or Beethoven, or open a MIDI file.';

/** Design 2.8. */
export const REPOSITORY_URL = 'https://github.com/qiao/pawchestra';

/** The accessible name and the tooltip of the link to the repository (design 2.8). */
export const REPOSITORY_LABEL = 'Pawchestra on GitHub';

/**
 * The visible text of the link to the repository (design 2.8). The accessible name of the link
 * starts with it, so that a voice command with the visible text finds the link.
 */
export const REPOSITORY_TEXT = 'Open source';

/**
 * Gives the title of the page for the current piece (design 2.8, 7.4). The default demo keeps
 * {@link SITE_TITLE}. When `demo` is false, `lines.composer` is a file name, which the title
 * leaves out.
 */
export function pageTitle(lines: TitleLines, demo: boolean): string {
  const start = DEMOS[DEFAULT_DEMO];
  if (demo && lines.title === start.title && lines.composer === start.composer) {
    return SITE_TITLE;
  }

  const piece = demo && lines.composer ? `${lines.title}, ${lines.composer}` : lines.title;
  return `${piece} · ${APP_NAME}`;
}
