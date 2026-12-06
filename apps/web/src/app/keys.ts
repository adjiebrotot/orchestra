/** In seconds (design 2.4). */
const KEY_SEEK_SEC = 5;

/** On the slider scale from 0 to 100 (design 2.4). */
const KEY_VOLUME_STEP = 5;

type KeyAction =
  | 'play'
  | 'seek-back'
  | 'seek-forward'
  | 'seek-start'
  | 'volume-up'
  | 'volume-down'
  | 'camera'
  | 'note-lights'
  | 'sheet'
  | 'mute'
  | 'full-screen';

type SeekAction = Extract<KeyAction, 'seek-back' | 'seek-forward' | 'seek-start'>;

type VolumeAction = Extract<KeyAction, 'volume-up' | 'volume-down'>;

const LETTER_ACTIONS: ReadonlyMap<string, KeyAction> = new Map([
  ['c', 'camera'],
  ['n', 'note-lights'],
  ['s', 'sheet'],
  ['m', 'mute'],
  ['f', 'full-screen'],
]);

export type FocusKind = 'page' | 'button' | 'range' | 'menu' | 'text' | 'dialog';

export interface KeyPress {
  readonly key: string;
  readonly repeat: boolean;
  readonly modified: boolean;
}

/**
 * Gives the action of a page key (design 2.4). Space and the letters do not repeat, so that a
 * held key does not toggle many times.
 */
export function keyAction(press: KeyPress, focus: FocusKind): KeyAction | null {
  if (press.modified || focus === 'text' || focus === 'dialog') {
    return null;
  }
  switch (press.key) {
    case ' ':
      return press.repeat || focus === 'button' || focus === 'menu' ? null : 'play';
    case 'ArrowLeft':
      return focus === 'range' || focus === 'menu' ? null : 'seek-back';
    case 'ArrowRight':
      return focus === 'range' || focus === 'menu' ? null : 'seek-forward';
    case 'Home':
      return focus === 'range' || focus === 'menu' ? null : 'seek-start';
    case 'ArrowUp':
      return focus === 'range' || focus === 'menu' ? null : 'volume-up';
    case 'ArrowDown':
      return focus === 'range' || focus === 'menu' ? null : 'volume-down';
    default:
      return press.repeat ? null : (LETTER_ACTIONS.get(press.key.toLowerCase()) ?? null);
  }
}

/** In song seconds. */
export function keySeekPoint(action: SeekAction, songSec: number): number {
  switch (action) {
    case 'seek-back':
      return songSec - KEY_SEEK_SEC;
    case 'seek-forward':
      return songSec + KEY_SEEK_SEC;
    case 'seek-start':
      return 0;
  }
}

/** On the slider scale from 0 to 100. */
export function keyVolume(action: VolumeAction, volume: number): number {
  const step = action === 'volume-up' ? KEY_VOLUME_STEP : -KEY_VOLUME_STEP;
  return Math.min(100, Math.max(0, volume + step));
}
