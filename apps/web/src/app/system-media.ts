import type { TitleLines } from '@pawchestra/core/contract/file-title.ts';

interface SystemMediaActions {
  readonly onPlay: () => void;
  readonly onPause: () => void;
  /** `songSec` is in song seconds. */
  readonly onSeek: (songSec: number) => void;
}

interface SystemMediaFrame {
  readonly playing: boolean;
  /** In seconds. */
  readonly songSec: number;
  /** In seconds. */
  readonly durationSec: number;
  readonly rate: number;
}

/** Drift above this threshold in seconds is treated as a seek and pushed to Media Session. */
const POSITION_SLOP_SEC = 1;

/** Matches `public/share.jpg` (design 7.4). */
const ARTWORK_SIZE = '1200x630';

/** Connects Media Session controls and the screen Wake Lock (design 2.4). */
export class SystemMedia {
  readonly #session: MediaSession | null;
  readonly #wakeLock: WakeLock | null;
  readonly #artwork: string;
  readonly #page: Document;
  #lock: WakeLockSentinel | null = null;
  #locking = false;
  #playing = false;
  /** In song seconds. */
  #position = 0;
  /** In wall seconds. */
  #positionAt = 0;
  #rate = 1;

  constructor(browser: Navigator, page: Document, artwork: string, actions: SystemMediaActions) {
    this.#session = 'mediaSession' in browser ? browser.mediaSession : null;
    this.#wakeLock = 'wakeLock' in browser ? browser.wakeLock : null;
    this.#artwork = artwork;
    this.#page = page;
    const session = this.#session;
    if (session) {
      setHandler(session, 'play', actions.onPlay);
      setHandler(session, 'pause', actions.onPause);
      setHandler(session, 'seekto', (details) => {
        if (details.seekTime !== undefined) {
          actions.onSeek(details.seekTime);
        }
      });
    }
    page.addEventListener('visibilitychange', () => {
      if (page.visibilityState === 'visible') {
        this.#followLock();
      }
    });
  }

  showPiece(lines: TitleLines): void {
    if (!this.#session || !('MediaMetadata' in globalThis)) {
      return;
    }
    this.#session.metadata = new MediaMetadata({
      title: lines.title,
      artist: lines.composer,
      album: 'Pawchestra',
      artwork: [{ src: this.#artwork, sizes: ARTWORK_SIZE, type: 'image/jpeg' }],
    });
  }

  /** `wallSec` is in wall seconds. */
  follow(frame: SystemMediaFrame, wallSec: number): void {
    const changed = frame.playing !== this.#playing || frame.rate !== this.#rate;
    const expected =
      this.#position + (this.#playing ? (wallSec - this.#positionAt) * this.#rate : 0);
    const sought = Math.abs(frame.songSec - expected) > POSITION_SLOP_SEC;
    if (!changed && !sought) {
      return;
    }

    this.#playing = frame.playing;
    this.#rate = frame.rate;
    this.#position = frame.songSec;
    this.#positionAt = wallSec;
    this.#showPosition(frame);
    if (changed) {
      this.#followLock();
    }
  }

  #showPosition(frame: SystemMediaFrame): void {
    const session = this.#session;
    if (!session) {
      return;
    }
    session.playbackState = frame.playing ? 'playing' : 'paused';
    const duration = Math.max(0, frame.durationSec);
    try {
      session.setPositionState({
        duration,
        playbackRate: frame.rate,
        position: Math.min(Math.max(0, frame.songSec), duration),
      });
    } catch {
      // An old browser has no position state. The title and the actions still work.
    }
  }

  #followLock(): void {
    const wakeLock = this.#wakeLock;
    if (!wakeLock) {
      return;
    }
    if (!this.#playing) {
      const lock = this.#lock;
      this.#lock = null;
      lock?.release().catch(() => undefined);
      return;
    }
    if (this.#locking || (this.#lock && !this.#lock.released)) {
      return;
    }
    if (this.#page.visibilityState !== 'visible') {
      return;
    }
    this.#locking = true;
    wakeLock
      .request('screen')
      .then((lock) => {
        this.#locking = false;
        this.#lock = lock;
        // A pause during the request releases the new lock at once.
        if (!this.#playing) {
          this.#followLock();
        }
      })
      .catch(() => {
        // The browser can refuse the lock, for example in power save mode.
        this.#locking = false;
      });
  }
}

function setHandler(
  session: MediaSession,
  action: MediaSessionAction,
  handler: MediaSessionActionHandler,
): void {
  try {
    session.setActionHandler(action, handler);
  } catch {
    // The browser does not support this action.
  }
}
