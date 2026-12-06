import { serve } from '@hono/node-server';

import { createApp } from './app.ts';
import { createAuth } from './auth.ts';
import { openDatabase } from './db/client.ts';
import { DEV_HOST, readEnv } from './env.ts';
import { flagReader } from './flags.ts';
import { devTemplate } from './page/template.ts';

/**
 * Starts the local server on Node (design 10.11): the settings with the dev defaults, the
 * database with its migrations, better-auth, and the app. The page of a link reads its template
 * from the dev server of Vite. SIGINT and SIGTERM close the server and
 * the database.
 */
async function main(): Promise<void> {
  let env;
  try {
    env = readEnv(process.env, 'dev');
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'The environment has problems.');
    process.exit(1);
  }

  const database = await openDatabase(env, true);
  const auth = createAuth(env, database.db);
  const app = createApp(env, auth, database.db, devTemplate(env.siteUrl), flagReader(env));
  const server = serve({ fetch: app.fetch, port: env.port, hostname: DEV_HOST }, (info) => {
    const flags = [env.devSignIn ? 'dev sign-in' : '', env.aiFake ? 'offline AI model' : '']
      .filter(Boolean)
      .join(', ');
    console.log(
      `Server: http://${DEV_HOST}:${info.port} for the site ${env.siteUrl}, ${database.label}` +
        `${flags ? `, ${flags}` : ''}.`,
    );
  });

  const stop = (): void => {
    server.close(() => {
      database.close().then(
        () => process.exit(0),
        () => process.exit(1),
      );
    });
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}

if (import.meta.main) {
  await main();
}
