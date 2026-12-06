import { flagsClient } from '@vercel/flags-core';
import { decryptOverrides, verifyAccess, version } from 'flags';
import type { ApiData } from 'flags';
import type { Context } from 'hono';
import { Hono } from 'hono';
import { getCookie } from 'hono/cookie';
import { z } from 'zod';

import type { FeatureFlags } from '@pawchestra/core/contract/api.ts';
import type { AppEnv } from './app-env.ts';
import type { ServerEnv } from './env.ts';

/** The key of the launch flag in Vercel Flags (design 10.11). */
export const SERVER_FEATURES_FLAG = 'server-features';

const OVERRIDES_COOKIE = 'vercel-flag-overrides';

export const DISCOVERY_PATH = '/.well-known/vercel/flags';

export type FlagReader = (c: Context<AppEnv>) => Promise<boolean>;

const DISCOVERY: ApiData = {
  definitions: {
    [SERVER_FEATURES_FLAG]: {
      description:
        'Shows the features that need the server: the top nav, Sign in, Discover, Create, the ' +
        'library, the AI, and the pages of the links.',
      options: [
        { value: false, label: 'Off' },
        { value: true, label: 'On' },
      ],
    },
  },
};

/** The cookie can hold the overrides of other flags too, and the schema drops them. */
const OVERRIDES = z.object({ [SERVER_FEATURES_FLAG]: z.boolean().optional() });

/**
 * `decryptOverrides()` accepts only a cookie that Vercel signed or that `FLAGS_SECRET` encrypted,
 * so a visitor cannot write the override.
 */
async function toolbarOverride(c: Context<AppEnv>): Promise<boolean | null> {
  const cookie = getCookie(c, OVERRIDES_COOKIE);
  if (!cookie) {
    return null;
  }
  try {
    const overrides = OVERRIDES.safeParse(await decryptOverrides(cookie));
    return overrides.success ? (overrides.data[SERVER_FEATURES_FLAG] ?? null) : null;
  } catch (error) {
    // The log gets the kind of the failure only: a message can hold a value of the request.
    console.error(
      `The flag override did not verify: ${error instanceof Error ? error.name : '?'}.`,
    );
    return null;
  }
}

/**
 * Makes the reader of the launch flag (design 10.11). A fixed value of the settings wins, then an
 * override of the Vercel Toolbar, and then Vercel Flags.
 */
export function flagReader(env: ServerEnv): FlagReader {
  const fixed = env.serverFeatures;
  if (fixed !== null) {
    return () => Promise.resolve(fixed);
  }
  return async (c) => {
    const override = await toolbarOverride(c);
    if (override !== null) {
      return override;
    }
    try {
      const result = await flagsClient.evaluate<boolean>(SERVER_FEATURES_FLAG, false);
      return result.value === true;
    } catch (error) {
      const kind = error instanceof Error ? error.name : '?';
      console.error(`Vercel Flags failed, so the launch flag is off: ${kind}.`);
      return false;
    }
  };
}

/**
 * Makes the route `GET /flags` (design 10.11). The answer differs for each browser, so no cache
 * keeps it.
 */
export function flagRoutes(): Hono<AppEnv> {
  return new Hono<AppEnv>().get('/flags', (c) => {
    c.header('Cache-Control', 'private, no-store');
    return c.json<FeatureFlags>({ serverFeatures: c.get('serverFeatures') });
  });
}

/**
 * Makes the discovery route of the Vercel Toolbar (design 10.11). Only a request that Vercel
 * signed for this project gets the definitions.
 */
export function discoveryRoutes(): Hono<AppEnv> {
  return new Hono<AppEnv>().get(DISCOVERY_PATH, async (c) => {
    c.header('Cache-Control', 'no-store');
    c.header('x-flags-sdk-version', version);
    let access = false;
    try {
      access = await verifyAccess(c.req.header('Authorization'));
    } catch (error) {
      console.error(
        `The access to the flags did not verify: ${error instanceof Error ? error.name : '?'}.`,
      );
    }
    return access ? c.json(DISCOVERY) : c.json(null, 401);
  });
}
