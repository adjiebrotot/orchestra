import { Vector2 } from 'three';

import type { Rgb } from '@pawchestra/core/models/mesh.ts';
import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import type { Steps } from '@pawchestra/core/score/steps.ts';
import { BALCONY, balconyRuns, isBoxBay } from './hall-balcony.ts';
import type { BalconyRun } from './hall-balcony.ts';
import { addSconce } from './hall-lamps.ts';
import type { HallLamp } from './hall-lamps.ts';
import { addFacing, addPrism } from './hall-mesh.ts';
import type { TriangleList, WallFrame } from './hall-mesh.ts';
import { addBands, addOrderPilaster, colorOf } from './hall-order.ts';
import type { EntablatureBand, OrderColor, PilasterBlock } from './hall-order.ts';
import { FIXED_KIND, HALL_KIND } from './hall-shader.ts';
import type { HallPalette, HallRoom } from './hall-room.ts';

/** One band of the curved front of a box. */
export interface FrontBand {
  /** As a part of the height of the front. */
  readonly top: number;
  /** How far the band stands out of the curve, as parts of the hall unit. */
  readonly out: readonly [foot: number, top: number];
  readonly color: OrderColor;
  /** The kind of its faces ({@link HALL_KIND}). */
  readonly kind: number;
}

/**
 * The die of a pilaster between two boxes, as parts of the hall unit. The front of a box ends on
 * its faces.
 */
const DIE = { half: 0.015, out: 0.013 } as const;

/** As parts of the hall unit. */
const SHAFT = { half: 0.012, out: 0.012 } as const;

/** How far the foot of the front of a box stands in from the curve of the plan. */
const FRONT_FOOT = -0.026;

/**
 * The boxes near the stage (design 4.5, hall), as the boxes beside the stage of
 * `docs/reference/hall-target.webp`. The values are parts of the hall unit, or meters where the
 * name says so.
 */
