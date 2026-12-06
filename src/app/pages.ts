import { APP_NAME } from '@pawchestra/core/contract/page-title.ts';

/**
 * A view of the app (design 2.3): the stage, or a full-width page of the top nav. Only a build with
 * the server has the pages "Discover" and "Create".
 */
export type AppPage = 'stage' | 'discover' | 'create';

/** A link of the top nav (design 2.3). */
export interface PageLink {
  /** The view of the link. */
  readonly page: AppPage;
  /** The text of the link. */
  readonly text: string;
}

/** The links of the top nav, in order (design 2.3). */
export const PAGE_LINKS: readonly PageLink[] = [
  { page: 'stage', text: 'Stage' },
  { page: 'discover', text: 'Discover' },
  { page: 'create', text: 'Create' },
];

/** The path of each page after the base path of the site, with no slash at the start. */
const PAGE_PATHS = {
  discover: 'discover',
  create: 'create',
} as const satisfies Readonly<Record<Exclude<AppPage, 'stage'>, string>>;

/**
 * Gives the page of a path (design 2.3, 10.3): `/discover` and `/create`, with or without a final
 * slash. Each other path shows the stage. A build with no server has no pages.
 *
 * @param path The path of the URL, `location.pathname`.
 * @param base The base path of the site, with a final `/`.
 * @param accounts True in a build with the server (`ACCOUNTS`).
 * @returns The page.
 */
export function pageOfPath(path: string, base: string, accounts: boolean): AppPage {
  if (!accounts || !path.startsWith(base)) {
    return 'stage';
  }
  const rest = path.slice(base.length).replace(/\/$/u, '');
  if (rest === PAGE_PATHS.discover) {
    return 'discover';
  }
  return rest === PAGE_PATHS.create ? 'create' : 'stage';
}

/**
 * Gives the title of the document for a page that is not the stage (design 2.3, 7.4). The stage
 * has the title of its piece, from `pageTitle()`.
 *
 * @param page The page.
 * @returns For example "Discover · Pawchestra".
 */
export function pageDocumentTitle(page: Exclude<AppPage, 'stage'>): string {
  const text = PAGE_LINKS.find((link) => link.page === page)?.text ?? page;
  return `${text} · ${APP_NAME}`;
}

/**
 * Gives the path of a page that is not the stage (design 2.3). The stage has the address of its
 * piece, from `pieceLink()`.
 *
 * @param page The page.
 * @param base The base path of the site, with a final `/`.
 * @returns The path, for example `/discover`.
 */
export function pagePath(page: Exclude<AppPage, 'stage'>, base: string): string {
  return `${base}${PAGE_PATHS[page]}`;
}
