import type { Vec3 } from '../models/tuples.ts';

/**
 * An instrument of the orchestra, by its General MIDI family name. `piano` stands for each
 * keyboard: the piano, the harpsichord, the celesta, and the organ.
 */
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

/**
 * The role of a part. A `soloist` part plays at the place of the soloist, at the front left of the
 * podium. A choir part with this role holds the vocal soloists, who stand in front of the choir. A
 * `continuo` part is a harpsichord that plays the continuo in the middle behind the strings.
 */
export type PartRole = 'soloist' | 'continuo';

/** One part of the score, as the seating plan needs it. */
export interface Part {
  readonly instrument: Instrument;
  /** The number of players of the part. A part with 0 players gets no seat. */
  readonly playerCount: number;
  readonly role?: PartRole;
}

/** Who plays: the input of the seating plan. */
export interface Orchestra {
  /** The parts, in the order of the score. The first part of a section leads it. */
  readonly parts: readonly Part[];
}

/**
 * The form of the group. A group of at most 5 players has no conductor: one player alone is a
 * `solo`, a pianist with one partner is a `recital`, and other groups sit in one arc as a
 * `chamber` group. A larger group is an `orchestra` with a conductor on the podium.
 */
export type SeatingForm = 'orchestra' | 'chamber' | 'recital' | 'solo';

/**
 * The area of the stage of a seat: a row around the podium, the place of a soloist, the choir
 * risers behind the last row, or the lowest riser level in front of the choir. The place of a
 * soloist is at the front left of the podium in an orchestra, and at the middle of the stage for a
 * player alone or a recital.
 */
export type SeatArea = 'row' | 'soloist' | 'choir' | 'vocal-soloist';

/** Where one player sits. */
export interface Seat {
  /** The index of the part in `Orchestra.parts`. */
  readonly partIndex: number;
  /** The index of the player in its part. Player 0 leads the part. */
  readonly playerIndex: number;
  readonly area: SeatArea;
  /** The index of the row in `SeatingPlan.rows` for the area `row`, else `null`. */
  readonly row: number | null;
  /** The riser level under the seat: 0 is the stage floor. The choir stands on level 1 and up. */
  readonly riser: number;
  /**
   * The place relative to the podium center, in meters, for a player with the standard room of
   * its instrument. -z points to the back of the stage, and -x to the left of the audience.
   */
  readonly position: Vec3;
  /** The facing, in radians around y. 0 faces the back of the stage (-z). */
  readonly facing: number;
}

/** One row of seats on an arc around the podium. */
export interface SeatingRow {
  /** The seats of the row from left to right, as the audience sees them: indexes into `seats`. */
  readonly seats: readonly number[];
  /**
   * The desk row of the strings: 0 for the first desks, 1 and more for the back desks behind them,
   * or `null` for a row behind the strings.
   */
  readonly desk: number | null;
  /** The radius of the row around the podium center, in meters, with the standard room. */
  readonly radius: number;
  /**
   * The seat on the center line (0°) of the row: the harpsichord of the continuo, with its case
   * toward the audience. `null` for a row that is centered as a group.
   */
  readonly centerSeat: number | null;
}

/** Where each player sits: the output of the seating plan. */
export interface SeatingPlan {
  readonly form: SeatingForm;
  /** The rows of the orchestra, from the podium outward. A chamber group has one row. */
  readonly rows: readonly SeatingRow[];
  /** One seat for each player, in the order of the parts, then of the players. */
  readonly seats: readonly Seat[];
  /** The width of the stage that holds the seats with the standard room, in meters. */
  readonly stageWidth: number;
  /** The depth of the stage that holds the seats with the standard room, in meters. */
  readonly stageDepth: number;
}
