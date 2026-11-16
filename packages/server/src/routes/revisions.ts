import { and, desc, eq } from 'drizzle-orm';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { z } from 'zod';

import type {
  Problem,
  RevisionInfo,
  RevisionKind,
  RevisionList,
  RevisionOrigin,
  ScoreAnswer,
} from '../../../../src/library/api.ts';
import { LIMITS } from '../../../../src/library/api.ts';
import { normalizeScore } from '../../../../src/notation/bars.ts';
import { checkScore } from '../../../../src/notation/check.ts';
import { buildScore } from '../../../../src/score/score.ts';
import type { PieceRow } from '../access.ts';
import { ownedPiece, PIECE_COLUMNS, readablePiece } from '../access.ts';
import type { AppEnv } from '../app-env.ts';
import { readBody } from '../body.ts';
import type { Db } from '../db/client.ts';
import { piece, revision } from '../db/schema.ts';
import { errorAnswer } from '../errors.ts';
import { lockLibrary, revisionCount } from '../limits.ts';
import { cleanText } from '../text.ts';
import { limitAnswer, midiAnswer, pieceDetail, rateAnswer, revisionCached } from './pieces.ts';

/** The schema of a revision number in a body. */
const REVISION_NUMBER = z.int().min(1);

/** The schema of the body of `POST /api/pieces/:id/revisions` (`SaveRequest`, design 11.7). */
const SAVE_REQUEST = z.union([
  z.strictObject({
    parent: REVISION_NUMBER,
    text: z.string(),
    origin: z.enum(['manual', 'ai-edit']),
    note: z.string(),
  }),
  z.strictObject({ parent: REVISION_NUMBER, restore: REVISION_NUMBER }),
]);

/** The pattern of a revision number in a path. */
const NUMBER_PATTERN = /^[1-9]\d{0,8}$/u;

/** The content of a new revision. */
export interface RevisionContent {
  /** What the revision holds. */
  readonly kind: RevisionKind;
  /** How the revision came. */
  readonly origin: RevisionOrigin;
  /** The number of the revision that the change started from, or `null`. */
  readonly parent: number | null;
  /** The clean note. */
  readonly note: string;
  /** The MIDI bytes. */
  readonly midi: Uint8Array;
  /** The score text of the kind `score`, else `null`. */
  readonly scoreText: string | null;
  /** The rounded length of the music, in seconds. */
  readonly durationSec: number;
}

/** A score text that passed the checks, with its bytes. */
export interface CheckedText {
  /** The text in the layout of the profile. */
  readonly text: string;
  /** The MIDI bytes that the server made from the text. */
  readonly midi: Uint8Array;
  /** The rounded length of the music, in seconds. */
  readonly durationSec: number;
}

/**
 * Reads the revision number of a path.
 *
 * @param text The text of the path.
 * @returns The number, or `null` for a text that is no revision number.
 */
function pathNumber(text: string): number | null {
  return NUMBER_PATTERN.test(text) ? Number(text) : null;
}

/**
 * Gives the rounded length of MIDI bytes in seconds, with the file rules of design 3.3.
 *
 * @param midi The MIDI bytes.
 * @returns The length, or `null` when the file rules refuse the bytes.
 */
export function midiSeconds(midi: Uint8Array): number | null {
  const built = buildScore(midi, 'auto');
  return built.ok ? Math.round(built.score.durationSec) : null;
}

/**
 * Checks a score text as a save does (design 11.5, 11.7): `normalizeScore()` writes the layout of
 * the profile, and `checkScore()` gives the problems or the MIDI bytes. The server stores its own
 * bytes, so the stored sound always comes from the stored text.
 *
 * @param text The score text of the page or of the model.
 * @returns The checked text, or the problems.
 */
export function checkedText(
  text: string,
): { ok: true; checked: CheckedText } | { ok: false; problems: readonly Problem[] } {
  const normal = normalizeScore(text);
  const check = checkScore(normal);
  if (!check.ok) {
    return { ok: false, problems: check.problems };
  }
  // checkScore() builds the score of the bytes as its last step, so the bytes pass again.
  const durationSec = midiSeconds(check.midi.bytes) ?? 0;
  return { ok: true, checked: { text: normal, midi: check.midi.bytes, durationSec } };
}

/**
 * Adds a revision as the new head of a piece in one transaction. The transaction first locks the
 * library of the owner and checks `LIMITS.userBytes` (`lockLibrary()`, design 10.8), so two
 * parallel saves cannot both pass the limit. The update of the piece needs the head that the
 * caller read, so two saves from one parent give one new head, and the second gets `conflict`.
 *
 * @param db The database.
 * @param owned The piece, as the caller read it.
 * @param content The content of the revision.
 * @returns The new row of the piece, `conflict` when the head changed after the read, or
 *   `userBytes` when the library is full.
 */
