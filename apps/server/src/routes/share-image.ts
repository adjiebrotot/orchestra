import { and, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { Hono } from 'hono';

import { LIMITS, SHARE_IMAGE_SIZE } from '@pawchestra/core/contract/api.ts';
import { ownedPiece, readablePiece } from '../access.ts';
import type { AppEnv } from '../app-env.ts';
import type { Db } from '../db/client.ts';
import { piece } from '../db/schema.ts';
import { errorAnswer } from '../errors.ts';
import { jpegSize } from '../jpeg.ts';
import { rateAnswer } from './pieces.ts';

/** The cache of the share image of a public piece: the time of the cache of its page (10.4). */
const PUBLIC_IMAGE_CACHE = 'public, max-age=60';

/**
 * Handles `PUT /api/pieces/:id/share-image` (design 10.4). The owner sends the JPEG bytes. The
 * server accepts only a JPEG of exactly `SHARE_IMAGE_SIZE`, with at most
 * `LIMITS.shareImageBytes`. It reads the size from the frame header of the file.
 *
 * @param c The context of the request.
 * @param db The database.
 * @returns The answer 204, or an error.
 */
async function putShareImage(c: Context<AppEnv>, db: Db): Promise<Response> {
  const user = c.var.user;
  if (!user) {
    return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
  }
  const owned = await ownedPiece(db, c.req.param('id') ?? '', user.id);
  if (!owned) {
    return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
  }
  const limited = await rateAnswer(c, db, user.id, false);
  if (limited) {
    return limited;
  }

  const bytes = new Uint8Array(await c.req.arrayBuffer());
  if (bytes.length > LIMITS.shareImageBytes) {
    return errorAnswer(c, 413, 'too-large', 'The image is larger than LIMITS.shareImageBytes.');
  }
  const size = jpegSize(bytes);
  if (size?.width !== SHARE_IMAGE_SIZE.width || size.height !== SHARE_IMAGE_SIZE.height) {
    return errorAnswer(c, 400, 'invalid', 'The body is not a JPEG of 1200 × 630.');
  }

  await db
    .update(piece)
    .set({ shareImage: bytes, shareImageAt: new Date() })
    .where(and(eq(piece.id, owned.id), eq(piece.ownerId, user.id)));
  return c.body(null, 204);
}

/**
 * Reads the bytes of the share image of a piece. The caller checks the access first.
 *
 * @param db The database.
 * @param pieceId The id of the piece.
 * @returns The JPEG bytes, or `null` with no image.
 */
async function shareImageBytes(db: Db, pieceId: string): Promise<Uint8Array | null> {
  const rows = await db
    .select({ shareImage: piece.shareImage })
    .from(piece)
    .where(eq(piece.id, pieceId))
    .limit(1);
  return rows[0]?.shareImage ?? null;
}

/**
 * Handles `GET /api/pieces/:id/share.jpg` (design 10.4): the share image for each reader, with
 * `nosniff` and the time of the image as the `ETag`.
 *
 * @param c The context of the request.
 * @param db The database.
 * @returns The JPEG, the answer 304 for a known `ETag`, or 404.
 */
async function getShareImage(c: Context<AppEnv>, db: Db): Promise<Response> {
  const readable = await readablePiece(db, c.req.param('id') ?? '', c.var.user?.id ?? null);
  if (!readable?.hasShareImage || !readable.shareImageAt) {
    return errorAnswer(c, 404, 'not-found', 'No share image for this caller.');
  }

  const etag = `"${readable.shareImageAt.getTime()}"`;
  c.header('ETag', etag);
  c.header(
    'Cache-Control',
    readable.visibility === 'public' ? PUBLIC_IMAGE_CACHE : 'private, no-cache',
  );
  c.header('X-Content-Type-Options', 'nosniff');
  if (c.req.header('If-None-Match') === etag) {
    return c.body(null, 304);
  }
  const bytes = await shareImageBytes(db, readable.id);
  if (!bytes) {
    return errorAnswer(c, 404, 'not-found', 'No share image for this caller.');
  }
  c.header('Content-Type', 'image/jpeg');
  return c.body(new Uint8Array(bytes));
}

/**
 * Makes the routes of the share image of a piece (design 10.4, 10.6).
 *
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function shareImageRoutes(db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .put('/pieces/:id/share-image', (c) => putShareImage(c, db))
    .get('/pieces/:id/share.jpg', (c) => getShareImage(c, db));
}
