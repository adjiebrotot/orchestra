import { Hono } from 'hono';

import type { AuthProvider, ServerConfig } from '@pawchestra/core/contract/api.ts';
import { hasFreeRequests } from '../ai/limits.ts';
import { AI_MODELS, USER_MODEL } from '../ai/models.ts';
import type { AppEnv } from '../app-env.ts';
import type { ServerEnv } from '../env.ts';

/**
 * Makes the facts of the server for the page (design 10.6, 11.8). `serverKey` is also true with
 * the offline model, which serves the free requests of the local run as a key of the server does.
 */
function serverConfig(env: ServerEnv): ServerConfig {
  const providers: AuthProvider[] = [];
  if (env.google) {
    providers.push('google');
  }
  if (env.github) {
    providers.push('github');
  }
  return {
    providers,
    devSignIn: env.devSignIn,
    ai: {
      serverKey: hasFreeRequests(env),
      models: [...AI_MODELS],
      defaultModel: USER_MODEL,
    },
  };
}

export function configRoutes(env: ServerEnv): Hono<AppEnv> {
  const config = serverConfig(env);
  return new Hono<AppEnv>().get('/config', (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.json(config);
  });
}
