import type { Context } from 'hono';
import { Hono } from 'hono';

import { readablePiece } from '../access.ts';
import type { AppEnv } from '../app-env.ts';
import type { Db } from '../db/client.ts';
import type { ServerEnv } from '../env.ts';
import type { SharedPiece } from '../page/piece-html.ts';
import { pieceHtml } from '../page/piece-html.ts';
import type { TemplateSource } from '../page/template.ts';
import { publicNameOf } from './pieces.ts';

/** The cache of the page of a public piece (design 10.4). */
const PUBLIC_PAGE_CACHE = 'public, max-age=60';

/**
 * Finds the public piece of a link. The page reads no session: a private piece gets the answer of
 * a missing id, also for its owner, so the answer tells nobody that a private id exists.
 *
 * @param db The database.
 * @param id The id of the path.
 * @returns The piece, or `null` for a missing id and for a private piece.
 */
async function sharedPiece(db: Db, id: string): Promise<SharedPiece | null> {
  const readable = await readablePiece(db, id, null);
  if (!readable) {
    return null;
  }

  return {
    id: readable.id,
    title: readable.title,
    composer: readable.composer,
    publicName: await publicNameOf(db, readable.ownerId),
    shareImageAt: readable.shareImageAt,
  };
}

/**
 * Answers a path under `/m/` with the HTML of design 10.4: 200 with the tags of a public piece, or
 * 404 with the tags of the start page.
 *
 * @param c The context of the request.
 * @param piece The public piece, or `null`.
 * @param env The settings of the server.
 * @param template The template source.
 * @returns The HTML answer.
 */
async function pageAnswer(
  c: Context<AppEnv>,
  piece: SharedPiece | null,
  env: ServerEnv,
  template: TemplateSource,
): Promise<Response> {
  const html = pieceHtml(await template(), piece, env.siteUrl);
  c.header('Cache-Control', piece ? PUBLIC_PAGE_CACHE : 'private, no-store');
  return c.html(html, piece ? 200 : 404);
}

/**
 * Makes the routes of the pages of the links (design 10.3, 10.4): `GET /m/:id`, and each other
 * path under `/m/` as a missing piece.
 *
 * @param env The settings of the server.
 * @param db The database.
 * @param template The source of the template, the built `index.html`.
 * @returns The routes, for the mount at the root.
 */
export function pageRoutes(env: ServerEnv, db: Db, template: TemplateSource): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/m/:id', async (c) =>
      pageAnswer(c, await sharedPiece(db, c.req.param('id')), env, template),
    )
    .get('/m/*', (c) => pageAnswer(c, null, env, template));
}
