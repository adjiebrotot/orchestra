import type { Vec3 } from '../models/tuples.ts';

/** `piano` stands for each keyboard: the piano, the harpsichord, the celesta, and the organ. */
export type Instrument =
  | 'violin'
  | 'viola'
  | 'cello'
  | 'contrabass'
  | 'harp'
  | 'piano'
  | 'flute'
  | 'oboe'
  | 'clarinet'
  | 'bassoon'
  | 'horn'
  | 'trumpet'
  | 'trombone'
  | 'tuba'
  | 'timpani'
  | 'percussion'
  | 'choir';

export type PartRole = 'soloist' | 'continuo';

export interface Part {
  readonly instrument: Instrument;
  /** A part with 0 players gets no seat. */
  readonly playerCount: number;
  readonly role?: PartRole;
}

export interface Orchestra {
  /** In the order of the score; the first part of a section leads it. */
  readonly parts: readonly Part[];
}

export type SeatingForm = 'orchestra' | 'chamber' | 'recital' | 'solo';

export type SeatArea = 'row' | 'soloist' | 'choir' | 'vocal-soloist';

export interface Seat {
  readonly partIndex: number;
  /** Player 0 leads the part. */
  readonly playerIndex: number;
  readonly area: SeatArea;
  /** The index into `SeatingPlan.rows` for the area `row`, else `null`. */
  readonly row: number | null;
  /** 0 is the stage floor; the choir stands on level 1 and up. */
  readonly riser: number;
  /** Relative to the podium center, in meters. -z points to the back, and -x to the left. */
  readonly position: Vec3;
  /** In radians around y. 0 faces the back of the stage (-z). */
  readonly facing: number;
}

export interface SeatingRow {
  /** Indexes into `seats`, from left to right as the audience sees them. */
  readonly seats: readonly number[];
  /** The desk row of the strings (from 0 at the front), or `null` for a row behind the strings. */
  readonly desk: number | null;
  /** In meters around the podium center. */
  readonly radius: number;
  /** The seat on the center line (0°) of the row, or `null` for a row centered as a group. */
  readonly centerSeat: number | null;
}

export interface SeatingPlan {
  readonly form: SeatingForm;
  /** From the podium outward. */
  readonly rows: readonly SeatingRow[];
  /** In the order of the parts, then of the players. */
  readonly seats: readonly Seat[];
  /** In meters. */
  readonly stageWidth: number;
  /** In meters. */
  readonly stageDepth: number;
}
