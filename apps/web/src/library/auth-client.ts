import type { AuthProvider, DevSignInRequest, DevUser } from '@pawchestra/core/contract/api.ts';
import { ApiFailure, postJson } from './client.ts';

interface SocialSignIn {
  readonly url?: string;
}

/**
 * Sends the browser to the sign-in page of a provider (design 10.7). The page uses no client
 * library of better-auth, so that the chunk stays small.
 */
export async function signIn(provider: AuthProvider): Promise<void> {
  const { pathname, search } = window.location;
  const body = {
    provider,
    callbackURL: `${pathname}${search}#library`,
    errorCallbackURL: `${pathname}${search}#sign-in-error`,
  };
  const answer = await postJson('/auth/sign-in/social', body);
  // SAFETY: better-auth answers this route with an object that holds the address.
  const { url } = (await answer.json().catch(() => ({}))) as SocialSignIn;
  if (!url) {
    throw new ApiFailure('server');
  }
  window.location.assign(url);
}

/** Signs in a fixed user on a local server (design 10.7). */
export async function devSignIn(user: DevUser): Promise<void> {
  const body: DevSignInRequest = { user };
  await postJson('/dev/sign-in', body);
}

export async function signOut(): Promise<void> {
  await postJson('/auth/sign-out', {});
}
