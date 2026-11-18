/**
 * What a user wanted to do when the sign-in dialog opened (design 10.2): to open the library, to
 * make music with AI, to save a file of the device, or to report a piece.
 */
export type SignInIntent = 'library' | 'make' | 'save' | 'report';

/** The key of the intent in the session storage of the tab. */
const INTENT_KEY = 'pawchestra.sign-in-intent';

/** Each intent, for the check of a stored value. */
const INTENTS: readonly SignInIntent[] = ['library', 'make', 'save', 'report'];

/**
 * Keeps the intent of the user for the return from a sign-in at a provider, which leaves the
 * page (design 10.2). The session storage holds only this one word, and only until the return.
 * A browser that refuses the storage keeps nothing, and the user then starts the action again.
 *
 * @param intent The intent.
 */
export function keepIntent(intent: SignInIntent): void {
  try {
    sessionStorage.setItem(INTENT_KEY, intent);
  } catch {
    // The storage is off: the sign-in still works, with no resume.
  }
}

/**
 * Reads the kept intent one time, and removes it.
 *
 * @returns The intent, or `null` for none.
 */
export function takeIntent(): SignInIntent | null {
  try {
    const stored = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    return INTENTS.find((intent) => intent === stored) ?? null;
  } catch {
    return null;
  }
}
