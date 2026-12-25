import { MathUtils, Quaternion, Vector3 } from 'three';
import { SCENE_COLORS } from './colors.ts';
import { PIANO_BENCH, buildPianoBench } from './instruments/piano.ts';
import { toQuat, toVec3 } from './tuples.ts';
import type { Vec3 } from './tuples.ts';
import { centeredBox } from './bounds.ts';
import type { Bounds } from './bounds.ts';
import type { RiserLevel, SceneLayout } from './layout.ts';
import { MeshBuilder, srgb, transform } from './mesh.ts';
import type { MeshData, Rgb, Transform } from './mesh.ts';
import { bevelBox, cylinder, lathe, plate, quad, roundedRect, sweep } from './primitives.ts';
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
  /** Above the seat. The top rail starts above the red fox tail (0.34 m above the seat). */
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

/** The right-end stair. The left stair mirrors the angles across 0° (design 4.5). */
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

/** The joinery of the chairs and the stool, in meters (design 4.5). */
const JOINERY = {
  bevel: 0.005,
  /** The width of the foot of a leg, as a part of the width of its top. */
  taper: 0.72,
  /** The rails below the seat, set back from the outside of the legs. */
  apron: { height: 0.05, thick: 0.018, inset: 0.006 },
  /** The rungs between the front legs and the back legs. */
  rung: { at: 0.36, height: 0.022, thick: 0.014 },
  seat: { thick: 0.032, radius: 0.03, edge: 0.007 },
  /**
   * The top rail of a back: its rise in the middle, its bow away from the player, and how far its
   * top stays below the tops of the posts.
   */
  crest: { rise: 0.022, bow: 0.006, drop: 0.004, thick: 0.019, steps: 8 },
} as const;

function addWood(builder: MeshBuilder, corners: readonly number[], at: Vec3): void {
  builder.add(corners, { color: SCENE_COLORS.chair, at: transform(at), finish: 'satin' });
}

/** A square post along y with beveled edges. Each entry is (y, width). */
function post(levels: readonly (readonly [y: number, width: number])[]): number[] {
  return sweep(
    levels.map(([y, width]): Vec3[] => {
      const half = width / 2;
      const cut = Math.min(JOINERY.bevel, half * 0.6);
      return [
        [half - cut, y, half],
        [half, y, half - cut],
        [half, y, cut - half],
        [half - cut, y, -half],
        [cut - half, y, -half],
        [-half, y, cut - half],
        [-half, y, half - cut],
        [cut - half, y, half],
      ];
    }),
  );
}

/** Adds the seat board, the rails below it, and the side rungs of a chair or a stool. */
function addSeat(
  builder: MeshBuilder,
  seat: { height: number; width: number; depth: number; center: number },
): void {
  const { seat: board, apron, rung } = JOINERY;
  const { height, width, depth, center } = seat;
  const edge = 1 - (2 * board.edge) / width;
  addWood(
    builder,
    plate(roundedRect(width, depth, board.radius, 3), [
      [edge, height - board.thick],
      [1, height - board.thick + board.edge],
      [1, height - board.edge],
      [edge, height],
    ]),
    [0, 0, center],
  );
  const railY = height - board.thick - apron.height / 2;
  const x = width / 2 - apron.thick / 2 - apron.inset;
  const z = depth / 2 - apron.thick / 2 - apron.inset;
  const acrossX = width - 2 * CHAIR_LEG;
  const acrossZ = depth - 2 * CHAIR_LEG;
  for (const side of [-1, 1]) {
    addWood(builder, bevelBox(acrossX, apron.height, apron.thick, 0.003), [
      0,
      railY,
      center + side * z,
    ]);
    addWood(builder, bevelBox(apron.thick, apron.height, acrossZ, 0.003), [
      side * x,
      railY,
      center,
    ]);
    addWood(builder, bevelBox(rung.thick, rung.height, depth - CHAIR_LEG, 0.004), [
      side * (width / 2 - CHAIR_LEG / 2),
      rung.at * height,
      center,
    ]);
  }
}

function addLeg(builder: MeshBuilder, x: number, z: number, top: number): void {
  const foot = CHAIR_LEG * JOINERY.taper;
  addWood(
    builder,
    post([
      [0, foot * 0.8],
      [0.004, foot],
      [top * 0.55, CHAIR_LEG],
      [top, CHAIR_LEG],
    ]),
    [x, 0, z],
  );
}

/** The top rail of a chair back: a board with an arched top edge and a slight bow. */
function crestRail(width: number): number[] {
  const { rise, bow, drop, thick, steps } = JOINERY.crest;
  const bottom = -CHAIR.rail / 2;
  const rings = Array.from({ length: steps + 1 }, (_, i): Vec3[] => {
    const share = (2 * i) / steps - 1;
    const x = (share * width) / 2;
    const arch = 1 - share * share;
    const top = CHAIR.rail / 2 - drop - rise * (1 - arch);
    const z = bow * (arch - 0.5);
    const half = thick / 2;
    const cut = 0.006;
    return [
      [x, bottom + cut, z + half],
      [x, bottom, z + half - cut],
      [x, bottom, z - half + cut],
      [x, bottom + cut, z - half],
      [x, top - cut, z - half],
      [x, top, z - half + cut],
      [x, top, z + half - cut],
      [x, top - cut, z + half],
    ];
  });
  return sweep(rings);
}

