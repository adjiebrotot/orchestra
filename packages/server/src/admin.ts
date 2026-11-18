// Usage: pnpm --filter @pawchestra/server admin <command> [<value>]
//
//   reports              Prints each reported piece with the number of its reports.
//   show-piece <id>      Prints the title, the visibility, and the owner id of a piece.
//   unlist-piece <id>    Removes a piece from the list "Discover". The piece stays public.
//   clear-reports <id>   Deletes the reports of a piece, so that the list shows it again.
//   delete-piece <id>    Deletes a piece with each revision.
//   delete-user <email>  Deletes a user with each session, account, and piece.
//
// The tool of the project owner for a report of a piece (design 10.8). It opens the database of
// DATABASE_URL, or PGlite with no value, as `db:migrate` does, and it applies no migration. It
// prints no email address.
import { count, desc, eq } from 'drizzle-orm';

import type { Db } from './db/client.ts';
import { openDatabase } from './db/client.ts';
import { piece, report, user } from './db/schema.ts';
import { readEnv } from './env.ts';
import { isPieceId } from './ids.ts';

/** The commands of the tool. */
type AdminCommand =
  | 'reports'
  | 'show-piece'
  | 'unlist-piece'
  | 'clear-reports'
  | 'delete-piece'
  | 'delete-user';

/** The commands, for the check of the arguments. */
const COMMANDS: readonly AdminCommand[] = [
  'reports',
  'show-piece',
  'unlist-piece',
  'clear-reports',
  'delete-piece',
  'delete-user',
];

/**
 * Lists the reported pieces, the piece with the most reports first.
 *
 * @param db The database.
 * @returns One line for each piece, or one line for no report.
 */
async function reportLines(db: Db): Promise<string> {
  const reports = count();
  const rows = await db
    .select({ id: piece.id, title: piece.title, listedAt: piece.listedAt, reports })
    .from(report)
    .innerJoin(piece, eq(piece.id, report.pieceId))
    .groupBy(piece.id)
    .orderBy(desc(reports));
  if (rows.length === 0) {
    return 'No piece has a report.';
  }
  return rows
    .map((row) => {
      const listed = row.listedAt ? 'listed' : 'not listed';
      return `${row.id}  ${row.reports} reports, ${listed}, ${JSON.stringify(row.title)}`;
    })
    .join('\n');
}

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
 * @param value The id of the piece, the email address of the user, or '' for `reports`.
 * @returns The line of the result.
 */
async function run(db: Db, command: AdminCommand, value: string): Promise<string> {
  if (command === 'reports') {
    return reportLines(db);
  }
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
  if (command === 'unlist-piece') {
    const rows = await db
      .update(piece)
      .set({ listedAt: null })
      .where(eq(piece.id, value))
      .returning({ id: piece.id });
    return rows[0] ? `Removed the piece ${rows[0].id} from Discover.` : 'No piece has this id.';
  }
  if (command === 'clear-reports') {
    const rows = await db
      .delete(report)
      .where(eq(report.pieceId, value))
      .returning({ id: report.pieceId });
    return `Deleted ${rows.length} reports of the piece ${value}.`;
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
  if (!isCommand(command) || (value === '' && command !== 'reports')) {
    console.error(`Usage: admin <${COMMANDS.join(' | ')}> [<value>]`);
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
