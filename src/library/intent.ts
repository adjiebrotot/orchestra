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
 * page (design 10.2). The session storage holds this one word only until the return. A browser
 * that refuses the storage keeps nothing, and the user then starts the action again.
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

/** The key of the name of the kept file in the session storage of the tab. */
const FILE_NAME_KEY = 'pawchestra.kept-file-name';

/** The key of the bytes of the kept file, as base64 text, in the session storage of the tab. */
const FILE_BYTES_KEY = 'pawchestra.kept-file';

/**
 * Keeps the file of "Save to the library" for the return from a sign-in at a provider, which
 * leaves the page (design 10.2). The file stays in the session storage of the tab, on the device,
 * and no request sends it before the sign-in. A browser that refuses the storage, or that has no
 * room for the file, keeps nothing, and the library then asks for the file again.
 *
 * @param name The name of the file.
 * @param midi The bytes of the file as base64 text.
 */
export function keepFile(name: string, midi: string): void {
  try {
    sessionStorage.setItem(FILE_NAME_KEY, name);
    sessionStorage.setItem(FILE_BYTES_KEY, midi);
  } catch {
    takeFile();
  }
}

/**
 * Reads the kept file one time, and removes it.
 *
 * @returns The file, or `null` for none.
 */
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
