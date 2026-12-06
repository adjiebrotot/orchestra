import { MathUtils, Quaternion, Vector3 } from 'three';
import { SCENE_COLORS } from './colors.ts';
import { PIANO_BENCH, buildPianoBench } from './instruments/piano.ts';
import { toQuat, toVec3 } from './tuples.ts';
import type { Vec3 } from './tuples.ts';
import { centeredBox } from './bounds.ts';
import type { Bounds } from './bounds.ts';
import type { RiserLevel, SceneLayout } from './layout.ts';
import { MeshBuilder, splitByFacing, srgb, transform } from './mesh.ts';
import type { MeshData, Rgb, Transform } from './mesh.ts';
import { box, quad } from './primitives.ts';
import { SPECIES } from './species.ts';
import type { SpeciesParams } from './species.ts';
import { bodyOf } from './body.ts';

/** Design 4.5, in linear values. */
export const STAGE_COLORS = {
  /**
   * The mean plank color. Darker `#3b2618` gave a pale floor, `#5e351a` dropped saturation to
   * 0.44 against 0.54 in `orchestra-latest.png`, and `#844c16` looked over-exposed, so the plank
   * is 0.85 of it in linear values.
   */
  plank: srgb('#7a4614'),
  /**
   * 0.68 of `plank` in linear values. The stage shader finds a seam by this color, so no plank uses
   * it.
   */
  seam: srgb('#663a0f'),
  nosing: srgb('#84551f'),
  skirt: srgb('#3c2416'),
  groove: srgb('#26160d'),
  podium: srgb('#6c4429'),
  riserTread: srgb('#784d1b'),
  riserNosing: srgb('#ab742e'),
  podiumPanel: srgb('#58371f'),
  podiumTop: srgb('#80532f'),
  podiumTopPanel: srgb('#73492a'),
} as const satisfies Readonly<Record<string, Rgb>>;

/** Design 5.1. `stand` is the floor or the podium, and `riser` is a level of the choir risers. */
export type Support = 'chair' | 'stool' | 'bench' | 'stand' | 'riser';

/** Design 4.5, in meters. The player sits on it and faces -z. */
export const CHAIR = {
  seatWidth: 0.42,
  seatDepth: 0.4,
  /** Above the seat; the top rail starts above the red fox tail (0.34 m above the seat). */
  back: 0.45,
  rail: 0.1,
} as const;

/** Design 4.5, in meters. */
export interface SeatHeights {
  readonly seatHeight: number;
  /** From `Body.chairDepth` or `Body.benchDepth` (at least `PIANO_BENCH.bodyDepth`). */
  readonly seatDepth?: number;
  /** How far the front edge of the piano bench reaches in front of the floor point. */
  readonly seatFront?: number;
  readonly seatWidth?: number;
  /** Keeps the seated pose without building a chair (`SpeciesParams.noChair`). */
  readonly noChair?: true;
}

const STOOL = {
  seatSize: 0.36,
} as const;

/**
 * Design 4.5, in meters. The lowest level stands 1.0 m high so no back-row animal hides a singer.
 */
export const RISER = {
  depth: 0.8,
  base: 1.0,
  rise: 0.25,
  levels: 3,
  stairs: {
    width: 0.6,
    /** 8 in: Wenger Signature choral riser step and StageRight stage riser. */
    rise: 0.2,
    /** 11 in along the middle arc: Wenger stage stairway and IBC 1011.5.2. */
    tread: 0.28,
  },
  nosing: 0.04,
  /** IBC 1011.5.5 asks for 3/4 in to 1 1/4 in of overhang. */
  lip: { overhang: 0.025, height: 0.04 },
  board: 0.4,
  /** The arc past the outermost singer on each side at the lowest level. */
  wing: 1.0,
} as const;

interface StairStep {
  /** In radians from 0° on the right side. */
  readonly from: number;
  /** In radians from 0° on the right side, above `from`. */
  readonly to: number;
  /** In meters above the stage top. */
  readonly top: number;
}

