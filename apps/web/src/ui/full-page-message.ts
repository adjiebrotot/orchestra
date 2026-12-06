import { ABOUT_TEXT } from '../app/messages.ts';
import { APP_NAME } from '@pawchestra/core/contract/page-title.ts';
import { createElement } from './dom.ts';

/** Shows a full-page message and replaces the static title of `index.html` (design 2.6, 2.8). */
export function showFullPageMessage(parent: HTMLElement, text: string): void {
  parent.querySelector(':scope > header.title')?.remove();
  const page = createElement('main', 'full-page');
  const box = createElement('div', 'full-page-box');
  box.append(
    createElement('h1', '', APP_NAME),
    createElement('p', 'about', ABOUT_TEXT),
    createElement('p', 'message-text', text),
  );
  page.append(box);
  parent.append(page);
}
