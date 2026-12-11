import { FLAGS_KEY, FLAGS_PATH } from '@pawchestra/core/contract/api.ts';
import type { FeatureFlags } from '@pawchestra/core/contract/api.ts';

/** True in a build with the server of the accounts (`vite.config.ts`, design 10.11). */
declare const PAWCHESTRA_ACCOUNTS: boolean;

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
 * True when the page shows server features (design 10.1, 10.11). In a build with no server, the
 * minifier drops the code behind this constant. Only a module of the Vite build can read it,
 * because `PAWCHESTRA_ACCOUNTS` comes from `vite.config.ts`.
 */
export const ACCOUNTS: boolean = PAWCHESTRA_ACCOUNTS && storedServerFeatures();

function storeFlags(flags: FeatureFlags): boolean {
  try {
    localStorage.setItem(FLAGS_KEY, JSON.stringify(flags));
  } catch {
    return false;
  }
  return storedServerFeatures() === flags.serverFeatures;
}

/**
 * Asks the server for the launch flag and stores it (design 10.11). When the flag differs, the
 * page reloads once. When the browser cannot store the value, the page does not reload, so it
 * cannot loop.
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