/**
 * Builds a chair centered over the origin with its back at +z, in meters (design 4.5). Each part
 * stays in the boxes of {@link chairBack} and of the seat, which the clearance rules read.
 */
export function buildChair(
  seatHeight: number,
  seatDepth: number = CHAIR.seatDepth,
  seatWidth: number = CHAIR.seatWidth,
): MeshData {
  const builder = new MeshBuilder();
  const x = seatWidth / 2 - CHAIR_LEG / 2;
  const back = CHAIR.seatDepth / 2 - CHAIR_LEG / 2;
  const center = (CHAIR.seatDepth - seatDepth) / 2;
  addSeat(builder, { height: seatHeight, width: seatWidth, depth: seatDepth, center });
  const top = seatHeight + CHAIR.back;
  for (const side of [-1, 1]) {
    addLeg(builder, side * x, back - seatDepth + CHAIR_LEG, seatHeight - JOINERY.seat.thick);
    const foot = CHAIR_LEG * JOINERY.taper;
    addWood(
      builder,
      post([
        [0, foot * 0.8],
        [0.004, foot],
        [seatHeight * 0.55, CHAIR_LEG],
        [seatHeight, CHAIR_LEG],
        [top - 0.03, CHAIR_LEG * 0.82],
        [top - 0.008, CHAIR_LEG * 0.78],
        [top, CHAIR_LEG * 0.5],
      ]),
      [side * x, 0, back],
    );
  }
  addWood(builder, crestRail(seatWidth - 2 * CHAIR_LEG + 0.006), [0, top - CHAIR.rail / 2, back]);
  return builder.build();
}

/** The metalwork of a music stand, in meters (design 4.5). */
const STAND_BUILD = {
  tube: { radius: 0.011, share: 0.56 },
  rod: 0.0075,
  collar: { radius: 0.016, height: 0.045 },
  knob: { radius: 0.011, length: 0.016 },
  hub: { radius: 0.019, bottom: 0.07, top: 0.13 },
  leg: { radius: 0.0062, reach: 0.235, rise: 0.112, segments: 8 },
  foot: 0.0105,
  /** The desk: a steel sheet with round corners, a rolled edge, and a ledge for the music. */
  desk: { thick: 0.012, corner: 0.018, edge: 0.004 },
  ledge: { depth: 0.032, thick: 0.005, lip: 0.008 },
  bracket: { width: 0.05, height: 0.09, depth: 0.018 },
} as const;

/** Adds the legs, the post, and the desk of a stand whose desk has its middle at `desk.height`. */
export function addMusicStand(
  builder: MeshBuilder,
  desk: { height: number; width: number; depth: number; tilt: number },
  at: Vec3 = [0, 0, 0],
  base: 'tripod' | 'plate' = 'tripod',
): void {
  const b = STAND_BUILD;
  const [px, py, pz] = at;
  const add = (
    corners: readonly number[],
    local: Transform = transform(),
    color = SCENE_COLORS.stand,
  ): void => {
    const [x, y, z] = local.position;
    builder.add(corners, {
      color,
      at: transform([px + x, py + y, pz + z], local.rotation),
      finish: 'satin',
    });
  };
  if (base === 'tripod') {
    for (let i = 0; i < 3; i++) {
      const turn = toQuat(
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), (i * 120 + 60) * MathUtils.DEG2RAD),
      );
      add(standLeg(), transform([0, 0, 0], turn));
    }
    add(
      lathe(
        [
          [b.tube.radius, b.hub.bottom],
          [b.hub.radius, b.hub.bottom + 0.008],
          [b.hub.radius, b.hub.top - 0.008],
          [b.tube.radius, b.hub.top],
        ],
        16,
      ),
    );
  } else {
    add(
      lathe(
        [
          [0.114, 0],
          [0.12, 0.004],
          [0.118, 0.012],
          [0.04, 0.02],
          [0.014, 0.034],
        ],
        32,
      ),
    );
  }
  const low = base === 'tripod' ? 0.045 : 0.02;
  const split = Math.max(low + 0.1, desk.height * b.tube.share);
  add(cylinder(b.tube.radius, b.tube.radius, split - low, 12), transform([0, low, 0]));
  add(cylinder(b.rod, b.rod, desk.height - 0.02 - split, 10), transform([0, split, 0]));
  const { radius, height } = b.collar;
  add(
    lathe(
      [
        [b.tube.radius, 0],
        [radius, 0.005],
        [radius, height - 0.008],
        [b.rod, height],
      ],
      14,
    ),
    transform([0, split - height + 0.008, 0]),
  );
  const side = toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2));
  add(
    lathe(
      [
        [0.004, 0],
        [0.004, 0.006],
        [b.knob.radius, 0.008],
        [b.knob.radius, 0.008 + b.knob.length - 0.003],
        [b.knob.radius * 0.7, 0.008 + b.knob.length],
      ],
      10,
    ),
    transform([radius - 0.002, split - height / 2 + 0.008, 0], side),
  );

  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -desk.tilt);
  const onDesk = (x: number, y: number, z: number, turn = new Quaternion()): Transform => {
    const place = new Vector3(x, y, z).applyQuaternion(tilt);
    return transform(
      [place.x, place.y + desk.height, place.z],
      toQuat(tilt.clone().multiply(turn)),
    );
  };
  const flat = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2);
  const { thick, corner, edge } = b.desk;
  const inner = 1 - (2 * edge) / desk.depth;
  add(
    plate(roundedRect(desk.width, desk.depth, corner, 4), [
      [inner, -thick / 2],
      [1, -thick / 2 + edge],
      [1, thick / 2 - edge],
      [inner, thick / 2],
    ]),
    onDesk(0, 0, 0, flat),
    SCENE_COLORS.standDesk,
  );
  const ledgeY = -desk.depth / 2 + b.ledge.thick / 2 + 0.004;
  add(
    bevelBox(desk.width - 2 * corner, b.ledge.thick, b.ledge.depth, 0.0018),
    onDesk(0, ledgeY, thick / 2 + b.ledge.depth / 2 - 0.001),
    SCENE_COLORS.standDesk,
  );
  add(
    bevelBox(desk.width - 2 * corner, b.ledge.lip + b.ledge.thick, 0.004, 0.0015),
    onDesk(0, ledgeY + b.ledge.lip / 2, thick / 2 + b.ledge.depth - 0.002),
    SCENE_COLORS.standEdge,
  );
  add(
    bevelBox(b.bracket.width, b.bracket.height, b.bracket.depth, 0.005),
    onDesk(0, -0.012, -thick / 2 - b.bracket.depth / 2 + 0.002),
  );
}

