import { TOOLTIP_DELAY_MS } from '../app/tooltips.ts';
import { createElement, setText } from './dom.ts';

/** The gap between a control and its tooltip, in CSS pixels. The tail of the bubble fills it. */
const GAP_PX = 12;

const EDGE_PX = 8;

/**
 * In milliseconds. The pointer can move onto the tooltip in this time, and the tooltip then stays
 * (WCAG 1.4.13).
 */
const HIDE_DELAY_MS = 150;

/** The shared tooltip box for controls (design 2.8). */
export class Tooltips {
  readonly element: HTMLElement;
  #control: HTMLElement | null = null;
  #text: () => string = () => '';
  /** In CSS pixels, or `null` for the middle of the control. */
  #anchorX: number | null = null;
  #showTimer: ReturnType<typeof setTimeout> | undefined;
  #hideTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(target: Window) {
    this.element = createElement('div', 'tooltip');
    this.element.setAttribute('aria-hidden', 'true');
    this.element.hidden = true;
    this.element.addEventListener('pointerenter', () => {
      clearTimeout(this.#hideTimer);
    });
    this.element.addEventListener('pointerleave', () => {
      this.#hideSoon();
    });
    // Escape hides a tooltip that shows, and does nothing more (WCAG 1.4.13).
    target.addEventListener(
      'keydown',
      (event) => {
        if (event.key === 'Escape' && !this.element.hidden) {
          event.stopPropagation();
          event.preventDefault();
          this.hide();
        }
      },
      true,
    );
  }

  attach(control: HTMLElement, text: () => string): void {
    control.addEventListener('pointerenter', (event) => {
      if (event.pointerType !== 'touch') {
        this.#showSoon(control, text);
      }
    });
    control.addEventListener('pointerleave', () => {
      this.#anchorX = null;
      this.#hideSoon();
    });
    control.addEventListener('pointerdown', () => {
      this.hide();
    });
    control.addEventListener('focus', () => {
      if (control.matches(':focus-visible')) {
        this.#showSoon(control, text);
      }
    });
    control.addEventListener('blur', () => {
      if (this.#control === control) {
        this.hide();
      }
    });
  }

  /** Hides the tooltip only if its control is inside `container` (WCAG 1.4.13). */
  hideIn(container: Element): void {
    if (this.#control && container.contains(this.#control)) {
      this.hide();
    }
  }

  hide(): void {
    clearTimeout(this.#showTimer);
    clearTimeout(this.#hideTimer);
    this.#control = null;
    this.element.hidden = true;
  }

  /**
   * Moves an open tooltip to `x` in CSS pixels, or to the control middle when `null` (design 2.8).
   */
  follow(control: HTMLElement, x: number | null): void {
    this.#anchorX = x;
    if (this.#control === control && !this.element.hidden) {
      this.#show(control);
    }
  }

  refresh(): void {
    if (!this.element.hidden) {
      setText(this.element, this.#text());
    }
  }

  #showSoon(control: HTMLElement, text: () => string): void {
    clearTimeout(this.#showTimer);
    clearTimeout(this.#hideTimer);
    if (this.#control === control && !this.element.hidden) {
      return;
    }
    this.element.hidden = true;
    this.#control = control;
    this.#text = text;
    this.#showTimer = setTimeout(() => {
      this.#show(control);
    }, TOOLTIP_DELAY_MS);
  }

  #hideSoon(): void {
    clearTimeout(this.#showTimer);
    clearTimeout(this.#hideTimer);
    this.#hideTimer = setTimeout(() => {
      this.hide();
    }, HIDE_DELAY_MS);
  }

  #show(control: HTMLElement): void {
    // A control that hides, for example in the hidden bar or in the hidden UI of Cinematic mode,
    // gets no tooltip.
    if (!control.isConnected || control.closest('.is-hidden, [hidden], .is-ui-hidden')) {
      return;
    }
    setText(this.element, this.#text());
    this.element.hidden = false;
    const box = control.getBoundingClientRect();
    const width = this.element.offsetWidth;
    const height = this.element.offsetHeight;
    const maxLeft = window.innerWidth - width - EDGE_PX;
    const middle = this.#anchorX ?? box.left + box.width / 2;
    const left = Math.min(Math.max(EDGE_PX, middle - width / 2), maxLeft);
    const above = box.top - GAP_PX - height;
    const isAbove = above >= EDGE_PX;
    const top = isAbove ? above : box.bottom + GAP_PX;
    this.element.style.left = `${Math.round(left)}px`;
    this.element.style.top = `${Math.round(top)}px`;
    // The tail of the bubble points at the control, also when the edge of the window moves the
    // bubble to the side (design 2.8).
    this.element.dataset['side'] = isAbove ? 'above' : 'below';
    this.element.style.setProperty('--tail-x', `${Math.round(middle - left)}px`);
  }
}
