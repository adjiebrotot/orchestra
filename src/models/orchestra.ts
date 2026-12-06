import type { Score, Seat } from '@pawchestra/core/score/types.ts';
import type { Orchestra, Part } from '../seating/index.ts';

/** The program of the harpsichord (General MIDI 7, counted from 0). */
const HARPSICHORD_PROGRAM = 6;

/**
 * Finds if a seat is the harpsichord of the continuo: a keyboard seat with only the harpsichord
 * program (design 4.2).
 *
 * @param seat The seat.
 * @returns True for the harpsichord of the continuo.
 */
export function isContinuo(seat: Seat): boolean {
  return (
    seat.section === 'piano' &&
    seat.programs.length > 0 &&
    seat.programs.every((p) => p === HARPSICHORD_PROGRAM)
  );
}

/**
 * Gives the parts of a score as the seating plan needs them (design 4.2, seating plan). Each seat
 * with players is one part, in the order of the seats. The soloist of the score (design 3.8) and
 * the seat of the vocal soloists get the role `soloist`. A harpsichord of the continuo that is not
 * the soloist gets the role `continuo`.
 *
 * @param score The score, or its seats and its soloists.
 * @returns The orchestra. Its parts are in the order of `castScore()`.
 */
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
