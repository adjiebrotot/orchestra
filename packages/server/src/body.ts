import type { Context } from 'hono';
import type { z } from 'zod';

import { errorAnswer } from './errors.ts';

/** The result of {@link readBody}: the checked body, or the answer of the error. */
export type BodyResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly answer: Response };

/**
 * Reads the JSON body of a request and checks it with its zod schema (design 10.8). A body that
 * is no JSON or that does not match the schema gives the answer 400 `invalid`, with the field in
 * the message.
 *
 * @param c The context of the request.
 * @param schema The schema of the body.
 * @returns The checked body, or the answer of the error.
 */
export async function readBody<T>(c: Context, schema: z.ZodType<T>): Promise<BodyResult<T>> {
  let json: unknown;
  try {
    json = await c.req.json();
  } catch {
    return { ok: false, answer: errorAnswer(c, 400, 'invalid', 'The body is not JSON.') };
  }

  const result = schema.safeParse(json);
  if (!result.success) {
    const issue = result.error.issues[0];
    const field = issue?.path.join('.') || 'body';
    const message = `The field ${field} is invalid: ${issue?.message ?? 'no detail'}.`;
    return { ok: false, answer: errorAnswer(c, 400, 'invalid', message) };
  }
  return { ok: true, value: result.data };
}
