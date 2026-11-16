import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { ApiError, ErrorCode } from '../../../src/library/api.ts';

/** The fields of an error that give a detail of the request: the reason of a file, or problems. */
export type ErrorDetail = Pick<ApiError['error'], 'fileError' | 'problems'>;

/**
 * Makes the answer of an error (design 10.6). The page shows its own text for each code, so the
 * message is for a developer, and it holds no detail of the server.
 *
 * @param c The context of the request.
 * @param status The HTTP status.
 * @param code The code of the error.
 * @param message The text for a developer.
 * @param detail The reason of the file rules for the code `file`, or the problems of a score text
 *   for the code `score`.
 * @returns The JSON answer with the body {@link ApiError}.
 */
export function errorAnswer(
  c: Context,
  status: ContentfulStatusCode,
  code: ErrorCode,
  message: string,
  detail: ErrorDetail = {},
): Response {
  const body: ApiError = { error: { code, message, ...detail } };
  c.header('Cache-Control', 'private, no-store');
  return c.json(body, status);
}
