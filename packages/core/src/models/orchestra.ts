import type { Score, Seat } from '../score/types.ts';
import type { Orchestra, Part } from '../seating/index.ts';

/** General MIDI 7, counted from 0. */
const HARPSICHORD_PROGRAM = 6;

/** Design 4.2. */
export function isContinuo(seat: Seat): boolean {
  return (
    seat.section === 'piano' &&
    seat.programs.length > 0 &&
    seat.programs.every((p) => p === HARPSICHORD_PROGRAM)
  );
}

/** Builds the seating-plan orchestra in the order of `castScore()` (design 3.8, 4.2). */
export function orchestraOf(score: Pick<Score, 'seats' | 'soloist' | 'vocalSoloists'>): Orchestra {
  const parts: Part[] = [];
  score.seats.forEach((seat, seatIndex) => {
    if (seat.section === 'sound-only') {
      return;
    }
    const part: Part = { instrument: seat.section, playerCount: seat.playerCount };
    if (seatIndex === score.soloist || seatIndex === score.vocalSoloists) {
      parts.push({ ...part, role: 'soloist' });
    } else if (isContinuo(seat)) {
      parts.push({ ...part, role: 'continuo' });
    } else {
      parts.push(part);
    }
  });
  return { parts };
}
