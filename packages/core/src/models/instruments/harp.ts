import { MathUtils, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { transform } from '../mesh.ts';
import type { Finish, Rgb } from '../mesh.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { box, flowing, lathe, plate, sweep } from '../primitives.ts';
import type { OutlinePoint, PlateLevel } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize } from './piece.ts';
import type { InstrumentModel, PedalTurn, StringLine } from './types.ts';

/** A point in the strings plane x = 0, in meters. */
type PlanePoint = readonly [y: number, z: number];

/**
 * In meters (design 4.6). The base stands on the floor at the origin, the player sits at +z, the
 * column stands at -z, and the strings lie in x = 0.
 */
export const HARP = {
  base: { z: [-0.42, 0.08], y: 0.04, width: 0.26, height: 0.08 },
  /**
   * With the crown at 1.3, the gap from the neck to the muzzle of the Tripo fawn is smaller than
   * at 1.25 (`pnpm pose-depth harpist --gaps`).
   */
  column: [
    [0.08, -0.38],
    [1.25, -0.38],
  ],
  soundbox: [
    [0.08, -0.29],
    [0.98, 0.3],
  ],
  /** The last point lies inside the top of the soundbox so the end of the neck sits on it. */
  neck: [
    [1.25, -0.38],
    [1.224, -0.3],
    [1.198, -0.215],
    [1.18, -0.125],
    [1.165, -0.035],
    [1.141, 0.05],
    [1.102, 0.135],
    [1.048, 0.215],
    [0.993, 0.285],
    [0.962, 0.315],
  ],
  strings: 47,
  /** C1 to G7. */
  keys: [24, 103],
} as const;

/**
 * The place of the harp at the deer player (design 4.6, `docs/reference/harp-technique.md` 2, 7.7).
 * With this place, no string goes into the body, each note target lies within 5 mm, and the arms
 * and the chest go at most 1.1 cm into the frame (`pnpm body-clip harpist --demo harp-test`).
 * Probes change it as `harpPlace`.
 */
export const HARP_PLACE = {
  /**
   * In head heights, to the right of the floor point. At -0.25 H, the top treble strings go 3 cm
   * into the chest and into the right upper arm, and the left hoof stands in the base.
   */
  side: -0.05,
  /** In meters at the scale 1. */
  lift: 0,
  /**
   * In meters at the scale 1. At 0.25 m, the right hoof goes 3.8 cm into the base in pedal moves.
   */
  front: 0.21,
  /**
   * The soundbox already leans 33° toward the player. At 3° on the 0.85 harp, the left paw goes
   * into the body and the right thigh into the soundbox.
   */
  tilt: -1.5 * MathUtils.DEG2RAD,
  /**
   * Around the vertical, so the column goes to the front left. At 46°, the top treble strings go
   * 2.3 cm into the chest in almost all samples. `pnpm body-clip` measures the closed parts of the
   * frame only, not the strings. At 61°, the left hoof stands in the base.
   */
  turn: 56 * MathUtils.DEG2RAD,
};

/** Design 4.6. */
const SOUNDBOX = {
  /** The distance of the soundboard from the axis, toward the strings. */
  board: 0.019,
  /**
   * The half width at the bottom and at the top. With 0.05 and depth 0.059 at the top, the chest
   * goes into the soundbox in most of the play. With this top, it stays out.
   */
  width: [0.14, 0.03],
  /** Above 1, the box narrows fast near the base and slowly near the top. */
  narrowing: 2,
  /** The depth of the back below the soundboard at the bottom and at the top. */
  depth: [0.12, 0.02],
  /** Along the axis, from 0 (bottom) to 1 (top). */
  rings: [0, 0.1, 0.2, 0.3, 0.41, 0.53, 0.65, 0.76, 0.88, 1],
  /** The staves of the round back. The middle stave has the holes. */
  staves: 15,
  strip: 0.006,
  stripWidth: 0.011,
  /** The place along the axis and the half length of each hole in the back. */
  holes: [
    [0.18, 0.045],
    [0.38, 0.04],
    [0.56, 0.033],
    [0.72, 0.026],
  ],
  holePoints: 24,
  /** The height of a hole over the back, in meters. */
  holeLift: 0.002,
} as const;

