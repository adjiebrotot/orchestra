import { eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { deleteCookie } from 'hono/cookie';
import { z } from 'zod';

import type { Me } from '../../../../src/library/api.ts';
import { LIMITS } from '../../../../src/library/api.ts';
import type { AppEnv, SessionUser } from '../app-env.ts';
import type { Auth } from '../auth.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import { user as userTable } from '../db/schema.ts';
import { errorAnswer } from '../errors.ts';
import { cleanText } from '../text.ts';

/** The schema of the body of `PATCH /api/me` (`MeUpdate`). */
const ME_UPDATE = z.strictObject({ publicName: z.string().nullable() });

/**
 * Makes the answer of `GET /api/me` (design 10.6). The AI keys and the free requests come in a
 * later round, so the user has no key and no free request.
 *
 * @param user The user of the session, or `null`.
 * @param publicName The public name to give in place of the one of the session.
 * @returns The answer.
 */
function meOf(user: SessionUser | null, publicName?: string | null): Me {
  if (!user) {
    return { user: null, keys: [], freeLeft: 0 };
  }
  return {
    user: {
      id: user.id,
      name: user.name,
      email: user.email,
      publicName: publicName === undefined ? (user.publicName ?? null) : publicName,
    },
    keys: [],
    freeLeft: 0,
  };
}

/**
 * Makes the routes of the user of the session (design 10.6): `GET /me`, `PATCH /me` for the
 * public name, and `DELETE /me` for the account.
 *
 * @param auth The better-auth instance.
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function meRoutes(auth: Auth, db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/me', (c) => {
      c.header('Cache-Control', 'private, no-store');
      return c.json(meOf(c.var.user));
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
      return c.json(meOf(user, publicName));
    })
    .delete('/me', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }

      // The foreign keys delete the sessions, the accounts, and each row of the user.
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
