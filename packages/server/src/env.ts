import { join } from 'node:path';

/** The entry that runs the server: the local server, or the function in production (10.11). */
type ServerMode = 'dev' | 'production';

/** The variables of the environment, by name. `process.env` has this type. */
type EnvSource = Readonly<Record<string, string | undefined>>;

/** The client of one OAuth provider (design 10.7). */
export interface OAuthClient {
  /** The client id. */
  readonly clientId: string;
  /** The client secret. */
  readonly clientSecret: string;
}

/** The settings of the server, read from the environment (design 10.11). */
export interface ServerEnv {
  /** The entry that runs the server. */
  readonly mode: ServerMode;
  /** The port of the local server. */
  readonly port: number;
  /** The origin of the site, such as `http://localhost:5173`. */
  readonly siteUrl: string;
  /** The secret of the sessions. */
  readonly authSecret: string;
  /** The URL of the PostgreSQL database, or `null` for PGlite. */
  readonly databaseUrl: string | null;
  /** The folder of PGlite, or `memory` for a database in memory. */
  readonly dbDir: string;
  /** The largest number of database connections of one instance. */
  readonly dbPool: number;
  /** The OAuth client of Google, or `null`. */
  readonly google: OAuthClient | null;
  /** The OAuth app of GitHub, or `null`. */
  readonly github: OAuthClient | null;
  /** True if the server has the dev sign-in (design 10.7). */
  readonly devSignIn: boolean;
  /** The 32 bytes of the key that encrypts the AI keys of the users (11.8). */
  readonly keySecret: Uint8Array;
  /** The AI Gateway key of the server, or `null` (11.8). */
  readonly aiGatewayKey: string | null;
  /** The OpenRouter key of the server, or `null` (11.8). */
  readonly openRouterKey: string | null;
  /** True if the AI routes use the offline model (11.8). */
  readonly aiFake: boolean;
  /** The free AI requests of one user for each day, or `null` for the default of `AI_LIMITS`. */
  readonly aiFreePerDay: number | null;
  /** The free AI requests of all users for each day, or `null` for the default of `AI_LIMITS`. */
  readonly aiFreeTotalPerDay: number | null;
  /**
   * The fixed value of the launch flag (design 10.11), or `null` when Vercel Flags gives it. The
   * local server has it on by default. `PAWCHESTRA_SERVER_FEATURES` sets it in each mode.
   */
  readonly serverFeatures: boolean | null;
}

/** The port of the local server with no `PAWCHESTRA_PORT`. */
export const DEFAULT_PORT = 8787;

/**
 * The host of the local server. It answers only this machine, and the proxy of Vite gives it the
 * requests of the browser (design 10.11).
 */
export const DEV_HOST = '127.0.0.1';

/** The origin of the site with no `BETTER_AUTH_URL`: the dev server of Vite. */
export const DEFAULT_SITE_URL = 'http://localhost:5173';

/**
 * The largest number of database connections of one instance with no `PAWCHESTRA_DB_POOL`. A
 * function instance serves few requests at a time, and a small pool keeps the sum of the
 * connections of many instances below the limit of the database.
 */
const DB_POOL_SIZE = 5;

/** The folder of PGlite with no `PAWCHESTRA_DB_DIR`. Git ignores `packages/server/.data/`. */
const DEFAULT_DB_DIR = join(import.meta.dirname, '..', '.data', 'pglite');

/** The value of `PAWCHESTRA_DB_DIR` for a database in memory. */
export const MEMORY_DB = 'memory';

/** The shortest secret of the sessions, as better-auth asks. */
const MIN_SECRET_CHARS = 32;

/** The secret of the sessions of the local server. Only the dev entry uses it. */
const DEV_AUTH_SECRET = 'pawchestra-dev-secret-for-the-local-server-only';

/** The key of the AI keys of the local server, as base64. Only the dev entry uses it. */
const DEV_KEY_SECRET = 'cGF3Y2hlc3RyYS1kZXYta2V5LXNlY3JldC0zMmJ5dGU=';

/** The length of the key of the AI keys, in bytes (AES-256-GCM). */
const KEY_SECRET_BYTES = 32;

/**
 * Gives the value of a variable, or `null` when it is missing or empty.
 *
 * @param source The variables.
 * @param name The name of the variable.
 * @returns The value with no outer spaces, or `null`.
 */
function value(source: EnvSource, name: string): string | null {
  const text = source[name]?.trim();
  return text ? text : null;
}

/**
 * Reads a flag `0` or `1`.
 *
 * @param source The variables.
 * @param name The name of the variable.
 * @param problems The list that gets a problem for a value other than `0` or `1`.
 * @returns True for `1`, false for `0`, and `null` when the variable is missing.
 */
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

/**
 * Reads a positive integer.
 *
 * @param source The variables.
 * @param name The name of the variable.
 * @param max The largest value.
 * @param problems The list that gets a problem for a bad value.
 * @returns The integer, or `null` when the variable is missing or bad.
 */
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

/**
 * Reads the client of an OAuth provider. The provider is on only when both variables are set.
 *
 * @param source The variables.
 * @param prefix The prefix of the two variables, such as `GOOGLE`.
 * @param problems The list that gets a problem when only one of the two variables is set.
 * @returns The client, or `null`.
 */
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

/**
 * Reads the origin of the site.
 *
 * @param text The value of `BETTER_AUTH_URL`.
 * @param problems The list that gets a problem for a value that is no origin.
 * @returns The origin, with no path and no final slash.
 */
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
 * runs with no variable. The production entry needs each secret and the database, and it refuses
 * each dev flag.
 *
 * @param source The variables, such as `process.env`.
 * @param mode The entry that runs the server.
 * @returns The settings.
 * @throws Error with one line for each problem of the variables.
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
