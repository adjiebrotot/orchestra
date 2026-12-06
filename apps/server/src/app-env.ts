import type { Auth } from './auth.ts';

export type SessionUser = Auth['$Infer']['Session']['user'];

export interface AppEnv {
  Variables: {
    user: SessionUser | null;
    /** The launch flag of the request (design 10.11). */
    serverFeatures: boolean;
  };
}
