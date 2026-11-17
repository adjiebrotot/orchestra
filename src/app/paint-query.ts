import type { PaintShaders } from '../scene/paint.ts';

/**
 * Tells if the page asks for the painted look with the query `paint`, such as `?paint` or
 * `?paint=1` (design 4.5, painted look). The query is for a trial of the look, and the settings
 * have no control for it.
 *
 * @param search The query of the page URL, such as `location.search`.
 * @returns True with the query `paint`, except for the value `0`.
 */
export function paintOfQuery(search: string): boolean {
  const text = new URLSearchParams(search).get('paint');
  return text !== null && text !== '0';
}

/**
 * Loads the painted look of a page with the query `paint` (design 4.5, painted look). The shaders
 * are in a chunk of their own, so a page with no query does not download them (design 7.2).
 *
 * @param search The query of the page URL, such as `location.search`.
 * @returns The painted look, or `null` with no query.
 */
export async function loadPaint(search: string): Promise<PaintShaders | null> {
  if (!paintOfQuery(search)) {
    return null;
  }
  const { paintShaders } = await import('../scene/paint.ts');
  return paintShaders();
}
