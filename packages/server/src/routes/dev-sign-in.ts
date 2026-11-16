import { Hono } from 'hono';
import { z } from 'zod';

import type { DevUser } from '../../../../src/library/api.ts';
import type { AppEnv } from '../app-env.ts';
import type { Auth } from '../auth.ts';
import { readBody } from '../body.ts';
import { errorAnswer } from '../errors.ts';

/** The account of one dev user. */
interface DevAccount {
  /** The name that the page shows. */
  readonly name: string;
  /** The email address, in the reserved domain `.test`. */
  readonly email: string;
  /** The fixed password. Only the local server has the email and password sign-in. */
  readonly password: string;
}

/**
 * The two fixed users of the dev sign-in (design 10.7). Two users let a check prove that Bear
 * cannot read a private piece of Fox.
 */
export const DEV_USERS = {
  fox: { name: 'Dev Fox', email: 'fox@dev.pawchestra.test', password: 'dev-sign-in-fox' },
  bear: { name: 'Dev Bear', email: 'bear@dev.pawchestra.test', password: 'dev-sign-in-bear' },
} as const satisfies Readonly<Record<DevUser, DevAccount>>;

/** The schema of the body of `POST /api/dev/sign-in` (`DevSignInRequest`). */
const DEV_SIGN_IN = z.strictObject({ user: z.enum(['fox', 'bear']) });

/**
 * Signs in a dev user with the email and password sign-in of better-auth, and makes the user
 * first when it does not exist.
 *
 * @param auth The better-auth instance.
 * @param account The dev user.
 * @returns The answer of better-auth, with the session cookie.
 */
async function signInDevUser(auth: Auth, account: DevAccount): Promise<Response> {
  const { name, email, password } = account;
  const signIn = await auth.api.signInEmail({ body: { email, password }, asResponse: true });
  if (signIn.status !== 401) {
    return signIn;
  }
  return auth.api.signUpEmail({ body: { name, email, password }, asResponse: true });
}

/**
 * Makes the route `POST /dev/sign-in` of the local server (design 10.7). It signs in Dev Fox or
 * Dev Bear, and gives the session cookie of better-auth to the browser.
 *
 * @param auth The better-auth instance.
 * @returns The routes, for the mount at `/api`.
 */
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
