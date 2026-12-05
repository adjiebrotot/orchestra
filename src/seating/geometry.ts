import type { Instrument } from './types.ts';

/**
 * The geometry of the rows around the podium (design 4.2, design 4.5 seat geometry), in meters and
 * radians. An angle of 0 points from the podium to the back of the stage, and negative angles are
 * on the left of the audience.
 */
export const ROW_GEOMETRY = {
  /** The radius of desk row 0: the first desks next to the podium. */
  firstRowRadius: 2.4,
  /** The least step from one row to the row behind it. */
  rowStep: 1.2,
  /** The largest angle of a row from 0 on one side: 80°, so a row spans at most 160°. */
  halfSpan: (80 * Math.PI) / 180,
  /** The least arc of one seated player along a row. */
  seatArc: 0.95,
  /** The largest angle of a chamber arc from its middle: 60°. */
  chamberHalfSpan: (60 * Math.PI) / 180,
} as const;

/**
 * The place of a soloist that does not play the piano, from the podium center: 1.75 m to the left
 * and 0.35 m to the front, as in a concerto (design 4.2). The default view and the wide views then
 * see the heads, the arms, and the violins of the first desk beside the soloist. The facing is the
 * audience, turned 40° to the conductor. Thus the default view sees the face of the soloist, and
 * the soloist sees the conductor at the side.
 */
export const SOLOIST = {
  place: [-1.75, 0.35],
  facing: Math.PI + (40 * Math.PI) / 180,
} as const;

/**
 * The standard room of one player along a row, in meters: the chair, the share of the stand, and
 * the instrument. A real desk of two string players is 1.5 m to 1.8 m wide (chairs 30 in to 36 in
 * apart, `docs/reference/orchestra-seating.md`). The values are at least `ROW_GEOMETRY.seatArc`,
 * the room of a seated animal. A keyboard in a row stands with its long side along the row.
 */
export const SEAT_ROOM: Readonly<Record<Instrument, number>> = {
  violin: 0.95,
  viola: 0.95,
  cello: 1.1,
  contrabass: 1.1,
  harp: 1.4,
  piano: 1.6,
  flute: 0.95,
  oboe: 0.95,
  clarinet: 0.95,
  bassoon: 1.0,
  horn: 1.0,
  trumpet: 0.95,
  trombone: 1.1,
  tuba: 1.2,
  timpani: 1.8,
  percussion: 1.4,
  choir: 0.6,
};

/**
 * The choir risers: the depth of one level, the most levels, and the room of one vocal soloist
 * along the lowest level, in meters. The vocal soloists stand apart, so that they read as soloists.
 */
export const CHOIR_RISER = {
  depth: 0.8,
  levels: 3,
  soloistRoom: 1.2,
} as const;

/** The distance from the front edge of the stage to the podium center, and the edge margin. */
export const STAGE_ROOM = {
  podiumFromFront: 1.0,
  margin: 0.8,
  smallest: 5,
} as const;