/** The right-end stair; the left stair mirrors the angles across 0° (design 4.5). */
interface RiserStair {
  /** The distance of the front face from the podium center, in meters. */
  readonly inner: number;
  /** The distance of the back face from the podium center, in meters. */
  readonly outer: number;
  /** From the highest step down to the lowest step. */
  readonly steps: readonly StairStep[];
}

/** Gives the right-end curved stair for the lowest riser level (design 4.5). */
export function riserStair(level: RiserLevel): RiserStair {
  const { width, rise, tread } = RISER.stairs;
  const inner = level.radius - RISER.depth / 2;
  const outer = inner + width;
  const middle = (inner + outer) / 2;
  const count = Math.max(1, Math.ceil(level.height / rise - 1e-9));
  const steps = Array.from({ length: count - 1 }, (_, i) => ({
    from: level.halfAngle + (i * tread) / middle,
    to: level.halfAngle + ((i + 1) * tread) / middle,
    top: (level.height * (count - 1 - i)) / count,
  }));
  return { inner, outer, steps };
}

/** Design 4.5, in meters and radians. The reader is at +z and faces -z. */
export const MUSIC_STAND = {
  deskWidth: 0.5,
  deskDepth: 0.35,
  deskHeight: 1.05,
  /** Below the lowest reader eye to the top edge of the desk (the seated red fox gap). */
  eyeGap: 0.123,
  /** Keeps the mouse desk below its eyes so it does not hide the conductor (design 4.5). */
  lowestDesk: 0.4,
  tilt: 30 * MathUtils.DEG2RAD,
  legLength: 0.24,
} as const;

/**
 * Gives the desk middle height in meters from the reader eye heights `eyes` in meters (design 4.5),
 * keeping the top edge `eyeGap` below the lowest eye.
 */
export function standDeskHeight(eyes: readonly number[]): number {
  const s = MUSIC_STAND;
  const top = Math.min(...eyes) - s.eyeGap;
  const middle = top - (s.deskDepth / 2) * Math.cos(s.tilt);
  return Math.min(s.deskHeight, Math.max(s.lowestDesk, middle));
}

export const CHAIR_LEG = 0.035;

function chairHeights(species: SpeciesParams, legs: number): SeatHeights {
  const animalBody = bodyOf(species.body);
  const depth = animalBody.chairDepth;
  if (depth === null) {
    return { seatHeight: legs };
  }
  const seat = { seatHeight: legs, seatDepth: depth };
  return animalBody.chairWidth === undefined ? seat : { ...seat, seatWidth: animalBody.chairWidth };
}

function benchHeights(species: SpeciesParams, legs: number): SeatHeights {
  const animalBody = bodyOf(species.body);
  const seat = { seatHeight: legs };
  if (animalBody.benchDepth === undefined) {
    return seat;
  }
  const depth = Math.max(animalBody.benchDepth, PIANO_BENCH.bodyDepth);
  return { ...seat, seatDepth: depth, seatFront: animalBody.benchDepth / 2 };
}

/** Gives the seat heights for a species on a support, or `null` when standing (design 4.5). */
export function seatHeights(support: Support, species: SpeciesParams): SeatHeights | null {
  const legs = species.seatHeight * species.headHeight;
  switch (support) {
    case 'chair': {
      const seat = chairHeights(species, legs);
      return species.noChair ? { ...seat, noChair: true } : seat;
    }
    case 'stool':
      return chairHeights(species, legs);
    case 'bench':
      return benchHeights(species, legs);
    case 'stand':
    case 'riser':
      return null;
    default: {
      const unhandled: never = support;
      throw new Error(`The support "${String(unhandled)}" is not known.`);
    }
  }
}

/** Gives the boxes of the chair back posts and top rail at +z, in meters (design 4.5). */
export function chairBack(seatHeight: number, seatWidth: number = CHAIR.seatWidth): Bounds[] {
  const c = CHAIR;
  const top = seatHeight + c.back;
  const x = seatWidth / 2 - CHAIR_LEG / 2;
  const z = c.seatDepth / 2 - CHAIR_LEG / 2;
  return [
    ...[-x, x].map((px) => centeredBox([px, top / 2, z], [CHAIR_LEG, top, CHAIR_LEG])),
    centeredBox([0, top - c.rail / 2, z], [seatWidth - 2 * CHAIR_LEG, c.rail, 0.025]),
  ];
}

