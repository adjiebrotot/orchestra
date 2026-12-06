import { Hono } from 'hono';
import type { MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';

import { FLAGS_PATH, LIMITS } from '@pawchestra/core/contract/api.ts';
import type { AppEnv } from './app-env.ts';
import type { Auth } from './auth.ts';
import type { Db } from './db/client.ts';
import type { ServerEnv } from './env.ts';
import { errorAnswer } from './errors.ts';
import { discoveryRoutes, flagRoutes } from './flags.ts';
import type { FlagReader } from './flags.ts';
import type { TemplateSource } from './page/template.ts';
import { aiRoutes } from './routes/ai.ts';
import { configRoutes } from './routes/config.ts';
import { devSignInRoutes } from './routes/dev-sign-in.ts';
import { discoverRoutes } from './routes/discover.ts';
import { keyRoutes } from './routes/keys.ts';
import { meRoutes } from './routes/me.ts';
import { pageRoutes } from './routes/page.ts';
import { pieceRoutes } from './routes/pieces.ts';
import { revisionRoutes } from './routes/revisions.ts';
import { shareImageRoutes } from './routes/share-image.ts';

/** Makes the gate of the launch flag (design 10.11). */
function launchGate(readFlag: FlagReader, closed: 'api' | 'page'): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    const serverFeatures = await readFlag(c);
    c.set('serverFeatures', serverFeatures);
    if (serverFeatures || c.req.path === FLAGS_PATH) {
      await next();
      return;
    }
    return closed === 'api'
      ? errorAnswer(c, 404, 'not-found', 'No route has this path.')
      : c.redirect('/', 302);
  };
}

/**
 * Makes the Hono app of the server (design 10.11). The gate of the launch flag comes first, so a
 * visitor with the flag off reaches no other route. `GET /api/flags` also comes before the
 * session, so its answer reads no database.
 */
export function createApp(
  env: ServerEnv,
  auth: Auth,
  db: Db,
  template: TemplateSource,
  readFlag: FlagReader,
): Hono<AppEnv> {
  const app = new Hono<AppEnv>();

  app.use('/api/*', launchGate(readFlag, 'api'));
  app.use('/m/*', launchGate(readFlag, 'page'));
  app.route('/api', flagRoutes());
  app.route('/', discoveryRoutes());
  app.use(
    '/api/*',
    bodyLimit({
      maxSize: LIMITS.bodyBytes,
      onError: (c) => errorAnswer(c, 413, 'too-large', 'The body is larger than the limit.'),
    }),
  );
  app.use('/api/*', csrf({ origin: env.siteUrl }));
  app.on(['GET', 'POST'], '/api/auth/*', (c) => auth.handler(c.req.raw));
  app.use('/api/*', async (c, next) => {
    const session = await auth.api.getSession({ headers: c.req.raw.headers });
    c.set('user', session?.user ?? null);
    await next();
  });

  app.route('/api', configRoutes(env));
  app.route('/api', meRoutes(env, auth, db));
  app.route('/api', keyRoutes(env, db));
  app.route('/api', aiRoutes(env, db));
  app.route('/api', pieceRoutes(db));
  app.route('/api', revisionRoutes(db));
  app.route('/api', shareImageRoutes(db));
  app.route('/api', discoverRoutes(db));
  app.route('/', pageRoutes(env, db, template));
  if (env.devSignIn) {
    app.route('/api', devSignInRoutes(auth));
  }

  app.notFound((c) => errorAnswer(c, 404, 'not-found', 'No route has this path.'));
  app.onError((error, c) => {
    // A middleware such as csrf() ends a request with its own answer, such as 403.
    if (error instanceof HTTPException) {
      return error.getResponse();
    }
    // The log gets the kind of the failure only: a message can hold a value of a user.
    console.error(`${c.req.method} ${c.req.path} failed: ${error.name}`);
    return errorAnswer(c, 500, 'server', 'The server failed.');
  });
  return app;
}
