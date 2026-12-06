import { readFile } from 'node:fs/promises';

/**
 * The file of the template in the folder of the function (design 10.11): the built
 * `index.html`, which `tools/site/src/vercel-output.ts` copies beside the bundle.
 */
export const TEMPLATE_FILE = 'index.html';

/** A source of the template of the page of a piece: the HTML of the built `index.html`. */
export type TemplateSource = () => Promise<string>;

/**
 * Makes the template source of the local server (design 10.11): the `index.html` that the dev
 * server of Vite answers, with the values of its plugins. Each request reads it again, so a change
 * of `index.html` shows at once.
 *
 * @param siteUrl The origin of the site, which the dev server of Vite serves.
 * @returns The template source.
 */
export function devTemplate(siteUrl: string): TemplateSource {
  return async () => {
    const answer = await fetch(`${siteUrl}/index.html`);
    if (!answer.ok) {
      throw new Error(`The dev server answered ${answer.status} for index.html.`);
    }
    return answer.text();
  };
}

/**
 * Makes the template source of a built site (design 10.11): the file `dist/index.html`, read one
 * time.
 *
 * @param path The path of the built `index.html`.
 * @returns The template source.
 */
export function fileTemplate(path: string): TemplateSource {
  let html: Promise<string> | null = null;
  return () => {
    html ??= readFile(path, 'utf8');
    return html;
  };
}
