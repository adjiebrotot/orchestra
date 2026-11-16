import { readEnv } from '../env.ts';
import { openDatabase } from './client.ts';

/**
 * Applies the migrations of `drizzle/` to the database of `DATABASE_URL`, or to PGlite with no
 * value (design 10.11): `pnpm --filter @pawchestra/server db:migrate`. A deploy runs it before the
 * new function serves.
 */
async function main(): Promise<void> {
  const database = await openDatabase(readEnv(process.env, 'dev'), true);
  await database.close();
  console.log(`Applied the migrations to ${database.label}.`);
}

if (import.meta.main) {
  await main();
}
