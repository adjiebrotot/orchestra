/**
 * The seating plan (design 4.2, seating plan): where each player of an orchestra sits. The input
 * is the parts of the score with their player counts. The output is the rows and one seat for each
 * player. The module is pure: it reads no clock, uses no randomness, and touches no DOM or scene
 * object.
 */
export { seatingFormOf } from './form.ts';
export { ROW_GEOMETRY, SOLOIST } from './geometry.ts';
export { planSeating } from './plan.ts';
export type {
  Instrument,
  Orchestra,
  Part,
  PartRole,
  Seat,
  SeatArea,
  SeatingForm,
  SeatingPlan,
  SeatingRow,
} from './types.ts';
