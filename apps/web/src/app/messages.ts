/** In seconds (design 2.8). */
const MESSAGE_SEC = 6;

export const FILE_FAILURE_TEXT = 'The demo did not load. Check the connection.';

export const LOAD_FAILURE_TEXT = 'The instruments did not load. Check the connection.';

export const PLAY_FAILURE_TEXT = 'An error stopped the music. Try again.';

const SHEET_FAILURE_TEXT = 'The score did not load. Check the connection.';

const LIBRARY_FAILURE_TEXT = 'The library did not load. Check the connection.';

export const ABOUT_TEXT = 'An orchestra of animals plays your MIDI file.';

export const NO_WEBGL2_TEXT =
  'This browser cannot show the orchestra, because it does not support WebGL2. Use a current version of Chrome, Firefox, or Safari.';

export const RETRY_TEXT = 'Try again';

export type Failure = 'file' | 'load' | 'play' | 'sheet' | 'library';

const FAILURE_TEXTS = {
  file: FILE_FAILURE_TEXT,
  load: LOAD_FAILURE_TEXT,
  play: PLAY_FAILURE_TEXT,
  sheet: SHEET_FAILURE_TEXT,
  library: LIBRARY_FAILURE_TEXT,
} as const satisfies Readonly<Record<Failure, string>>;

/** A message at the bottom center of the page (design 2.8). */
export interface Message {
  readonly text: string;
  readonly retry: boolean;
  /** In wall seconds. */
  readonly closesAtSec: number;
}

export function failureMessage(failure: Failure, nowSec: number): Message {
  return {
    text: FAILURE_TEXTS[failure],
    retry: true,
    closesAtSec: nowSec + MESSAGE_SEC,
  };
}

export function textMessage(text: string, nowSec: number): Message {
  return { text, retry: false, closesAtSec: nowSec + MESSAGE_SEC };
}

/**
 * Keeps a message open while hovered or focused, and closes it after `MESSAGE_SEC` (design 2.8).
 */
export function followMessage(
  message: Message | null,
  nowSec: number,
  held: boolean,
): Message | null {
  if (!message) {
    return null;
  }
  if (held) {
    const closesAtSec = Math.max(message.closesAtSec, nowSec + MESSAGE_SEC);
    return closesAtSec === message.closesAtSec ? message : { ...message, closesAtSec };
  }
  return nowSec >= message.closesAtSec ? null : message;
}