/** Design 4.6. */
const NECK = {
  /**
   * At the column and at the top of the soundbox. With height 0.065 and half thickness 0.024 at
   * the soundbox, the right upper arm goes into the neck in most of the play. With this end, it
   * goes deep into the neck only in rare samples.
   */
  height: [0.1, 0.04],
  /** The half thickness on x, at the column and at the soundbox. */
  thickness: [0.024, 0.009],
  plate: 0.03,
  /** The faces around the round top. */
  crown: 10,
} as const;

/** Profiles are (radius, height) in meters (design 4.6). */
const COLUMN = {
  foot: [
    [0.045, 0.08],
    [0.045, 0.11],
    [0.031, 0.15],
  ],
  /** The radius of the ridges and of the flutes. */
  shaft: [0.031, 0.0275],
  flutes: 12,
  /** The points on the hollow of each flute. */
  hollow: 4,
  /**
   * With its top at 1.395, the crown stood at the nose tip of the Tripo fawn in the side views. At
   * 1.272, it stands below the muzzle.
   */
  crown: [
    [0.031, 1.18],
    [0.045, 1.21],
    [0.054, 1.245],
    [0.042, 1.265],
    [0, 1.272],
  ],
  segments: 32,
} as const;

/** The outline of the base, counterclockwise seen from above. */
const BASE_OUTLINE: readonly OutlinePoint[] = [
  [0.09, 0.25],
  [0.13, 0.21],
  [0.13, -0.21],
  [0.09, -0.25],
  [-0.09, -0.25],
  [-0.13, -0.21],
  [-0.13, 0.21],
  [-0.09, 0.25],
];

const BASE_LEVELS: readonly PlateLevel[] = [
  [1, 0],
  [1, 0.064],
  [0.93, 0.08],
];

export type HarpPedal = 'D' | 'C' | 'B' | 'E' | 'F' | 'G' | 'A';

type PedalNotch = 'flat' | 'natural' | 'sharp';

/** In meters and degrees at the scale 1 (design 4.6). */
export const HARP_PEDALS = {
  order: ['D', 'C', 'B', 'E', 'F', 'G', 'A'],
  root: {
    D: [-0.13, 0],
    C: [-0.11, 0.06],
    B: [-0.06, 0.08],
    E: [0.03, 0.08],
    F: [0.075, 0.08],
    G: [0.11, 0.06],
    A: [0.13, 0],
  },
  /** The turn from +z toward +x, seen from above, in degrees. */
  heading: { D: -70, C: -45, B: -20, E: 10, F: 25, G: 45, A: 70 },
  y: 0.045,
  /** The length out of the base, seen from above. The root goes 1 cm into the base. */
  length: 0.05,
  /** The height of the end relative to `y`. No source gives the travel of a pedal. */
  notch: { flat: 0.006, natural: -0.012, sharp: -0.03 },
  /**
   * The share of the length of a pedal where the hoof presses it. At 0.75 on the 0.975 harp, the
   * right hoof goes deeper into the base in pedal moves than at 1.
   */
  foot: 1,
  /** The width and the thickness of a pedal. */
  bar: [0.014, 0.012],
} as const;

/**
 * Design 4.6. Each string is an open-ended three-sided prism so that it stays out of the frame
 * that the clearance probes read.
 */
const STRINGS = {
  /** The z of the bass string and of the treble string. */
  ends: [-0.295, 0.24],
  /** The radius of the bass string and of the treble string. */
  radius: [0.0026, 0.0014],
  /** The extra radius of a wound wire string. */
  wire: 0.0004,
  wires: 12,
  /** The first nylon string. The strings between the wires and it are gut. */
  nylon: 35,
  /** Two rings make one straight segment. The scene draws the swing separately (design 4.6). */
  rings: 2,
  /**
   * The largest swing of the bass string and of the treble string at the scale 1; strings between
   * take the geometric mean. The largest measured bass release is about 7 mm
   * (`docs/reference/harp-technique.md` 5). No source gives the treble.
   */
  swing: [0.007, 0.0015],
  /** The angle out of the plane of the strings. A measure gives 7° to 43°. */
  swingTilt: 25 * MathUtils.DEG2RAD,
  /** The short axis of the ellipse as a share of the long axis. No source gives it. */
  swingCross: 0.3,
} as const;

