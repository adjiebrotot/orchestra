import type { Orchestra, SeatingForm } from './types.ts';

/** The most players of a group with no conductor (design 4.2, chamber group). */
export const CHAMBER_PLAYERS = 5;

/**
 * Finds the form of a group (design 4.2). A group of at most {@link CHAMBER_PLAYERS} players has no
 * conductor, because a conductor for one pianist looks wrong. A group with no players keeps the
 * conductor, so that the stage is not empty.
 *
 * @param orchestra The parts with their player counts.
 * @returns `solo` for one player, `recital` for a pianist with one partner, `chamber` for another
 *   group of at most 5 players, or `orchestra`.
 */
export function seatingFormOf(orchestra: Orchestra): SeatingForm {
  let players = 0;
  let keyboards = 0;
  for (const part of orchestra.parts) {
    players += part.playerCount;
    keyboards += part.instrument === 'piano' ? part.playerCount : 0;
  }

  if (players === 0 || players > CHAMBER_PLAYERS) {
    return 'orchestra';
  }
  if (players === 1) {
    return 'solo';
  }
  return players === 2 && keyboards === 1 ? 'recital' : 'chamber';
}