export async function addRevision(
  db: Db,
  owned: PieceRow,
  content: RevisionContent,
): Promise<PieceRow | 'conflict' | 'userBytes'> {
  const added = content.midi.length + Buffer.byteLength(content.scoreText ?? '', 'utf8');
  return db.transaction(async (tx): Promise<PieceRow | 'conflict' | 'userBytes'> => {
    if (await lockLibrary(tx, owned.ownerId, false, added)) {
      return 'userBytes';
    }
    const number = owned.headNumber + 1;
    const rows = await tx
      .update(piece)
      .set({
        headNumber: number,
        kind: content.kind,
        durationSec: content.durationSec,
        updatedAt: new Date(),
      })
      .where(and(eq(piece.id, owned.id), eq(piece.headNumber, owned.headNumber)))
      .returning(PIECE_COLUMNS);
    const row = rows[0];
    if (!row) {
      return 'conflict';
    }
    await tx.insert(revision).values({
      pieceId: owned.id,
      number,
      kind: content.kind,
      origin: content.origin,
      parent: content.parent,
      note: content.note,
      midi: content.midi,
      scoreText: content.scoreText,
    });
    return row;
  });
}

/**
 * Gives the content of a restore (design 11.7): the kind, the bytes, and the text of an old
 * revision, with the origin `restore` and that revision as the parent.
 *
 * @param db The database.
 * @param pieceId The id of the piece.
 * @param number The number of the revision to restore.
 * @returns The content, or `null` for a missing revision.
 */
async function restoreContent(
  db: Db,
  pieceId: string,
  number: number,
): Promise<RevisionContent | null> {
  const rows = await db
    .select({ kind: revision.kind, midi: revision.midi, scoreText: revision.scoreText })
    .from(revision)
    .where(and(eq(revision.pieceId, pieceId), eq(revision.number, number)))
    .limit(1);
  const source = rows[0];
  if (!source) {
    return null;
  }
  const midi = new Uint8Array(source.midi);
  return {
    kind: source.kind,
    origin: 'restore',
    parent: number,
    note: '',
    midi,
    scoreText: source.scoreText,
    durationSec: midiSeconds(midi) ?? 0,
  };
}

/**
 * Handles `POST /api/pieces/:id/revisions` (design 11.7): a save of a score text, or a restore of
 * an old revision. The steps are in this order: the session, the owner, the write limit, the
 * schema, the parent, `LIMITS.revisions`, the checks of the text, and `LIMITS.userBytes`.
 *
 * @param c The context of the request.
 * @param db The database.
 * @returns The answer 201 with the `PieceDetail` of the new head, or an error.
 */
async function saveRevision(c: Context<AppEnv>, db: Db): Promise<Response> {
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
  const body = await readBody(c, SAVE_REQUEST);
  if (!body.ok) {
    return body.answer;
  }

  const request = body.value;
  if (request.parent !== owned.headNumber) {
    return errorAnswer(c, 409, 'conflict', 'The parent is not the head of the piece.');
  }
  if ((await revisionCount(db, owned.id)) >= LIMITS.revisions) {
    return errorAnswer(c, 409, 'limit', 'The piece has LIMITS.revisions revisions.');
  }

  let content: RevisionContent;
  if ('restore' in request) {
    const restored = await restoreContent(db, owned.id, request.restore);
    if (!restored) {
      return errorAnswer(c, 404, 'not-found', 'The piece has no revision of this number.');
    }
    content = restored;
  } else {
    const result = checkedText(request.text);
    if (!result.ok) {
      return errorAnswer(c, 422, 'score', 'The score text has problems.', {
        problems: [...result.problems],
      });
    }
    content = {
      kind: 'score',
      origin: request.origin,
      parent: request.parent,
      note: cleanText(request.note, LIMITS.noteChars),
      midi: result.checked.midi,
      scoreText: result.checked.text,
      durationSec: result.checked.durationSec,
    };
  }
  const row = await addRevision(db, owned, content);
  if (row === 'userBytes') {
    return limitAnswer(c, row);
  }
  if (row === 'conflict') {
    return errorAnswer(c, 409, 'conflict', 'The parent is not the head of the piece.');
  }
  c.header('Cache-Control', 'private, no-store');
  return c.json(pieceDetail(row, user.id, user.publicName ?? null), 201);
}

/**
 * Answers with the score text of one revision (design 10.6). The text is `null` for the kind
 * `midi`, and the page then makes the text from the MIDI bytes (11.3).
 *
 * @param c The context of the request.
 * @param db The database.
 * @param pieceId The id of a piece that the caller can read.
 * @param number The number of the revision.
 * @returns The `ScoreAnswer`, the answer 304 for a known `ETag`, or 404.
 */