/**
 * The share of the string from the soundboard where the hands pluck (design 4.6). Harpists pluck
 * at one third to two fifths (`docs/reference/harp-technique.md` 7.3).
 */
const PLUCK = {
  share: 0.37,
} as const;

/** A sharp plays on the string of the natural below it. */
const DIATONIC_STEPS = [0, 0, 1, 1, 2, 3, 3, 4, 4, 5, 5, 6] as const;

/** Interpolates y along `line` (ordered by z), extending the end segments outside it. */
function heightOn(line: readonly PlanePoint[], z: number): number {
  for (let i = 0; i + 1 < line.length; i++) {
    const [y0, z0] = line[i] ?? [0, 0];
    const [y1, z1] = line[i + 1] ?? [0, 0];
    if (z <= z1 || i + 2 === line.length) {
      return y0 + ((y1 - y0) * (z - z0)) / (z1 - z0);
    }
  }
  return line[0]?.[0] ?? 0;
}

function soundboxAxis(): PlanePoint {
  const [[y0, z0], [y1, z1]] = HARP.soundbox;
  const length = Math.hypot(y1 - y0, z1 - z0);
  return [(y1 - y0) / length, (z1 - z0) / length];
}

/** Gives the unit direction from the soundbox axis toward the strings. */
function boardNormal(): PlanePoint {
  const [ay, az] = soundboxAxis();
  return [az, -ay];
}

/** Gives the height of the top of the center strip of the soundboard at `z`. */
function boardHeight(z: number): number {
  const [[y0, z0], [y1, z1]] = HARP.soundbox;
  const [ny, nz] = boardNormal();
  const offset = SOUNDBOX.board + SOUNDBOX.strip;
  const t = (z - z0 - offset * nz) / (z1 - z0);
  return y0 + t * (y1 - y0) + offset * ny;
}

function neckTangents(): PlanePoint[] {
  const points = HARP.neck;
  return points.map((_, i) => {
    const [y0, z0] = points[Math.max(i - 1, 0)] ?? [0, 0];
    const [y1, z1] = points[Math.min(i + 1, points.length - 1)] ?? [0, 0];
    const length = Math.hypot(y1 - y0, z1 - z0);
    return [(y1 - y0) / length, (z1 - z0) / length];
  });
}

function neckHeights(): number[] {
  return neckRamp(NECK.height);
}

function neckRamp(ends: readonly [first: number, last: number]): number[] {
  const [first, last] = ends;
  const count = HARP.neck.length;
  return HARP.neck.map((_, i) => first + ((last - first) * i) / (count - 1));
}

function neckBottom(): PlanePoint[] {
  const tangents = neckTangents();
  const heights = neckHeights();
  return HARP.neck.map(([y, z], i) => {
    const [ty, tz] = tangents[i] ?? [0, 1];
    const half = (heights[i] ?? 0) / 2;
    return [y - tz * half, z + ty * half];
  });
}

function stringZ(index: number): number {
  const [first, last] = STRINGS.ends;
  return first + ((last - first) * index) / (HARP.strings - 1);
}

function pluckPoint(index: number): Vec3 {
  const z = stringZ(index);
  const bottom = boardHeight(z);
  return [0, bottom + PLUCK.share * (heightOn(neckBottom(), z) - bottom), z];
}

/**
 * Returns the string index (0 to `HARP.strings - 1`) for a MIDI key, clamped to the harp range
 * (design 4.6).
 */
export function harpString(key: number): number {
  const k = Math.round(key);
  const step = (n: number): number => Math.floor(n / 12) * 7 + (DIATONIC_STEPS[n % 12] ?? 0);
  return Math.min(Math.max(step(k) - step(HARP.keys[0]), 0), HARP.strings - 1);
}

