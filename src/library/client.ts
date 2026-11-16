import type { FileError } from '../score/types.ts';
import type {
  ApiError,
  ErrorCode,
  Me,
  MeUpdate,
  PieceDetail,
  PieceList,
  PieceSummary,
  PieceUpdate,
  PieceUpload,
  ServerConfig,
} from './api.ts';

/** The root of the routes of the server, on the origin of the page (design 10.6). */
const API_ROOT = '/api';

/** The code of a failed request: the code of the error answer, or `network` with no answer. */
export type FailureCode = ErrorCode | 'network';

/** A request that did not succeed (design 10.6). The page shows its own text for each code. */
export class ApiFailure extends Error {
  /** The code of the error answer, or `network` with no answer. */
  readonly code: FailureCode;
  /** The reason of the file rules for the code `file` (design 3.3), or `undefined`. */
  readonly fileError: FileError | undefined;

  /**
   * Creates the failure.
   *
   * @param code The code.
   * @param fileError The reason of the file rules, or `undefined`.
   */
  constructor(code: FailureCode, fileError?: FileError) {
    super(`The request failed: ${code}.`);
    this.code = code;
    this.fileError = fileError;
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
    throw new ApiFailure(error.code, error.fileError);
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
  body: PieceUpload | PieceUpdate | MeUpdate,
): Promise<T> {
  const answer = await request(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return readJson<T>(answer);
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
 * Uploads a MIDI file as a new private piece.
 *
 * @param upload The file name and the bytes as base64 text.
 * @returns The new piece.
 */
export function uploadPiece(upload: PieceUpload): Promise<PieceDetail> {
  return sendJson<PieceDetail>('/pieces', 'POST', upload);
}

/**
 * Changes the title, the composer, or the visibility of a piece.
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
