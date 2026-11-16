import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { ApiError, ErrorCode } from '../../../src/library/api.ts';

/**
 * Makes the answer of an error (design 10.6). The page shows its own text for each code, so the
 * message is for a developer, and it holds no detail of the server.
 *
 * @param c The context of the request.
 * @param status The HTTP status.
 * @param code The code of the error.
 * @param message The text for a developer.
 * @returns The JSON answer with the body {@link ApiError}.
 */
export function errorAnswer(
  c: Context,
  status: ContentfulStatusCode,
  code: ErrorCode,
  message: string,
): Response {
  const body: ApiError = { error: { code, message } };
  c.header('Cache-Control', 'private, no-store');
  return c.json(body, status);
}
