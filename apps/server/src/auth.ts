import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { AuthProvider } from '@pawchestra/core/contract/api.ts';
import type { Db } from './db/client.ts';
import * as schema from './db/schema.ts';
import type { OAuthClient, ServerEnv } from './env.ts';

const COOKIE_PREFIX = 'pawchestra';

/** In seconds (design 10.7). */
const SESSION_SECONDS = 30 * 24 * 60 * 60;

/** In seconds (design 10.7). */
const SESSION_RENEW_SECONDS = 24 * 60 * 60;

/**
 * Google gives only verified addresses (design 10.7). A GitHub account can have an address that
 * nobody verified.
 */
const TRUSTED_PROVIDERS: readonly AuthProvider[] = ['google'];

/** Vercel writes `x-forwarded-for` with the address of the client (design 10.7). */
const IP_HEADERS = ['x-forwarded-for'] as const;

/** The address of a failed sign-in that has no address of its own (design 10.7). */
const SIGN_IN_ERROR_URL = '/#sign-in-error';

/** The app calls no API of a provider, so the server keeps no token (design 10.7). */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
} as const;

interface SocialClients {
  google?: OAuthClient;
  github?: OAuthClient;
}

function socialProviders(env: ServerEnv): SocialClients {
  const providers: SocialClients = {};
  if (env.google) {
    providers.google = env.google;
  }
  if (env.github) {
    providers.github = env.github;
  }
  return providers;
}

/**
 * Makes the better-auth instance of the server (design 10.7). It keeps no token of a provider,
 * no photo URL, no IP address, and no user agent.
 */
export function createAuth(env: ServerEnv, db: Db) {
  return betterAuth({
    appName: 'Pawchestra',
    baseURL: env.siteUrl,
    basePath: '/api/auth',
    secret: env.authSecret,
    trustedOrigins: [env.siteUrl],
    database: drizzleAdapter(db, { provider: 'pg', schema }),
    socialProviders: socialProviders(env),
    emailAndPassword: { enabled: env.devSignIn },
    onAPIError: { errorURL: SIGN_IN_ERROR_URL },
    user: {
      additionalFields: {
        publicName: { type: 'string', required: false, input: false },
      },
    },
    session: {
      expiresIn: SESSION_SECONDS,
      updateAge: SESSION_RENEW_SECONDS,
      cookieCache: { enabled: false },
    },
    account: {
      updateAccountOnSignIn: false,
      accountLinking: { enabled: true, trustedProviders: [...TRUSTED_PROVIDERS] },
    },
    rateLimit: { enabled: env.mode === 'production', storage: 'database' },
    telemetry: { enabled: false },
    advanced: {
      cookiePrefix: COOKIE_PREFIX,
      useSecureCookies: env.mode === 'production',
      ipAddress: { ipAddressHeaders: [...IP_HEADERS] },
    },
    databaseHooks: {
      user: {
        create: { before: async (user) => ({ data: { ...user, image: null } }) },
        update: { before: async (user) => ({ data: { ...user, image: null } }) },
      },
      account: {
        create: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
        update: { before: async (account) => ({ data: { ...account, ...NO_TOKENS } }) },
      },
      session: {
        create: {
          before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
        },
        update: {
          before: async (session) => ({ data: { ...session, ipAddress: null, userAgent: null } }),
        },
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
