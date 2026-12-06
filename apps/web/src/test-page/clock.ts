import type { Player } from '@pawchestra/audio/player.ts';

/** The part of the `Player` that gives the song time of the test page (design 6.5, 7.1). */
export type SongClock = Pick<Player, 'play' | 'pause' | 'seek' | 'setRate' | 'now'>;

/**
 * A song clock with no sound, with the transport rules of the processor (design 6.5). The test
 * page uses it until the samples of the `Player` are ready, because the browser starts the audio
 * only after a click.
 */
export class SilentClock implements SongClock {
  /** The song seconds for each wall clock second. */
  #rate = 1;
  #playing = false;
  #songSec = 0;
  /** In milliseconds. */
  #anchorMs = 0;

  /** `countInSec` is in song seconds, 0 or more. A play during play does nothing, as in the processor. */
  play(countInSec: number): void {
    if (this.#playing) {
      return;
    }
    this.#songSec -= Math.max(0, countInSec);
    this.#anchorMs = performance.now();
    this.#playing = true;
  }

  pause(): void {
    if (!this.#playing) {
      return;
    }
    this.#songSec = Math.max(0, this.now());
    this.#playing = false;
  }

  seek(songSec: number): void {
    this.#songSec = Math.max(0, songSec);
    this.#anchorMs = performance.now();
  }

  setRate(rate: number): void {
    this.#songSec = this.now();
    this.#anchorMs = performance.now();
    this.#rate = rate;
  }

  /** Gives the song time in seconds. It is less than 0 in the count-in of the first play. */
  now(): number {
    if (!this.#playing) {
      return this.#songSec;
    }
    return this.#songSec + ((performance.now() - this.#anchorMs) / 1000) * this.#rate;
  }
}
