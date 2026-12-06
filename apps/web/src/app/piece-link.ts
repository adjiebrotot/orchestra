import { DEFAULT_SCENE } from '@pawchestra/render/venue.ts';
import type { SceneId } from '@pawchestra/render/venue.ts';
import { demoHash, fileFromHash } from './demos.ts';
import { isDemoId } from './demos.ts';
import type { StageFile } from '@pawchestra/core/contract/demos.ts';

const PIECE_PATH = '/m/';

export const LIBRARY_HASH = '#library';

export const SIGN_IN_ERROR_HASH = '#sign-in-error';

type LinkTarget = { readonly piece: string } | { readonly file: StageFile };

type ShownLink = { readonly piece: string } | { readonly file: StageFile | null };

/** Reads the page address at start and `popstate` (design 10.3). `/m/<id>` wins over `#demo=`. */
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

/** Builds the address for the piece on the stage (design 2.2, 10.3). `base` ends with `/`. */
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

/** Matches `sharedLine()` of the server (design 10.2, 10.4). */
export function sharedLine(composer: string, sharedBy: string | null): string {
  const shared = sharedBy ? `Shared by ${sharedBy}` : '';
  return composer && shared ? `${composer} · ${shared}` : composer || shared;
}
