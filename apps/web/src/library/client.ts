import type { FileError } from '@pawchestra/core/score/types.ts';
import type {
  AiKeyInfo,
  AiKeyList,
  AiKeySave,
  AiProvider,
  ApiError,
  DiscoverList,
  ErrorCode,
  Me,
  MeUpdate,
  PieceDetail,
  PieceList,
  PieceReport,
  PieceSummary,
  PieceUpdate,
  PieceUpload,
  Problem,
  ReportReason,
  RevisionInfo,
  RevisionList,
  SaveRequest,
  ScoreAnswer,
  ServerConfig,
} from '@pawchestra/core/contract/api.ts';

/** The root of the routes of the server, on the origin of the page (design 10.6). */
const API_ROOT = '/api';

/** The code of a failed request: the code of the error answer, or `network` with no answer. */
type FailureCode = ErrorCode | 'network';

/** A request that did not succeed (design 10.6). The page shows its own text for each code. */
export class ApiFailure extends Error {
  /** The code of the error answer, or `network` with no answer. */
  readonly code: FailureCode;
  /** The reason of the file rules for the code `file` (design 3.3), or `undefined`. */
  readonly fileError: FileError | undefined;
  /** The problems of a score text for the code `score` (design 11.4), or an empty list. */
  readonly problems: readonly Problem[];

  /**
   * Creates the failure.
   *
   * @param code The code.
   * @param fileError The reason of the file rules, or `undefined`.
   * @param problems The problems of a score text, or an empty list.
   */
  constructor(code: FailureCode, fileError?: FileError, problems: readonly Problem[] = []) {
    super(`The request failed: ${code}.`);
    this.code = code;
    this.fileError = fileError;
    this.problems = problems;
  }
}

/**
 * Sends a request to the server. The session cookie goes with it, because the page and the
 * server have one origin (design 10.11).
 *
 * @param path The path under `/api`, such as `/pieces`.
 * @param init The method, the headers, and the body.
 * @returns The answer with a status of 200 to 299.
 * @throws ApiFailure for each other answer, and `network` with no answer.
 */
export async function request(path: string, init: RequestInit = {}): Promise<Response> {
  let answer: Response;
  try {
    answer = await fetch(`${API_ROOT}${path}`, { credentials: 'same-origin', ...init });
  } catch {
    throw new ApiFailure('network');
  }
  if (answer.ok) {
    return answer;
  }

  // SAFETY: an error answer of the server has the body of `ApiError`. A proxy can answer with
  // another body, so each read is optional.
  const body = (await answer.json().catch(() => null)) as Partial<ApiError> | null;
  const error = body?.error;
  if (error?.code) {
    throw new ApiFailure(error.code, error.fileError, error.problems);
  }
  // An answer with no error body, such as a 401 of better-auth or a proxy error, keeps its sense.
  throw new ApiFailure(answer.status === 401 ? 'signed-out' : 'server');
}

/**
 * Reads the JSON body of an answer of the server.
 *
 * @param answer The answer.
 * @returns The body, in the type of its route (design 10.6).
 * @throws ApiFailure `network` when the body does not arrive.
 */
async function readJson<T>(answer: Response): Promise<T> {
  try {
    // SAFETY: the server and the page share the types of `api.ts`, so the body of each route has
    // its type.
    return (await answer.json()) as T;
  } catch {
    throw new ApiFailure('network');
  }
}

/**
 * Sends a JSON body, and reads the JSON answer.
 *
 * @param path The path under `/api`.
 * @param method The method.
 * @param body The body.
 * @returns The answer body.
 */
async function sendJson<T>(
  path: string,
  method: string,
  body: PieceUpload | PieceUpdate | MeUpdate | SaveRequest | AiKeySave,
): Promise<T> {
  const answer = await request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<T>(answer);
}

/**
 * Reads one page of the list "Discover" (design 10.6): the public pieces that their owners
 * listed, the newest first.
 *
 * @param query The search text for the title and the composer, or an empty text.
 * @param before The value `next` of the page before, or `null` for the first page.
 * @param fresh True to read past the cache of the browser, after a change of the user.
 * @returns The page.
 */
