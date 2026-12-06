import { PGlite } from '@electric-sql/pglite';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';
import { drizzle } from 'drizzle-orm/pglite';
import { migrate } from 'drizzle-orm/pglite/migrator';

import { DEV_HOST } from '../env.ts';
import type { Db } from './client.ts';
import { MIGRATIONS_DIR } from './client.ts';
import * as schema from './schema.ts';

interface SocketDatabase {
  /** Use it only before {@link SocketDatabase.serve}. */
  readonly db: Db;
  serve(): Promise<string>;
  close(): Promise<void>;
}

/**
 * Opens a PGlite database in memory behind a PostgreSQL socket (design 10.11). PGlite serves one
 * query at a time, so the client sets `PAWCHESTRA_DB_POOL=1`. Pass 0 for a free port.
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
