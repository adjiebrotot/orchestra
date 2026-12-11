import type { Context } from 'hono';
import type { z } from 'zod';

import { errorAnswer } from './errors.ts';

type BodyResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly answer: Response };

/** Reads the JSON body of a request and checks it with its zod schema (design 10.8). */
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
