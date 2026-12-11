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

const PIECE_REPORT = z.strictObject({ reason: z.enum(REPORT_REASONS) });

const LIST_MAX_AGE_SEC = 20;

/** Escapes the wildcards of a `LIKE` pattern so that the text matches only itself. */
function likeText(text: string): string {
  return text.replaceAll(/[\\%_]/gu, (char) => `\\${char}`);
}

function beforeTime(text: string | undefined): Date | null {
  const time = text === undefined ? Number.NaN : Date.parse(text);
  return Number.isNaN(time) ? null : new Date(time);
}

/** Reads one page of the list "Discover" (design 10.6, 10.8). */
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
 * Makes the routes of the list "Discover" and of the reports (design 10.6, 10.8). The answer of
 * `GET /discover` names no caller, so a cache can keep it for a short time.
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

      // A report of an own piece stores nothing (design 10.6).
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
