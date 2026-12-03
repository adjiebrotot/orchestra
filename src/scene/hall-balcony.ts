import type { Rgb } from '../models/mesh.ts';
import type { Vec3 } from '../models/tuples.ts';
import { addFacing } from './hall-mesh.ts';
import type { TriangleList } from './hall-mesh.ts';
import { SEATS, addSeatRow } from './hall-seats.ts';
import { HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom, HallTier } from './hall-room.ts';

/** The sizes of the balconies, as parts of the hall unit or in meters (design 4.5, hall). */
export const BALCONY = {
  /** The width of a column, as a part of the hall unit. */
  column: 0.022,
  /** The width of the gilded cap of a rail, as a part of the hall unit. */
  cap: 0.012,
  /** The free distance from the wall to the backrest of the seats of a balcony, in meters. */
  seatInset: 0.2,
  /** The free length at the end of a balcony, with no seat, in meters. */
  seatEdge: 0.9,
  /**
   * The shortest distance from the last column of a run to its end, as a part of the width of a
   * bay. A column nearer to the end would stand in the column of the run at the corner.
   */
  cornerGap: 0.6,
} as const;

/**
 * One run of a balcony along a wall: the left wall, the right wall, or the wall at the audience
 * end. The three runs make a U. A side run ends at the corner, where the run along the wall at
 * the audience end starts.
 */
export interface BalconyRun {
  /** The point of the wall where the run starts, on the floor plan. */
  readonly origin: readonly [number, number];
  /** The unit direction along the wall. */
  readonly along: readonly [number, number];
  /** The unit direction from the wall into the room. */
  readonly inward: readonly [number, number];
  /** The length of the run, along the wall. */
  readonly length: number;
  /** The coordinate of the start of the run on the axis along the wall: z, or x. */
  readonly start: number;
  /** The width of a bay along the wall. */
  readonly bay: number;
}

/**
 * Gives the three runs of the balcony of a tier.
 *
 * @param room The plan.
 * @param tier The tier.
 * @returns The left run, the right run, and the run at the audience end.
 */
export function balconyRuns(room: HallRoom, tier: HallTier): readonly BalconyRun[] {
  const { x0, x1, z0, z1 } = room;
  const [bayZ, bayX] = room.bayWidth;
  return [
    {
      origin: [x0, z0],
      along: [0, 1],
      inward: [1, 0],
      length: z1 - z0 - tier.depth,
      start: z0,
      bay: bayZ,
    },
    {
      origin: [x1, z0],
      along: [0, 1],
      inward: [-1, 0],
      length: z1 - z0 - tier.depth,
      start: z0,
      bay: bayZ,
    },
    {
      origin: [x0, z1],
      along: [1, 0],
      inward: [0, -1],
      length: x1 - x0,
      start: x0,
      bay: bayX,
    },
  ];
}

/**
 * Gives a point of a run on the floor plan.
 *
 * @param run The run.
 * @param s The distance along the wall from the start of the run.
 * @param depth The distance from the wall into the room.
 * @returns The x and the z.
 */
function runPoint(run: BalconyRun, s: number, depth: number): [number, number] {
  return [
    run.origin[0] + run.along[0] * s + run.inward[0] * depth,
    run.origin[1] + run.along[1] * s + run.inward[1] * depth,
  ];
}

/**
 * Gives the stations of a tier: the places on the front edge of the balcony at the middle of each
 * bay, where a column and a lamp stand. A side run ends at the corner, so it has no station in its
 * last part.
 *
 * @param room The plan.
 * @param tier The tier.
 * @returns The x and the z of each station.
 */
export function balconyStations(room: HallRoom, tier: HallTier): readonly [number, number][] {
  const stations: [number, number][] = [];
  const inset = (BALCONY.cap * room.unit) / 2;
  for (const run of balconyRuns(room, tier)) {
    for (let k = 0; (k + 0.5) * run.bay <= run.length - BALCONY.cornerGap * run.bay; k++) {
      stations.push(runPoint(run, (k + 0.5) * run.bay, tier.depth - inset));
    }
  }
  return stations;
}

