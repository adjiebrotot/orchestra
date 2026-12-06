import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { z } from 'zod';

import type { Me } from '@pawchestra/core/contract/api.ts';
import { LIMITS } from '@pawchestra/core/contract/api.ts';
import { keyInfos } from '../ai/key-store.ts';
import { accountKey, freeLeftOf, usageCounts } from '../ai/limits.ts';
import type { AppEnv, SessionUser } from '../app-env.ts';
import type { Auth } from '../auth.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import { user as userTable } from '../db/schema.ts';
import type { ServerEnv } from '../env.ts';
import { errorAnswer } from '../errors.ts';
import { cleanText } from '../text.ts';

/** The schema of the body of `PATCH /api/me` (`MeUpdate`). */
const ME_UPDATE = z.strictObject({ publicName: z.string().nullable() });

/**
 * Makes the answer of `GET /api/me` (design 10.6): the user, the AI keys with their last four
 * characters, and the free AI requests that remain today (11.8).
 *
 * @param env The settings of the server.
 * @param db The database.
 * @param user The user of the session, or `null`.
 * @param publicName The public name to give in place of the one of the session.
 * @returns The answer.
 */
async function meOf(
  env: ServerEnv,
  db: Db,
  user: SessionUser | null,
  publicName?: string | null,
): Promise<Me> {
  if (!user) {
    return { user: null, keys: [], freeLeft: 0 };
  }

  const [keys, counts] = await Promise.all([
    keyInfos(db, user.id),
    usageCounts(db, accountKey(env, user.email), new Date()),
  ]);
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      publicName: publicName === undefined ? (user.publicName ?? null) : publicName,
    },
    keys,
    freeLeft: freeLeftOf(env, counts),
  };
}

/**
 * Makes the routes of the user of the session (design 10.6): `GET /me`, `PATCH /me` for the
 * public name, and `DELETE /me` for the account.
 *
 * @param env The settings of the server.
 * @param auth The better-auth instance.
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function meRoutes(env: ServerEnv, auth: Auth, db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/me', async (c) => {
      c.header('Cache-Control', 'private, no-store');
      return c.json(await meOf(env, db, c.var.user));
    })
    .patch('/me', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const body = await readBody(c, ME_UPDATE);
      if (!body.ok) {
        return body.answer;
      }

      const name =
        body.value.publicName === null ? '' : cleanText(body.value.publicName, LIMITS.nameChars);
      const publicName = name === '' ? null : name;
      await db
        .update(userTable)
        .set({ publicName, updatedAt: new Date() })
        .where(eq(userTable.id, user.id));

      c.header('Cache-Control', 'private, no-store');
      return c.json(await meOf(env, db, user, publicName));
    })
    .delete('/me', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }

      // The foreign keys delete the sessions, the accounts, and each row of the user, except
      // the usage rows, which keep their account key for the AI limits (design 11.8).
      await db.transaction(async (tx) => {
        await tx.delete(userTable).where(eq(userTable.id, user.id));
      });

      const cookie = (await auth.$context).authCookies.sessionToken;
      deleteCookie(c, cookie.name, {
        path: '/',
        secure: cookie.attributes.secure ?? false,
        httpOnly: true,
        sameSite: 'Lax',
      });
      return c.body(null, 204);
    });
}
