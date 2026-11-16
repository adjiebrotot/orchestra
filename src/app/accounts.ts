/** True in a build with the server of the accounts (`vite.config.ts`, design 10.11). */
declare const PAWCHESTRA_ACCOUNTS: boolean;

/**
 * True when the page shows the account controls (design 10.1). A build with no server, such as
 * the copy on GitHub Pages and the build of the smoke test, shows none, and the minifier drops
 * the code behind the constant. Only a module of the Vite build can read it, because the
 * constant comes from the `define` of `vite.config.ts`.
 */
export const ACCOUNTS: boolean = PAWCHESTRA_ACCOUNTS;
