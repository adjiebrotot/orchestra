import { and, desc, eq, ilike, isNotNull, lt, or, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';

import type { DiscoverList, DiscoverPiece } from '@pawchestra/core/contract/api.ts';
import { DISCOVER, REPORT_REASONS } from '@pawchestra/core/contract/api.ts';
import { readablePiece } from '../access.ts';
import type { AppEnv } from '../app-env.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import { piece, report, user as userTable } from '../db/schema.ts';
import { errorAnswer } from '../errors.ts';
import { cleanText } from '../text.ts';
import { rateAnswer } from './pieces.ts';

/** The schema of the body of `POST /api/pieces/:id/report` (`PieceReport`). */
const PIECE_REPORT = z.strictObject({ reason: z.enum(REPORT_REASONS) });

/** The time that a browser and the CDN keep one page of the list, in seconds. */
const LIST_MAX_AGE_SEC = 20;

/**
 * Escapes the wildcards of a `LIKE` pattern in a search text, so that the text matches only
 * itself.
 *
 * @param text The search text.
 * @returns The text with a backslash before each `%`, `_`, and backslash.
 */
function likeText(text: string): string {
  return text.replaceAll(/[\\%_]/gu, (char) => `\\${char}`);
}

/**
 * Reads the query `before` of the list: the time of the last piece of the page before.
 *
 * @param text The value of the query, or `undefined`.
 * @returns The time, or `null` for no value and for a text that is no time.
 */
function beforeTime(text: string | undefined): Date | null {
  const time = text === undefined ? Number.NaN : Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
}

/**
 * Reads one page of the list "Discover" (design 10.6): each public piece that its owner listed,
 * the newest first. A piece with `DISCOVER.hideReports` reports does not show (10.8).
 *
 * @param db The database.
 * @param query The search text for the title and the composer, or an empty text.
 * @param before The time of the last piece of the page before, or `null` for the first page.
 * @returns The page, and the value of `before` for the next page.
 */
async function discoverPage(db: Db, query: string, before: Date | null): Promise<DiscoverList> {
  const pattern = `%${likeText(query)}%`;
  const reports = sql<number>`(select count(*) from ${report} where ${report.pieceId} = ${piece.id})`;
  const rows = await db
    .select({
      id: piece.id,
      title: piece.title,
      composer: piece.composer,
      durationSec: piece.durationSec,
      sharedBy: userTable.publicName,
      listedAt: piece.listedAt,
    })
    .from(piece)
    .innerJoin(userTable, eq(userTable.id, piece.ownerId))
    .where(
      and(
        eq(piece.visibility, 'public'),
        isNotNull(piece.listedAt),
        before ? lt(piece.listedAt, before) : undefined,
        query ? or(ilike(piece.title, pattern), ilike(piece.composer, pattern)) : undefined,
        sql`${reports} < ${DISCOVER.hideReports}`,
      ),
    )
    .orderBy(desc(piece.listedAt))
    .limit(DISCOVER.pageSize + 1);

  const pieces: DiscoverPiece[] = [];
  for (const row of rows.slice(0, DISCOVER.pageSize)) {
    if (row.listedAt) {
      pieces.push({ ...row, listedAt: row.listedAt.toISOString() });
    }
  }
  const more = rows.length > DISCOVER.pageSize;
  return { pieces, next: more ? (pieces.at(-1)?.listedAt ?? null) : null };
}

/**
 * Makes the routes of the list "Discover" and of the reports (design 10.6, 10.8).
 *
 * - `GET /discover` gives one page of the listed pieces to each caller. The answer names no
 *   caller, so a cache can keep it for a short time.
 * - `POST /pieces/:id/report` stores the report of a user for a public piece. A second report of
 *   the same user replaces the first, and the owner cannot report an own piece.
 *
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function discoverRoutes(db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/discover', async (c) => {
      const query = cleanText(c.req.query('q') ?? '', DISCOVER.queryChars);
      const list = await discoverPage(db, query, beforeTime(c.req.query('before')));
      c.header('Cache-Control', `public, max-age=${LIST_MAX_AGE_SEC}`);
      return c.json(list);
    })
    .post('/pieces/:id/report', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const readable = await readablePiece(db, c.req.param('id'), null);
      if (!readable) {
        return errorAnswer(c, 404, 'not-found', 'No public piece has this id.');
      }
      const limited = await rateAnswer(c, db, user.id, false);
      if (limited) {
        return limited;
      }
      const body = await readBody(c, PIECE_REPORT);
      if (!body.ok) {
        return body.answer;
      }

      if (readable.ownerId !== user.id) {
        const { reason } = body.value;
        await db
          .insert(report)
          .values({ pieceId: readable.id, reporterId: user.id, reason })
          .onConflictDoUpdate({
            target: [report.pieceId, report.reporterId],
            set: { reason, createdAt: new Date() },
          });
      }
      return c.body(null, 204);
    });
}