function chairSeat(seatHeight: number, seatDepth: number, seatWidth: number): Bounds {
  const center = (CHAIR.seatDepth - seatDepth) / 2;
  return centeredBox([0, seatHeight - 0.02, center], [seatWidth, 0.04, seatDepth]);
}

function addBox(builder: MeshBuilder, part: Bounds, color: Rgb): void {
  const { min, max } = part;
  builder.add(box(max[0] - min[0], max[1] - min[1], max[2] - min[2]), {
    color,
    at: transform([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2]),
  });
}

/** Builds a chair centered over the origin with its back at +z, in meters (design 4.5). */
export function buildChair(
  seatHeight: number,
  seatDepth: number = CHAIR.seatDepth,
  seatWidth: number = CHAIR.seatWidth,
): MeshData {
  const c = { ...CHAIR, seatHeight, seatWidth };
  const builder = new MeshBuilder();
  const color = SCENE_COLORS.chair;
  const x = c.seatWidth / 2 - CHAIR_LEG / 2;
  const center = (c.seatDepth - seatDepth) / 2;
  const z = seatDepth / 2 - CHAIR_LEG / 2 - center;
  addBox(builder, chairSeat(seatHeight, seatDepth, seatWidth), color);
  for (const side of [-1, 1]) {
    const legHeight = c.seatHeight - 0.04;
    addBox(
      builder,
      centeredBox([side * x, legHeight / 2, -z], [CHAIR_LEG, legHeight, CHAIR_LEG]),
      color,
    );
  }
  for (const part of chairBack(seatHeight, seatWidth)) {
    addBox(builder, part, color);
  }
  return builder.build();
}

/** Builds a music stand at the origin with its desk facing +z (design 4.5). */
export function buildMusicStand(deskHeight: number = MUSIC_STAND.deskHeight): MeshData {
  const s = { ...MUSIC_STAND, deskHeight };
  const builder = new MeshBuilder();
  const color = SCENE_COLORS.stand;
  for (let i = 0; i < 3; i++) {
    const turn = new Quaternion().setFromAxisAngle(
      new Vector3(0, 1, 0),
      (i * 120 + 60) * MathUtils.DEG2RAD,
    );
    const center = new Vector3(0, 0, s.legLength / 2)
      .applyQuaternion(turn)
      .add(new Vector3(0, 0.05, 0));
    const leanAxis = new Vector3(1, 0, 0).applyQuaternion(turn).normalize();
    const lean = new Quaternion().setFromAxisAngle(leanAxis, 20 * MathUtils.DEG2RAD);
    builder.add(box(0.015, 0.015, s.legLength), {
      color,
      at: transform(toVec3(center), toQuat(lean.multiply(turn))),
    });
  }
  builder.add(box(0.02, s.deskHeight, 0.02), { color, at: transform([0, s.deskHeight / 2, 0]) });
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -s.tilt);
  const deskCenter = new Vector3(0, s.deskHeight, 0);
  addDesk(
    builder,
    box(s.deskWidth, s.deskDepth, 0.012),
    transform(toVec3(deskCenter), toQuat(tilt)),
  );
  const [a, b, c, d] = standSheetCorners(s.deskHeight);
  builder.add(quad(a, b, c, d), { color: SCENE_COLORS.sheet });
  return builder.build();
}

/**
 * Gives the lower-left, lower-right, upper-right, and upper-left corners seen from +z (design 4.5).
 */
