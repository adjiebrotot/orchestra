import type { FocusKind } from '../app/keys.ts';

export function createElement<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  text = '',
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) {
    element.className = className;
  }
  if (text) {
    element.textContent = text;
  }
  return element;
}

export function createButton(className: string, label: string): HTMLButtonElement {
  const button = createElement('button', className);
  button.type = 'button';
  if (label) {
    button.setAttribute('aria-label', label);
  }
  return button;
}

export function setText(element: HTMLElement, text: string): void {
  if (element.textContent !== text) {
    element.textContent = text;
  }
}

export function setAttribute(element: Element, name: string, value: string): void {
  if (element.getAttribute(name) !== value) {
    element.setAttribute(name, value);
  }
}

/** Gives the focus kind of the active element for the page keys (design 2.4). */
export function focusKindOf(element: Element | null): FocusKind {
  if (
    element instanceof HTMLElement &&
    (element.dataset['focusKind'] === 'page' || element.dataset['pointerFocus'] !== undefined)
  ) {
    return 'page';
  }
  // A tab of the drawer uses Space, the arrows, and Home, as a menu does.
  if (element?.getAttribute('role') === 'tab') {
    return 'menu';
  }
  if (element instanceof HTMLButtonElement) {
    return 'button';
  }
  if (element instanceof HTMLSelectElement) {
    return 'menu';
  }
  if (element instanceof HTMLInputElement) {
    return element.type === 'range' ? 'range' : 'text';
  }
  if (element instanceof HTMLTextAreaElement) {
    return 'text';
  }
  if (element instanceof HTMLElement && element.isContentEditable) {
    return 'text';
  }
  return 'page';
}

/**
 * Gives the keys of the page back after a click on a button or a tab (design 2.4, 2.8). Without
 * `data-pointer-focus`, a click on a button focuses it so that Space toggles that button again on
 * keyup in place of a pause.
 */
export function keepKeysAfterClick(root: Document): void {
  root.addEventListener('focusin', (event) => {
    const target = event.target;
    if (
      target instanceof HTMLElement &&
      (target instanceof HTMLButtonElement || target.getAttribute('role') === 'tab') &&
      !target.matches(':focus-visible')
    ) {
      target.dataset['pointerFocus'] = '';
    }
  });
  root.addEventListener('focusout', (event) => {
    if (event.target instanceof HTMLElement) {
      delete event.target.dataset['pointerFocus'];
    }
  });
  root.addEventListener(
    'keyup',
    (event) => {
      const active = root.activeElement;
      if (
        event.key === ' ' &&
        active instanceof HTMLElement &&
        active.dataset['pointerFocus'] !== undefined
      ) {
        event.preventDefault();
      }
    },
    { capture: true },
  );
}
