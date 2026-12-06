import { FLAGS_KEY, FLAGS_PATH } from '@pawchestra/core/contract/api.ts';
import type { FeatureFlags } from '@pawchestra/core/contract/api.ts';

/** True in a build with the server of the accounts (`vite.config.ts`, design 10.11). */
declare const PAWCHESTRA_ACCOUNTS: boolean;

/**
 * Reads the launch flag that this browser stored at its last check (design 10.11).
 *
 * @returns The stored flag, or `false` with no stored value or no storage.
 */
function storedServerFeatures(): boolean {
  try {
    const text = localStorage.getItem(FLAGS_KEY);
    // SAFETY: only `checkFeatureFlags()` writes the key, with the JSON of a `FeatureFlags`. A
    // value of another shape gives `undefined`, and so `false`.
    return text !== null && (JSON.parse(text) as Partial<FeatureFlags>).serverFeatures === true;
  } catch {
    return false;
  }
}

/**
 * True when the page shows the features that need the server (design 10.1, 10.11): in a build
 * with the server, while the launch flag of this browser is on. The value comes from the last
 * check of the flag, so it holds from the first paint and does not change during the load. A
 * build with no server, such as the copy on GitHub Pages and the build of the smoke test, shows
 * none, and the minifier drops the code behind the constant. Only a module of the Vite build can
 * read it, because `PAWCHESTRA_ACCOUNTS` comes from the `define` of `vite.config.ts`.
 */
export const ACCOUNTS: boolean = PAWCHESTRA_ACCOUNTS && storedServerFeatures();

/**
 * Stores the launch flag, and reads it back.
 *
 * @param flags The answer of the server.
 * @returns True when the storage now holds the value.
 */
function storeFlags(flags: FeatureFlags): boolean {
  try {
    localStorage.setItem(FLAGS_KEY, JSON.stringify(flags));
  } catch {
    return false;
  }
  return storedServerFeatures() === flags.serverFeatures;
}

/**
 * Asks the server for the launch flag of this browser (design 10.11), and stores it. When the
 * flag differs from the value of this load, the page loads again one time, so that each module
 * gets the new value from the start. A server with no route of the flag answers 404, so the
 * features stay off. A failed request keeps the stored value. When the browser cannot store
 * the value, the page does not load again, so it cannot loop.
 *
 * @returns A promise that resolves after the check.
 */
export async function checkFeatureFlags(): Promise<void> {
  if (!PAWCHESTRA_ACCOUNTS) {
    return;
  }
  let flags: FeatureFlags;
  try {
    const response = await fetch(FLAGS_PATH, { cache: 'no-store' });
    if (response.status === 404) {
      flags = { serverFeatures: false };
    } else if (response.ok) {
      // SAFETY: the server answers `GET /api/flags` with the JSON of a `FeatureFlags`.
      const answer = (await response.json()) as Partial<FeatureFlags>;
      flags = { serverFeatures: answer.serverFeatures === true };
    } else {
      return;
    }
  } catch {
    return;
  }
  if (flags.serverFeatures !== ACCOUNTS && storeFlags(flags)) {
    location.reload();
  }
}
