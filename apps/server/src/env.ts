import { join } from 'node:path';

type ServerMode = 'dev' | 'production';

type EnvSource = Readonly<Record<string, string | undefined>>;

export interface OAuthClient {
  readonly clientId: string;
  readonly clientSecret: string;
}

/** The settings of the server, read from the environment (design 10.11). */
export interface ServerEnv {
  readonly mode: ServerMode;
  readonly port: number;
  readonly siteUrl: string;
  readonly authSecret: string;
  /** The URL of the PostgreSQL database, or `null` for PGlite. */
  readonly databaseUrl: string | null;
  /** The folder of PGlite, or `memory` for a database in memory. */
  readonly dbDir: string;
  readonly dbPool: number;
  readonly google: OAuthClient | null;
  readonly github: OAuthClient | null;
  readonly devSignIn: boolean;
  /** 32 bytes for AES-256-GCM (design 11.8). */
  readonly keySecret: Uint8Array;
  readonly aiGatewayKey: string | null;
  readonly openRouterKey: string | null;
  readonly aiFake: boolean;
  /** The free AI requests of one user for each day, or `null` for the default of `AI_LIMITS`. */
  readonly aiFreePerDay: number | null;
  /** The free AI requests of all users for each day, or `null` for the default of `AI_LIMITS`. */
  readonly aiFreeTotalPerDay: number | null;
  /** The fixed value of the launch flag (design 10.11), or `null` when Vercel Flags gives it. */
  readonly serverFeatures: boolean | null;
}

export const DEFAULT_PORT = 8787;

/**
 * It answers only this machine, and the proxy of Vite gives it the requests of the browser
 * (design 10.11).
 */
export const DEV_HOST = '127.0.0.1';

export const DEFAULT_SITE_URL = 'http://localhost:5173';

/**
 * A small pool keeps the sum of the connections of many instances below the limit of the
 * database.
 */
const DB_POOL_SIZE = 5;

/** Git ignores `apps/server/.data/`. */
const DEFAULT_DB_DIR = join(import.meta.dirname, '..', '.data', 'pglite');

export const MEMORY_DB = 'memory';

/** The shortest secret of the sessions, as better-auth asks. */
const MIN_SECRET_CHARS = 32;

/** Only the dev entry uses it. */
const DEV_AUTH_SECRET = 'pawchestra-dev-secret-for-the-local-server-only';

/** As base64. Only the dev entry uses it. */
const DEV_KEY_SECRET = 'cGF3Y2hlc3RyYS1kZXYta2V5LXNlY3JldC0zMmJ5dGU=';

/** In bytes (AES-256-GCM). */
const KEY_SECRET_BYTES = 32;

function value(source: EnvSource, name: string): string | null {
  const text = source[name]?.trim();
  return text ? text : null;
}

function flag(source: EnvSource, name: string, problems: string[]): boolean | null {
  const text = value(source, name);
  if (text === null) {
    return null;
  }
  if (text !== '0' && text !== '1') {
    problems.push(`${name} must be 0 or 1.`);
  }
  return text === '1';
}

function count(source: EnvSource, name: string, max: number, problems: string[]): number | null {
  const text = value(source, name);
  if (text === null) {
    return null;
  }
  const parsed = Number(text);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
    problems.push(`${name} must be an integer from 1 to ${max}.`);
    return null;
  }
  return parsed;
}

function oauthClient(source: EnvSource, prefix: string, problems: string[]): OAuthClient | null {
  const clientId = value(source, `${prefix}_CLIENT_ID`);
  const clientSecret = value(source, `${prefix}_CLIENT_SECRET`);
  if (clientId && clientSecret) {
    return { clientId, clientSecret };
  }
  if (clientId || clientSecret) {
    problems.push(`Set both ${prefix}_CLIENT_ID and ${prefix}_CLIENT_SECRET, or neither.`);
  }
  return null;
}

