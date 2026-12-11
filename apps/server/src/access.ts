import { and, eq, getTableColumns, or, sql } from 'drizzle-orm';

import type { Db } from './db/client.ts';
import { piece } from './db/schema.ts';
import { isPieceId } from './ids.ts';

const { shareImage, ...pieceFields } = getTableColumns(piece);

/**
 * Reads each field, and a flag for the share image in place of its bytes. Thus the list of 100
 * pieces reads no image.
 */
export const PIECE_COLUMNS = {
  ...pieceFields,
  hasShareImage: sql<boolean>`${shareImage} is not null`,
};

export type PieceRow = Omit<typeof piece.$inferSelect, 'shareImage'> & {
  hasShareImage: boolean;
};

/**
 * Gives a piece that the caller can read (design 10.8): each piece to its owner, and a public
 * piece to each caller.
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
    .select(PIECE_COLUMNS)
    .from(piece)
    .where(and(eq(piece.id, id), reader))
    .limit(1);
  return rows[0] ?? null;
}

/** Gives a piece only to its owner (design 10.8). */
export async function ownedPiece(db: Db, id: string, userId: string): Promise<PieceRow | null> {
  if (!isPieceId(id)) {
    return null;
  }

  const rows = await db
    .select(PIECE_COLUMNS)
    .from(piece)
    .where(and(eq(piece.id, id), eq(piece.ownerId, userId)))
    .limit(1);
  return rows[0] ?? null;
}
