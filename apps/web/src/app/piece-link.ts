import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import { demoHash, fileFromHash } from './demos.ts';
import { isDemoId } from './demos.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';

/** The path of the link of a piece of a library: `/m/<id>` (design 10.3). */
const PIECE_PATH = '/m/';

/** The hash that opens the drawer at "Library" (design 10.2). */
export const LIBRARY_HASH = '#library';

/** The hash of the return from a sign-in that did not finish (design 10.7). */
export const SIGN_IN_ERROR_HASH = '#sign-in-error';

/** What the address of the page opens: a piece of a library, or a demo (design 10.3). */
type LinkTarget = { readonly piece: string } | { readonly file: StageFile };

/**
 * What the stage shows, for the address of the page: a piece of a library, a demo or
 * `perf-60.mid`, or a file of the device (`null`).
 */
type ShownLink = { readonly piece: string } | { readonly file: StageFile | null };

/**
 * Reads the address of the page at the start and at `popstate` (design 10.3). A path `/m/<id>`
 * wins over a hash `demo`. A build with no server has no `/m/` path, so it reads only the hash.
 *
 * @param path The path of the URL, `location.pathname`.
 * @param hash The hash of the URL, or '' for none.
 * @param devServer True on the dev server, which also opens `perf-60.mid` (design 9.5).
 * @param accounts True in a build with the server (`ACCOUNTS`).
 * @returns The id of the path, with no check, or the demo of the hash.
 */
export function linkTarget(
  path: string,
  hash: string,
  devServer: boolean,
  accounts: boolean,
): LinkTarget {
  if (accounts && path.startsWith(PIECE_PATH)) {
    return { piece: path.slice(PIECE_PATH.length) };
  }
  return { file: fileFromHash(hash, devServer) };
}

/**
 * Gives the address of the piece on the stage (design 2.2, 10.3): `/m/<id>` for a piece of a
 * library, the hash `#demo=<id>` for a demo, and no hash for a file of the device. `film=1` names
 * Cinematic mode. The query of the page stays. A demo or a file on a `/m/` path goes back to the
 * start page.
 *
 * @param shown The piece on the stage.
 * @param film True in Cinematic mode.
 * @param path The path of the URL now, `location.pathname`.
 * @param search The query of the URL, or '' for none.
 * @param base The base path of the site, with a final `/`.
 * @param scene The venue around the stage. The default venue adds no hash parameter.
 * @returns The path, the query, and the hash.
 */
export function pieceLink(
  shown: ShownLink,
  film: boolean,
  path: string,
  search: string,
  base: string,
  scene: SceneId = DEFAULT_SCENE,
): string {
  const extra: string[] = [];
  if (film) {
    extra.push('film=1');
  }
  if (scene !== DEFAULT_SCENE) {
    extra.push(`scene=${scene}`);
  }
  if ('piece' in shown) {
    const hash = extra.length > 0 ? `#${extra.join('&')}` : '';
    return `${PIECE_PATH}${shown.piece}${search}${hash}`;
  }
  const { file } = shown;
  const start = path.startsWith(PIECE_PATH) ? base : path;
  const hash =
    file !== null && isDemoId(file)
      ? demoHash(file, film, scene)
      : scene !== DEFAULT_SCENE
        ? `#scene=${scene}`
        : '';
  return `${start}${search}${hash}`;
}

/**
 * Gives the second title line of a piece of a library (design 10.2, 10.4): "{composer} · Shared by
 * {public name}", or one of the two parts. `sharedLine()` of the server gives the same line.
 *
 * @param composer The composer, or an empty text.
 * @param sharedBy The public name of the owner, or `null`.
 * @returns The line, or an empty text.
 */
export function sharedLine(composer: string, sharedBy: string | null): string {
  const shared = sharedBy ? `Shared by ${sharedBy}` : '';
  return composer && shared ? `${composer} · ${shared}` : composer || shared;
}