/** Returns the pluck point for a MIDI key in the harp axes, scaled toward the base. */
export function harpStringPosition(key: number, scale = 1): Vec3 {
  const [x, y, z] = pluckPoint(harpString(key));
  return [x * scale, y * scale, z * scale];
}

/** Flips any triangle in `corners` whose normal opposes `outward`. */
function facing(corners: readonly number[], outward: Vec3): number[] {
  const out: number[] = [];
  const side = new Vector3(...outward);
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  for (let t = 0; t + 8 < corners.length; t += 9) {
    a.fromArray(corners, t);
    b.fromArray(corners, t + 3);
    c.fromArray(corners, t + 6);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const order = normal.dot(side) < 0 ? [0, 6, 3] : [0, 3, 6];
    for (const k of order) {
      out.push(...corners.slice(t + k, t + k + 3));
    }
  }
  return out;
}

function fan(center: Vec3, loop: readonly Vec3[]): number[] {
  return loop.flatMap((corner, i) => [
    ...center,
    ...corner,
    ...(loop[(i + 1) % loop.length] ?? corner),
  ]);
}

/**
 * Gives a point of the soundbox in the harp axes, with `t` from 0 to 1 and `v` toward the strings.
 */
function soundboxPoint(t: number, x: number, v: number): Vec3 {
  const [[y0, z0], [y1, z1]] = HARP.soundbox;
  const [ny, nz] = boardNormal();
  return [x, y0 + t * (y1 - y0) + v * ny, z0 + t * (z1 - z0) + v * nz];
}

function soundboxSection(t: number): readonly [width: number, depth: number] {
  const [bottomWidth, topWidth] = SOUNDBOX.width;
  const [bottomDepth, topDepth] = SOUNDBOX.depth;
  const share = (1 - t) ** SOUNDBOX.narrowing;
  return [topWidth + (bottomWidth - topWidth) * share, topDepth + (bottomDepth - topDepth) * share];
}

function soundboxRing(t: number): Vec3[] {
  const [width, depth] = soundboxSection(t);
  const ring: Vec3[] = [];
  for (let k = SOUNDBOX.staves; k >= 0; k--) {
    const angle = (k / SOUNDBOX.staves) * Math.PI;
    ring.push(soundboxPoint(t, width * Math.cos(angle), SOUNDBOX.board - depth * Math.sin(angle)));
  }
  return ring;
}

function addSoundbox(piece: PieceBuilder): void {
  const colors = INSTRUMENT_COLORS;
  piece.add(sweep(SOUNDBOX.rings.map(soundboxRing)), colors.harpFrame, transform(), 'varnish');

  const [ny, nz] = boardNormal();
  const up: Vec3 = [0, ny, nz];
  const board: number[] = [];
  const strip: Vec3[][] = [];
  for (let j = 0; j + 1 < SOUNDBOX.rings.length; j++) {
    const t0 = SOUNDBOX.rings[j] ?? 0;
    const t1 = SOUNDBOX.rings[j + 1] ?? 1;
    const w0 = soundboxSection(t0)[0] * 0.92;
    const w1 = soundboxSection(t1)[0] * 0.92;
    const v = SOUNDBOX.board + 0.0015;
    board.push(
      ...soundboxPoint(t0, -w0, v),
      ...soundboxPoint(t0, w0, v),
      ...soundboxPoint(t1, w1, v),
      ...soundboxPoint(t0, -w0, v),
      ...soundboxPoint(t1, w1, v),
      ...soundboxPoint(t1, -w1, v),
    );
  }
  piece.add(facing(board, up), colors.harpBoard, transform(), 'varnish');

  const w = SOUNDBOX.stripWidth;
  const low = SOUNDBOX.board;
  const high = SOUNDBOX.board + SOUNDBOX.strip;
  for (const t of [0, 1]) {
    strip.push([
      soundboxPoint(t, w, low),
      soundboxPoint(t, w * 0.7, high),
      soundboxPoint(t, -w * 0.7, high),
      soundboxPoint(t, -w, low),
    ]);
  }
  piece.add(sweep(strip, false), colors.harpStrip, transform(), 'varnish');

  const back: Vec3 = [0, -ny, -nz];
  const [[y0, z0], [y1, z1]] = HARP.soundbox;
  const length = Math.hypot(y1 - y0, z1 - z0);
  for (const [t, half] of SOUNDBOX.holes) {
    const [width, depth] = soundboxSection(t);
    const across = width * Math.cos(0.4 * Math.PI) * 0.55;
    const loop: Vec3[] = [];
    for (let k = 0; k < SOUNDBOX.holePoints; k++) {
      const angle = (k / SOUNDBOX.holePoints) * 2 * Math.PI;
      const x = across * Math.sin(angle);
      const place = t + (half * Math.cos(angle)) / length;
      const [ringWidth, ringDepth] = soundboxSection(place);
      const arch = ringDepth * Math.sqrt(1 - (x / ringWidth) ** 2);
      loop.push(soundboxPoint(place, x, SOUNDBOX.board - arch - SOUNDBOX.holeLift));
    }
    const center = soundboxPoint(t, 0, SOUNDBOX.board - depth - SOUNDBOX.holeLift);
    piece.add(facing(fan(center, loop), back), colors.harpHole);
  }
}

