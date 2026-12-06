import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';

import type { AuthProvider } from '@pawchestra/core/contract/api.ts';
import type { Db } from './db/client.ts';
import * as schema from './db/schema.ts';
import type { OAuthClient, ServerEnv } from './env.ts';

/** The prefix of the cookie names: the session cookie is `pawchestra.session_token`. */
const COOKIE_PREFIX = 'pawchestra';

/** The length of a session, in seconds: 30 days (design 10.7). */
const SESSION_SECONDS = 30 * 24 * 60 * 60;

/** The age after which a use of a session renews it, in seconds: one day (design 10.7). */
const SESSION_RENEW_SECONDS = 24 * 60 * 60;

/**
 * The providers whose email address always joins two sign-ins into one user (design 10.7). Google
 * gives only verified addresses. A GitHub sign-in joins a user only when GitHub marks its address
 * as verified, because a GitHub account can have an address that nobody verified.
 */
const TRUSTED_PROVIDERS: readonly AuthProvider[] = ['google'];

/**
 * The headers that give the IP address of the client to the rate limit of better-auth (design
 * 10.7). Vercel writes `x-forwarded-for` with the one address of the client.
 */
const IP_HEADERS = ['x-forwarded-for'] as const;

/**
 * The address of a failed sign-in that has no address of its own, such as a callback with an
 * expired or unknown state (design 10.7). It opens the start page with the sign-in message.
 */
const SIGN_IN_ERROR_URL = '/#sign-in-error';

/**
 * The values that remove the tokens of a provider from an `account` row. The app calls no API
 * of a provider, so the server keeps no token (design 10.7).
 */
const NO_TOKENS = {
  accessToken: null,
  refreshToken: null,
  idToken: null,
  accessTokenExpiresAt: null,
  refreshTokenExpiresAt: null,
} as const;

/** The OAuth clients of the social providers that the server has. */
interface SocialClients {
  /** The client of Google. */
  google?: OAuthClient;
  /** The client of GitHub. */
  github?: OAuthClient;
}

/**
 * Makes the options of the social providers: each provider whose two variables are set (design
 * 10.7). The scopes are the defaults: the name and the email address.
 *
 * @param env The settings of the server.
 * @returns The options of `socialProviders`.
 */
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
 * Makes the better-auth instance of the server with its Drizzle adapter (design 10.7). It keeps
 * the least data: no token of a provider, no photo URL, no IP address, and no user agent. Only
 * the rate limit reads the IP address. Its rows of `rate_limit` hold the address with a path, and
 * better-auth deletes the rows of past windows. The dev
 * sign-in turns on the email and password sign-in of better-auth, which only the route
 * `POST /api/dev/sign-in` uses.
 *
 * @param env The settings of the server.
 * @param db The database.
 * @returns The better-auth instance.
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
      // The rate limit reads the IP address of this header, which Vercel writes. The hooks of the
      // sessions keep the address out of the database.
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

/** The better-auth instance of the server. */
export type Auth = ReturnType<typeof createAuth>;
