import { count, eq, sql } from 'drizzle-orm';

import { LIMITS } from '@pawchestra/core/contract/api.ts';
import type { Db } from './db/client.ts';
import { piece, rateBucket, revision } from './db/schema.ts';

/** The write limits of one user (design 10.8). */
const WRITE_LIMITS = {
  perMinute: 30,
  uploadsPerHour: 20,
} as const;

const MINUTE_MS = 60_000;

const HOUR_MS = 60 * MINUTE_MS;

/**
 * Counts one request in a fixed window counter of `rate_bucket` (design 10.5, 10.8). A refused
 * request counts too, so a script that keeps on trying stays refused. `windowMs` is in
 * milliseconds.
 */
async function takeRate(
  db: Db,
  key: string,
  max: number,
  windowMs: number,
  now: Date,
): Promise<boolean> {
  const windowStart = new Date(Math.floor(now.getTime() / windowMs) * windowMs);
  const rows = await db
    .insert(rateBucket)
    .values({ key, windowStart, count: 1 })
    .onConflictDoUpdate({
      target: rateBucket.key,
      set: {
        count: sql`case when ${rateBucket.windowStart} = excluded.window_start then ${rateBucket.count} + 1 else 1 end`,
        windowStart: sql`excluded.window_start`,
      },
    })
    .returning({ count: rateBucket.count });
  return (rows[0]?.count ?? 0) <= max;
}

export function writeAllowed(db: Db, userId: string, now: Date): Promise<boolean> {
  return takeRate(db, `write:${userId}`, WRITE_LIMITS.perMinute, MINUTE_MS, now);
}

export function uploadAllowed(db: Db, userId: string, now: Date): Promise<boolean> {
  return takeRate(db, `upload:${userId}`, WRITE_LIMITS.uploadsPerHour, HOUR_MS, now);
}

export async function pieceCount(db: Db, userId: string): Promise<number> {
  const rows = await db.select({ pieces: count() }).from(piece).where(eq(piece.ownerId, userId));
  return rows[0]?.pieces ?? 0;
}

export async function userBytes(db: Db, userId: string): Promise<number> {
  const rows = await db
    .select({
      bytes: sql<string>`coalesce(sum(octet_length(${revision.midi}) + coalesce(octet_length(${revision.scoreText}), 0)), 0)`,
    })
    .from(revision)
    .innerJoin(piece, eq(revision.pieceId, piece.id))
    .where(eq(piece.ownerId, userId));
  return Number(rows[0]?.bytes ?? 0);
}

export async function revisionCount(db: Db, pieceId: string): Promise<number> {
  const rows = await db
    .select({ revisions: count() })
    .from(revision)
    .where(eq(revision.pieceId, pieceId));
  return rows[0]?.revisions ?? 0;
}

/**
 * The class id of the advisory lock of the library limits of one user (design 10.8). The number has
 * no meaning. It only differs from `USAGE_LOCK` of `routes/ai.ts`.
 */
const LIBRARY_LOCK = 4_177_012;

export type LibraryLimit = 'pieces' | 'userBytes';

/**
 * Locks the library of one user until the end of the transaction, and checks `LIMITS.pieces`
 * and `LIMITS.userBytes` (design 10.8). Call it in the transaction of the insert, before the
 * insert. In READ COMMITTED, each count after the lock sees the rows of the writes before it, so
 * two parallel writes cannot both pass a limit.
 */
export async function lockLibrary(
  tx: Db,
  userId: string,
  newPiece: boolean,
  added: number,
): Promise<LibraryLimit | null> {
  await tx.execute(sql`select pg_advisory_xact_lock(${LIBRARY_LOCK}, hashtext(${userId}))`);
  if (newPiece && (await pieceCount(tx, userId)) >= LIMITS.pieces) {
    return 'pieces';
  }
  if ((await userBytes(tx, userId)) + added > LIMITS.userBytes) {
    return 'userBytes';
  }
  return null;
}
