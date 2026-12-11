import { APP_NAME } from '@pawchestra/core/contract/page-title.ts';

/** A view of the app (design 2.3). */
export type AppPage = 'stage' | 'discover' | 'create';

export interface PageLink {
  readonly page: AppPage;
  readonly text: string;
}

export const PAGE_LINKS: readonly PageLink[] = [
  { page: 'stage', text: 'Stage' },
  { page: 'discover', text: 'Discover' },
  { page: 'create', text: 'Create' },
];

const PAGE_PATHS = {
  discover: 'discover',
  create: 'create',
} as const satisfies Readonly<Record<Exclude<AppPage, 'stage'>, string>>;

/** Gives the page of a path, or `stage` (design 2.3, 10.3). `base` ends with `/`. */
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

export function pageDocumentTitle(page: Exclude<AppPage, 'stage'>): string {
  const text = PAGE_LINKS.find((link) => link.page === page)?.text ?? page;
  return `${text} · ${APP_NAME}`;
}

export function pagePath(page: Exclude<AppPage, 'stage'>, base: string): string {
  return `${base}${PAGE_PATHS[page]}`;
}
