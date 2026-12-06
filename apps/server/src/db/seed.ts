import { fileTitle } from '@pawchestra/core/contract/file-title.ts';
import { buildScore } from '@pawchestra/core/score/score.ts';
import { insertPiece } from '../routes/pieces.ts';
import type { Db } from './client.ts';
import { user } from './schema.ts';

/** The owner of the piece of {@link seedPiece}: a user with no account at a provider. */
const SEED_USER = {
  id: 'pawchestra-seed',
  name: 'Seed',
  email: 'seed@pawchestra.test',
  publicName: 'Pawchestra',
} as const;

/**
 * Stores one public piece of a MIDI file, as an upload of {@link SEED_USER} that is then shared
 * (design 10.11). `tools/site/src/serve-output.ts` gives the bundle of the function a database with this
 * piece, because the bundle refuses the dev sign-in.
 *
 * @param db The database, with its migrations.
 * @param midi The bytes of the MIDI file.
 * @param fileName The name of the file, for the title.
 * @returns The id of the piece.
 * @throws Error when the file rules refuse the bytes, or when the library of the seed user is
 *   full.
 */
export async function seedPiece(db: Db, midi: Uint8Array, fileName: string): Promise<string> {
  const built = buildScore(midi, 'auto');
  if (!built.ok) {
    throw new Error(`The file rules refuse ${fileName}: ${built.error}.`);
  }

  await db.insert(user).values(SEED_USER).onConflictDoNothing();
  const inserted = await insertPiece(
    db,
    {
      ownerId: SEED_USER.id,
      title: fileTitle(built.score.sequenceName, fileName).title,
      composer: '',
      visibility: 'public',
      headNumber: 1,
      kind: 'midi',
      durationSec: Math.round(built.score.durationSec),
    },
    { kind: 'midi', origin: 'upload', midi },
  );
  if (!inserted.ok) {
    throw new Error(`The library of the seed user has LIMITS.${inserted.limit}.`);
  }
  return inserted.row.id;
}