function addColumn(piece: PieceBuilder): void {
  const [[bottom, z], [top]] = HARP.column;
  const gold = INSTRUMENT_COLORS.brass;
  const at = transform([0, 0, z]);
  piece.add(lathe(flowing(COLUMN.foot, 3), COLUMN.segments), gold, at, 'metal');
  piece.add(lathe(flowing(COLUMN.crown, 3), COLUMN.segments), gold, at, 'metal');

  const from = COLUMN.foot.at(-1)?.[1] ?? bottom;
  const to = COLUMN.crown[0]?.[1] ?? top;
  const [ridge, flute] = COLUMN.shaft;
  const ring = (y: number): Vec3[] =>
    Array.from({ length: COLUMN.flutes * COLUMN.hollow }, (_, i): Vec3 => {
      const angle = (i / (COLUMN.flutes * COLUMN.hollow)) * 2 * Math.PI;
      const r = ridge - (ridge - flute) * Math.sin(((i % COLUMN.hollow) / COLUMN.hollow) * Math.PI);
      return [r * Math.sin(angle), y, z + r * Math.cos(angle)];
    });
  piece.add(sweep([ring(from), ring(to)]), INSTRUMENT_COLORS.harpFrame, transform(), 'varnish');
}

function addNeck(piece: PieceBuilder): void {
  const tangents = neckTangents();
  const heights = neckHeights();
  const thickness = neckRamp(NECK.thickness);
  const rings = HARP.neck.map(([y, z], i): Vec3[] => {
    const [ty, tz] = tangents[i] ?? [0, 1];
    const h = heights[i] ?? 0;
    const tx = thickness[i] ?? 0;
    const at = (x: number, v: number): Vec3 => [x, y + tz * v, z - ty * v];
    return [
      at(tx * 0.8, -h / 2),
      at(tx, -h / 2 + 0.2 * tx),
      ...Array.from({ length: NECK.crown + 1 }, (_, k): Vec3 => {
        const angle = (k / NECK.crown) * Math.PI;
        return at(tx * Math.cos(angle), h * (0.2 + 0.3 * Math.sin(angle)));
      }),
      at(-tx, -h / 2 + 0.2 * tx),
      at(-tx * 0.8, -h / 2),
    ];
  });
  piece.add(sweep(rings), INSTRUMENT_COLORS.harpFrame, transform(), 'varnish');

  const [first, last] = STRINGS.ends;
  const over = HARP.neck.flatMap(([, z], i) => (z > first - 0.05 && z < last + 0.06 ? [i] : []));
  for (const side of [-1, 1]) {
    const edge = (i: number, v: number): Vec3 => {
      const x = side * ((thickness[i] ?? 0) + 0.0015);
      const [y, z] = HARP.neck[i] ?? [0, 0];
      const [ty, tz] = tangents[i] ?? [0, 1];
      const lowest = -(heights[i] ?? 0) / 2 + v;
      return [x, y + tz * lowest, z - ty * lowest];
    };
    const corners: number[] = [];
    for (let k = 0; k + 1 < over.length; k++) {
      const i = over[k] ?? 0;
      const j = over[k + 1] ?? 0;
      const a = edge(i, 0.004);
      const b = edge(j, 0.004);
      const c = edge(j, NECK.plate);
      const d = edge(i, NECK.plate);
      corners.push(...a, ...b, ...c, ...a, ...c, ...d);
    }
    piece.add(facing(corners, [side, 0, 0]), INSTRUMENT_COLORS.brass, transform(), 'metal');
  }
}