export function deskSheetCorners(
  deskCenter: Vec3,
  tilt: number,
  sheet: { readonly middle: Vec3; readonly halfWidth: number; readonly halfHeight: number },
): [Vec3, Vec3, Vec3, Vec3] {
  const turn = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -tilt);
  const [mx, my, mz] = sheet.middle;
  const w = sheet.halfWidth;
  const h = sheet.halfHeight;
  const corner = (x: number, y: number): Vec3 =>
    toVec3(new Vector3(mx + x, my + y, mz).applyQuaternion(turn).add(new Vector3(...deskCenter)));
  return [corner(-w, -h), corner(w, -h), corner(w, h), corner(-w, h)];
}

export function standSheetCorners(deskHeight: number): [Vec3, Vec3, Vec3, Vec3] {
  const s = MUSIC_STAND;
  return deskSheetCorners([0, deskHeight, 0], s.tilt, {
    middle: [0, 0, 0.0075],
    halfWidth: s.deskWidth / 2 - 0.04,
    halfHeight: s.deskDepth / 2 - 0.04,
  });
}

/** Adds a desk plate with dark front and back faces and lighter edges (design 4.5). */
export function addDesk(builder: MeshBuilder, plate: readonly number[], at: Transform): void {
  const [front, rest] = splitByFacing(plate, [0, 0, 1], 0.99);
  const [back, edges] = splitByFacing(rest, [0, 0, -1], 0.99);
  builder.add([...front, ...back], { color: SCENE_COLORS.standDesk, at });
  builder.add(edges, { color: SCENE_COLORS.standEdge, at });
}

/** Builds the harp stool centered over the origin (design 4.5). */
export function buildStool(seat: SeatHeights): MeshData {
  const { seatHeight } = seat;
  const width = seat.seatWidth ?? STOOL.seatSize;
  const depth = seat.seatDepth ?? STOOL.seatSize;
  // Keeps the chair back edge as `chairSeat()` does so the front ends behind the knees and shins.
  const center = seat.seatDepth === undefined ? 0 : (CHAIR.seatDepth - depth) / 2;
  const builder = new MeshBuilder();
  const color = SCENE_COLORS.chair;
  addBox(builder, centeredBox([0, seatHeight - 0.02, center], [width, 0.04, depth]), color);
  const legHeight = seatHeight - 0.04;
  const atX = width / 2 - CHAIR_LEG / 2;
  const atZ = depth / 2 - CHAIR_LEG / 2;
  for (const x of [-atX, atX]) {
    for (const z of [center - atZ, center + atZ]) {
      addBox(builder, centeredBox([x, legHeight / 2, z], [CHAIR_LEG, legHeight, CHAIR_LEG]), color);
    }
  }
  return builder.build();
}

export function buildSupport(support: Support, seat: SeatHeights | null): MeshData | null {
  if (!seat) {
    return null;
  }

  switch (support) {
    case 'chair':
      return seat.noChair ? null : buildChair(seat.seatHeight, seat.seatDepth, seat.seatWidth);
    case 'stool':
      return buildStool(seat);
    case 'bench':
      return buildPianoBench(seat.seatHeight, seat.seatDepth, seat.seatFront);
    case 'stand':
    case 'riser':
      return null;
    default: {
      const unhandled: never = support;
      throw new Error(`The support "${String(unhandled)}" is not known.`);
    }
  }
}

const RISER_FACET = 5 * MathUtils.DEG2RAD;

const PLANK_LINE = 0.012;

const RISER_GROOVE = 0.03;

/** `angle` is in radians with 0 pointing to the back (-z) and negative on the left. */
function arcPoint(podium: Vec3, r: number, angle: number, y: number): Vec3 {
  return [podium[0] + r * Math.sin(angle), podium[1] + y, podium[2] - r * Math.cos(angle)];
}

/** Adds one quad oriented away from `inside`. */
function addFace(
  builder: MeshBuilder,
  corners: readonly [Vec3, Vec3, Vec3, Vec3],
  inside: Vec3,
  color: Rgb,
): void {
  const [a, b, c, d] = corners;
  const start = new Vector3(...a);
  const normal = new Vector3(...b).sub(start).cross(new Vector3(...c).sub(start));
  const out = start
    .add(new Vector3(...c))
    .multiplyScalar(0.5)
    .sub(new Vector3(...inside));
  builder.add(normal.dot(out) >= 0 ? quad(a, b, c, d) : quad(d, c, b, a), { color });
}

