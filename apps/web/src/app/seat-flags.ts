import type { SeatAudibility } from '@pawchestra/core/pose/types.ts';
import { changeAudibility } from './transport.ts';

/** The mute and solo buttons of one seat (design 2.8, 6.6). */
export interface SeatFlags {
  readonly muted: boolean;
  readonly soloed: boolean;
}

export const NO_FLAGS: SeatFlags = { muted: false, soloed: false };

export type SeatFlag = keyof SeatFlags;

export function toggleSeatFlag(
  flags: readonly SeatFlags[],
  seatIndex: number,
  flag: SeatFlag,
): SeatFlags[] {
  const next = Array.from(
    { length: Math.max(flags.length, seatIndex + 1) },
    (_, i) => flags[i] ?? NO_FLAGS,
  );
  const seat = next[seatIndex] ?? NO_FLAGS;
  next[seatIndex] = { ...seat, [flag]: !seat[flag] };
  return next;
}

/** Tells which seats sound (design 6.6). */
export function seatsAudible(flags: readonly SeatFlags[], seatCount: number): boolean[] {
  const anySolo = flags.some((seat) => seat.soloed);
  return Array.from({ length: seatCount }, (_, i) => {
    const seat = flags[i] ?? NO_FLAGS;
    return !seat.muted && (!anySolo || seat.soloed);
  });
}

/** Updates seat audibility for `poseAt()` at `wallTime` in seconds (design 5.5). */
export function followAudibility(
  before: readonly (SeatAudibility | undefined)[],
  audible: readonly boolean[],
  wallTime: number,
): (SeatAudibility | undefined)[] {
  return audible.map((value, i) => changeAudibility(before[i], value, wallTime));
}

export function changedSeats(before: readonly boolean[], after: readonly boolean[]): number[] {
  const changed: number[] = [];
  for (const [i, value] of after.entries()) {
    if ((before[i] ?? true) !== value) {
      changed.push(i);
    }
  }
  return changed;
}
