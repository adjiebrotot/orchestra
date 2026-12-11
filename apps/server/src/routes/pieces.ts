import { and, desc, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import { fileTitle } from '@pawchestra/core/contract/file-title.ts';
import type { PieceDetail, PieceList, PieceSummary } from '@pawchestra/core/contract/api.ts';
import { LIMITS } from '@pawchestra/core/contract/api.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import type { PieceRow } from '../access.ts';
import { ownedPiece, PIECE_COLUMNS, readablePiece } from '../access.ts';
import type { AppEnv } from '../app-env.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import { piece, revision, user as userTable } from '../db/schema.ts';
import { errorAnswer } from '../errors.ts';
import { newPieceId } from '../ids.ts';
import type { LibraryLimit } from '../limits.ts';
import { lockLibrary, uploadAllowed, writeAllowed } from '../limits.ts';
import { cleanText } from '../text.ts';

const PIECE_UPLOAD = z.strictObject({ fileName: z.string(), midi: z.string() });

const PIECE_UPDATE = z.strictObject({
  title: z.string().optional(),
  composer: z.string().optional(),
  visibility: z.enum(['private', 'public']).optional(),
  listed: z.boolean().optional(),
});

const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/u;

/** The duration and the file rules do not depend on the section size. */
const UPLOAD_SECTION_SIZE = 'auto';

interface PieceChange {
  title?: string;
  composer?: string;
  visibility?: 'private' | 'public';
  listedAt?: Date | null;
  updatedAt: Date;
}

function pieceSummary(row: PieceRow): PieceSummary {
  return {
    id: row.id,
    title: row.title,
    composer: row.composer,
    visibility: row.visibility,
    kind: row.kind,
    revision: row.headNumber,
    durationSec: row.durationSec,
    hasShareImage: row.hasShareImage,
    listed: Boolean(row.listedAt),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function pieceDetail(
  row: PieceRow,
  userId: string | null,
  sharedBy: string | null,
): PieceDetail {
  return { ...pieceSummary(row), owner: row.ownerId === userId, sharedBy };
}

export async function publicNameOf(db: Db, userId: string): Promise<string | null> {
  const rows = await db
    .select({ publicName: userTable.publicName })
    .from(userTable)
    .where(eq(userTable.id, userId))
    .limit(1);
  return rows[0]?.publicName ?? null;
}

/**
 * Measures the bytes with no decode, so that the size check comes before the decode (design 10.8).
 */
function base64Bytes(text: string): number | null {
  if (text.length % 4 !== 0 || !BASE64.test(text)) {
    return null;
  }
  let padding = 0;
  if (text.endsWith('==')) {
    padding = 2;
  } else if (text.endsWith('=')) {
    padding = 1;
  }
  return (text.length / 4) * 3 - padding;
}

/** Checks the write limit of a user, and for an upload also the upload limit (design 10.8). */
export async function rateAnswer(
  c: Context,
  db: Db,
  userId: string,
  upload: boolean,
): Promise<Response | null> {
  const now = new Date();
  const write = await writeAllowed(db, userId, now);
  const uploads = !upload || (await uploadAllowed(db, userId, now));
  if (write && uploads) {
    return null;
  }
  return errorAnswer(c, 429, 'rate', 'The user made too many writes. Try again later.');
}

type FirstRevision = Pick<
  typeof revision.$inferInsert,
  'kind' | 'origin' | 'note' | 'midi' | 'scoreText'
>;

type InsertResult =
  | { readonly ok: true; readonly row: PieceRow }
  | { readonly ok: false; readonly limit: LibraryLimit };

/**
 * Stores a new piece and its first revision in one transaction (design 10.8, 11.8). The
 * transaction locks the library first so two parallel inserts cannot both pass a limit.
 */
export async function insertPiece(
  db: Db,
  values: Omit<typeof piece.$inferInsert, 'id'>,
  first: FirstRevision,
): Promise<InsertResult> {
  const added = first.midi.length + Buffer.byteLength(first.scoreText ?? '', 'utf8');
  return db.transaction(async (tx): Promise<InsertResult> => {
    const limit = await lockLibrary(tx, values.ownerId, true, added);
    if (limit) {
      return { ok: false, limit };
    }
    const rows = await tx
      .insert(piece)
      .values({ ...values, id: newPieceId() })
      .returning(PIECE_COLUMNS);
    const row = rows[0];
    if (!row) {
      throw new Error('The insert of the piece gave no row.');
    }
    await tx.insert(revision).values({ ...first, pieceId: row.id, number: 1 });
    return { ok: true, row };
  });
}

export function limitAnswer(c: Context, limit: LibraryLimit): Response {
  return errorAnswer(
    c,
    409,
    'limit',
    `The library has LIMITS.${limit} ${limit === 'pieces' ? 'pieces' : 'bytes'}.`,
  );
}

/**
 * Handles `POST /api/pieces` (design 10.6, 3.3, 8.2). The composer is empty, because the second
 * line of `fileTitle()` is the file name when the file has a sequence name, and a file name is
 * no composer.
 */
async function uploadPiece(c: Context<AppEnv>, db: Db): Promise<Response> {
  const user = c.var.user;
  if (!user) {
    return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
  }
  const limited = await rateAnswer(c, db, user.id, true);
  if (limited) {
    return limited;
  }
  const body = await readBody(c, PIECE_UPLOAD);
  if (!body.ok) {
    return body.answer;
  }

  const fileName = cleanText(body.value.fileName, LIMITS.titleChars);
  if (fileName === '') {
    return errorAnswer(c, 400, 'invalid', 'The field fileName is empty.');
  }
  const size = base64Bytes(body.value.midi);
  if (size === null) {
    return errorAnswer(c, 400, 'invalid', 'The field midi is not base64 text.');
  }
  if (size > LIMITS.uploadBytes) {
    return errorAnswer(c, 413, 'too-large', 'The MIDI file is larger than LIMITS.uploadBytes.');
  }

  const midi = new Uint8Array(Buffer.from(body.value.midi, 'base64'));
  const result = buildScore(midi, UPLOAD_SECTION_SIZE);
  if (!result.ok) {
    return errorAnswer(c, 422, 'file', 'The file rules refuse the MIDI file.', {
      fileError: result.error,
    });
  }

  const { title } = fileTitle(result.score.sequenceName, fileName);
  const inserted = await insertPiece(
    db,
    {
      ownerId: user.id,
      title: cleanText(title, LIMITS.titleChars) || fileName,
      composer: '',
      visibility: 'private',
      headNumber: 1,
      kind: 'midi',
      durationSec: Math.round(result.score.durationSec),
    },
    { kind: 'midi', origin: 'upload', midi },
  );
  if (!inserted.ok) {
    return limitAnswer(c, inserted.limit);
  }
  c.header('Cache-Control', 'private, no-store');
  return c.json(pieceDetail(inserted.row, user.id, user.publicName ?? null), 201);
}

/** Handles `PATCH /api/pieces/:id` (design 10.6). */
async function updatePiece(c: Context<AppEnv>, db: Db): Promise<Response> {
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
  const body = await readBody(c, PIECE_UPDATE);
  if (!body.ok) {
    return body.answer;
  }

  const change: PieceChange = { updatedAt: new Date() };
  if (body.value.title !== undefined) {
    change.title = cleanText(body.value.title, LIMITS.titleChars);
    if (change.title === '') {
      return errorAnswer(c, 400, 'invalid', 'The field title is empty.');
    }
  }
  if (body.value.composer !== undefined) {
    change.composer = cleanText(body.value.composer, LIMITS.titleChars);
  }
  if (body.value.visibility !== undefined) {
    change.visibility = body.value.visibility;
  }
  // Only a public piece stays in the list "Discover", and a listed piece keeps its place.
  const visibility = change.visibility ?? owned.visibility;
  const listed = visibility === 'public' && (body.value.listed ?? Boolean(owned.listedAt));
  if (listed !== Boolean(owned.listedAt)) {
    change.listedAt = listed ? change.updatedAt : null;
  }

  const rows = await db
    .update(piece)
    .set(change)
    .where(and(eq(piece.id, owned.id), eq(piece.ownerId, user.id)))
    .returning(PIECE_COLUMNS);
  const row = rows[0];
  if (!row) {
    return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
  }
  c.header('Cache-Control', 'private, no-store');
  return c.json(pieceDetail(row, user.id, user.publicName ?? null));
}

function midiDisposition(title: string): string {
  const plain = title.replaceAll(/[^\w .-]/gu, '_');
  // RFC 8187 keeps these four characters out of an encoded value.
  const encoded = encodeURIComponent(title).replaceAll(
    /['()*]/gu,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `attachment; filename="${plain}.mid"; filename*=UTF-8''${encoded}.mid`;
}

/** A revision never changes, so the `ETag` of its number stays true. */
export function revisionCached(c: Context, number: number): boolean {
  const etag = `"${number}"`;
  c.header('ETag', etag);
  c.header('Cache-Control', 'private, no-cache');
  return c.req.header('If-None-Match') === etag;
}

/** Answers with the MIDI bytes of one revision (design 10.6). The caller checks access first. */
export async function midiAnswer(
  c: Context,
  db: Db,
  readable: PieceRow,
  number: number,
): Promise<Response> {
  if (revisionCached(c, number)) {
    return c.body(null, 304);
  }
  const rows = await db
    .select({ midi: revision.midi })
    .from(revision)
    .where(and(eq(revision.pieceId, readable.id), eq(revision.number, number)))
    .limit(1);
  const found = rows[0];
  if (!found) {
    return errorAnswer(c, 404, 'not-found', 'The piece has no revision of this number.');
  }
  c.header('Content-Type', 'audio/midi');
  c.header('Content-Disposition', midiDisposition(readable.title));
  c.header('X-Content-Type-Options', 'nosniff');
  return c.body(new Uint8Array(found.midi));
}

/** Makes the routes of the pieces (design 10.6, 10.8). */
export function pieceRoutes(db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/pieces', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }

      const rows = await db
        .select(PIECE_COLUMNS)
        .from(piece)
        .where(eq(piece.ownerId, user.id))
        .orderBy(desc(piece.updatedAt));
      const list: PieceList = { pieces: rows.map(pieceSummary) };
      c.header('Cache-Control', 'private, no-store');
      return c.json(list);
    })
    .post('/pieces', (c) => uploadPiece(c, db))
    .get('/pieces/:id', async (c) => {
      const userId = c.var.user?.id ?? null;
      const readable = await readablePiece(db, c.req.param('id'), userId);
      if (!readable) {
        return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
      }

      const sharedBy = await publicNameOf(db, readable.ownerId);
      c.header('Cache-Control', 'private, no-store');
      return c.json(pieceDetail(readable, userId, sharedBy));
    })
    .patch('/pieces/:id', (c) => updatePiece(c, db))
    .delete('/pieces/:id', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const owned = await ownedPiece(db, c.req.param('id'), user.id);
      if (!owned) {
        return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
      }
      const limited = await rateAnswer(c, db, user.id, false);
      if (limited) {
        return limited;
      }

      // The foreign key deletes the revisions.
      await db.delete(piece).where(and(eq(piece.id, owned.id), eq(piece.ownerId, user.id)));
      return c.body(null, 204);
    })
    .get('/pieces/:id/midi', async (c) => {
      const readable = await readablePiece(db, c.req.param('id'), c.var.user?.id ?? null);
      if (!readable) {
        return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
      }

      return midiAnswer(c, db, readable, readable.headNumber);
    });
}
