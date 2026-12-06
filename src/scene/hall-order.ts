import { Vector3, Vector4 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import { addPrism, framePoint } from './hall-mesh.ts';
import { addPilaster } from './hall-pilaster.ts';
import type { PrismFace, TriangleList, WallFrame } from './hall-mesh.ts';
import { BALCONY } from './hall-balcony.ts';
import { CEILING } from './hall-ceiling.ts';
import { COVE } from './hall-cove.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import { SPLAY, splayDepth, splayWalls } from './hall-splay.ts';

/** The material of a part of the order, or of the case of the organ: a color of the palette. */
export type OrderColor = 'plaster' | 'gold' | 'wood';

/** One block of a pilaster, as parts of the hall unit. */
export interface PilasterBlock {
  /** The height of the block. 0 marks the shaft, which fills the height that the others leave. */
  readonly height: number;
  /** The half width of the block along the wall. */
  readonly half: number;
  /** How far the block stands out of the wall. */
  readonly out: number;
  /** The color of the block. */
  readonly color: OrderColor;
  /** The kind of its faces ({@link HALL_KIND}). */
  readonly kind: number;
}

/** One band of the entablature, as parts of the hall unit. */
export interface EntablatureBand {
  /** The height of the band. */
  readonly height: number;
  /** How far the band stands out of the wall. */
  readonly out: number;
  /** The color of the band. */
  readonly color: OrderColor;
  /** The kind of its faces ({@link HALL_KIND}). */
  readonly kind: number;
}

/**
 * The main order of the walls (design 4.5, hall), as parts of the hall unit: one Corinthian order
 * of pilasters runs around the room on the upper level, as in Boston Symphony Hall and the
 * Musikverein. The pilasters stand on the floor of the upper balcony, at each edge of a bay of the
 * side walls, of the wall at the audience end, and of the slat walls. A full entablature runs over
 * them at one height around the room, also over the organ, and the attic stands above it. The
 * balconies and the boxes fill the lower levels, as a superposed order puts the lightest order on
 * the top story (`docs/reference/hall-reference.md`, "The classical order").
 */
export const ORDER = {
  /** The height of the top of the capitals above the floor: the foot of the entablature. */
  top: 1.2,
  /**
   * The blocks of a pilaster from its foot up: a low pedestal (a plinth, a die, and a cap), a
   * gilded base, the fluted shaft, a gilded neck ring, the gilded Corinthian capital, and its
   * abacus. The pedestal stays within 0.015 hall units of the wall, behind the seats of the upper
   * balcony, and the base stands above the backrests.
   */
  pilaster: [
    { height: 0.012, half: 0.033, out: 0.015, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.054, half: 0.03, out: 0.012, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.012, half: 0.033, out: 0.016, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.012, half: 0.031, out: 0.025, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0, half: 0.025, out: 0.02, color: 'plaster', kind: HALL_KIND.column },
    { height: 0.005, half: 0.027, out: 0.022, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.033, half: 0.031, out: 0.026, color: 'gold', kind: HALL_KIND.capital },
    { height: 0.012, half: 0.036, out: 0.03, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly PilasterBlock[],
  /**
   * The bands of the entablature from its foot up: the architrave (two fascias and a gilded
   * taenia), the frieze, and the cornice (a gilded bed moulding, the dentils, the band of the
   * modillions, the corona, and a gilded cyma). Each band of the cornice stands out more than the
   * one under it, so that its foot shows as a dark line from below.
   */
  entablature: [
    { height: 0.014, out: 0.024, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.016, out: 0.027, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.005, out: 0.031, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.042, out: 0.025, color: 'plaster', kind: HALL_KIND.frieze },
    { height: 0.006, out: 0.03, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.012, out: 0.036, color: 'plaster', kind: HALL_KIND.dentil },
    { height: 0.012, out: 0.036, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.012, out: 0.066, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.008, out: 0.07, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
  /**
   * The modillions: the brackets under the corona. Each bay has this number, so that they keep
   * the rhythm of the pilasters. Each has a half width and a reach from the wall, and it fills the
   * band of the modillions (the seventh band).
   */
  modillion: { perBay: 4, half: 0.007, out: 0.062 },
  /**
   * The belt on each slat wall at the base line of the order: a band of wood, a gilded fillet, and
   * an ivory cap. The pilasters of the order stand on it, as the pilasters of the side walls stand
   * on the floor of the upper balcony.
   */
  belt: [
    { height: 0.026, out: 0.018, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.006, out: 0.024, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.008, out: 0.028, color: 'plaster', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
} as const;

/** The heights of the order, in meters, for the geometry and for the shader. */
export interface OrderLines {
  /** The base line: the floor of the upper balcony, where the pedestals stand. */
  readonly base: number;
  /** The top of the capitals: the foot of the entablature. */
  readonly top: number;
  /** The foot of the frieze. */
  readonly frieze: number;
  /** The height of the frieze. */
  readonly friezeHeight: number;
  /** The top of the entablature: the foot of the attic. */
  readonly crown: number;
  /** The height of the belt of a slat wall, under the base line. */
  readonly belt: number;
}

/** The uniforms of the order for the shell shader ({@link orderUniforms}). */
export interface OrderUniforms {
  /** The base line, the top of the capitals, the top of the entablature, and the foot of the attic cornice. */
  readonly uOrder: { value: Vector4 };
  /** The foot and the height of the frieze, and the height of the belt of a slat wall. */
  readonly uBands: { value: Vector3 };
  /** The inner x, the z of the wall behind the stage, the depth, and the bay of the slat walls. */
  readonly uSplay: { value: Vector4 };
  /**
   * The number of bays of a side wall, from the wall behind the stage, that hold no window: the
   * bays of the slat walls and of the boxes. The canopy of the boxes covers the foot of a window.
   */
  readonly uPlain: { value: number };
}

/**
 * Gives the heights of the order of a room.
 *
 * @param room The plan.
 * @returns The heights, in meters.
 */
export function orderLines(room: HallRoom): OrderLines {
  const { unit, floorY } = room;
  const top = floorY + ORDER.top * unit;
  const bands = ORDER.entablature;
  const friezeIndex = bands.findIndex((band) => band.kind === HALL_KIND.frieze);
  const below = bands.slice(0, friezeIndex).reduce((sum, band) => sum + band.height, 0);
  const total = bands.reduce((sum, band) => sum + band.height, 0);
  return {
    base: room.tiers.at(-1)?.floor ?? floorY,
    top,
    frieze: top + below * unit,
    friezeHeight: (bands[friezeIndex]?.height ?? 0) * unit,
    crown: top + total * unit,
    belt: ORDER.belt.reduce((sum, band) => sum + band.height, 0) * unit,
  };
}

/**
 * Gives the uniforms of the order for the shell shader: `uOrder` holds the base line, the top of
 * the capitals, the top of the entablature, and the foot of the cornice of the ceiling, as heights
 * above the floor. `uBands` holds the foot and the height of the frieze and the height of the belt
 * of a slat wall, and `uSplay` the inner
 * x, the z of the wall behind the stage, the depth, and the width of a bay of the slat walls.
 * `uPlain` holds the number of bays of a side wall with no window.
 *
 * @param room The plan.
 * @returns The uniforms.
 */
export function orderUniforms(room: HallRoom): OrderUniforms {
  const lines = orderLines(room);
  const floor = room.floorY;
  const splay = splayWalls(room)[0];
  const cornice = COVE.height + Math.max(...CEILING.cornice.map((step) => step.low));
  const corniceFoot = room.top - cornice * room.unit - floor;
  return {
    uOrder: {
      value: new Vector4(lines.base - floor, lines.top - floor, lines.crown - floor, corniceFoot),
    },
    uBands: { value: new Vector3(lines.frieze - floor, lines.friezeHeight, lines.belt) },
    uSplay: {
      value: new Vector4(SPLAY.inner * room.unit, room.z0, splayDepth(room), splay?.bay ?? 1),
    },
    uPlain: { value: SPLAY.bays + BALCONY.boxBays },
  };
}

/**
 * Gives the linear color of a part of the order.
 *
 * @param palette The colors.
 * @param color The material.
 * @returns The linear color.
 */
export function colorOf(palette: HallPalette, color: OrderColor): Rgb {
  if (color === 'wood') {
    return palette.caseWood;
  }
  return color === 'gold' ? palette.gold : palette.plaster;
}

/**
 * Adds a pilaster on a wall: its blocks from the foot to the top of the capital, by default the
 * blocks of {@link ORDER}.pilaster of the main order. A block that is wider than the block under
 * it shows its foot. The faces are fixed ({@link FIXED_KIND}): they stand on a wall, so they never
 * hide a player.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the wall.
 * @param s The place of the middle of the pilaster along the wall.
 * @param span The height of the foot and of the top, in meters.
 * @param unit The hall unit.
 * @param palette The colors.
 * @param blocks The blocks from the foot up.
 */
export function addOrderPilaster(
  list: TriangleList,
  frame: WallFrame,
  s: number,
  span: readonly [foot: number, top: number],
  unit: number,
  palette: HallPalette,
  blocks: readonly PilasterBlock[] = ORDER.pilaster,
): void {
  const fixed = blocks.reduce((sum, block) => sum + block.height, 0) * unit;
  const shaft = Math.max(0, span[1] - span[0] - fixed);
  let y = span[0];
  let below: PilasterBlock | undefined;
  for (const block of blocks) {
    const height = block.height > 0 ? block.height * unit : shaft;
    const skip: PrismFace[] = ['back'];
    if (below && block.half <= below.half && block.out <= below.out) {
      skip.push('bottom');
    }
    addPrism(
      list,
      frame,
      {
        s: [s - block.half * unit, s + block.half * unit],
        d: [0, block.out * unit],
        y: [y, y + height],
      },
      colorOf(palette, block.color),
      block.kind + FIXED_KIND,
      skip,
    );
    y += height;
    below = block;
  }
}

/**
 * Adds a run of bands along a wall, such as the entablature, the belt of a slat wall, or the
 * lintel of the boxes. A band shows its foot where it stands out more than the band under it, and
 * its top where the band over it stands out less.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the wall.
 * @param run The first and the last place along the wall.
 * @param foot The height of the foot of the first band, in meters.
 * @param bands The bands, from the foot up.
 * @param unit The hall unit.
 * @param palette The colors.
 * @param offset The offset of the kind of each band: {@link FIXED_KIND}, or `ORGAN_KIND` for the
 *   case of the organ.
 * @returns The height of the top of the last band.
 */
export function addBands(
  list: TriangleList,
  frame: WallFrame,
  run: readonly [number, number],
  foot: number,
  bands: readonly EntablatureBand[],
  unit: number,
  palette: HallPalette,
  offset: number = FIXED_KIND,
): number {
  let y = foot;
  for (const [k, band] of bands.entries()) {
    const under = bands[k - 1];
    const over = bands[k + 1];
    const skip: PrismFace[] = ['back'];
    if (under && under.out >= band.out) {
      skip.push('bottom');
    }
    if (over && over.out >= band.out) {
      skip.push('top');
    }
    const height = band.height * unit;
    addPrism(
      list,
      frame,
      { s: run, d: [0, band.out * unit], y: [y, y + height] },
      colorOf(palette, band.color),
      band.kind + offset,
      skip,
    );
    y += height;
  }
  return y;
}

/**
 * Adds the entablature along a wall, with the modillions under its corona on the grid of the bays.
 *
 * @param list The triangles of the shell.
 * @param frame The frame of the wall: the bays start at its origin.
 * @param run The first and the last place along the wall.
 * @param bay The width of a bay of the wall.
 * @param lines The heights of the order.
 * @param unit The hall unit.
 * @param palette The colors.
 */
function addEntablature(
  list: TriangleList,
  frame: WallFrame,
  run: readonly [number, number],
  bay: number,
  lines: OrderLines,
  unit: number,
  palette: HallPalette,
): void {
  addBands(list, frame, run, lines.top, ORDER.entablature, unit, palette);
  const bands = ORDER.entablature;
  const modillionIndex = 6;
  const foot = bands.slice(0, modillionIndex).reduce((sum, band) => sum + band.height, 0);
  const height = bands[modillionIndex]?.height ?? 0;
  const spec = ORDER.modillion;
  const pitch = bay / spec.perBay;
  const half = spec.half * unit;
  const y0 = lines.top + foot * unit;
  for (let k = Math.ceil((run[0] + half) / pitch - 0.5); (k + 0.5) * pitch + half <= run[1]; k++) {
    const s = (k + 0.5) * pitch;
    addPrism(
      list,
      frame,
      { s: [s - half, s + half], d: [0, spec.out * unit], y: [y0, y0 + height * unit] },
      palette.plaster,
      HALL_KIND.ornament + FIXED_KIND,
      ['back', 'top'],
    );
  }
}

/**
 * Adds the main order of the walls (design 4.5, hall): the pilasters at the edges of the bays and
 * the entablature over them, on the two side walls, the wall at the audience end, and the two
 * slat walls, and the entablature over the organ on the wall behind the stage. A run of the
 * entablature reaches past its corner by the reach of the cornice, so that two runs meet with no
 * gap. Each slat wall also has a belt at the base line, and a lower order of pilasters from the
 * stage to the belt on the same axes. The faces are fixed: they stand on a wall, so they never
 * hide a player.
 *
 * @param list The triangles of the shell.
 * @param room The plan.
 * @param palette The colors.
 */
export function addOrder(list: TriangleList, room: HallRoom, palette: HallPalette): void {
  const { unit, x0, x1, z0, z1 } = room;
  const lines = orderLines(room);
  const [bayZ, bayX] = room.bayWidth;
  const reach = Math.max(...ORDER.entablature.map((band) => band.out)) * unit;
  const margin = Math.max(...ORDER.pilaster.map((block) => block.half)) * unit;
  const length = z1 - z0;
  const width = x1 - x0;
  const start = splayDepth(room);
  const span = [lines.base, lines.top] as const;
  const sides: readonly WallFrame[] = [
    { origin: [x0, z0], along: [0, 1], inward: [1, 0] },
    { origin: [x1, z0], along: [0, 1], inward: [-1, 0] },
  ];
  for (const frame of sides) {
    addEntablature(list, frame, [start - reach, length], bayZ, lines, unit, palette);
    for (let k = SPLAY.bays; k * bayZ < length + 1e-6; k++) {
      const s = Math.min(length - margin, Math.max(start + margin, k * bayZ));
      addOrderPilaster(list, frame, s, span, unit, palette);
    }
  }
  const end: WallFrame = { origin: [x0, z1], along: [1, 0], inward: [0, -1] };
  addEntablature(list, end, [0, width], bayX, lines, unit, palette);
  for (let k = 0; k * bayX < width + 1e-6; k++) {
    const s = Math.min(width - margin, Math.max(margin, k * bayX));
    addOrderPilaster(list, end, s, span, unit, palette);
  }
  const inner = SPLAY.inner * unit;
  const back: WallFrame = { origin: [x0, z0], along: [1, 0], inward: [0, 1] };
  addEntablature(
    list,
    back,
    [-x0 - inner - reach, -x0 + inner + reach],
    bayX,
    lines,
    unit,
    palette,
  );
  const beltFoot = lines.base - lines.belt;
  for (const wall of splayWalls(room)) {
    const run = [-reach, wall.length + reach] as const;
    addEntablature(list, wall.frame, run, wall.bay, lines, unit, palette);
    addBands(list, wall.frame, run, beltFoot, ORDER.belt, unit, palette);
    for (let k = 0; k * wall.bay < wall.length + 1e-6; k++) {
      const s = Math.min(wall.length - margin, Math.max(margin, k * wall.bay));
      addOrderPilaster(list, wall.frame, s, span, unit, palette);
      // The lower order: a pilaster of the wood of the slats from the stage to the belt, on the
      // same axis, so that the shell around the stage stays warm wood.
      const [x, , z] = framePoint(wall.frame, s, 0, 0);
      const spot = { at: [x, z], inward: wall.frame.inward } as const;
      addPilaster(list, spot, unit, [0, beltFoot], palette, palette.caseWood);
    }
  }
}