/**
 * Adds a column: four faces from one height to another.
 *
 * @param list The triangles of the shell.
 * @param center The x and the z of the middle of the column.
 * @param half The half width of the column.
 * @param bottom The height of the foot.
 * @param top The height of the top.
 * @param palette The colors.
 * @param kind The kind of the faces ({@link HALL_KIND}).
 */
export function addColumn(
  list: TriangleList,
  center: readonly [number, number],
  half: number,
  bottom: number,
  top: number,
  palette: HallPalette,
  kind: number = HALL_KIND.column,
): void {
  for (const [dx, dz] of [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ] as const) {
    const px = -dz;
    const pz = dx;
    const at = (side: number, y: number): Vec3 => [
      center[0] + dx * half + px * half * side,
      y,
      center[1] + dz * half + pz * half * side,
    ];
    addFacing(list, [at(-1, bottom), at(1, bottom), at(1, top), at(-1, top)], palette.gold, kind, [
      dx,
      0,
      dz,
    ]);
  }
}

/**
 * Adds the balconies (design 4.5, hall): for each tier, a U of slab along the two long walls and
 * the wall at the audience end, with a front that has a gilded rail, a row of seats that face the
 * hall, and a column under the front at each bay. The balcony of the upper tier stands on its
 * columns over the lower balcony.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addBalconies(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const half = (BALCONY.column * room.unit) / 2;
  const cap = BALCONY.cap * room.unit;
  const up: Vec3 = [0, 1, 0];
  const down: Vec3 = [0, -1, 0];
  for (const [index, tier] of room.tiers.entries()) {
    const footing = index === 0 ? room.floorY : (room.tiers[index - 1]?.floor ?? room.floorY);
    for (const run of balconyRuns(room, tier)) {
      const place = (s: number, depth: number, y: number): Vec3 => {
        const [x, z] = runPoint(run, s, depth);
        return [x, y, z];
      };
      const inward: Vec3 = [run.inward[0], 0, run.inward[1]];
      const slab = (y: number, kind: number, color: Rgb, facing: Vec3): void => {
        addFacing(
          list,
          [
            place(0, 0, y),
            place(run.length, 0, y),
            place(run.length, tier.depth, y),
            place(0, tier.depth, y),
          ],
          color,
          kind,
          facing,
        );
      };
      slab(tier.floor, HALL_KIND.balconyFloor, palette.fabric, up);
      slab(tier.underside, HALL_KIND.underside, palette.dark, down);
      // The front of the balcony, and the gilded cap of the rail.
      addFacing(
        list,
        [
          place(0, tier.depth, tier.underside),
          place(run.length, tier.depth, tier.underside),
          place(run.length, tier.depth, tier.rail),
          place(0, tier.depth, tier.rail),
        ],
        palette.gold,
        HALL_KIND.trim,
        inward,
      );
      addFacing(
        list,
        [
          place(0, tier.depth - cap, tier.rail),
          place(run.length, tier.depth - cap, tier.rail),
          place(run.length, tier.depth, tier.rail),
          place(0, tier.depth, tier.rail),
        ],
        palette.gold,
        HALL_KIND.rail,
        up,
      );
      // One row of seats that face into the hall. The blocks end on whole seats, so that the
      // shader draws whole seats.
      const first = Math.ceil((run.start + BALCONY.seatEdge) / SEATS.pitch) * SEATS.pitch;
      const last =
        Math.floor((run.start + run.length - BALCONY.seatEdge) / SEATS.pitch) * SEATS.pitch;
      if (last - first >= SEATS.pitch) {
        addSeatRow(
          list,
          {
            origin: runPoint(run, 0, BALCONY.seatInset),
            across: run.along,
            toward: run.inward,
            base: tier.floor,
          },
          [[first - run.start, last - run.start]],
          palette,
        );
      }
    }
    for (const station of balconyStations(room, tier)) {
      addColumn(list, station, half, footing, tier.underside, palette);
    }
  }
}
