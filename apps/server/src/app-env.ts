import type { Auth } from './auth.ts';

/** The user of a session, with the fields of better-auth and the public name. */
export type SessionUser = Auth['$Infer']['Session']['user'];

/** The types of the Hono app: the user of the session of each request under `/api`. */
export interface AppEnv {
  /** The values that the middleware of `createApp()` sets. */
  Variables: {
    /** The user of the session cookie, or `null` with no valid session. */
    user: SessionUser | null;
    /** The launch flag of the request (design 10.11). */
    serverFeatures: boolean;
  };
}
