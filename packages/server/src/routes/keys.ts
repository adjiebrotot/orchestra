import { Hono } from 'hono';
import { z } from 'zod';

import type { AiKeyList, AiProvider } from '@pawchestra/core/contract/api.ts';
import { AI_PROVIDERS } from '@pawchestra/core/contract/api.ts';
import { keyInfos, removeKey, storeKey } from '../ai/key-store.ts';
import type { AppEnv } from '../app-env.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import type { ServerEnv } from '../env.ts';
import { errorAnswer } from '../errors.ts';
import { rateAnswer } from './pieces.ts';

/**
 * The schema of the body of `PUT /api/ai/keys/:provider` (`AiKeySave`). A key of either service
 * has printable ASCII characters and no space. The limits refuse a text that is no key.
 */
const KEY_SAVE = z.strictObject({
  key: z
    .string()
    .trim()
    .min(8)
    .max(500)
    .regex(/^[\x21-\x7e]+$/u),
});

/**
 * Reads the AI service of a path.
 *
 * @param text The text of the path.
 * @returns The service, or `null` for a text that names no service.
 */
function pathProvider(text: string): AiProvider | null {
  return AI_PROVIDERS.find((provider) => provider === text) ?? null;
}

/**
 * Makes the routes of the AI keys of the user (design 11.8): the list, the save, and the
 * removal. No route gives more of a key than its last four characters. A save and a removal
 * count as writes (10.8).
 *
 * @param env The settings of the server, with the secret of the keys.
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function keyRoutes(env: ServerEnv, db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/ai/keys', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }

      const list: AiKeyList = { keys: await keyInfos(db, user.id) };
      c.header('Cache-Control', 'private, no-store');
      return c.json(list);
    })
    .put('/ai/keys/:provider', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const provider = pathProvider(c.req.param('provider'));
      if (!provider) {
        return errorAnswer(c, 404, 'not-found', 'No AI service has this name.');
      }
      const limited = await rateAnswer(c, db, user.id, false);
      if (limited) {
        return limited;
      }
      const body = await readBody(c, KEY_SAVE);
      if (!body.ok) {
        return body.answer;
      }

      const info = await storeKey(db, env.keySecret, user.id, provider, body.value.key);
      c.header('Cache-Control', 'private, no-store');
      return c.json(info);
    })
    .delete('/ai/keys/:provider', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const provider = pathProvider(c.req.param('provider'));
      if (!provider) {
        return errorAnswer(c, 404, 'not-found', 'No AI service has this name.');
      }
      const limited = await rateAnswer(c, db, user.id, false);
      if (limited) {
        return limited;
      }

      await removeKey(db, user.id, provider);
      return c.body(null, 204);
    });
}