function harpPedalEnds(
  pedal: HarpPedal,
  notch: PedalNotch = 'natural',
  scale = 1,
): readonly [root: Vec3, end: Vec3] {
  const p = HARP_PEDALS;
  const [x, z] = p.root[pedal];
  const angle = p.heading[pedal] * MathUtils.DEG2RAD;
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);
  const inset = 0.01;
  return [
    [(x - dx * inset) * scale, p.y * scale, (z - dz * inset) * scale],
    [(x + dx * p.length) * scale, (p.y + p.notch[notch]) * scale, (z + dz * p.length) * scale],
  ];
}

/** Returns the point on top of the pedal where the hoof presses it, in the harp axes. */
export function harpPedalFoot(pedal: HarpPedal, notch: PedalNotch, scale: number): Vec3 {
  const [root, end] = harpPedalEnds(pedal, notch);
  const share = HARP_PEDALS.foot;
  const top = HARP_PEDALS.bar[1] / 2;
  return [
    (root[0] + (end[0] - root[0]) * share) * scale,
    (root[1] + (end[1] - root[1]) * share + top) * scale,
    (root[2] + (end[2] - root[2]) * share) * scale,
  ];
}

function addBase(piece: PieceBuilder): void {
  const { base } = HARP;
  const middle = (base.z[0] + base.z[1]) / 2;
  // The whole harp turns about x. Cut only the underside to the floor plane in harp axes.
  const corners = plate(BASE_OUTLINE, BASE_LEVELS);
  const slope = Math.tan(HARP_PLACE.tilt);
  for (let i = 1; i < corners.length; i += 3) {
    if (corners[i] === 0) {
      corners[i] = (middle + (corners[i + 1] ?? 0)) * slope;
    }
  }
  piece.add(
    corners,
    INSTRUMENT_COLORS.harpFrame,
    transform([0, base.y - base.height / 2, middle]),
    'varnish',
  );

  // Drop triangles 6 and 7 (the -y face of `box`) because the root is inside the base.
  const [width, depth] = HARP_PEDALS.bar;
  for (const [index, pedal] of HARP_PEDALS.order.entries()) {
    const [root, end] = harpPedalEnds(pedal);
    const along = new Vector3(...end).sub(new Vector3(...root));
    const bar = box(width, along.length(), depth);
    piece.pedal(
      index,
      [...bar.slice(0, 6 * 9), ...bar.slice(8 * 9)],
      INSTRUMENT_COLORS.brass,
      transform(
        toVec3(new Vector3(...root).addScaledVector(along, 0.5)),
        toQuat(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), along.normalize())),
      ),
    );
  }
}

/** Returns the pedal turns from the natural notch, in `HARP_PEDALS.order` (design 4.6). */
function pedalTurns(scale: number): PedalTurn[] {
  return HARP_PEDALS.order.map((pedal): PedalTurn => {
    const [root, natural] = harpPedalEnds(pedal, 'natural', scale);
    const along = new Vector3(...natural).sub(new Vector3(...root));
    const toward = (notch: PedalNotch): Vector3 =>
      new Vector3(...harpPedalEnds(pedal, notch, scale)[1]).sub(new Vector3(...root));
    const axis = new Vector3(0, 1, 0).cross(along).normalize();
    const signed = (to: Vector3): number =>
      Math.sign(new Vector3().crossVectors(along, to).dot(axis)) * along.angleTo(to);
    return {
      pivot: root,
      axis: toVec3(axis),
      sharp: signed(toward('sharp')),
      flat: signed(toward('flat')),
    };
  });
}

