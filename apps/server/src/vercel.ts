import { join } from 'node:path';

import { getRequestListener } from '@hono/node-server';
import type { Hono } from 'hono';

import { createApp } from './app.ts';
import type { AppEnv } from './app-env.ts';
import { createAuth } from './auth.ts';
import { openDatabase } from './db/client.ts';
import { readEnv } from './env.ts';
import { flagReader } from './flags.ts';
import { fileTemplate, TEMPLATE_FILE } from './page/template.ts';

/**
 * Makes the app of the function of the site on Vercel (design 10.11). It reads the settings with
 * no dev default, so a missing secret or a dev flag stops the function at its start. It applies
 * no migration: `pnpm --filter @pawchestra/server db:migrate` runs before a deploy.
 *
 * @returns The app.
 */
async function productionApp(): Promise<Hono<AppEnv>> {
  const env = readEnv(process.env, 'production');
  const database = await openDatabase(env, false);
  const template = fileTemplate(join(import.meta.dirname, TEMPLATE_FILE));
  return createApp(env, createAuth(env, database.db), database.db, template, flagReader(env));
}

/**
 * The production entry: the Node listener of the app. The function streams its answers, so the
 * event streams of the AI routes reach the page while the model writes (design 11.8).
 */
export default getRequestListener((await productionApp()).fetch);