async function scoreAnswer(c: Context, db: Db, pieceId: string, number: number): Promise<Response> {
  if (revisionCached(c, number)) {
    return c.body(null, 304);
  }
  const rows = await db
    .select({ kind: revision.kind, scoreText: revision.scoreText })
    .from(revision)
    .where(and(eq(revision.pieceId, pieceId), eq(revision.number, number)))
    .limit(1);
  const found = rows[0];
  if (!found) {
    return errorAnswer(c, 404, 'not-found', 'The piece has no revision of this number.');
  }
  const answer: ScoreAnswer = {
    revision: number,
    kind: found.kind,
    text: found.kind === 'score' ? found.scoreText : null,
  };
  return c.json(answer);
}

/**
 * Gives the piece of the owner and the revision number of the path, or the answer of the error.
 *
 * @param c The context of the request.
 * @param db The database.
 * @returns The piece and the number, or the answer 401 or 404.
 */
async function ownedRevision(
  c: Context<AppEnv>,
  db: Db,
): Promise<{ owned: PieceRow; number: number } | Response> {
  const user = c.var.user;
  if (!user) {
    return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
  }
  const owned = await ownedPiece(db, c.req.param('id') ?? '', user.id);
  const number = pathNumber(c.req.param('n') ?? '');
  if (!owned || number === null) {
    return errorAnswer(c, 404, 'not-found', 'No revision for this caller.');
  }
  return { owned, number };
}

/**
 * Makes the routes of the revisions and of the score (design 10.6, 11.7): the score of the head,
 * the versions list, a save or a restore, the MIDI bytes and the score of one revision, and the
 * delete of a revision that is not the head. Only the score of the head has each reader. Each
 * other route has only the owner.
 *
 * @param db The database.
 * @returns The routes, for the mount at `/api`.
 */
export function revisionRoutes(db: Db): Hono<AppEnv> {
  return new Hono<AppEnv>()
    .get('/pieces/:id/score', async (c) => {
      const readable = await readablePiece(db, c.req.param('id'), c.var.user?.id ?? null);
      if (!readable) {
        return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
      }

      return scoreAnswer(c, db, readable.id, readable.headNumber);
    })
    .get('/pieces/:id/revisions', async (c) => {
      const user = c.var.user;
      if (!user) {
        return errorAnswer(c, 401, 'signed-out', 'The route needs a user.');
      }
      const owned = await ownedPiece(db, c.req.param('id'), user.id);
      if (!owned) {
        return errorAnswer(c, 404, 'not-found', 'No piece for this caller.');
      }

      const rows = await db
        .select({
          number: revision.number,
          kind: revision.kind,
          origin: revision.origin,
          parent: revision.parent,
          note: revision.note,
          createdAt: revision.createdAt,
        })
        .from(revision)
        .where(eq(revision.pieceId, owned.id))
        .orderBy(desc(revision.number));
      const revisions: RevisionInfo[] = rows.map((row) => ({
        number: row.number,
        kind: row.kind,
        origin: row.origin,
        parent: row.parent,
        note: row.note,
        createdAt: row.createdAt.toISOString(),
      }));
      const list: RevisionList = { revisions };
      c.header('Cache-Control', 'private, no-store');
      return c.json(list);
    })
    .post('/pieces/:id/revisions', (c) => saveRevision(c, db))
    .get('/pieces/:id/revisions/:n/midi', async (c) => {
      const found = await ownedRevision(c, db);
      if (found instanceof Response) {
        return found;
      }

      return midiAnswer(c, db, found.owned, found.number);
    })
    .get('/pieces/:id/revisions/:n/score', async (c) => {
      const found = await ownedRevision(c, db);
      if (found instanceof Response) {
        return found;
      }

      return scoreAnswer(c, db, found.owned.id, found.number);
    })
    .delete('/pieces/:id/revisions/:n', async (c) => {
      const found = await ownedRevision(c, db);
      if (found instanceof Response) {
        return found;
      }
      const limited = await rateAnswer(c, db, found.owned.ownerId, false);
      if (limited) {
        return limited;
      }
      if (found.number === found.owned.headNumber) {
        return errorAnswer(c, 409, 'conflict', 'The head of a piece stays.');
      }

      const deleted = await db
        .delete(revision)
        .where(and(eq(revision.pieceId, found.owned.id), eq(revision.number, found.number)))
        .returning({ number: revision.number });
      if (deleted.length === 0) {
        return errorAnswer(c, 404, 'not-found', 'The piece has no revision of this number.');
      }
      return c.body(null, 204);
    });
}
