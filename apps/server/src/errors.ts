import type { Context } from 'hono';
import type { ContentfulStatusCode } from 'hono/utils/http-status';

import type { ApiError, ErrorCode } from '@pawchestra/core/contract/api.ts';

type ErrorDetail = Pick<ApiError['error'], 'fileError' | 'problems'>;

/**
 * Makes the answer of an error (design 10.6). The message is for a developer, and it holds no
 * detail of the server.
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
