import { lastAtOrBefore } from './blend.ts';
import { smoothstep } from '../math.ts';

/**
 * The timing of a move of a hand after a strike (design 5.3): a damp, in which the hand stops the
 * sound of the instrument, or the follow move of the crash cymbals, in which the plates turn out to
 * let the sound ring.
 */
export const DAMP_MOTION = {
  inSec: 0.12,
  minInSec: 0.06,
  minHoldSec: 0.08,
  outSec: 0.15,
} as const;

/** A wanted move of a hand after a strike. Times are in seconds. */
export interface DampWish {
  /** The time at which the hand reaches the place: the note end for a damp. */
  readonly contact: number;
  /** The end of the rebound of the strike. */
  readonly earliest: number;
  /** The start of the next lift of the hand. */
  readonly latest: number;
  /** The longest time at the place. */
  readonly hold: number;
  readonly inSec: number;
  readonly outSec: number;
  /**
   * The shortest move to the place, when the strike before is near. A long move takes more time,
   * so that the hand moves no faster than a real player's hand.
   */
  readonly minInSec: number;
  /** A number that the pose reads for the move, such as the kettle of a damp. */
  readonly key: number;
}

export interface DampTrack {
  /** The start of the move of each window, sorted. */
  readonly starts: Float64Array;
  readonly contacts: Float64Array;
  readonly releases: Float64Array;
  readonly ends: Float64Array;
  readonly keys: Float64Array;
}

/**
 * Makes the windows of the moves of one hand after its strikes (design 5.3). `wishes` is sorted by
 * contact.
 */
export function dampTrack(wishes: readonly DampWish[]): DampTrack {
  const m = DAMP_MOTION;
  const rows: [number, number, number, number, number][] = [];
  let free = -Infinity;
  for (const wish of wishes) {
    const start = Math.max(wish.earliest, free, wish.contact - wish.inSec);
    const contact = Math.max(wish.contact, start + wish.minInSec);
    const end = Math.min(wish.latest, contact + wish.hold + wish.outSec);
    const release = end - wish.outSec;
    if (release - contact < m.minHoldSec) {
      continue;
    }
    rows.push([start, contact, release, end, wish.key]);
    free = end;
  }
  return {
    starts: Float64Array.from(rows, (r) => r[0]),
    contacts: Float64Array.from(rows, (r) => r[1]),
    releases: Float64Array.from(rows, (r) => r[2]),
    ends: Float64Array.from(rows, (r) => r[3]),
    keys: Float64Array.from(rows, (r) => r[4]),
  };
}

export interface DampState {
  /** From 0 to 1. */
  weight: number;
  /** The key of the window, or -1 with no window. */
  key: number;
}

export function createDampState(): DampState {
  return { weight: 0, key: -1 };
}

/** Writes the move of a hand after a strike at song time `time` (design 5.3). */
export function dampStateAt(track: DampTrack | null, time: number, out: DampState): void {
  out.weight = 0;
  out.key = -1;
  if (!track) {
    return;
  }
  const i = lastAtOrBefore(track.starts, time);
  const start = track.starts[i];
  const contact = track.contacts[i] ?? 0;
  const release = track.releases[i] ?? 0;
  const end = track.ends[i] ?? 0;
  if (start === undefined || time >= end) {
    return;
  }
  out.key = track.keys[i] ?? -1;
  if (time < contact) {
    out.weight = smoothstep((time - start) / (contact - start));
  } else if (time < release) {
    out.weight = 1;
  } else {
    out.weight = 1 - smoothstep((time - release) / (end - release));
  }
}