function addRiserLevel(
  builder: MeshBuilder,
  level: RiserLevel,
  below: number,
  top: boolean,
  stair: RiserStair | null,
  podium: Vec3,
): void {
  const { radius, height, halfAngle } = level;
  const inner = radius - RISER.depth / 2;
  const outer = radius + RISER.depth / 2;
  const front = inner - RISER.lip.overhang;
  const under = height - RISER.lip.height;
  const at = (r: number, angle: number, y: number): Vec3 => arcPoint(podium, r, angle, y);
  const segments = Math.max(1, Math.ceil((2 * halfAngle) / RISER_FACET));
  for (let i = 0; i < segments; i++) {
    const a0 = -halfAngle + (2 * halfAngle * i) / segments;
    const a1 = -halfAngle + (2 * halfAngle * (i + 1)) / segments;
    const body = at(radius, (a0 + a1) / 2, height / 2);
    const lip = at((front + inner) / 2, (a0 + a1) / 2, height - RISER.lip.height / 2);
    for (const [near, far, color] of treadBands(front, outer)) {
      const tread = [
        at(near, a0, height),
        at(near, a1, height),
        at(far, a1, height),
        at(far, a0, height),
      ] as const;
      addFace(builder, tread, body, color);
    }
    const lipFront = [at(front, a0, under), at(front, a1, under), at(front, a1, height)] as const;
    addFace(builder, [...lipFront, at(front, a0, height)], lip, STAGE_COLORS.riserNosing);
    const lipUnder = [at(front, a0, under), at(inner, a0, under), at(inner, a1, under)] as const;
    addFace(builder, [...lipUnder, at(front, a1, under)], lip, STAGE_COLORS.riserNosing);
    const skirt = (r: number, y: number): void => {
      const cut = i < segments - 1 ? a1 - RISER_GROOVE / r : a1;
      const panel = [at(r, a0, 0), at(r, cut, 0), at(r, cut, y)] as const;
      addFace(builder, [...panel, at(r, a0, y)], body, STAGE_COLORS.skirt);
      if (cut < a1) {
        const groove = [at(r, cut, 0), at(r, a1, 0), at(r, a1, y)] as const;
        addFace(builder, [...groove, at(r, cut, y)], body, STAGE_COLORS.groove);
      }
    };
    if (below > 0) {
      const face = [at(inner, a0, below), at(inner, a1, below), at(inner, a1, under)] as const;
      addFace(builder, [...face, at(inner, a0, under)], body, STAGE_COLORS.podiumPanel);
    } else {
      skirt(inner, under);
    }
    if (top) {
      skirt(outer, height);
    }
  }
  const body = at(radius, 0, height / 2);
  const step = stair?.steps[0];
  const split = stair && step ? stair.outer : inner;
  for (const end of [-halfAngle, halfAngle]) {
    const endFace = (r0: number, r1: number, y0: number, y1: number) =>
      [at(r0, end, y0), at(r1, end, y0), at(r1, end, y1), at(r0, end, y1)] as const;
    if (step) {
      addFace(builder, endFace(inner, split, step.top, under), body, STAGE_COLORS.podiumPanel);
      addFace(builder, endFace(inner, split, under, height), body, STAGE_COLORS.riserNosing);
    }
    addFace(builder, endFace(split, outer, 0, height), body, STAGE_COLORS.skirt);
    const lipEnd = [at(front, end, under), at(inner, end, under), at(inner, end, height)] as const;
    addFace(builder, [...lipEnd, at(front, end, height)], body, STAGE_COLORS.riserNosing);
  }
}