function siteOrigin(text: string, problems: string[]): string {
  if (!URL.canParse(text)) {
    problems.push('BETTER_AUTH_URL must be an origin, such as https://www.pawchestra.com.');
    return text;
  }
  return new URL(text).origin;
}

/**
 * Reads the settings of the server from the environment (design 10.11). The dev entry gets a
 * default for each secret, PGlite, the dev sign-in, and the offline AI model, so a clean clone
 * runs with no variable.
 */
export function readEnv(source: EnvSource, mode: ServerMode): ServerEnv {
  const problems: string[] = [];
  const production = mode === 'production';

  const siteText = value(source, 'BETTER_AUTH_URL');
  const authSecret = value(source, 'BETTER_AUTH_SECRET');
  const databaseUrl = value(source, 'DATABASE_URL');
  const keyText = value(source, 'PAWCHESTRA_KEY_SECRET');
  const devSignIn = flag(source, 'PAWCHESTRA_DEV_SIGN_IN', problems);
  const aiFake = flag(source, 'PAWCHESTRA_AI_FAKE', problems);
  const serverFeatures = flag(source, 'PAWCHESTRA_SERVER_FEATURES', problems);
  const aiGatewayKey = value(source, 'AI_GATEWAY_API_KEY');
  const openRouterKey = value(source, 'OPENROUTER_API_KEY');

  if (production) {
    if (siteText === null) {
      problems.push('Set BETTER_AUTH_URL, the origin of the site.');
    }
    if (authSecret === null) {
      problems.push('Set BETTER_AUTH_SECRET.');
    }
    if (databaseUrl === null) {
      problems.push('Set DATABASE_URL.');
    }
    if (keyText === null) {
      problems.push('Set PAWCHESTRA_KEY_SECRET.');
    }
    if (devSignIn === true) {
      problems.push('Production refuses PAWCHESTRA_DEV_SIGN_IN=1.');
    }
    if (aiFake === true) {
      problems.push('Production refuses PAWCHESTRA_AI_FAKE=1.');
    }
  }
  if (authSecret !== null && authSecret.length < MIN_SECRET_CHARS) {
    problems.push(`BETTER_AUTH_SECRET must have ${MIN_SECRET_CHARS} or more characters.`);
  }
  const keySecret = Buffer.from(keyText ?? DEV_KEY_SECRET, 'base64');
  if (keySecret.length !== KEY_SECRET_BYTES) {
    problems.push(`PAWCHESTRA_KEY_SECRET must be ${KEY_SECRET_BYTES} bytes as base64.`);
  }

  const env: ServerEnv = {
    mode,
    port: count(source, 'PAWCHESTRA_PORT', 65_535, problems) ?? DEFAULT_PORT,
    siteUrl: siteOrigin(siteText ?? DEFAULT_SITE_URL, problems),
    authSecret: authSecret ?? DEV_AUTH_SECRET,
    databaseUrl,
    dbDir: value(source, 'PAWCHESTRA_DB_DIR') ?? DEFAULT_DB_DIR,
    dbPool: count(source, 'PAWCHESTRA_DB_POOL', 100, problems) ?? DB_POOL_SIZE,
    google: oauthClient(source, 'GOOGLE', problems),
    github: oauthClient(source, 'GITHUB', problems),
    devSignIn: devSignIn ?? !production,
    keySecret: new Uint8Array(keySecret),
    aiGatewayKey,
    openRouterKey,
    aiFake: aiFake ?? (!production && aiGatewayKey === null && openRouterKey === null),
    aiFreePerDay: count(source, 'AI_FREE_PER_DAY', 1_000_000, problems),
    aiFreeTotalPerDay: count(source, 'AI_FREE_TOTAL_PER_DAY', 1_000_000, problems),
    serverFeatures: serverFeatures ?? (production ? null : true),
  };
  if (problems.length > 0) {
    throw new Error(`The environment of the server has problems:\n${problems.join('\n')}`);
  }
  return env;
}
