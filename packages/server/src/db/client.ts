import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { drizzle as drizzlePg } from 'drizzle-orm/node-postgres';
import { migrate as migratePg } from 'drizzle-orm/node-postgres/migrator';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

import type { ServerEnv } from '../env.ts';
import { MEMORY_DB } from '../env.ts';
import * as schema from './schema.ts';

/** The tables of the database, for the queries of Drizzle. */
export type Schema = typeof schema;

/** A Drizzle database with the tables of {@link Schema}: PostgreSQL in production, or PGlite. */
export type Db = PgDatabase<PgQueryResultHKT, Schema>;

/** An open database and the step that closes it. */
export interface Database {
  /** The Drizzle database. */
  readonly db: Db;
  /** A text for the log, such as `PGlite in packages/server/.data/pglite`. It holds no secret. */
  readonly label: string;
  /** Closes the connections. */
  close(): Promise<void>;
}

/** The folder of the SQL migrations that `drizzle-kit generate` writes (design 10.7). */
export const MIGRATIONS_DIR = join(import.meta.dirname, '..', '..', 'drizzle');

/**
 * Opens the database of the settings (design 10.11): PostgreSQL with `DATABASE_URL`, or else
 * PGlite, the embedded PostgreSQL, in its folder or in memory. PGlite speaks the SQL of the
 * production database, so one schema and one set of migrations serve both. PGlite is a dev
 * package, so its modules load only in this branch, and the bundle of the function holds none
 * of them (design 10.11).
 *
 * @param env The settings of the server.
 * @param migrate True to apply the migrations of {@link MIGRATIONS_DIR} first.
 * @returns The open database.
 */
export async function openDatabase(env: ServerEnv, migrate: boolean): Promise<Database> {
  if (env.databaseUrl !== null) {
    const pool = new Pool({ connectionString: env.databaseUrl, max: env.dbPool });
    const db = drizzlePg({ client: pool, schema });
    if (migrate) {
      await migratePg(db, { migrationsFolder: MIGRATIONS_DIR });
    }
    return { db, label: 'PostgreSQL of DATABASE_URL', close: () => pool.end() };
  }

  const [{ PGlite }, { drizzle: drizzlePglite }, { migrate: migratePglite }] = await Promise.all([
    import('@electric-sql/pglite'),
    import('drizzle-orm/pglite'),
    import('drizzle-orm/pglite/migrator'),
  ]);
  const memory = env.dbDir === MEMORY_DB;
  if (!memory) {
    await mkdir(env.dbDir, { recursive: true });
  }
  const client = memory ? new PGlite() : new PGlite(env.dbDir);
  const db = drizzlePglite({ client, schema });
  if (migrate) {
    await migratePglite(db, { migrationsFolder: MIGRATIONS_DIR });
  }
  return {
    db,
    label: memory ? 'PGlite in memory' : `PGlite in ${env.dbDir}`,
    close: () => client.close(),
  };
}
