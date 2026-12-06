/** What a user wanted to do when the sign-in dialog opened (design 10.2). */
export type SignInIntent = 'library' | 'make' | 'save' | 'report';

const INTENT_KEY = 'pawchestra.sign-in-intent';

const INTENTS: readonly SignInIntent[] = ['library', 'make', 'save', 'report'];

/**
 * Keeps the intent for the return from a sign-in at a provider, which leaves the page (design
 * 10.2).
 */
export function keepIntent(intent: SignInIntent): void {
  try {
    sessionStorage.setItem(INTENT_KEY, intent);
  } catch {
    // The storage is off: the sign-in still works, with no resume.
  }
}

export function takeIntent(): SignInIntent | null {
  try {
    const stored = sessionStorage.getItem(INTENT_KEY);
    sessionStorage.removeItem(INTENT_KEY);
    return INTENTS.find((intent) => intent === stored) ?? null;
  } catch {
    return null;
  }
}

const FILE_NAME_KEY = 'pawchestra.kept-file-name';

const FILE_BYTES_KEY = 'pawchestra.kept-file';

/**
 * Keeps the base64 file of "Save to the library" in session storage through a sign-in at a
 * provider, so no request sends it before the sign-in (design 10.2).
 */
export function keepFile(name: string, midi: string): void {
  try {
    sessionStorage.setItem(FILE_NAME_KEY, name);
    sessionStorage.setItem(FILE_BYTES_KEY, midi);
  } catch {
    takeFile();
  }
}

export function takeFile(): File | null {
  try {
    const name = sessionStorage.getItem(FILE_NAME_KEY);
    const midi = sessionStorage.getItem(FILE_BYTES_KEY);
    sessionStorage.removeItem(FILE_NAME_KEY);
    sessionStorage.removeItem(FILE_BYTES_KEY);
    if (name === null || midi === null) {
      return null;
    }
    const bytes = Uint8Array.from(atob(midi), (char) => char.charCodeAt(0));
    return new File([bytes], name, { type: 'audio/midi' });
  } catch {
    return null;
  }
}
