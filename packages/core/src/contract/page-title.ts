import { DEFAULT_DEMO, demoInfo } from './demos.ts';
import type { TitleLines } from './file-title.ts';

/** The name of the app, at the end of the title of the page (design 2.8). */
export const APP_NAME = 'Orchestra';

/**
 * The canonical URL of the start page on the main host (design 7.4). Each build names it.
 */
export const SITE_URL = 'https://orchestra.adjiebrotots.com/';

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
  alt: 'An orchestra of animals on a wooden stage. A bear conducts them.',
};

/** At most 155 characters. */
export const SITE_DESCRIPTION =
  'An orchestra of animals plays classical music on a 3D stage in your browser. Open a MIDI file, direct the camera, and render the film to MP4.';

/** The repository of the app on GitHub, which the site pages link to (design 7.4). */
export const REPOSITORY_URL = 'https://github.com/adjiebrotot/orchestra';

/** The accessible name and the tooltip of a link to the repository (design 2.8). */
export const REPOSITORY_LABEL = 'Orchestra on GitHub';

/**
 * The visible text of a link to the repository (design 2.8). The fork shows no such link in the
 * title; the measure tools keep the name.
 */
export const REPOSITORY_TEXT = 'Open source';

/**
 * Gives the title of the page for the current piece (design 2.8, 7.4). The default demo keeps
 * {@link SITE_TITLE}. When `demo` is false, `lines.composer` is a file name, which the title
 * leaves out.
 */
export function pageTitle(lines: TitleLines, demo: boolean): string {
  const start = DEFAULT_DEMO === null ? null : demoInfo(DEFAULT_DEMO);
  if (demo && start && lines.title === start.title && lines.composer === start.composer) {
    return SITE_TITLE;
  }

  const piece = demo && lines.composer ? `${lines.title}, ${lines.composer}` : lines.title;
  return `${piece} · ${APP_NAME}`;
}