function treadBands(inner: number, outer: number): [number, number, Rgb][] {
  const line = PLANK_LINE / 2;
  const bands: [number, number, Rgb][] = [[inner, inner + RISER.nosing, STAGE_COLORS.riserNosing]];
  const start = inner + RISER.nosing;
  const boards = Math.ceil((outer - start) / RISER.board - 1e-9);
  const width = (outer - start) / boards;
  for (let i = 0; i < boards; i++) {
    const from = start + i * width + (i > 0 ? line : 0);
    const to = start + (i + 1) * width - (i < boards - 1 ? line : 0);
    bands.push([from, to, STAGE_COLORS.riserTread]);
    if (i < boards - 1) {
      bands.push([to, to + 2 * line, STAGE_COLORS.seam]);
    }
  }
  return bands;
}

function addRiserStairs(builder: MeshBuilder, stair: RiserStair, podium: Vec3): void {
  const { inner, outer, steps } = stair;
  const nosing = RISER.nosing / ((inner + outer) / 2);
  for (const side of [-1, 1]) {
    const at = (r: number, angle: number, y: number): Vec3 => arcPoint(podium, r, side * angle, y);
    steps.forEach(({ from, to, top }, i) => {
      const below = steps[i + 1]?.top ?? 0;
      const under = top - RISER.lip.height;
      const edge = to - nosing;
      const body = at((inner + outer) / 2, (from + to) / 2, top / 2);
      const across = (a0: number, a1: number, y: number) =>
        [at(inner, a0, y), at(outer, a0, y), at(outer, a1, y), at(inner, a1, y)] as const;
      const up = (angle: number, y0: number, y1: number) =>
        [
          at(inner, angle, y0),
          at(outer, angle, y0),
          at(outer, angle, y1),
          at(inner, angle, y1),
        ] as const;
      const along = (r: number) =>
        [at(r, from, 0), at(r, to, 0), at(r, to, top), at(r, from, top)] as const;
      addFace(builder, across(from, edge, top), body, STAGE_COLORS.riserTread);
      addFace(builder, across(edge, to, top), body, STAGE_COLORS.riserNosing);
      addFace(builder, up(to, below, under), body, STAGE_COLORS.podiumPanel);
      addFace(builder, up(to, under, top), body, STAGE_COLORS.riserNosing);
      addFace(builder, along(inner), body, STAGE_COLORS.skirt);
      addFace(builder, along(outer), body, STAGE_COLORS.skirt);
    });
  }
}

/** Builds the choir risers and their side stairs in stage axes (design 4.5). */
export function buildRisers(levels: readonly RiserLevel[], podium: Vec3): MeshData {
  const builder = new MeshBuilder();
  const [lowest] = levels;
  const stair = lowest ? riserStair(lowest) : null;
  levels.forEach((riser, k) => {
    const below = levels[k - 1]?.height ?? 0;
    addRiserLevel(builder, riser, below, k === levels.length - 1, k === 0 ? stair : null, podium);
  });
  if (stair) {
    addRiserStairs(builder, stair, podium);
  }
  return builder.build();
}

/** Builds the seats, music stands, and choir risers of a layout as one static mesh (design 4.4). */
export function buildSceneProps(layout: SceneLayout): MeshData {
  const builder = new MeshBuilder();
  const seats = new Map<string, MeshData | null>();
  const place = (position: Vec3, facing: number): Transform =>
    transform(position, toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), facing)));
  for (const player of layout.players) {
    const { support, species } = player.cast;
    const heights = seatHeights(support, SPECIES[species]);
    const key = [
      support,
      heights?.seatHeight,
      heights?.seatDepth,
      heights?.seatFront,
      heights?.seatWidth,
      heights?.noChair,
    ].join(' ');
    if (!seats.has(key)) {
      seats.set(key, buildSupport(support, heights));
    }
    const seat = seats.get(key);
    if (seat) {
      builder.addMesh(seat, place(player.position, player.facing));
    }
  }
  const stands = new Map<number, MeshData>();
  for (const at of layout.stands) {
    const stand = stands.get(at.deskHeight) ?? buildMusicStand(at.deskHeight);
    stands.set(at.deskHeight, stand);
    builder.addMesh(stand, place(at.position, at.facing));
  }
  if (layout.risers.length > 0) {
    builder.addMesh(buildRisers(layout.risers, layout.podium), transform());
  }
  return builder.build();
}
