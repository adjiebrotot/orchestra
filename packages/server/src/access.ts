import { and, eq, or } from 'drizzle-orm';

import type { Db } from './db/client.ts';
import { piece } from './db/schema.ts';
import { isPieceId } from './ids.ts';

/** A row of the table `piece`. */
export type PieceRow = typeof piece.$inferSelect;

/**
 * Gives a piece that the caller can read (design 10.8): each piece to its owner, and a public
 * piece to each caller, also with no session. Each route of a piece calls this function or
 * {@link ownedPiece} before it reads a field or a byte.
 *
 * @param db The database.
 * @param id The id of the path. A text that is no piece id gives `null` with no query.
 * @param userId The id of the user of the session, or `null` with no session.
 * @returns The piece, or `null` for a missing id and for a piece that the caller cannot read.
 */
export async function readablePiece(
  db: Db,
  id: string,
  userId: string | null,
): Promise<PieceRow | null> {
  if (!isPieceId(id)) {
    return null;
  }

  const reader =
    userId === null
      ? eq(piece.visibility, 'public')
      : or(eq(piece.visibility, 'public'), eq(piece.ownerId, userId));
  const rows = await db
    .select()
    .from(piece)
    .where(and(eq(piece.id, id), reader))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * Gives a piece only to its owner (design 10.8). A write route calls it before it changes a
 * field.
 *
 * @param db The database.
 * @param id The id of the path. A text that is no piece id gives `null` with no query.
 * @param userId The id of the user of the session.
 * @returns The piece, or `null` for a missing id and for a piece of a different user.
 */
export async function ownedPiece(db: Db, id: string, userId: string): Promise<PieceRow | null> {
  if (!isPieceId(id)) {
    return null;
  }

  const rows = await db
    .select()
    .from(piece)
    .where(and(eq(piece.id, id), eq(piece.ownerId, userId)))
    .limit(1);
  return rows[0] ?? null;
}
