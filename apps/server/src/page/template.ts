import { readFile } from 'node:fs/promises';

/**
 * `tools/site/src/vercel-output.ts` copies the built `index.html` beside the bundle (design 10.11).
 */
export const TEMPLATE_FILE = 'index.html';

export type TemplateSource = () => Promise<string>;

/** Reads `index.html` from the dev server of Vite on each request (design 10.11). */
export function devTemplate(siteUrl: string): TemplateSource {
  return async () => {
    const answer = await fetch(`${siteUrl}/index.html`);
    if (!answer.ok) {
      throw new Error(`The dev server answered ${answer.status} for index.html.`);
    }
    return answer.text();
  };
}

/** Reads the built `index.html` one time (design 10.11). */
export function fileTemplate(path: string): TemplateSource {
  let html: Promise<string> | null = null;
  return () => {
    html ??= readFile(path, 'utf8');
    return html;
  };
}
