import { Hono } from 'hono';
import { z } from 'zod';

import type { DevUser } from '@pawchestra/core/contract/api.ts';
import type { AppEnv } from '../app-env.ts';
import type { Auth } from '../auth.ts';
import { readBody } from '../body.ts';
import { errorAnswer } from '../errors.ts';

interface DevAccount {
  readonly name: string;
  readonly email: string;
  readonly password: string;
}

/**
 * The two fixed users of the dev sign-in (design 10.7). Two users let a check prove that Bear
 * cannot read a private piece of Fox.
 */
const DEV_USERS = {
  fox: { name: 'Dev Fox', email: 'fox@dev.pawchestra.test', password: 'dev-sign-in-fox' },
  bear: { name: 'Dev Bear', email: 'bear@dev.pawchestra.test', password: 'dev-sign-in-bear' },
} as const satisfies Readonly<Record<DevUser, DevAccount>>;

const DEV_SIGN_IN = z.strictObject({ user: z.enum(['fox', 'bear']) });

async function signInDevUser(auth: Auth, account: DevAccount): Promise<Response> {
  const { name, email, password } = account;
  const signIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  if (signIn.status !== 401) {
    return signIn;
  }
  return auth.api.signUpEmail({ body: { name, email, password }, asResponse: true });
}

/** Makes the route `POST /dev/sign-in` of the local server (design 10.7). */
export function devSignInRoutes(auth: Auth): Hono<AppEnv> {
  return new Hono<AppEnv>().post('/dev/sign-in', async (c) => {
    const body = await readBody(c, DEV_SIGN_IN);
    if (!body.ok) {
      return body.answer;
    }

    const answer = await signInDevUser(auth, DEV_USERS[body.value.user]);
    const cookies = answer.headers.getSetCookie();
    if (!answer.ok || cookies.length === 0) {
      return errorAnswer(c, 500, 'server', 'The dev sign-in did not finish.');
    }
    for (const cookie of cookies) {
      c.header('Set-Cookie', cookie, { append: true });
    }
    c.header('Cache-Control', 'private, no-store');
    return c.body(null, 204);
  });
}