function stringLook(index: number): readonly [Rgb, Finish] {
  const colors = INSTRUMENT_COLORS;
  if (index < STRINGS.wires) {
    return [colors.harpWire, 'metal'];
  }
  if (index % 7 === 0) {
    return [colors.harpC, 'matte'];
  }
  if (index % 7 === 3) {
    return [colors.harpF, 'matte'];
  }
  return [index < STRINGS.nylon ? colors.harpGut : colors.harpNylon, 'matte'];
}

function addStrings(piece: PieceBuilder, scale: number): StringLine[] {
  const bottomLine = neckBottom();
  const [thick, thin] = STRINGS.radius;
  const lines: StringLine[] = [];
  for (let i = 0; i < HARP.strings; i++) {
    const z = stringZ(i);
    const from = boardHeight(z);
    const to = heightOn(bottomLine, z) + 0.004;
    const share = i / (HARP.strings - 1);
    const radius = thick + (thin - thick) * share + (i < STRINGS.wires ? STRINGS.wire : 0);
    const rings = Array.from({ length: STRINGS.rings }, (_, k): Vec3[] => {
      const y = from + ((to - from) * k) / (STRINGS.rings - 1);
      return [0, 1, 2].map((corner): Vec3 => {
        const angle = (corner / 3) * 2 * Math.PI;
        return [radius * Math.sin(angle), y, z + radius * Math.cos(angle)];
      });
    });
    const [color, finish] = stringLook(i);
    piece.string(i, sweep(rings, false), color, finish);
    const [bassSwing, trebleSwing] = STRINGS.swing;
    lines.push({
      bottom: [0, from * scale, z * scale],
      top: [0, to * scale, z * scale],
      radius: radius * scale,
      pluck: ((pluckPoint(i)[1] ?? from) - from) / (to - from),
      swing: bassSwing * (trebleSwing / bassSwing) ** share * scale,
    });
  }
  return lines;
}

/**
 * Builds the concert pedal harp (design 4.6). `scale` (`SpeciesParams.harpScale`) shrinks the harp
 * and its front distance toward the base on the floor.
 */
export function buildHarp(scale = 1): InstrumentModel {
  const piece = new PieceBuilder(scale);
  const scaled = (at: Vec3): Vec3 => [at[0] * scale, at[1] * scale, at[2] * scale];

  addBase(piece);
  addColumn(piece);
  addNeck(piece);
  addSoundbox(piece);
  const lines = addStrings(piece, scale);

  const instrument = piece.build(
    'instrument',
    hold(
      'floor',
      [HARP_PLACE.side, 0, 0],
      toQuat(
        new Quaternion()
          .setFromAxisAngle(new Vector3(0, 1, 0), HARP_PLACE.turn)
          .multiply(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), HARP_PLACE.tilt)),
      ),
      scaled([0, HARP_PLACE.lift, -HARP_PLACE.front]),
    ),
  );
  // The bind palms lie at E3 for the left hand and at B5 for the right hand.
  const bassHand = harpStringPosition(52, scale);
  const trebleHand = harpStringPosition(83, scale);
  return {
    id: 'harp',
    parent: 'root',
    pieces: [instrument],
    grips: {
      palmL: {
        bone: 'instrument',
        at: toVec3(new Vector3(...bassHand).add(new Vector3(-0.03, 0, 0))),
      },
      palmR: {
        bone: 'instrument',
        at: toVec3(new Vector3(...trebleHand).add(new Vector3(0.03, 0, 0))),
      },
      mouth: null,
      chin: null,
    },
    targets: [
      {
        kind: 'strings',
        bone: 'instrument',
        from: harpStringPosition(HARP.keys[0], scale),
        to: harpStringPosition(HARP.keys[1], scale),
        normal: [1, 0, 0],
        keys: HARP.keys,
      },
    ],
    size: pieceSize(instrument),
    strings: {
      lines,
      swing: [Math.sin(STRINGS.swingTilt), 0, Math.cos(STRINGS.swingTilt)],
      cross: STRINGS.swingCross,
    },
    pedalTurns: pedalTurns(scale),
  };
}