export const BOXES = {
  /** How far the curved front stands out of the faces of the dies at its middle. */
  bulge: 0.04,
  steps: 28,
  partition: 0.012,
  /** The height of the floor above the stage top, and its depth from the wall. */
  ground: { floor: 0.05, depth: 0.12 },
  /** The height of the front of a box, from its foot to its rail. */
  front: 0.08,
  /**
   * The bands under the carved band stand in, so that the front swells as a bowl. The gold stays
   * in thin beads and in the carving, and never makes a broad band.
   */
  profile: [
    { top: 0.05, out: [FRONT_FOOT, -0.023], color: 'plaster', kind: HALL_KIND.ornament },
    { top: 0.08, out: [-0.023, -0.021], color: 'gold', kind: HALL_KIND.ornament },
    { top: 0.17, out: [-0.021, -0.01], color: 'plaster', kind: HALL_KIND.ornament },
    { top: 0.26, out: [-0.01, 0], color: 'plaster', kind: HALL_KIND.ornament },
    { top: 0.84, out: [0, 0], color: 'plaster', kind: HALL_KIND.boxFront },
    { top: 0.9, out: [0, 0.005], color: 'plaster', kind: HALL_KIND.ornament },
    { top: 0.93, out: [0.006, 0.006], color: 'gold', kind: HALL_KIND.ornament },
    { top: 1, out: [0.005, 0.005], color: 'wood', kind: HALL_KIND.ornament },
  ] satisfies readonly FrontBand[],
  cap: { height: 0.01, out: 0.008, width: 0.02 },
  cushion: { height: 0.008, out: 0.003, width: 0.016 },
  /** How far the back of the pilasters and of the lintel stands behind the straight front. */
  inset: 0.004,
  pilaster: [
    { height: 0.008, half: 0.017, out: 0.015, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.072, ...DIE, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.01, half: 0.018, out: 0.017, color: 'wood', kind: HALL_KIND.ornament },
    { height: 0.006, half: 0.015, out: 0.015, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0, ...SHAFT, color: 'plaster', kind: HALL_KIND.column },
    { height: 0.004, half: 0.013, out: 0.013, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.02, half: 0.015, out: 0.015, color: 'gold', kind: HALL_KIND.capital },
    { height: 0.005, half: 0.017, out: 0.017, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly PilasterBlock[],
  lintel: [
    { height: 0.008, out: 0.017, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.003, out: 0.019, color: 'gold', kind: HALL_KIND.ornament },
    { height: 0.006, out: 0.021, color: 'plaster', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
  keystone: { half: 0.008, drop: 0.007, out: 0.024 },
  cornice: [
    { height: 0.01, out: 0.026, color: 'plaster', kind: HALL_KIND.ornament },
    { height: 0.006, out: 0.029, color: 'gold', kind: HALL_KIND.ornament },
  ] satisfies readonly EntablatureBand[],
  /** The height of the canopy over the highest level, above its floor. */
  canopy: 0.26,
  /**
   * The height of the lamp on a pilaster above the floor of its level, and its radius in meters.
   */
  lamp: { height: 0.11, radius: 0.1 },
  /** The distance of the back wall of a box from the wall. */
  curtain: 0.004,
  drape: {
    /** At the lintel, at the tie, and at the rail, as parts of a bay. */
    width: [0.13, 0.045, 0.09],
    /** As a part of the height from the rail to the lintel. */
    tie: 0.42,
    /** How far the drapes hang behind the back of the pilasters. */
    depth: 0.012,
    fold: 0.004,
    pleats: 6,
    /** The rows of the mesh under and over the tie. */
    rows: [3, 5],
  },
} as const;

interface BoxLevel {
  readonly floor: number;
  /** The height of the foot of the front. */
  readonly foot: number;
  readonly top: number;
  readonly depth: number;
  /**
   * True when the floor of the level is not the slab of a balcony: the level needs a floor and a
   * skirt down to the floor of the hall.
   */
  readonly needsFloor: boolean;
  /** True when the level has no balcony above it, so the level needs a canopy. */
  readonly needsRoof: boolean;
}

export interface BoxUniforms {
  /** The height of the carved band of a front, and the half width of a die, in meters. */
  readonly uBox: { value: Vector2 };
}

/**
 * Gives the three levels of the boxes: the lowest on the level of the stage, and one on each
 * balcony tier.
 */
function boxLevels(room: HallRoom): readonly BoxLevel[] {
  const { unit } = room;
  const [low] = room.tiers;
  const levels: BoxLevel[] = [];
  const ground = BOXES.ground.floor * unit;
  if (low) {
    levels.push({
      floor: ground,
      foot: ground - 0.03 * unit,
      top: low.underside,
      depth: BOXES.ground.depth * unit,
      needsFloor: true,
      needsRoof: false,
    });
  }
  for (const [index, tier] of room.tiers.entries()) {
    const above = room.tiers[index + 1];
    levels.push({
      floor: tier.floor,
      foot: tier.underside,
      top: above ? above.underside : tier.floor + BOXES.canopy * unit,
      depth: tier.depth,
      needsFloor: false,
      needsRoof: !above,
    });
  }
  return levels;
}

export function boxUniforms(room: HallRoom): BoxUniforms {
  let foot = 0;
  let band = 0;
  for (const part of BOXES.profile) {
    if (part.kind === HALL_KIND.boxFront) {
      band = (part.top - foot) * BOXES.front * room.unit;
    }
    foot = part.top;
  }
  return { uBox: { value: new Vector2(band, DIE.half * room.unit) } };
}

function totalHeight(parts: readonly { readonly height: number }[]): number {
  return parts.reduce((sum, part) => sum + part.height, 0);
}

function runFrame(run: BalconyRun, depth: number): WallFrame {
  return {
    origin: [run.origin[0] + run.inward[0] * depth, run.origin[1] + run.inward[1] * depth],
    along: run.along,
    inward: run.inward,
  };
}

interface BoxContext {
  readonly shell: TriangleList;
  readonly run: BalconyRun;
  readonly level: BoxLevel;
  readonly room: HallRoom;
  readonly palette: HallPalette;
  readonly place: (s: number, depth: number, y: number) => Vec3;
}

function addFront(context: BoxContext, s: readonly [number, number]): void {
  const { shell, run, level, room, palette, place } = context;
  const unit = room.unit;
  const height = BOXES.front * unit;
  const base = level.depth + (DIE.out - BOXES.inset) * unit;
  const middle = (s[0] + s[1]) / 2;
  const half = (s[1] - s[0]) / 2;
  const angles = Array.from(
    { length: BOXES.steps + 1 },
    (_, i) => ((i / BOXES.steps) * 2 - 1) * (Math.PI / 2),
  );
  // A ring on the curve of the plan, out of the curve by `out` hall units and in by `back` meters.
  const ring = (out: number, y: number, back = 0): Vec3[] =>
    angles.map((angle) =>
      place(
        middle + half * Math.sin(angle),
        base + (BOXES.bulge + out) * unit * Math.cos(angle) - back,
        y,
      ),
    );
  const normals = angles.slice(1).map((angle, i): Vec3 => {
    const prev = angles[i] ?? angle;
    const ahead = half * (Math.sin(angle) - Math.sin(prev));
    const outward = (BOXES.bulge * unit * (Math.cos(angle) - Math.cos(prev))) / ahead;
    return [run.inward[0] - run.along[0] * outward, 0, run.inward[1] - run.along[1] * outward];
  });
  const up: Vec3 = [0, 1, 0];
  const down: Vec3 = [0, -1, 0];
  const band = (low: readonly Vec3[], high: readonly Vec3[], color: Rgb, kind: number): void => {
    for (const [i, normal] of normals.entries()) {
      const a = low[i];
      const b = low[i + 1];
      const c = high[i + 1];
      const d = high[i];
      if (a && b && c && d) {
        addFacing(shell, [a, b, c, d], color, kind + FIXED_KIND, normal);
      }
    }
  };
  const flat = (
    outer: readonly Vec3[],
    inner: readonly Vec3[],
    color: Rgb,
    kind: number,
    facing: Vec3,
  ): void => {
    for (let i = 0; i < BOXES.steps; i++) {
      const a = outer[i];
      const b = outer[i + 1];
      const c = inner[i + 1];
      const d = inner[i];
      if (a && b && c && d) {
        addFacing(shell, [a, b, c, d], color, kind + FIXED_KIND, facing);
      }
    }
  };
  let foot = 0;
  let out: number = FRONT_FOOT;
  for (const part of BOXES.profile) {
    const color = colorOf(palette, part.color);
    band(
      ring(part.out[0], level.foot + foot * height),
      ring(part.out[1], level.foot + part.top * height),
      color,
      part.kind,
    );
    foot = part.top;
    out = part.out[1];
  }
  let y = level.foot + height;
  for (const [part, color, kind] of [
    [BOXES.cap, palette.caseWood, HALL_KIND.ornament],
    [BOXES.cushion, palette.fabric, HALL_KIND.velvet],
  ] as const) {
    const top = y + part.height * unit;
    band(ring(part.out, y), ring(part.out, top), color, kind);
    flat(ring(part.out, top), ring(part.out, top, part.width * unit), color, kind, up);
    if (part.out > out) {
      flat(ring(out, y), ring(part.out, y), color, kind, down);
    }
    out = part.out;
    y = top;
  }
  const straight = (yy: number): Vec3[] =>
    angles.map((angle) => place(middle + half * Math.sin(angle), level.depth, yy));
  flat(ring(0, level.floor), straight(level.floor), palette.fabric, HALL_KIND.balconyFloor, up);
  if (level.needsFloor) {
    band(
      ring(FRONT_FOOT, room.floorY),
      ring(FRONT_FOOT, level.foot),
      palette.wood,
      HALL_KIND.ornament,
    );
  } else {
    flat(
      ring(FRONT_FOOT, level.foot),
      straight(level.foot),
      palette.dark,
      HALL_KIND.underside,
      down,
    );
  }
}

function addDrapes(
  context: BoxContext,
  edges: readonly [number, number],
  span: readonly [number, number],
): void {
  const { shell, run, level, room, palette, place } = context;
  const unit = room.unit;
  const { drape } = BOXES;
  const [y0, y1] = span;
  const rail = level.foot + BOXES.front * unit;
  const tie = rail + drape.tie * (y1 - rail);
  const [wTop, wTie, wFoot] = drape.width;
  const width = (y: number): number => {
    if (y >= tie) {
      const f = (y - tie) / (y1 - tie);
      return (wTie + (wTop - wTie) * f ** 1.6) * run.bay;
    }
    return (wTie + ((wFoot - wTie) * (tie - y)) / (tie - y0)) * run.bay;
  };
  const [below, above] = drape.rows;
  const rows = [
    ...Array.from({ length: below }, (_, j) => y0 + ((tie - y0) * j) / below),
    ...Array.from({ length: above + 1 }, (_, j) => tie + ((y1 - tie) * j) / above),
  ];
  const back = level.depth - (BOXES.inset + drape.depth) * unit;
  const fold = drape.fold * unit;
  const inward: Vec3 = [run.inward[0], 0, run.inward[1]];
  const frame = runFrame(run, 0);
  for (const [edge, dir] of [
    [edges[0], 1],
    [edges[1], -1],
  ] as const) {
    const point = (i: number, y: number): Vec3 =>
      place(edge + (dir * i * width(y)) / drape.pleats, back + (i % 2 === 0 ? -fold : fold), y);
    for (let j = 0; j + 1 < rows.length; j++) {
      const ya = rows[j] ?? y0;
      const yb = rows[j + 1] ?? y1;
      for (let i = 0; i < drape.pleats; i++) {
        addFacing(
          shell,
          [point(i, ya), point(i + 1, ya), point(i + 1, yb), point(i, yb)],
          palette.fabric,
          HALL_KIND.velvet + FIXED_KIND,
          inward,
        );
      }
    }
    const reach = width(tie);
    const along = [Math.min(edge, edge + dir * reach), Math.max(edge, edge + dir * reach)] as const;
    addPrism(
      shell,
      frame,
      {
        s: along,
        d: [back - fold - 0.001 * unit, back + fold + 0.003 * unit],
        y: [tie - 0.0025 * unit, tie + 0.0025 * unit],
      },
      palette.gold,
      HALL_KIND.ornament + FIXED_KIND,
    );
  }
}

/**
 * Adds the boxes of the two side walls in steps (design 4.5, hall), so that the build of the scene
 * runs in short tasks (design 7.2). The faces are fixed ({@link FIXED_KIND}): the boxes stand at
 * the wall, so they never hide a player. `lampColor` is linear, and `glow` is in meters.
 */
export function* addBoxesSteps(
  shell: TriangleList,
  bodies: TriangleList,
  glows: HallLamp[],
  room: HallRoom,
  palette: HallPalette,
  lampColor: Rgb,
  glow: number,
): Steps<void> {
  const unit = room.unit;
  const levels = boxLevels(room);
  const inside = HALL_KIND.curtain + FIXED_KIND;
  const plain = HALL_KIND.ornament + FIXED_KIND;
  const first = room.tiers[0];
  if (!first) {
    return;
  }
  const lintel = totalHeight(BOXES.lintel) * unit;
  const abacus = (BOXES.pilaster.at(-1)?.half ?? 0) * unit;
  const inset = BOXES.inset * unit;
  for (const run of balconyRuns(room, first)) {
    if (!isBoxBay(run, 0)) {
      continue;
    }
    const place = (s: number, depth: number, y: number): Vec3 => [
      run.origin[0] + run.along[0] * s + run.inward[0] * depth,
      y,
      run.origin[1] + run.along[1] * s + run.inward[1] * depth,
    ];
    const inward: Vec3 = [run.inward[0], 0, run.inward[1]];
    const toward: Vec3 = [run.along[0], 0, run.along[1]];
    const away: Vec3 = [-toward[0], 0, -toward[1]];
    const reach = BALCONY.boxBays * run.bay;
    const wall = runFrame(run, 0);
    for (const level of levels) {
      const context: BoxContext = { shell, run, level, room, palette, place };
      const d0 = level.depth;
      const frame = runFrame(run, d0 - inset);
      const lintelFoot = level.top - lintel;
      const half = (BOXES.partition * unit) / 2;
      for (let k = 0; k <= BALCONY.boxBays; k++) {
        const s = k * run.bay;
        for (const [side, facing, outside] of [
          [-half, away, k === 0],
          [half, toward, k === BALCONY.boxBays],
        ] as const) {
          addFacing(
            shell,
            [
              place(s + side, 0, level.floor),
              place(s + side, d0 - inset, level.floor),
              place(s + side, d0 - inset, level.top),
              place(s + side, 0, level.top),
            ],
            outside ? palette.plaster : palette.fabric,
            outside ? plain : inside,
            facing,
          );
        }
        if (level.needsFloor) {
          const plinth = (DIE.half + 0.003) * unit;
          addPrism(
            shell,
            frame,
            { s: [s - plinth, s + plinth], d: [0, 0.016 * unit], y: [room.floorY, level.foot] },
            palette.wood,
            plain,
            ['back'],
          );
        }
        addOrderPilaster(shell, frame, s, [level.foot, lintelFoot], unit, palette, BOXES.pilaster);
        if (k < BALCONY.boxBays) {
          const radius = BOXES.lamp.radius;
          const lamp = place(
            s,
            d0 + (SHAFT.out - BOXES.inset) * unit + radius,
            level.floor + BOXES.lamp.height * unit,
          );
          addSconce(bodies, lamp, 2 * radius, { inward: run.inward, reach: radius }, lampColor);
          glows.push({ center: lamp, glow });
        }
      }
      addBands(shell, frame, [-abacus, reach + abacus], lintelFoot, BOXES.lintel, unit, palette);
      for (let k = 0; k < BALCONY.boxBays; k++) {
        const s0 = k * run.bay;
        const middle = s0 + run.bay / 2;
        const die = DIE.half * unit;
        addFront(context, [s0 + die, s0 + run.bay - die]);
        const edge = SHAFT.half * unit;
        addDrapes(context, [s0 + edge, s0 + run.bay - edge], [level.floor, lintelFoot]);
        const key = BOXES.keystone;
        addPrism(
          shell,
          frame,
          {
            s: [middle - key.half * unit, middle + key.half * unit],
            d: [0, key.out * unit],
            y: [lintelFoot - key.drop * unit, level.top],
          },
          palette.gold,
          HALL_KIND.gilt + FIXED_KIND,
          ['back'],
        );
        if (level.needsFloor) {
          addFacing(
            shell,
            [
              place(s0, 0, level.floor),
              place(s0 + run.bay, 0, level.floor),
              place(s0 + run.bay, d0, level.floor),
              place(s0, d0, level.floor),
            ],
            palette.fabric,
            HALL_KIND.balconyFloor + FIXED_KIND,
            [0, 1, 0],
          );
        }
        const lift = BOXES.curtain * unit;
        addFacing(
          shell,
          [
            place(s0 + half, lift, level.floor),
            place(s0 + run.bay - half, lift, level.floor),
            place(s0 + run.bay - half, lift, level.top),
            place(s0 + half, lift, level.top),
          ],
          palette.fabric,
          inside,
          inward,
        );
        const ceiling = level.top - 0.001 * unit;
        addFacing(
          shell,
          [
            place(s0 + half, 0, ceiling),
            place(s0 + run.bay - half, 0, ceiling),
            place(s0 + run.bay - half, d0 - inset, ceiling),
            place(s0 + half, d0 - inset, ceiling),
          ],
          palette.dark,
          HALL_KIND.underside + FIXED_KIND,
          [0, -1, 0],
        );
      }
      if (level.needsRoof) {
        const roof = totalHeight(BOXES.cornice) * unit;
        addPrism(
          shell,
          wall,
          { s: [-abacus, reach + abacus], d: [0, d0 - inset], y: [level.top, level.top + roof] },
          palette.plaster,
          plain,
          ['back'],
        );
        addBands(shell, frame, [-abacus, reach + abacus], level.top, BOXES.cornice, unit, palette);
      }
      yield;
    }
  }
}
