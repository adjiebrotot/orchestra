/** In seconds. */
export const SEEK_MATCH_SEC = 0.25;

/**
 * Keeps `seekSec` until `Player.now()` hears the seek block (design 6.7, 6.8). While the audio
 * context is suspended, no block runs, so `now()` keeps the old song time until play.
 */
export function followSeek(seekSec: number | null, heardSec: number): number | null {
  if (seekSec === null || Math.abs(heardSec - seekSec) <= SEEK_MATCH_SEC) {
    return null;
  }
  return seekSec;
}

/** Holds the seek point until heard, so the seek bar does not jump back (design 6.5). */
export function shownSongTime(seekSec: number | null, heardSec: number): number {
  return seekSec ?? heardSec;
}
