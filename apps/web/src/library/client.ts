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
  ReportReason,
  RevisionInfo,
  RevisionList,
  SaveRequest,
  ScoreAnswer,
  ServerConfig,
} from '@pawchestra/core/contract/api.ts';

const API_ROOT = '/api';

type FailureCode = ErrorCode | 'network';

/** A request that did not succeed (design 10.6). */
export class ApiFailure extends Error {
  readonly code: FailureCode;
  readonly fileError: FileError | undefined;

  constructor(code: FailureCode, fileError?: FileError) {
    super(`The request failed: ${code}.`);
    this.code = code;
    this.fileError = fileError;
  }
}

/**
 * Sends a request to the server under `/api`. The session cookie goes with it, because the page
 * and the server have one origin (design 10.11).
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

async function readJson<T>(answer: Response): Promise<T> {
  try {
    // SAFETY: the server and the page share the types of `api.ts`, so the body of each route has
    // its type.
    return (await answer.json()) as T;
  } catch {
    throw new ApiFailure('network');
  }
}

interface JsonInit {
  readonly method?: string;
  readonly headers?: Readonly<Record<string, string>>;
  readonly signal?: AbortSignal;
}

/** Sends a JSON request (POST by default) to the server under `/api`. */
export function postJson<T>(path: string, body: T, init: JsonInit = {}): Promise<Response> {
  const options: RequestInit = {
    method: init.method ?? 'POST',
    headers: { 'Content-Type': 'application/json', ...init.headers },
    body: JSON.stringify(body),
  };
  if (init.signal) {
    options.signal = init.signal;
  }
  return request(path, options);
}

async function sendJson<T>(
  path: string,
  method: string,
  body: PieceUpload | PieceUpdate | MeUpdate | SaveRequest | AiKeySave,
): Promise<T> {
  return readJson<T>(await postJson(path, body, { method }));
}

/** Reads one page of "Discover" (design 10.6). `fresh` reads past the browser cache. */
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

export async function reportPiece(id: string, reason: ReportReason): Promise<void> {
  const body: PieceReport = { reason };
  await postJson(`/pieces/${id}/report`, body);
}

export async function getConfig(): Promise<ServerConfig> {
  return readJson<ServerConfig>(await request('/config'));
}

export async function getMe(): Promise<Me> {
  return readJson<Me>(await request('/me'));
}

export function updateMe(update: MeUpdate): Promise<Me> {
  return sendJson<Me>('/me', 'PATCH', update);
}

export async function deleteMe(): Promise<void> {
  await request('/me', { method: 'DELETE' });
}

export async function listPieces(): Promise<readonly PieceSummary[]> {
  return (await readJson<PieceList>(await request('/pieces'))).pieces;
}

export async function getPiece(id: string): Promise<PieceDetail> {
  return readJson<PieceDetail>(await request(`/pieces/${id}`));
}

export async function pieceMidi(id: string): Promise<Uint8Array> {
  const answer = await request(`/pieces/${id}/midi`);
  try {
    return new Uint8Array(await answer.arrayBuffer());
  } catch {
    throw new ApiFailure('network');
  }
}

/** Reads the score text of the head, or `null` for the kind `midi` (design 10.6, 11.3). */
export async function getScore(id: string): Promise<ScoreAnswer> {
  return readJson<ScoreAnswer>(await request(`/pieces/${id}/score`));
}

export async function listRevisions(id: string): Promise<readonly RevisionInfo[]> {
  return (await readJson<RevisionList>(await request(`/pieces/${id}/revisions`))).revisions;
}

export function saveRevision(id: string, save: SaveRequest): Promise<PieceDetail> {
  return sendJson<PieceDetail>(`/pieces/${id}/revisions`, 'POST', save);
}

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

/** Deletes one revision. The head cannot go (design 11.7). */
export async function deleteRevision(id: string, revision: number): Promise<void> {
  await request(`/pieces/${id}/revisions/${revision}`, { method: 'DELETE' });
}

export async function listKeys(): Promise<readonly AiKeyInfo[]> {
  return (await readJson<AiKeyList>(await request('/ai/keys'))).keys;
}

export function putKey(provider: AiProvider, key: string): Promise<AiKeyInfo> {
  return sendJson<AiKeyInfo>(`/ai/keys/${provider}`, 'PUT', { key });
}

export async function deleteKey(provider: AiProvider): Promise<void> {
  await request(`/ai/keys/${provider}`, { method: 'DELETE' });
}

export function uploadPiece(upload: PieceUpload): Promise<PieceDetail> {
  return sendJson<PieceDetail>('/pieces', 'POST', upload);
}

export function updatePiece(id: string, update: PieceUpdate): Promise<PieceDetail> {
  return sendJson<PieceDetail>(`/pieces/${id}`, 'PATCH', update);
}

export async function deletePiece(id: string): Promise<void> {
  await request(`/pieces/${id}`, { method: 'DELETE' });
}

export async function putShareImage(id: string, jpeg: Blob): Promise<void> {
  await request(`/pieces/${id}/share-image`, {
    method: 'PUT',
    headers: { 'Content-Type': 'image/jpeg' },
    body: jpeg,
  });
}

/** Adds the time of the last change as `v`, so that a new image does not come from the cache. */
export function shareImageUrl(piece: PieceSummary): string {
  return `${API_ROOT}/pieces/${piece.id}/share.jpg?v=${encodeURIComponent(piece.updatedAt)}`;
}

export function midiUrl(id: string): string {
  return `${API_ROOT}/pieces/${id}/midi`;
}

export function base64Text(bytes: Uint8Array): string {
  const step = 0x8000;
  let text = '';
  for (let i = 0; i < bytes.length; i += step) {
    text += String.fromCharCode(...bytes.subarray(i, i + step));
  }
  return btoa(text);
}