export async function listDiscover(
  query: string,
  before: string | null,
  fresh: boolean,
): Promise<DiscoverList> {
  const params = new URLSearchParams();
  if (query) {
    params.set('q', query);
  }
  if (before !== null) {
    params.set('before', before);
  }
  const search = params.size > 0 ? `?${params.toString()}` : '';
  const answer = await request(`/discover${search}`, fresh ? { cache: 'reload' } : {});
  return readJson<DiscoverList>(answer);
}

/**
 * Reports a public piece to the project owner (design 10.8).
 *
 * @param id The id of the piece.
 * @param reason The reason.
 */
export async function reportPiece(id: string, reason: ReportReason): Promise<void> {
  const body: PieceReport = { reason };
  await request(`/pieces/${id}/report`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/**
 * Reads the settings of the server: the sign-in providers and the dev sign-in.
 *
 * @returns The settings.
 */
export async function getConfig(): Promise<ServerConfig> {
  return readJson<ServerConfig>(await request('/config'));
}

/**
 * Reads the user of the session.
 *
 * @returns The user, or `user: null` with no session.
 */
export async function getMe(): Promise<Me> {
  return readJson<Me>(await request('/me'));
}

/**
 * Changes the public name of the user.
 *
 * @param update The new name, or `null` to remove it.
 * @returns The user.
 */
export function updateMe(update: MeUpdate): Promise<Me> {
  return sendJson<Me>('/me', 'PATCH', update);
}

/** Deletes the user with each piece. The session cookie goes. */
export async function deleteMe(): Promise<void> {
  await request('/me', { method: 'DELETE' });
}

/**
 * Lists the pieces of the user, the newest change first.
 *
 * @returns The pieces.
 */
export async function listPieces(): Promise<readonly PieceSummary[]> {
  return (await readJson<PieceList>(await request('/pieces'))).pieces;
}

/**
 * Reads one piece for the caller: the owner, or each person for a public piece.
 *
 * @param id The id.
 * @returns The piece.
 */
export async function getPiece(id: string): Promise<PieceDetail> {
  return readJson<PieceDetail>(await request(`/pieces/${id}`));
}

/**
 * Reads the MIDI bytes of the head of a piece.
 *
 * @param id The id.
 * @returns The bytes.
 */
export async function pieceMidi(id: string): Promise<Uint8Array> {
  const answer = await request(`/pieces/${id}/midi`);
  try {
    return new Uint8Array(await answer.arrayBuffer());
  } catch {
    throw new ApiFailure('network');
  }
}

/**
 * Reads the score text of the head of a piece (design 10.6). The text is `null` for a revision of
 * the kind `midi`: the page then makes it with `transcribe()` (11.3).
 *
 * @param id The id.
 * @returns The number and the kind of the head, and its text.
 */
export async function getScore(id: string): Promise<ScoreAnswer> {
  return readJson<ScoreAnswer>(await request(`/pieces/${id}/score`));
}

/**
 * Lists the revisions of a piece of the user, the newest first (design 11.7).
 *
 * @param id The id.
 * @returns The revisions.
 */
export async function listRevisions(id: string): Promise<readonly RevisionInfo[]> {
  return (await readJson<RevisionList>(await request(`/pieces/${id}/revisions`))).revisions;
}

/**
 * Adds a revision to a piece of the user: a saved score text or a restore (design 11.7). The new
 * revision is the head.
 *
 * @param id The id.
 * @param save The parent and the text, or the parent and the number of the restored revision.
 * @returns The piece with its new head.
 */
export function saveRevision(id: string, save: SaveRequest): Promise<PieceDetail> {
  return sendJson<PieceDetail>(`/pieces/${id}/revisions`, 'POST', save);
}

/**
 * Reads the MIDI bytes and the score text of one revision of a piece of the user (design 11.7).
 *
 * @param id The id.
 * @param revision The number of the revision.
 * @returns The bytes and the text, which is `null` for the kind `midi`.
 */
export async function revisionContent(
  id: string,
  revision: number,
): Promise<{ readonly bytes: Uint8Array; readonly text: string | null }> {
  const path = `/pieces/${id}/revisions/${revision}`;
  const [midi, score] = await Promise.all([request(`${path}/midi`), request(`${path}/score`)]);
  const answer = await readJson<ScoreAnswer>(score);
  try {
    return { bytes: new Uint8Array(await midi.arrayBuffer()), text: answer.text };
  } catch {
    throw new ApiFailure('network');
  }
}

/**
 * Deletes one revision of a piece of the user. The head cannot go (design 11.7).
 *
 * @param id The id.
 * @param revision The number of the revision.
 */
export async function deleteRevision(id: string, revision: number): Promise<void> {
  await request(`/pieces/${id}/revisions/${revision}`, { method: 'DELETE' });
}

/**
 * Lists the AI keys of the user, with the last four characters of each (design 11.8).
 *
 * @returns The keys.
 */
export async function listKeys(): Promise<readonly AiKeyInfo[]> {
  return (await readJson<AiKeyList>(await request('/ai/keys'))).keys;
}

/**
 * Stores an AI key of the user for one service (design 11.8).
 *
 * @param provider The service.
 * @param key The key.
 * @returns The stored key, with the last four characters only.
 */
export function putKey(provider: AiProvider, key: string): Promise<AiKeyInfo> {
  return sendJson<AiKeyInfo>(`/ai/keys/${provider}`, 'PUT', { key });
}

/**
 * Removes the AI key of the user for one service (design 11.8).
 *
 * @param provider The service.
 */
export async function deleteKey(provider: AiProvider): Promise<void> {
  await request(`/ai/keys/${provider}`, { method: 'DELETE' });
}

/**
 * Uploads a MIDI file as a new private piece.
 *
 * @param upload The file name and the bytes as base64 text.
 * @returns The new piece.
 */
export function uploadPiece(upload: PieceUpload): Promise<PieceDetail> {
  return sendJson<PieceDetail>('/pieces', 'POST', upload);
}

/**
 * Changes the title, the composer, the visibility, or the place in "Discover" of a piece.
 *
 * @param id The id.
 * @param update The changed fields.
 * @returns The piece.
 */
export function updatePiece(id: string, update: PieceUpdate): Promise<PieceDetail> {
  return sendJson<PieceDetail>(`/pieces/${id}`, 'PATCH', update);
}

/**
 * Deletes a piece with each revision.
 *
 * @param id The id.
 */
export async function deletePiece(id: string): Promise<void> {
  await request(`/pieces/${id}`, { method: 'DELETE' });
}

/**
 * Stores the share image of a piece (design 10.4).
 *
 * @param id The id.
 * @param jpeg The JPEG of `SHARE_IMAGE_SIZE`.
 */
export async function putShareImage(id: string, jpeg: Blob): Promise<void> {
  await request(`/pieces/${id}/share-image`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: jpeg,
  });
}

/**
 * Gives the address of the share image of a piece, with the time of its last change as the
 * query `v`, so that a new image does not come from the cache.
 *
 * @param piece The piece.
 * @returns The path.
 */
export function shareImageUrl(piece: PieceSummary): string {
  return `${API_ROOT}/pieces/${piece.id}/share.jpg?v=${encodeURIComponent(piece.updatedAt)}`;
}

/**
 * Gives the address of the MIDI bytes of a piece. The answer is an attachment with the title as
 * the file name (design 10.6).
 *
 * @param id The id.
 * @returns The path.
 */
export function midiUrl(id: string): string {
  return `${API_ROOT}/pieces/${id}/midi`;
}

/**
 * Gives the base64 text of bytes for an upload.
 *
 * @param bytes The bytes.
 * @returns The base64 text with its padding.
 */
export function base64Text(bytes: Uint8Array): string {
  const step = 0x8000;
  let text = '';
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(text);
}
