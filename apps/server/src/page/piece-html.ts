import { APP_NAME, pageTitle, SHARE_IMAGE } from '@pawchestra/core/contract/page-title.ts';
import { PIECE_ID_PATTERN, SHARE_IMAGE_SIZE } from '@pawchestra/core/contract/api.ts';
import { escapeHtml } from '@pawchestra/core/contract/html.ts';

/** The facts of a public piece that its page shows (design 10.4). */
export interface SharedPiece {
  readonly id: string;
  readonly title: string;
  readonly composer: string;
  readonly publicName: string | null;
  readonly shareImageAt: Date | null;
}

interface BlockMarks {
  readonly start: string;
  readonly end: string;
}

const SHARE_MARKS: BlockMarks = { start: '<!--share-->', end: '<!--/share-->' };

const TITLE_MARKS: BlockMarks = { start: '<!--title-->', end: '<!--/title-->' };

/** The project has no moderation for pages that a search engine lists (design 10.4). */
const NO_INDEX = '<meta name="robots" content="noindex" />';

const DESCRIPTION_END = 'An orchestra of animals plays this music in your browser.';

const EMPTY_TITLE = '<h2></h2>\n      <p></p>';

/** The marks stay, so the result is a template too. */
function replaceBlock(html: string, marks: BlockMarks, block: string): string {
  const start = html.indexOf(marks.start);
  const end = html.indexOf(marks.end, start);
  if (start < 0 || end < 0) {
    throw new Error(`The template has no pair of the marks ${marks.start} and ${marks.end}.`);
  }
  // The end mark keeps the indent of its line.
  const lineStart = html.slice(html.lastIndexOf('\n', end) + 1, end);
  const indent = /^[ \t]*$/u.test(lineStart) ? lineStart : '';
  return `${html.slice(0, start + marks.start.length)}\n${block}\n${indent}${html.slice(end)}`;
}

function blockOf(html: string, marks: BlockMarks): string {
  const start = html.indexOf(marks.start);
  const end = html.indexOf(marks.end, start);
  if (start < 0 || end < 0) {
    throw new Error(`The template has no pair of the marks ${marks.start} and ${marks.end}.`);
  }
  return html.slice(start + marks.start.length, end).trim();
}

function sentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

/** Gives the second title line of a piece (design 10.2). */
export function sharedLine(piece: SharedPiece): string {
  const parts = [piece.composer];
  if (piece.publicName) {
    parts.push(`Shared by ${piece.publicName}`);
  }
  return parts.filter(Boolean).join(' · ');
}

/** Gives the description of a piece (design 10.4). */
function pieceDescription(piece: SharedPiece): string {
  const sentences: string[] = [];
  if (piece.composer) {
    sentences.push(sentence(piece.composer));
  }
  if (piece.publicName) {
    sentences.push(sentence(`Shared by ${piece.publicName}`));
  }
  sentences.push(DESCRIPTION_END);
  return sentences.join(' ');
}

/** Makes the texts of search and share of a public piece (design 7.4, 10.4). */
function shareBlock(piece: SharedPiece, siteUrl: string): string {
  const title = pageTitle({ title: piece.title, composer: piece.composer }, true);
  const link = `${siteUrl}/m/${piece.id}`;
  const image = piece.shareImageAt
    ? {
        url: `${siteUrl}/api/pieces/${piece.id}/share.jpg?v=${piece.shareImageAt.getTime()}`,
        ...SHARE_IMAGE_SIZE,
        alt: `An orchestra of animals on a stage, with the title "${piece.title}".`,
      }
    : { url: `${siteUrl}/${SHARE_IMAGE.path}`, ...SHARE_IMAGE };
  const tags = [
    `<title>${escapeHtml(title)}</title>`,
    `<meta name="description" content="${escapeHtml(pieceDescription(piece))}" />`,
    `<link rel="canonical" href="${escapeHtml(link)}" />`,
    '<meta property="og:type" content="website" />',
    `<meta property="og:site_name" content="${escapeHtml(APP_NAME)}" />`,
    `<meta property="og:url" content="${escapeHtml(link)}" />`,
    `<meta property="og:title" content="${escapeHtml(title)}" />`,
    `<meta property="og:description" content="${escapeHtml(pieceDescription(piece))}" />`,
    `<meta property="og:image" content="${escapeHtml(image.url)}" />`,
    '<meta property="og:image:type" content="image/jpeg" />',
    `<meta property="og:image:width" content="${image.width}" />`,
    `<meta property="og:image:height" content="${image.height}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(image.alt)}" />`,
    '<meta name="twitter:card" content="summary_large_image" />',
    NO_INDEX,
  ];
  return tags.map((tag) => `    ${tag}`).join('\n');
}

/**
 * Makes the HTML of the page of a link `/m/<id>` from the built `index.html` (design 10.4). A
 * private piece and a missing id get the same page.
 */
export function pieceHtml(template: string, piece: SharedPiece | null, siteUrl: string): string {
  if (!piece) {
    const startTags = blockOf(template, SHARE_MARKS);
    const html = replaceBlock(template, SHARE_MARKS, `    ${startTags}\n    ${NO_INDEX}`);
    return replaceBlock(html, TITLE_MARKS, `      ${EMPTY_TITLE}`);
  }

  if (!PIECE_ID_PATTERN.test(piece.id)) {
    throw new Error('The id of the piece does not match the id pattern.');
  }
  const lines = `      <h2>${escapeHtml(piece.title)}</h2>\n      <p>${escapeHtml(sharedLine(piece))}</p>`;
  const html = replaceBlock(template, SHARE_MARKS, shareBlock(piece, siteUrl));
  return replaceBlock(html, TITLE_MARKS, lines);
}
