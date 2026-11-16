import { count, eq, sql } from 'drizzle-orm';

import { LIMITS } from '../../../src/library/api.ts';
import type { Db } from './db/client.ts';
import { piece, rateBucket, revision } from './db/schema.ts';

/**
 * The write limits of one user (design 10.8). A person who renames, shares, and sets a share image
 * makes a few writes in a minute. The limits stop a script that fills the database, together with
 * `LIMITS.pieces` and `LIMITS.userBytes`.
 */
export const WRITE_LIMITS = {
  /** The largest number of writes in one minute: each write route of a piece. */
  perMinute: 30,
  /** The largest number of uploads in one hour. */
  uploadsPerHour: 20,
} as const;

/** One minute, in milliseconds. */
const MINUTE_MS = 60_000;

/** One hour, in milliseconds. */
const HOUR_MS = 60 * MINUTE_MS;

/**
 * Counts one request in a fixed window counter of `rate_bucket` (design 10.5, 10.8). The window
 * starts at a multiple of its length. The first request of a new window sets the count to 1. A
 * refused request counts too, so a script that keeps on trying stays refused.
 *
 * @param db The database.
 * @param key The key of the counter, such as `write:<user id>`.
 * @param max The largest count of one window.
 * @param windowMs The length of the window, in milliseconds.
 * @param now The time of the request.
 * @returns True if the request is in the limit.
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

/**
 * Counts one write of a user against `WRITE_LIMITS.perMinute`.
 *
 * @param db The database.
 * @param userId The id of the user.
 * @param now The time of the request.
 * @returns True if the write is in the limit. False gives the answer 429 `rate`.
 */
export function writeAllowed(db: Db, userId: string, now: Date): Promise<boolean> {
  return takeRate(db, `write:${userId}`, WRITE_LIMITS.perMinute, MINUTE_MS, now);
}

/**
 * Counts one upload of a user against `WRITE_LIMITS.uploadsPerHour`.
 *
 * @param db The database.
 * @param userId The id of the user.
 * @param now The time of the request.
 * @returns True if the upload is in the limit. False gives the answer 429 `rate`.
 */
export function uploadAllowed(db: Db, userId: string, now: Date): Promise<boolean> {
  return takeRate(db, `upload:${userId}`, WRITE_LIMITS.uploadsPerHour, HOUR_MS, now);
}

/**
 * Counts the pieces of a user, for `LIMITS.pieces`.
 *
 * @param db The database.
 * @param userId The id of the user.
 * @returns The number of pieces.
 */
export async function pieceCount(db: Db, userId: string): Promise<number> {
  const rows = await db.select({ pieces: count() }).from(piece).where(eq(piece.ownerId, userId));
  return rows[0]?.pieces ?? 0;
}

/**
 * Sums the stored bytes of a user, for `LIMITS.userBytes`: the MIDI bytes and the score texts of
 * each revision of each piece of the user.
 *
 * @param db The database.
 * @param userId The id of the user.
 * @returns The sum, in bytes.
 */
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

/**
 * Counts the revisions of a piece, for `LIMITS.revisions`.
 *
 * @param db The database.
 * @param pieceId The id of the piece.
 * @returns The number of revisions.
 */
export async function revisionCount(db: Db, pieceId: string): Promise<number> {
  const rows = await db
    .select({ revisions: count() })
    .from(revision)
    .where(eq(revision.pieceId, pieceId));
  return rows[0]?.revisions ?? 0;
}

/**
 * The class id of the advisory lock of the library limits of one user (design 10.8). The second
 * key of the lock is `hashtext()` of the user id, so two users do not wait for each other.
 */
const LIBRARY_LOCK = 4_177_012;

/** A library limit that a new piece or a new revision would pass. */
export type LibraryLimit = 'pieces' | 'userBytes';

/**
 * Locks the library of one user until the end of the transaction, and checks `LIMITS.pieces`
 * and `LIMITS.userBytes` for a write (design 10.8). Call it in the transaction of the insert,
 * before the insert. In READ COMMITTED, each count after the lock sees the rows of the writes
 * before it, so two parallel writes cannot both pass a limit, also on several instances.
 *
 * @param tx The transaction of the write.
 * @param userId The id of the user.
 * @param newPiece True when the write adds a piece.
 * @param added The bytes that the write adds: the MIDI bytes and the score text.
 * @returns The limit that the write would pass, or `null` when the library has room.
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
