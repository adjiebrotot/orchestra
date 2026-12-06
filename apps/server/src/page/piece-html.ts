import { APP_NAME, pageTitle, SHARE_IMAGE } from '@pawchestra/core/contract/page-title.ts';
import { PIECE_ID_PATTERN, SHARE_IMAGE_SIZE } from '@pawchestra/core/contract/api.ts';
import { escapeHtml } from '@pawchestra/core/contract/html.ts';

/** The facts of a public piece that its page shows (design 10.4). */
export interface SharedPiece {
  /** The id of the link. */
  readonly id: string;
  /** The title. */
  readonly title: string;
  /** The composer, or an empty text. */
  readonly composer: string;
  /** The public name of the owner, or `null`. */
  readonly publicName: string | null;
  /** The time of the share image, or `null` for a piece with no image. */
  readonly shareImageAt: Date | null;
}

/** The two marks of a block of the template that the server writes again. */
interface BlockMarks {
  /** The comment before the block. */
  readonly start: string;
  /** The comment after the block. */
  readonly end: string;
}

/** The marks of the texts of search and share in the head of `index.html` (design 10.4). */
const SHARE_MARKS: BlockMarks = { start: '<!--share-->', end: '<!--/share-->' };

/** The marks of the two title lines of the header of `index.html` (design 2.8, 10.4). */
const TITLE_MARKS: BlockMarks = { start: '<!--title-->', end: '<!--/title-->' };

/**
 * The tag that keeps each page of a piece out of a search engine. The project has no moderation
 * for pages that a search engine lists (design 10.4).
 */
const NO_INDEX = '<meta name="robots" content="noindex" />';

/** The last sentence of the description of a piece. */
const DESCRIPTION_END = 'An orchestra of animals plays this music in your browser.';

/** The title lines of the page of a missing or private piece: empty, as a link with no piece. */
const EMPTY_TITLE = '<h2></h2>\n      <p></p>';

/**
 * Replaces the block between two marks of the template. The marks stay, so the result is a
 * template too.
 *
 * @param html The HTML.
 * @param marks The marks of the block.
 * @param block The new HTML of the block.
 * @returns The HTML with the new block.
 * @throws Error when the template has no pair of the marks.
 */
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

/**
 * Gives the block between two marks of the template.
 *
 * @param html The HTML.
 * @param marks The marks of the block.
 * @returns The HTML between the marks.
 * @throws Error when the template has no pair of the marks.
 */
function blockOf(html: string, marks: BlockMarks): string {
  const start = html.indexOf(marks.start);
  const end = html.indexOf(marks.end, start);
  if (start < 0 || end < 0) {
    throw new Error(`The template has no pair of the marks ${marks.start} and ${marks.end}.`);
  }
  return html.slice(start + marks.start.length, end).trim();
}

/**
 * Makes a sentence of a text: the text with a full stop, when it has no end mark.
 *
 * @param text The text.
 * @returns The sentence.
 */
function sentence(text: string): string {
  return /[.!?]$/u.test(text) ? text : `${text}.`;
}

/**
 * Gives the second title line of a piece (design 10.2): "{composer} · Shared by {public name}",
 * or one of the two parts.
 *
 * @param piece The piece.
 * @returns The line, or an empty text.
 */
export function sharedLine(piece: SharedPiece): string {
  const parts = [piece.composer];
  if (piece.publicName) {
    parts.push(`Shared by ${piece.publicName}`);
  }
  return parts.filter(Boolean).join(' · ');
}

/**
 * Gives the description of a piece (design 10.4): "{composer}. Shared by {public name}. An
 * orchestra of animals plays this music in your browser.", with no sentence for a missing value.
 *
 * @param piece The piece.
 * @returns The description.
 */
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

/**
 * Makes the texts of search and share of a public piece (design 7.4, 10.4). Each value goes
 * through `escapeHtml()`, in a tag text and in an attribute.
 *
 * @param piece The piece.
 * @param siteUrl The origin of the site, with no final slash.
 * @returns The HTML of the share block.
 */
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
 * Makes the HTML of the page of a link `/m/<id>` from the template, the built `index.html`
 * (design 10.4). A public piece gets its title, its description, its link, and its share image
 * in the share block, and its title lines in the header. A private piece and a missing id get the
 * same page: the tags of the start page and empty title lines. Each page gets `noindex`.
 *
 * @param template The HTML of `index.html` with the marks of the share block and of the title.
 * @param piece The public piece, or `null` for a private piece and a missing id.
 * @param siteUrl The origin of the site, with no final slash.
 * @returns The HTML of the page.
 * @throws Error when the template has no pair of a mark.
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
