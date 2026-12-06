import type { AuthProvider, DevSignInRequest, DevUser } from '@pawchestra/core/contract/api.ts';
import { ApiFailure, request } from './client.ts';

/** The answer of `POST /api/auth/sign-in/social` of better-auth that the page reads. */
interface SocialSignIn {
  /** The page of the provider. */
  readonly url?: string;
}

/**
 * Sends the browser to the sign-in page of a provider (design 10.7). The provider sends it back
 * to the current path with `#library`, or with `#sign-in-error` after a failure. The page uses no
 * client library of better-auth, so that the chunk stays small.
 *
 * @param provider The provider.
 * @param target The window of the page.
 * @throws ApiFailure when the server gives no address.
 */
export async function signIn(provider: AuthProvider, target: Window): Promise<void> {
  const { pathname, search } = target.location;
  const body = {
    provider,
    callbackURL: `${pathname}${search}#library`,
    errorCallbackURL: `${pathname}${search}#sign-in-error`,
  };
  const answer = await request('/auth/sign-in/social', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  // SAFETY: better-auth answers this route with an object that holds the address.
  const { url } = (await answer.json().catch(() => ({}))) as SocialSignIn;
  if (!url) {
    throw new ApiFailure('server');
  }
  target.location.assign(url);
}

/**
 * Signs in a fixed user of the dev sign-in (design 10.7). Only a local server has the route.
 *
 * @param user The dev user.
 */
export async function devSignIn(user: DevUser): Promise<void> {
  const body: DevSignInRequest = { user };
  await request('/dev/sign-in', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

/** Ends the session (design 10.7). */
export async function signOut(): Promise<void> {
  await request('/auth/sign-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
}
