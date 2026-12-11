import type { FocusKind, KeyPress } from '../app/keys.ts';
import type { ViewName } from './views.ts';

const STEP_SEC = 0.1;

const SHIFT_STEP_SEC = 1;

/** The action of a key of the test page (design 7.1). */
export type TestKeyAction =
  | { readonly kind: 'pause' | 'mode' | 'sound' | 'panel' }
  | { readonly kind: 'speed'; readonly speed: number }
  | { readonly kind: 'view'; readonly view: ViewName }
  | { readonly kind: 'step'; readonly sec: number }
  | { readonly kind: 'role'; readonly step: number };

interface TestKeyPress extends KeyPress {
  readonly shift: boolean;
}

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
 * Gives the action of a key of the test page (design 7.1). Only the arrows repeat, so that a held
 * key does not toggle many times.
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