/** One leg of the tripod: a bent steel tube from the hub to a rubber foot, toward +z. */
function standLeg(): number[] {
  const { leg, foot, hub } = STAND_BUILD;
  const steps = 7;
  const rings = Array.from({ length: steps + 1 }, (_, i): Vec3[] => {
    const t = i / steps;
    // The tube leaves the hub flat, bends down, and ends flat on the floor.
    const y = foot + (leg.rise - foot) * (1 - t) * (1 - t) * (1 + 0.6 * t);
    const z = hub.radius * 0.6 + (leg.reach - hub.radius * 0.6) * t;
    const slope = Math.atan2(
      (leg.rise - foot) * (-2 * (1 - t) * (1 + 0.6 * t) + 0.6 * (1 - t) * (1 - t)),
      leg.reach,
    );
    return Array.from({ length: leg.segments }, (__, k): Vec3 => {
      const angle = (k / leg.segments) * 2 * Math.PI;
      const up = leg.radius * Math.sin(angle);
      return [leg.radius * Math.cos(angle), y + up * Math.cos(slope), z - up * Math.sin(slope)];
    });
  });
  const pad = lathe(
    [
      [foot * 0.8, 0],
      [foot, 0.003],
      [foot * 0.9, foot * 1.5],
      [0, foot * 1.9],
    ],
    10,
  );
  for (let i = 2; i < pad.length; i += 3) {
    pad[i] = (pad[i] ?? 0) + leg.reach - foot * 0.4;
  }
  return [...sweep(rings), ...pad];
}

/** Builds a music stand at the origin with its desk facing +z (design 4.5). */
export function buildMusicStand(deskHeight: number = MUSIC_STAND.deskHeight): MeshData {
  const s = MUSIC_STAND;
  const builder = new MeshBuilder();
  addMusicStand(builder, {
    height: deskHeight,
    width: s.deskWidth,
    depth: s.deskDepth,
    tilt: s.tilt,
  });
  const [a, b, c, d] = standSheetCorners(deskHeight);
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

/** Builds the harp stool centered over the origin (design 4.5). */
export function buildStool(seat: SeatHeights): MeshData {
  const { seatHeight } = seat;
  const width = seat.seatWidth ?? STOOL.seatSize;
  const depth = seat.seatDepth ?? STOOL.seatSize;
  // Keeps the back edge of a chair, so the front ends behind the knees and shins.
  const center = seat.seatDepth === undefined ? 0 : (CHAIR.seatDepth - depth) / 2;
  const builder = new MeshBuilder();
  addSeat(builder, { height: seatHeight, width, depth, center });
  const atX = width / 2 - CHAIR_LEG / 2;
  const atZ = depth / 2 - CHAIR_LEG / 2;
  for (const x of [-atX, atX]) {
    for (const z of [center - atZ, center + atZ]) {
      addLeg(builder, x, z, seatHeight - JOINERY.seat.thick);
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
