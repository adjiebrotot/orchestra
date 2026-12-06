export const DEFAULT_E2E_PORT = 4182;

/**
 * CI sets no value and gets the default port. A parallel run sets a free port, so that its run of
 * `pnpm test:e2e` does not stop on the port of another run.
 */
export function e2ePort(value: string | undefined): number {
  if (value === undefined || value === '') {
    return DEFAULT_E2E_PORT;
  }

  const port = Number(value);
  if (!Number.isInteger(port) || port < 1024 || port > 65_535) {
    throw new Error(
      `PAWCHESTRA_E2E_PORT must be an integer from 1024 to 65535, and it is "${value}".`,
    );
  }
  return port;
}
