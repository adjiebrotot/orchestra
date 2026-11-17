import type { FocusKind, KeyPress } from '../app/keys.ts';
import type { ViewName } from './views.ts';

/** The time step of the left and the right arrow keys, in song seconds (design 7.1). */
const STEP_SEC = 0.1;

/** The time step of the left and the right arrow keys with Shift, in song seconds. */
const SHIFT_STEP_SEC = 1;

/**
 * The action of a key of the test page (design 7.1). `pause` toggles the pause, `mode` rest mode,
 * `sound` the sound, and `panel` the fold of the controls. `step` moves the song time by `sec`, and
 * `role` picks the role `step` places before or after the picked role.
 */
export type TestKeyAction =
  | { readonly kind: 'pause' | 'mode' | 'sound' | 'panel' }
  | { readonly kind: 'speed'; readonly speed: number }
  | { readonly kind: 'view'; readonly view: ViewName }
  | { readonly kind: 'step'; readonly sec: number }
  | { readonly kind: 'role'; readonly step: number };

/** A key press of the test page. */
export interface TestKeyPress extends KeyPress {
  /** True with Shift: the arrow keys then step 1 s. */
  readonly shift: boolean;
}

/**
 * The keys that do not repeat, in lower case, with their actions (design 7.1): R rest mode, M the
 * sound, H the fold of the controls, 1 2 3 the speeds, F S B C the camera presets, and [ ] the
 * role before and the role after.
 */
const KEY_ACTIONS: ReadonlyMap<string, TestKeyAction> = new Map<string, TestKeyAction>([
  ['r', { kind: 'mode' }],
  ['m', { kind: 'sound' }],
  ['h', { kind: 'panel' }],
  ['1', { kind: 'speed', speed: 0.25 }],
  ['2', { kind: 'speed', speed: 0.5 }],
  ['3', { kind: 'speed', speed: 1 }],
  ['f', { kind: 'view', view: 'front' }],
  ['s', { kind: 'view', view: 'side' }],
  ['b', { kind: 'view', view: 'back' }],
  ['c', { kind: 'view', view: 'close' }],
  ['[', { kind: 'role', step: -1 }],
  [']', { kind: 'role', step: 1 }],
]);

/**
 * Gives the action of a key of the test page (design 7.1). Space toggles the pause, and the left
 * and the right arrows step the song time by 0.1 s, or by 1 s with Shift. The keys do nothing
 * while the focus is in a text field, with Ctrl, Alt, or Meta, and when the control with the
 * focus uses the key itself: a button from the keyboard uses Space, and a range uses the arrows.
 * Only the arrows repeat, so that a held key does not toggle many times.
 *
 * @param press The key press.
 * @param focus The kind of the element with the focus.
 * @returns The action, or `null` for none.
 */
export function testKeyAction(press: TestKeyPress, focus: FocusKind): TestKeyAction | null {
  if (press.modified || focus === 'text' || focus === 'dialog') {
    return null;
  }
  if (press.key === ' ') {
    return press.repeat || focus === 'button' || focus === 'menu' ? null : { kind: 'pause' };
  }
  if (press.key === 'ArrowLeft' || press.key === 'ArrowRight') {
    if (focus === 'range' || focus === 'menu') {
      return null;
    }
    const sec = press.shift ? SHIFT_STEP_SEC : STEP_SEC;
    return { kind: 'step', sec: press.key === 'ArrowLeft' ? -sec : sec };
  }
  if (press.repeat) {
    return null;
  }
  return KEY_ACTIONS.get(press.key.toLowerCase()) ?? null;
}
