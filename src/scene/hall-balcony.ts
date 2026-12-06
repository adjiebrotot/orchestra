import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { addBox, addFacing } from './hall-mesh.ts';
import type { BoxFace, TriangleList } from './hall-mesh.ts';
import { SEATS, addSeatRow } from './hall-seats.ts';
import { HALL_KIND } from './hall-shader.ts';
import { splayDepth } from './hall-splay.ts';
import type { HallPalette, HallRoom, HallTier } from './hall-room.ts';

/** The sizes of the balconies, as parts of the hall unit or in meters (design 4.5, hall). */
export const BALCONY = {
  /** The width of the shaft of a column, as a part of the hall unit. */
  column: 0.03,
  /** The width of the gilded cap of a rail, as a part of the hall unit. */
  cap: 0.012,
  /**
   * The mouldings of a front, as parts of the hall unit: the height of the gilded corbel under
   * the slab and how far it stands out from the front, and the height of the cap of the rail with
   * the height of the red cushion on it.
   */
  moulding: { corbel: 0.018, out: 0.012, cap: 0.01, cushion: 0.01 },
  /** The free distance from the wall to the backrest of the seats of a balcony, in meters. */
  seatInset: 0.2,
  /** The free length at the end of a balcony, with no seat, in meters. */
  seatEdge: 0.9,
  /**
   * The shortest distance from the last column of a run to its end, as a part of the width of a
   * bay. A column nearer to the end would stand in the column of the run at the corner.
   */
  cornerGap: 0.6,
  /**
   * The number of bays at the start of each side run that hold boxes (`scene/hall-boxes.ts`)
   * instead of the open front, the columns, and the seats of a balcony.
   */
  boxBays: 4,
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
  const { x0, x1, z1 } = room;
  const [bayZ, bayX] = room.bayWidth;
  // The side runs start where the slat walls of the stage end meet the side walls.
  const z0 = room.z0 + splayDepth(room);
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
 * Tells if a bay of a run holds boxes: the first bays of a side run (`scene/hall-boxes.ts`).
 *
 * @param run The run.
 * @param bay The index of the bay along the run, from its start.
 * @returns True for a bay of boxes.
 */
export function isBoxBay(run: BalconyRun, bay: number): boolean {
  return run.along[1] === 1 && bay < BALCONY.boxBays;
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
      if (isBoxBay(run, k)) {
        continue;
      }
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
 * Adds a pillar under a balcony: a gilded base of two steps, a fluted shaft of ivory plaster, and
 * a gilded capital of a neck ring, a flared block, and a slab. The faces move with the bay of the pillar, so a pillar that
 * hides a player fades with the seats.
 *
 * @param list The triangles of the shell.
 * @param center The x and the z of the middle of the pillar.
 * @param unit The hall unit.
 * @param span The height of the foot and the height of the top.
 * @param palette The colors.
 */
export function addPillar(
  list: TriangleList,
  center: readonly [number, number],
  unit: number,
  span: readonly [bottom: number, top: number],
  palette: HallPalette,
): void {
  const [bottom, top] = span;
  const half = (BALCONY.column * unit) / 2;
  const [cx, cz] = center;
  // A step or the shaft rests on the part below it, so its foot has no face. A part that is wider
  // than the part below it shows its foot.
  const block = (
    reach: number,
    low: number,
    high: number,
    kind: number,
    color: Rgb,
    rests = false,
  ): void => {
    const h = half * reach;
    const skip: readonly BoxFace[] = rests ? ['-y'] : [];
    addBox(list, [cx - h, low, cz - h], [cx + h, high, cz + h], color, kind, skip);
  };
  // The heights of the parts, from the foot: two steps, then the capital of a neck, a flare, and
  // a slab.
  const stepA = bottom + 0.014 * unit;
  const shaftLow = stepA + 0.01 * unit;
  const neck = top - 0.029 * unit;
  const flare = neck + 0.005 * unit;
  const slab = top - 0.01 * unit;
  const ornament = HALL_KIND.ornament;
  const { gold, plaster } = palette;
  block(1.7, bottom, stepA, ornament, gold, true);
  block(1.3, stepA, shaftLow, ornament, gold, true);
  block(1, shaftLow, neck, HALL_KIND.column, plaster, true);
  block(1.2, neck, flare, ornament, gold, true);
  block(1.55, flare, slab, ornament, gold);
  block(1.95, slab, top, ornament, gold);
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
  const unit = room.unit;
  const mould = BALCONY.moulding;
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
      // The front of the balcony, with a gilded corbel under it, and a gilded cap with a red
      // cushion on the rail. A side run has boxes at its start, which have their own fronts.
      const boxes = isBoxBay(run, 0) ? BALCONY.boxBays * run.bay : 0;
      addFacing(
        list,
        [
          place(boxes, tier.depth, tier.underside),
          place(run.length, tier.depth, tier.underside),
          place(run.length, tier.depth, tier.rail),
          place(boxes, tier.depth, tier.rail),
        ],
        palette.gold,
        HALL_KIND.trim,
        inward,
      );
      const runBox = (reach: readonly [number, number], low: number, high: number, color: Rgb) => {
        const a = place(boxes, reach[0], low);
        const b = place(run.length, reach[1], high);
        const min: Vec3 = [Math.min(a[0], b[0]), low, Math.min(a[2], b[2])];
        const max: Vec3 = [Math.max(a[0], b[0]), high, Math.max(a[2], b[2])];
        addBox(list, min, max, color, HALL_KIND.ornament);
      };
      const out = tier.depth + mould.out * unit;
      runBox(
        [tier.depth - 0.002 * unit, out],
        tier.underside - mould.corbel * unit,
        tier.underside,
        palette.gold,
      );
      const capTop = tier.rail + mould.cap * unit;
      runBox(
        [tier.depth - 0.016 * unit, tier.depth + 0.006 * unit],
        tier.rail,
        capTop,
        palette.gold,
      );
      runBox(
        [tier.depth - 0.012 * unit, tier.depth + 0.002 * unit],
        capTop,
        capTop + mould.cushion * unit,
        palette.fabric,
      );
      // One row of seats that face into the hall. The blocks end on whole seats, so that the
      // shader draws whole seats.
      const first = Math.ceil((run.start + boxes + BALCONY.seatEdge) / SEATS.pitch) * SEATS.pitch;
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
      const span = [footing, tier.underside - mould.corbel * unit] as const;
      addPillar(list, station, unit, span, palette);
    }
  }
}
