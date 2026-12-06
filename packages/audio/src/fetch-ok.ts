/**
 * Fetches a URL, and refuses an HTTP error status. This module has no imports, so the Worker and
 * the player can share it at a small cost.
 */
export async function fetchOk(url: string | URL): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`Cannot load ${String(url)}: HTTP ${response.status}.`);
  }
  return response;
}
