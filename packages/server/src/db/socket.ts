import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import { DEV_HOST } from '../env.ts';
import type { Db } from './client.ts';
import { MIGRATIONS_DIR } from './client.ts';
import * as schema from './schema.ts';

/** A PGlite database in memory behind the PostgreSQL socket of `@electric-sql/pglite-socket`. */
export interface SocketDatabase {
  /** The Drizzle database of this process. Use it only before {@link SocketDatabase.serve}. */
  readonly db: Db;
  /** Starts the socket, and gives the value of `DATABASE_URL` for a `pg` client. */
  serve(): Promise<string>;
  /** Stops the socket and closes the database. */
  close(): Promise<void>;
}

/**
 * Opens a PGlite database in memory with the migrations of `drizzle/` (design 10.11). The bundle
 * of the function then reaches it through the socket with `pg`, as it reaches PostgreSQL in
 * production. PGlite serves one query at a time, so the client sets `PAWCHESTRA_DB_POOL=1`.
 *
 * @param port The port of the socket, or 0 for a free port.
 * @returns The database.
 */
export async function openSocketDatabase(port: number): Promise<SocketDatabase> {
  const client = await PGlite.create();
  const db = drizzle({ client, schema });
  await migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  const server = new PGLiteSocketServer({ db: client, port, host: DEV_HOST });
  return {
    db,
    serve: async () => {
      await server.start();
      return `postgres://postgres@${server.getServerConn()}/postgres?sslmode=disable`;
    },
    close: async () => {
      await server.stop();
      await client.close();
    },
  };
}
