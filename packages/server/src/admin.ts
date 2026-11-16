// Usage: pnpm --filter @pawchestra/server admin <command> <value>
//
//   show-piece <id>      Prints the title, the visibility, and the owner id of a piece.
//   delete-piece <id>    Deletes a piece with each revision.
//   delete-user <email>  Deletes a user with each session, account, and piece.
//
// The tool of the project owner for a report of a piece (design 10.8). It opens the database of
// DATABASE_URL, or PGlite with no value, as `db:migrate` does, and it applies no migration. It
// prints no email address.
import { eq } from 'drizzle-orm';

import type { Db } from './db/client.ts';
import { openDatabase } from './db/client.ts';
import { piece, user } from './db/schema.ts';
import { readEnv } from './env.ts';
import { isPieceId } from './ids.ts';

/** The commands of the tool. */
type AdminCommand = 'show-piece' | 'delete-piece' | 'delete-user';

/** The commands, for the check of the arguments. */
const COMMANDS: readonly AdminCommand[] = ['show-piece', 'delete-piece', 'delete-user'];

/**
 * Tells if a text is a command of the tool.
 *
 * @param text The first argument.
 * @returns True for a command.
 */
function isCommand(text: string): text is AdminCommand {
  return COMMANDS.some((command) => command === text);
}

/**
 * Runs one command.
 *
 * @param db The database.
 * @param command The command.
 * @param value The id of the piece, or the email address of the user.
 * @returns The line of the result.
 */
async function run(db: Db, command: AdminCommand, value: string): Promise<string> {
  if (command === 'delete-user') {
    const rows = await db.delete(user).where(eq(user.email, value)).returning({ id: user.id });
    return rows[0] ? `Deleted the user ${rows[0].id}.` : 'No user has this email address.';
  }

  if (!isPieceId(value)) {
    return 'The value is not a piece id.';
  }
  if (command === 'delete-piece') {
    const rows = await db.delete(piece).where(eq(piece.id, value)).returning({ id: piece.id });
    return rows[0] ? `Deleted the piece ${rows[0].id}.` : 'No piece has this id.';
  }
  const rows = await db
    .select({ title: piece.title, visibility: piece.visibility, ownerId: piece.ownerId })
    .from(piece)
    .where(eq(piece.id, value))
    .limit(1);
  const found = rows[0];
  return found
    ? `${JSON.stringify(found.title)}, ${found.visibility}, owner ${found.ownerId}.`
    : 'No piece has this id.';
}

async function main(): Promise<void> {
  const [command = '', value = ''] = process.argv.slice(2);
  if (!isCommand(command) || value === '') {
    console.error(`Usage: admin <${COMMANDS.join(' | ')}> <value>`);
    process.exit(2);
  }

  const database = await openDatabase(readEnv(process.env, 'dev'), false);
  try {
    console.log(`${database.label}: ${await run(database.db, command, value)}`);
  } finally {
    await database.close();
  }
}

if (import.meta.main) {
  await main();
}
