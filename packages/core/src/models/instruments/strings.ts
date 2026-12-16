import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { IDENTITY, toQuat, toVec3 } from '../tuples.ts';
import { applyTransform, transform } from '../mesh.ts';
import type { Quat, Vec3 } from '../tuples.ts';
import type { Finish, Rgb, Transform } from '../mesh.ts';
import { box, cylinder, lathe, plate, prism, quad, sweep } from '../primitives.ts';
import type { OutlinePoint, PlateLevel, ProfilePoint } from '../primitives.ts';
import { DEFAULT_HEAD_HEIGHT } from '../species.ts';
import { PieceBuilder, hold, pieceSize, placeCorners } from './piece.ts';
import type { InstrumentModel, InstrumentPiece, PlayTarget } from './types.ts';

/**
 * The scale of the instrument models (design 4.6). The sizes of {@link VIOLIN} and {@link BOW} fit
 * a head height of 0.30 m.
 */
export const INSTRUMENT_SCALE = DEFAULT_HEAD_HEIGHT / 0.3;

/** In meters before {@link INSTRUMENT_SCALE} (design 4.6). */
export const VIOLIN = {
  length: 0.4,
  bodyLength: 0.24,
  bodyThickness: 0.04,
  /** From the tail end. */
  bridge: 0.095,
  /** Above the bottom of the body at the bridge. */
  stringHeight: 0.068,
  bowContact: 0.11,
  neckGrip: 0.27,
  nut: 0.335,
  fingerboardEnd: 0.17,
  stringsWidth: 0.0232,
} as const;

/** In meters before the scale. */
const STRING_SIZE = 0.0012;

/** In meters before {@link INSTRUMENT_SCALE}. */
export const BOW = {
  length: 0.45,
  grip: 0.03,
  hairGap: 0.012,
} as const;

/** The scale of each bowed string as a factor of the violin model (design 4.6). */
export const STRING_SCALES = {
  violin: INSTRUMENT_SCALE,
  viola: INSTRUMENT_SCALE * 1.15,
  cello: 1.2 / VIOLIN.length,
  contrabass: (1.6 * 1.2) / VIOLIN.length,
} as const;

/** In meters below the tail end (design 4.6). */
const CELLO_END_PIN = 0.2;

/**
 * In meters below the tail end at each size (design 4.6, `docs/reference/string-technique.md`
 * 2.8). The hippo has low shoulders under a large head: with 0.2 m, its left upper arm and forearm
 * go into the upper bout.
 */
const BASS_END_PIN = 0.05;

/**
 * Gives the default length of the end pin below the tail end, in meters (design 4.6). A smaller
 * cello gets a longer pin so the top of its body stays at the full-size height.
 */
function endPinLength(id: 'cello' | 'contrabass', scale: number): number {
  if (id === 'contrabass') {
    return BASS_END_PIN;
  }
  const body = VIOLIN.bodyLength * STRING_SCALES.cello;
  return CELLO_END_PIN + body * (1 - scale);
}

/**
 * The scale of the bow of the cello and the contrabass, as a factor of the bow model (design 4.6).
 */
const LOW_BOW_SCALE = INSTRUMENT_SCALE * 1.1;

/** Design 4.6. */
const CHIN_HOLD = {
  /** In head heights from the head center. */
  offsetH: [-0.1, -0.6, -0.3],
  yaw: 70 * MathUtils.DEG2RAD,
  pitch: 8 * MathUtils.DEG2RAD,
  roll: 50 * MathUtils.DEG2RAD,
} as const;

/**
 * Design 4.6. The end pin tip stands at `offsetH` (in head heights) plus `offset` (in meters) from
 * the floor under the seat.
 */
const UPRIGHT_HOLDS = {
  cello: {
    offsetH: [0, 0, -0.42],
    offset: [0.085, 0, -0.44],
    // Back 25° to the chest, then 25° to the left, so that the neck passes the left of the head.
    axis: [
      -Math.cos(25 * MathUtils.DEG2RAD) * Math.sin(25 * MathUtils.DEG2RAD),
      Math.cos(25 * MathUtils.DEG2RAD) ** 2,
      Math.sin(25 * MathUtils.DEG2RAD),
    ],
    front: [0.35, 0, -1],
  },
  contrabass: {
    offsetH: [-0.2, 0, -0.5],
    offset: [0.03, 0, -0.25],
    axis: [-0.265, 1, 0.225],
    front: [0.55, 0, -1],
  },
} as const satisfies Readonly<
  Record<'cello' | 'contrabass', Readonly<Record<'offsetH' | 'offset' | 'axis' | 'front', Vec3>>>
>;

/** The control points of the -z half from the neck (+x) to the tail (-x). */
interface BodyOutline {
  readonly half: readonly OutlinePoint[];
  /**
   * The indices of the corner tips and C-bout starts. Segments between consecutive sharp indices
   * stay straight.
   */
  readonly sharp: readonly number[];
}

/**
 * Each corner has a tip and an inner point on the line to the center, so that the outline stays
 * star-shaped for the fan caps. The curve stays inside the earlier straight outline except at most
 * 0.9 mm at each end, so no player part goes deeper into the body.
 */
const VIOLIN_OUTLINE: BodyOutline = {
  half: [
    [0.12, 0],
    [0.1138, -0.0216],
    [0.0958, -0.044],
    [0.066, -0.055],
    [0.0443, -0.0512],
    [0.032, -0.0475],
    [0.0278, -0.0413],
    [0.01, -0.0364],
    [-0.0135, -0.0434],
    [-0.016, -0.0515],
    [-0.0343, -0.0608],
    [-0.0606, -0.0664],
    [-0.0897, -0.0604],
    [-0.1077, -0.0384],
    [-0.12, 0],
  ],
  sharp: [5, 6, 8, 9],
};

const OUTLINE_POINTS = { violin: 40, cello: 64, contrabass: 64 } as const satisfies Record<
  StringForm,
  number
>;

/** Gives a point of a centripetal Catmull-Rom curve between `b` and `c`, with `t` from 0 to 1. */
function catmullRom(
  a: OutlinePoint,
  b: OutlinePoint,
  c: OutlinePoint,
  d: OutlinePoint,
  t: number,
): OutlinePoint {
  const knot = (p: OutlinePoint, q: OutlinePoint): number =>
    Math.max(1e-9, Math.hypot(q[0] - p[0], q[1] - p[1]) ** 0.5);
  const t1 = knot(a, b);
  const t2 = t1 + knot(b, c);
  const t3 = t2 + knot(c, d);
  const u = t1 + t * (t2 - t1);
  const mix = (p: OutlinePoint, q: OutlinePoint, from: number, to: number): OutlinePoint => {
    const w = (u - from) / (to - from);
    return [p[0] + w * (q[0] - p[0]), p[1] + w * (q[1] - p[1])];
  };
  const a1 = mix(a, b, 0, t1);
  const a2 = mix(b, c, t1, t2);
  const a3 = mix(c, d, t2, t3);
  const b1 = mix(a1, a2, 0, t2);
  const b2 = mix(a2, a3, t1, t3);
  return mix(b1, b2, t1, t2);
}

/**
 * Smooths a half outline with Catmull-Rom segments between sharp indices, with `count` points in
 * the full outline.
 */
function smoothHalf(outline: BodyOutline, count: number): OutlinePoint[] {
  const { half, sharp } = outline;
  const last = half.length - 1;
  const point = (i: number): OutlinePoint => half[i] ?? [0, 0];
  const length = (i: number): number => {
    const [x0, z0] = point(i);
    const [x1, z1] = point(i + 1);
    return Math.hypot(x1 - x0, z1 - z0);
  };
  const breaks = [0, ...sharp, last];
  const straight = (i: number): boolean => sharp.includes(i) && sharp.includes(i + 1);
  let total = 0;
  for (let i = 0; i < last; i++) {
    total += straight(i) ? 0 : length(i);
  }
  const corners = sharp.length / 2;
  const steps = count / 2 - corners;
  let done = 0;
  let share = 0;
  const partsOf = (i: number): number => {
    if (straight(i)) {
      return 1;
    }
    share += length(i);
    const parts = Math.max(1, Math.round((steps * share) / total) - done);
    done += parts;
    return parts;
  };
  const out: OutlinePoint[] = [point(0)];
  for (let k = 0; k + 1 < breaks.length; k++) {
    const from = breaks[k] ?? 0;
    const to = breaks[k + 1] ?? 0;
    // Mirror over the axis at the ends so the two halves meet smoothly. Extend straight at corners.
    const before = (i: number): OutlinePoint => {
      if (i > from) {
        return point(i - 1);
      }
      const [x, z] = point(i + 1);
      const [px, pz] = point(i);
      return i === 0 ? [x, -z] : [2 * px - x, 2 * pz - z];
    };
    const after = (i: number): OutlinePoint => {
      if (i < to) {
        return point(i + 1);
      }
      const [x, z] = point(i - 1);
      const [px, pz] = point(i);
      return i === last ? [x, -z] : [2 * px - x, 2 * pz - z];
    };
    for (let i = from; i < to; i++) {
      const parts = partsOf(i);
      for (let s = 1; s <= parts; s++) {
        out.push(
          s === parts
            ? point(i + 1)
            : catmullRom(before(i), point(i), point(i + 1), after(i + 1), s / parts),
        );
      }
    }
  }
  return out;
}

interface BodyLevel {
  readonly scale: number;
  /** As a share of the body thickness. */
  readonly y: number;
  /** The color of the band from the level below to this level. */
  readonly band: 'top' | 'edge';
}

const TOP_LEVELS: readonly BodyLevel[] = [
  { scale: 1, y: 0.8, band: 'edge' },
  { scale: 0.94, y: 0.843, band: 'edge' },
  { scale: 0.84, y: 0.893, band: 'top' },
  { scale: 0.72, y: 0.946, band: 'top' },
  { scale: 0.58, y: 0.976, band: 'top' },
  { scale: 0.42, y: 1, band: 'top' },
];

const CELLO_LEVELS: readonly BodyLevel[] = [
  { scale: 0.6, y: 0, band: 'top' },
  { scale: 0.8, y: 0.03, band: 'top' },
  { scale: 0.92, y: 0.08, band: 'top' },
  { scale: 1, y: 0.13, band: 'top' },
  { scale: 0.965, y: 0.17, band: 'edge' },
  { scale: 0.965, y: 0.76, band: 'top' },
  ...TOP_LEVELS,
];

const VIOLIN_LEVELS: readonly BodyLevel[] = [
  { scale: 0.6, y: 0, band: 'top' },
  { scale: 0.8, y: 0.06, band: 'top' },
  { scale: 0.92, y: 0.13, band: 'top' },
  { scale: 1, y: 0.19, band: 'top' },
  { scale: 0.965, y: 0.24, band: 'edge' },
  { scale: 0.965, y: 0.76, band: 'top' },
  ...TOP_LEVELS,
];

/**
 * Tilts the body of the violin and the viola against the strings so the strings and the grips keep
 * their places while the bridge is 33 mm high and the neck stands 9 mm over the top edge. With the
 * body parallel to the strings, the bridge was 41 mm high and the neck stood 35 mm over the edge.
 */
const NECK_SET = {
  /** The rise of the body for each meter along the violin: 4.6°. */
  slope: 0.08,
  /** The x along the violin where the body keeps its height, under the chin rest. */
  pivot: 0.0234,
  heelEnd: 0.267,
} as const;

function tiltRise(form: StringForm, x: number): number {
  return form === 'violin' ? (x - NECK_SET.pivot) * NECK_SET.slope : 0;
}

function tiltCorners(corners: readonly number[], form: StringForm, offset = 0): number[] {
  const out = [...corners];
  for (let i = 0; i + 2 < out.length; i += 3) {
    out[i + 1] = (out[i + 1] ?? 0) + tiltRise(form, (out[i] ?? 0) + offset);
  }
  return out;
}

const BASS_OUTLINE: BodyOutline = {
  half: [
    [0.12, 0],
    [0.1157, -0.0119],
    [0.0993, -0.0298],
    [0.079, -0.0455],
    [0.0558, -0.0534],
    [0.026, -0.049],
    [0.0227, -0.0428],
    [0.006, -0.0392],
    [-0.0138, -0.0443],
    [-0.016, -0.0515],
    [-0.0342, -0.0616],
    [-0.0605, -0.0674],
    [-0.0897, -0.0614],
    [-0.1077, -0.0385],
    [-0.12, 0],
  ],
  sharp: [5, 6, 8, 9],
};

const BASS_LEVELS: readonly BodyLevel[] = [
  { scale: 0.93, y: 0, band: 'top' },
  { scale: 0.968, y: 0.02, band: 'top' },
  { scale: 1, y: 0.05, band: 'top' },
  { scale: 0.965, y: 0.09, band: 'edge' },
  { scale: 0.965, y: 0.76, band: 'top' },
  ...TOP_LEVELS,
];

/** As a share of the body thickness. */
const RIB_TOP = 0.76;

/**
 * The upper break of the flat back of the contrabass, from `from` (measured from the body center).
 * Starting at 0.06 left a smooth outline point 1.3 mm under the earlier straight back and put the
 * left paw of the hippo deeper in the lift.
 */
const BASS_BREAK = { from: 0.058, slope: 0.27 } as const;

function backRise(form: StringForm, x: number): number {
  return form === 'contrabass' ? Math.max(0, x - BASS_BREAK.from) * BASS_BREAK.slope : 0;
}

/** Moves the back corners up by {@link backRise}, tapering to 0 at `ribTop`. */
function breakBack(corners: readonly number[], form: StringForm, ribTop: number): number[] {
  const out = [...corners];
  for (let i = 0; i + 2 < out.length; i += 3) {
    const x = out[i] ?? 0;
    const y = out[i + 1] ?? 0;
    if (y < ribTop) {
      out[i + 1] = y + backRise(form, x) * (1 - y / ribTop);
    }
  }
  return out;
}

/** Mirrors a -z half outline into a closed outline, counterclockwise seen from +y. */
function mirrorOutline(half: readonly OutlinePoint[]): OutlinePoint[] {
  return [
    ...half,
    ...half
      .slice(1, -1)
      .toReversed()
      .map(([x, z]): OutlinePoint => [x, -z]),
  ];
}

interface BodyBands {
  readonly top: number[];
  readonly edge: number[];
}

function bodyBands(
  outline: readonly OutlinePoint[],
  levels: readonly BodyLevel[],
  thickness: number,
): BodyBands {
  const top: number[] = [];
  const edge: number[] = [];
  const at = (level: BodyLevel, i: number): Vec3 => {
    const [x, z] = outline[i % outline.length] ?? [0, 0];
    return [x * level.scale, level.y * thickness, z * level.scale];
  };
  for (let j = 1; j < levels.length; j++) {
    const lower = levels[j - 1];
    const upper = levels[j];
    if (!lower || !upper) {
      continue;
    }
    const out = upper.band === 'top' ? top : edge;
    for (let i = 0; i < outline.length; i++) {
      out.push(...quad(at(lower, i), at(lower, i + 1), at(upper, i + 1), at(upper, i)));
    }
  }
  const back = levels[0];
  const arch = levels.at(-1);
  for (let i = 0; i < outline.length; i++) {
    if (back) {
      top.push(0, back.y * thickness, 0, ...at(back, i + 1), ...at(back, i));
    }
    if (arch) {
      top.push(0, arch.y * thickness, 0, ...at(arch, i), ...at(arch, i + 1));
    }
  }
  return { top, edge };
}

/**
 * In meters in the violin axes. The cello and the contrabass keep the lower board height, because
 * a top 4 mm higher put the left paw of the hippo deeper.
 */
export const FINGERBOARD = {
  nutWidth: 0.0165,
  endWidth: 0.0285,
  nutTop: 0.0605,
  endTop: 0.06,
  nutUnder: 0.0555,
  endUnder: 0.052,
  /**
   * As (at the end, at the nut). With the lower cello board, the strings stood 11 mm over the
   * board and the nut read as a tall black post.
   */
  violin: {
    top: [0.0644, 0.0666],
    under: [0.0578, 0.062],
    bassDrop: [0.0038, 0.0018],
  },
  /**
   * The underside width as a share of the top width. With the cello sides, the violin underside
   * read as a gap.
   */
  sides: { violin: 0.96, cello: 0.72, contrabass: 0.72 },
  crown: 0.0018,
  nutLength: 0.0035,
} as const;

/**
 * From the heel inside the body to the nut. With a bottom near the back, the neck read as a tall
 * plank under the paw in the close shots.
 */
const NECK_RINGS: readonly (readonly [x: number, halfWidth: number, bottom: number])[] = [
  [0.232, 0.0105, 0.003],
  [0.243, 0.0105, 0.01],
  [0.252, 0.0101, 0.024],
  [0.259, 0.0098, 0.036],
  [0.267, 0.0095, 0.0435],
  [0.278, 0.0093, 0.0458],
  [VIOLIN.nut, 0.008, 0.0478],
];

/**
 * The x range over which the violin neck rises with its higher board while the heel keeps its
 * curve.
 */
const NECK_LIFT = { from: 0.252, to: 0.278 } as const;

function alongBoard(x: number, atEnd: number, atNut: number): number {
  const share = (x - VIOLIN.fingerboardEnd) / (VIOLIN.nut - VIOLIN.fingerboardEnd);
  return atEnd + share * (atNut - atEnd);
}

function boardUnder(x: number, form: StringForm): number {
  const f = FINGERBOARD;
  return form === 'violin'
    ? alongBoard(x, ...f.violin.under)
    : alongBoard(x, f.endUnder, f.nutUnder);
}

function boardTop(x: number, form: StringForm): number {
  const f = FINGERBOARD;
  return form === 'violin' ? alongBoard(x, ...f.violin.top) : alongBoard(x, f.endTop, f.nutTop);
}

function boardRing(x: number, form: StringForm): Vec3[] {
  const f = FINGERBOARD;
  const half = alongBoard(x, f.endWidth, f.nutWidth) / 2;
  const top = boardTop(x, form);
  const under = boardUnder(x, form);
  const side = f.sides[form];
  const bassDrop = form === 'violin' ? alongBoard(x, ...f.violin.bassDrop) : f.crown;
  return [
    [x, under, -side * half],
    [x, top - bassDrop, -half],
    [x, top, 0],
    [x, top - f.crown, half],
    [x, under, side * half],
  ];
}

function neckRing([x, half, low]: (typeof NECK_RINGS)[number], form: StringForm): Vec3[] {
  const [heelStart = 0] = NECK_RINGS[0] ?? [];
  const heel = Math.min(1, Math.max(0, (NECK_SET.heelEnd - x) / (NECK_SET.heelEnd - heelStart)));
  const lift = Math.min(1, Math.max(0, (x - NECK_LIFT.from) / (NECK_LIFT.to - NECK_LIFT.from)));
  const boardRise = boardTop(x, form) - boardTop(x, 'cello');
  const bottom = Math.max(
    low + heel * tiltRise(form, x) + lift * boardRise,
    backRise(form, x - VIOLIN.bodyLength / 2) + 0.002,
  );
  const top = boardUnder(x, form) + 0.0003;
  const middle = bottom + 0.55 * (top - bottom);
  const board =
    (0.99 * FINGERBOARD.sides.violin * alongBoard(x, FINGERBOARD.endWidth, FINGERBOARD.nutWidth)) /
    2;
  const edge = form === 'violin' ? board : 0.85 * half;
  return [
    [x, bottom, -0.55 * half],
    [x, middle, -half],
    [x, top, -edge],
    [x, top, edge],
    [x, middle, half],
    [x, bottom, 0.55 * half],
  ];
}

/** In meters and degrees in the violin axes. */
const SCROLL = {
  pegboxEnd: 0.375,
  /** The half width, the bottom, and the top at the nut. */
  nutRing: [0.0095, 0.041, 0.0595],
  /** The half width, the bottom, and the top at the throat. */
  throatRing: [0.0085, 0.034, 0.058],
  center: [0.386, 0.0466],
  /** From +x toward +y. */
  fromDeg: -135,
  toDeg: 405,
  steps: 18,
  radius: 0.015,
  eyeShare: 0.28,
  /** As a share of the turn radius. */
  thickness: 0.46,
  halfWidth: 0.0105,
  eyeHalfWidth: 0.006,
  coreRadius: 0.0105,
  coreHalfWidth: 0.0045,
} as const;

const PEGS: readonly (readonly [x: number, side: 1 | -1])[] = [
  [0.342, 1],
  [0.3495, -1],
  [0.357, 1],
  [0.3645, -1],
];

/**
 * From the far end of the shaft to the tip of the head. With half of these sizes, the pegs read
 * as flat buttons on the pegbox in the close shots.
 */
const PEG_PROFILE: readonly ProfilePoint[] = [
  [0.0012, 0],
  [0.0016, 0.0205],
  [0.0027, 0.0208],
  [0.0027, 0.0225],
  [0.0017, 0.0232],
  [0.0017, 0.0262],
  [0.0042, 0.0285],
  [0.0062, 0.0325],
  [0.0055, 0.0365],
  [0, 0.04],
];

const PEG_SEGMENTS = 6;

/** The scale of a peg head across its wide faces. */
const PEG_FLAT = 0.45;

/** In meters in the violin axes, for the contrabass. */
const MACHINES = {
  /** The center x, the length, the height, and the thickness. */
  plate: [0.354, 0.03, 0.016, 0.0012],
  /**
   * The key x positions on the -z side and on the +z side, staggered so the rollers do not touch.
   */
  keys: [
    [0.343, 0.357],
    [0.35, 0.364],
  ],
  keyDirection: [0, -0.8, 0.6],
  profile: [
    [0.001, 0],
    [0.001, 0.0058],
    [0.0022, 0.0066],
    [0.0042, 0.0085],
    [0.0047, 0.0105],
    [0.0036, 0.0125],
    [0, 0.0135],
  ] satisfies readonly ProfilePoint[],
  roller: 0.0016,
} as const;

function scrollSpiral(): number[] {
  const sc = SCROLL;
  const rings: Vec3[][] = [];
  for (let k = 0; k <= sc.steps; k++) {
    const t = k / sc.steps;
    const angle = (sc.fromDeg + t * (sc.toDeg - sc.fromDeg)) * MathUtils.DEG2RAD;
    const radius = sc.radius * sc.eyeShare ** t;
    const inner = radius * (1 - sc.thickness / 2);
    const outer = radius * (1 + sc.thickness / 2);
    const half = sc.halfWidth + t * (sc.eyeHalfWidth - sc.halfWidth);
    const at = (r: number, z: number): Vec3 => [
      sc.center[0] + r * Math.cos(angle),
      sc.center[1] + r * Math.sin(angle),
      z,
    ];
    rings.push([at(inner, -half), at(inner, half), at(outer, half), at(outer, -half)]);
  }
  return sweep(rings);
}

/** In meters in the violin axes. */
const PEGBOX = {
  wall: 0.0022,
  floor: 0.005,
  ends: [0.0012, 0.002],
  /** Kept non-zero so each end ring keeps eight distinct corners. */
  endDepth: 0.0004,
} as const;

function pegboxRing(
  x: number,
  [half, bottom, top]: readonly [number, number, number],
  floor: number,
): Vec3[] {
  const inner = half - PEGBOX.wall;
  return [
    [x, bottom, -half],
    [x, top, -half],
    [x, top, -inner],
    [x, floor, -inner],
    [x, floor, inner],
    [x, top, inner],
    [x, top, half],
    [x, bottom, half],
  ];
}

interface PegboxFaces {
  readonly wood: number[];
  readonly dark: number[];
}

function pegbox(from: number): PegboxFaces {
  const sc = SCROLL;
  const to = sc.pegboxEnd;
  const at = (x: number): [number, number, number] => {
    const t = (x - from) / (to - from);
    const mix = (k: 0 | 1 | 2): number => sc.nutRing[k] + t * (sc.throatRing[k] - sc.nutRing[k]);
    return [mix(0), mix(1), mix(2)];
  };
  const [nutEnd, throatEnd] = PEGBOX.ends;
  const rings = [
    [from, true],
    [from + nutEnd, false],
    [to - throatEnd, false],
    [to, true],
  ].map(([x, closed]) => {
    const ring = at(Number(x));
    const floor = closed ? ring[2] - PEGBOX.endDepth : ring[1] + PEGBOX.floor;
    return pegboxRing(Number(x), ring, floor);
  });
  const wood: number[] = [];
  const dark: number[] = [];
  const corner = (ring: number, i: number): Vec3 => rings[ring]?.[i % 8] ?? [0, 0, 0];
  for (let j = 0; j + 1 < rings.length; j++) {
    for (let i = 0; i < 8; i++) {
      const out = i >= 2 && i <= 4 ? dark : wood;
      out.push(...quad(corner(j, i), corner(j, i + 1), corner(j + 1, i + 1), corner(j + 1, i)));
    }
  }
  const last = rings.length - 1;
  const ends: readonly (readonly [number, number, number, number])[] = [
    [0, 1, 2, 3],
    [0, 3, 4, 7],
    [7, 4, 5, 6],
  ];
  for (const [a, b, c, d] of ends) {
    wood.push(...quad(corner(0, d), corner(0, c), corner(0, b), corner(0, a)));
    wood.push(...quad(corner(last, a), corner(last, b), corner(last, c), corner(last, d)));
  }
  return { wood, dark };
}

/** Heights are before {@link NECK_SET}. */
const TAILPIECE: readonly (readonly [x: number, width: number, under: number, thick: number])[] = [
  [0.001, 0.011, 0.0345, 0.004],
  [0.014, 0.014, 0.0366, 0.0042],
  [0.03, 0.0192, 0.0392, 0.0046],
  [0.05, 0.026, 0.0425, 0.005],
  [0.058, 0.0236, 0.0431, 0.0048],
  [0.063, 0.019, 0.0435, 0.0045],
];

function tailRing([x, width, under, thick]: (typeof TAILPIECE)[number]): Vec3[] {
  const half = width / 2;
  return [
    [x, under, -half],
    [x, under + 0.55 * thick, -half],
    [x, under + 0.85 * thick, -0.75 * half],
    [x, under + thick, -0.35 * half],
    [x, under + thick, 0.35 * half],
    [x, under + 0.85 * thick, 0.75 * half],
    [x, under + 0.55 * thick, half],
    [x, under, half],
  ];
}

/**
 * In meters in the violin axes. The violin and the viola omit the outer tailgut, which lies at the
 * neck.
 */
const TAIL_END = {
  /** The start x, the end x, the height above the edge, and the width. */
  saddle: [0.0005, 0.0035, 0.0016, 0.017],
  /** As a share of the body thickness. */
  edge: 0.8,
  /** The half spacing and the half size of the two strands of the tailgut. */
  gut: [0.0028, 0.0007],
} as const;

const FINE_TUNERS = {
  x: 0.0545,
  profile: [
    [0.0011, -0.0008],
    [0.0011, 0.0018],
    [0.0016, 0.002],
    [0.0016, 0.0031],
    [0.0009, 0.0035],
    [0, 0.0036],
  ] satisfies readonly ProfilePoint[],
} as const;

/** Across the violin and above the feet, clockwise seen from the tail end. */
const BRIDGE_OUTLINE: readonly OutlinePoint[] = [
  [-0.0145, 0],
  [-0.0085, 0],
  [0, 0.0055],
  [0.0085, 0],
  [0.0145, 0],
  [0.0105, 0.0095],
  [0.0122, 0.0175],
  [0.0118, 0.0252],
  [0, 0.0268],
  [-0.0118, 0.0252],
  [-0.0122, 0.0175],
  [-0.0105, 0.0095],
];

/** `feet` is before {@link NECK_SET}. */
const BRIDGE = {
  feet: 0.04,
  thickness: 0.0025,
  center: 0.013,
} as const;

/**
 * In meters in the violin axes, on the G-string side (-z) (`docs/reference/string-technique.md`
 * 1.10).
 */
const CHIN_REST = {
  /** Counterclockwise seen from +y: x, z, and crest height. */
  outline: [
    [0.034, -0.03, 0.0515],
    [0.037, -0.042, 0.0535],
    [0.03, -0.053, 0.0555],
    [0.021, -0.049, 0.0555],
    [0.013, -0.0375, 0.055],
    [0.0075, -0.0235, 0.0535],
    [0.006, -0.011, 0.052],
    [0.012, -0.007, 0.0505],
    [0.025, -0.0095, 0.0505],
    [0.032, -0.019, 0.0505],
  ],
  dish: [0.0195, 0.0495, -0.029],
  /** The scale of the outline and the drop below the crest. */
  rings: [
    [0.3, 0.009],
    [0.92, 0.0055],
    [1, 0.0015],
  ],
  /** The height is before {@link NECK_SET}. */
  foot: [0.01, 0.0325, -0.026],
  crest: 0.82,
  /**
   * The barrels stay off the middle of the tail end so the rest pose beside the thigh does not push
   * them into the body (design 5.2).
   */
  barrels: [
    [0.0098, -0.03],
    [0.0135, -0.04],
  ],
  /** The radius, the bottom, and the top. */
  barrel: [0.0012, 0.0065, 0.049],
} as const;

function chinRestCup(): number[] {
  const [footX, footY, footZ] = CHIN_REST.foot;
  const footPoint: Vec3 = [footX, footY + tiltRise('violin', footX), footZ];
  const c = CHIN_REST;
  const [dx, , dz] = c.dish;
  const ring = (scale: number, height: (crest: number) => number): Vec3[] =>
    c.outline.map(([x, z, crest]): Vec3 => [
      dx + (x - dx) * scale,
      height(crest),
      dz + (z - dz) * scale,
    ]);
  const rings = [
    ...c.rings.map(([scale, drop]) => ring(scale, (crest) => crest - drop)),
    ring(c.crest, (crest) => crest),
  ];
  const corners = sweep(rings, false);
  const foot = rings[0] ?? [];
  const rim = rings.at(-1) ?? [];
  for (let i = 0; i < c.outline.length; i++) {
    const k = (i + 1) % c.outline.length;
    corners.push(...footPoint, ...(foot[k] ?? footPoint), ...(foot[i] ?? footPoint));
    corners.push(...c.dish, ...(rim[i] ?? c.dish), ...(rim[k] ?? c.dish));
  }
  return corners;
}

/** In meters in the violin axes (`docs/reference/string-technique.md` 1.10). */
const SHOULDER_REST = {
  along: 0.07,
  depth: 0.0035,
  /**
   * The outer face points as (z, y, width along x) before {@link NECK_SET}. With 43% longer feet,
   * each foot read as a black spike out of the side of the body in a side view.
   */
  line: [
    [-0.0635, 0.0092, 0.009],
    [-0.0635, 0.0019, 0.009],
    [0, -0.0074, 0.02],
    [0.0635, -0.0058, 0.009],
    [0.0635, 0.0092, 0.009],
  ],
} as const;

function shoulderRest(): number[] {
  const r = SHOULDER_REST;
  const line = r.line.map(([z, y]) => new Vector3(0, y, z));
  const inside = new Vector3(0, r.line[0][1], 0);
  const normals = line.slice(1).map((p, i) => {
    const step = p.clone().sub(line[i] ?? p);
    const normal = new Vector3(0, -step.z, step.y).normalize();
    return normal.dot(inside.clone().sub(p)) < 0 ? normal.negate() : normal;
  });
  const rings = line.map((p, i): Vec3[] => {
    const normal = (normals[i - 1] ?? new Vector3())
      .clone()
      .add(normals[i] ?? new Vector3())
      .normalize();
    const ridge = p.clone().addScaledVector(normal, r.depth);
    const half = (r.line[i]?.[2] ?? 0) / 2;
    return [
      [r.along - half, p.y, p.z],
      [r.along + half, p.y, p.z],
      [r.along, ridge.y, ridge.z],
    ];
  });
  return sweep(rings);
}

/**
 * In meters in the violin axes. Drops are below `VIOLIN.stringHeight` for the outer and inner
 * strings.
 */
const STRINGS = {
  tailSpan: 0.015,
  nutSpan: 0.0115,
  tailEnd: [0.058, 0.0478],
  bridgeDrop: [0.0014, 0.0005],
  nutDrop: [0.0006, 0.0002],
} as const;

/** In half string sizes across the string and up. */
const STRING_SECTIONS = {
  square: [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ],
  triangle: [
    [-1, 0.577],
    [1, 0.577],
    [0, -1.155],
  ],
} as const;

/** The violin strings use a triangle section to save 16 triangles of its budget (design 4.6). */
const STRING_SECTION = {
  violin: 'triangle',
  cello: 'square',
  contrabass: 'square',
} as const satisfies Record<StringForm, keyof typeof STRING_SECTIONS>;

function strand(from: Vec3, to: Vec3, section: readonly (readonly [number, number])[]): number[] {
  const along = new Vector3(...to).sub(new Vector3(...from)).normalize();
  const side = new Vector3().crossVectors(along, new Vector3(0, 1, 0)).normalize();
  const up = new Vector3().crossVectors(side, along);
  const half = STRING_SIZE / 2;
  const ring = (p: Vec3): Vec3[] =>
    section.map(([a, b]) =>
      toVec3(new Vector3(...p).addScaledVector(side, a * half).addScaledVector(up, b * half)),
    );
  return sweep([ring(from), ring(to)], false);
}

/** In meters in the violin axes, for the +z side. */
const F_HOLE = {
  /** Each entry is (x, z, width). */
  stem: [
    [0.122, 0.0145, 0.0012],
    [0.115, 0.0152, 0.0022],
    [0.104, 0.0195, 0.0034],
    [0.092, 0.0262, 0.0034],
    [0.082, 0.0298, 0.0022],
    [0.076, 0.0302, 0.0012],
  ],
  upperEye: [0.1235, 0.0142, 0.0025],
  lowerEye: [0.0745, 0.0305, 0.0031],
  steps: 3,
  eyeSegments: 10,
  /** The index in the smooth stem and the outward reach of each notch. */
  notch: [8, 0.0016],
  /** Keeps the arch from flashing through in the far views (design 4.6). */
  lift: 0.0009,
} as const;

/** Gives the highest face y at `(x, z)`, or `-Infinity` if none covers it. */
function heightAt(corners: readonly number[], x: number, z: number): number {
  let best = -Infinity;
  for (let t = 0; t + 8 < corners.length; t += 9) {
    const [ax, ay, az] = [corners[t] ?? 0, corners[t + 1] ?? 0, corners[t + 2] ?? 0];
    const [bx, by, bz] = [corners[t + 3] ?? 0, corners[t + 4] ?? 0, corners[t + 5] ?? 0];
    const [cx, cy, cz] = [corners[t + 6] ?? 0, corners[t + 7] ?? 0, corners[t + 8] ?? 0];
    const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(d) < 1e-12) {
      continue;
    }
    const a = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d;
    const b = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
    if (a < -1e-9 || b < -1e-9 || a + b > 1 + 1e-9) {
      continue;
    }
    best = Math.max(best, a * ay + b * by + (1 - a - b) * cy);
  }
  return best;
}

function faceUp(corners: readonly number[]): number[] {
  const out: number[] = [];
  for (let t = 0; t + 8 < corners.length; t += 9) {
    const c = corners.slice(t, t + 9);
    const [ax = 0, , az = 0, bx = 0, , bz = 0, cx = 0, , cz = 0] = c;
    const up = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    out.push(...(up >= 0 ? c : [...c.slice(0, 3), ...c.slice(6, 9), ...c.slice(3, 6)]));
  }
  return out;
}

function fHoles(arch: readonly number[]): number[] {
  const f = F_HOLE;
  const out: number[] = [];
  const on = (x: number, z: number): Vec3 => [x, heightAt(arch, x, z) + f.lift, z];
  const stem: [number, number, number][] = [];
  const point = (i: number): OutlinePoint => {
    const last = f.stem.length - 1;
    const [x, z] = f.stem[Math.max(0, Math.min(last, i))] ?? [0, 0];
    if (i >= 0 && i <= last) {
      return [x, z];
    }
    const [nx, nz] = f.stem[i < 0 ? 1 : last - 1] ?? [0, 0];
    return [2 * x - nx, 2 * z - nz];
  };
  for (let i = 0; i + 1 < f.stem.length; i++) {
    const w0 = f.stem[i]?.[2] ?? 0;
    const w1 = f.stem[i + 1]?.[2] ?? 0;
    for (let k = 0; k < f.steps; k++) {
      const t = k / f.steps;
      const [x, z] = catmullRom(point(i - 1), point(i), point(i + 1), point(i + 2), t);
      stem.push([x, z, w0 + t * (w1 - w0)]);
    }
  }
  const [endX = 0, endZ = 0, endW = 0] = f.stem.at(-1) ?? [];
  stem.push([endX, endZ, endW]);
  const normals: OutlinePoint[] = [];
  const edges = stem.map(([x, z, w], i): readonly [OutlinePoint, OutlinePoint] => {
    const [px = x, pz = z] = stem[i - 1] ?? [];
    const [qx = x, qz = z] = stem[i + 1] ?? [];
    const length = Math.hypot(qx - px, qz - pz);
    const nx = -(qz - pz) / length;
    const nz = (qx - px) / length;
    normals.push([nx, nz]);
    return [
      [x + (nx * w) / 2, z + (nz * w) / 2],
      [x - (nx * w) / 2, z - (nz * w) / 2],
    ];
  });
  for (const side of [-1, 1]) {
    for (let i = 0; i + 1 < edges.length; i++) {
      const [[ax, az] = [0, 0], [bx, bz] = [0, 0]] = edges[i] ?? [];
      const [[cx, cz] = [0, 0], [dx, dz] = [0, 0]] = edges[i + 1] ?? [];
      out.push(...quad(on(ax, side * az), on(bx, side * bz), on(dx, side * dz), on(cx, side * cz)));
    }
    const [index, stickOut] = f.notch;
    const [x, z, w] = stem[index] ?? [0, 0, 0];
    const [nx, nz] = normals[index] ?? [0, 0];
    const [px, pz] = stem[index - 1] ?? [x, z];
    const [qx, qz] = stem[index + 1] ?? [x, z];
    for (const edge of [-1, 1]) {
      const reach = edge * (w / 2 + stickOut);
      const base = edge * (w / 2) * 0.5;
      out.push(
        ...on(x + nx * reach, side * (z + nz * reach)),
        ...on((x + px) / 2 + nx * base, side * ((z + pz) / 2 + nz * base)),
        ...on((x + qx) / 2 + nx * base, side * ((z + qz) / 2 + nz * base)),
      );
    }
    for (const [ex, ez, r] of [f.upperEye, f.lowerEye]) {
      for (let k = 0; k < f.eyeSegments; k++) {
        const a0 = (k / f.eyeSegments) * 2 * Math.PI;
        const a1 = ((k + 1) / f.eyeSegments) * 2 * Math.PI;
        out.push(
          ...on(ex, side * ez),
          ...on(ex + r * Math.cos(a0), side * (ez + r * Math.sin(a0))),
          ...on(ex + r * Math.cos(a1), side * (ez + r * Math.sin(a1))),
        );
      }
    }
  }
  return faceUp(out);
}

const SPACE_HALF: readonly OutlinePoint[] = [
  [0.12, 0],
  [0.11, -0.035],
  [0.085, -0.055],
  [0.055, -0.057],
  [0.03, -0.045],
  [0, -0.04],
  [-0.03, -0.045],
  [-0.06, -0.065],
  [-0.09, -0.068],
  [-0.11, -0.05],
  [-0.12, 0],
];

const SPACE_LEVELS: readonly PlateLevel[] = [
  [0.93, 0],
  [1, 0.18],
  [1, 0.76],
  [0.96, 0.86],
  [0.8, 0.95],
  [0.45, 1],
];

const SPACE_BOXES: readonly (readonly [size: Vec3, center: Vec3])[] = [
  [
    [0.1, 0.02, 0.022],
    [0.285, 0.038, 0],
  ],
  [
    [0.045, 0.025, 0.02],
    [0.355, 0.042, 0],
  ],
  [
    [0.006, 0.006, 0.03],
    [0.343, 0.044, 0],
  ],
  [
    [0.006, 0.006, 0.03],
    [0.365, 0.044, 0],
  ],
  [
    [0.17, 0.008, 0.026],
    [0.255, 0.056, 0],
  ],
  [
    [0.05, 0.006, 0.03],
    [0.04, 0.048, 0],
  ],
  [
    [0.004, 0.024, 0.032],
    [0.095, 0.052, 0],
  ],
  [
    [0.27, 0.002, 0.008],
    [0.2, 0.067, 0],
  ],
];

/**
 * Adds the simple footprint (`InstrumentPiece.footprint`) so detail changes do not shift seats.
 * With the detailed model footprint, row 0 of `boulanger-matin.mid` moves and the right arm of the
 * conductor folds more in the lift.
 */
function addLayoutSpace(piece: PieceBuilder, frame: Transform, upright: boolean): void {
  const v = VIOLIN;
  const space = (corners: number[], at: Vec3, rotation?: Quat): void => {
    piece.footprint(corners, inFrame(frame, transform(at, rotation)));
  };
  space(
    plate(
      mirrorOutline(SPACE_HALF),
      SPACE_LEVELS.map(([scale, y]): PlateLevel => [scale, y * v.bodyThickness]),
    ),
    [v.bodyLength / 2, 0, 0],
  );
  for (const side of [-1, 1]) {
    space(
      box(0.036, 0.003, 0.004),
      [v.bridge + 0.004, v.bodyThickness - 0.0016, side * 0.026],
      toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), side * 0.25)),
    );
  }
  space(
    cylinder(0.016, 0.016, 0.022, 8),
    [0.385, v.bodyThickness + 0.008, -0.011],
    toQuat(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)),
  );
  for (const [size, center] of SPACE_BOXES) {
    space(box(...size), center);
  }
  if (!upright) {
    // Stays on +z to preserve the layout footprint of the demos, even though the chin rest is on
    // -z.
    space(box(0.04, 0.012, 0.05), [0.018, v.bodyThickness + 0.006, 0.03]);
  }
}

function addBowSpace(piece: PieceBuilder, frame: Transform): void {
  const b = BOW;
  const space = (corners: number[], at: Vec3): void => {
    piece.footprint(corners, inFrame(frame, transform(at)));
  };
  space(box(b.length, 0.006, 0.006), [b.length / 2, 0, 0]);
  space(box(b.length - 0.05, 0.002, 0.008), [b.length / 2, -b.hairGap, 0]);
  space(box(0.035, 0.016, 0.01), [0.02, -0.007, 0]);
  space(box(0.012, 0.014, 0.007), [b.length - 0.006, -0.006, 0]);
}

/** Composes `local` inside `frame`. `frame` must have no scale. */
function inFrame(frame: Transform, local: Transform): Transform {
  return transform(
    applyTransform(frame, local.position),
    toQuat(new Quaternion(...frame.rotation).multiply(new Quaternion(...local.rotation))),
    local.scale,
  );
}

function addTailEnd(piece: PieceBuilder, frame: Transform, form: StringForm): void {
  const t = TAIL_END;
  const dark = INSTRUMENT_COLORS.fingerboard;
  const v = VIOLIN;
  const place = (p: Vec3): Vec3 => applyTransform(frame, p);
  const [from, to, height, width] = t.saddle;
  const edge = t.edge * v.bodyThickness + tiltRise(form, (from + to) / 2);
  piece.add(
    box(to - from, height + 0.001, width),
    dark,
    inFrame(frame, transform([(from + to) / 2, edge + (height - 0.001) / 2, 0])),
    'varnish',
  );
  if (form === 'violin') {
    return;
  }
  const [first] = TAILPIECE;
  const [tailX = 0, , tailUnder = 0, tailThick = 0] = first ?? [];
  const middle = v.bodyThickness / 2;
  const [apart, size] = t.gut;
  for (const side of [-1, 1]) {
    const z = side * apart;
    const points: Vec3[] = [
      [tailX + 0.003, tailUnder + tailThick / 2, z],
      [from + 0.0005, edge + height + size, z],
      [-0.0012, edge, z],
      [-0.0012, middle, z],
    ];
    for (let i = 0; i + 1 < points.length; i++) {
      piece.rod(
        place(points[i] ?? [0, 0, 0]),
        place(points[i + 1] ?? [0, 0, 0]),
        size,
        4,
        dark,
        'varnish',
      );
    }
  }
  if (form === 'cello') {
    const st = STRINGS;
    for (let i = 0; i < 4; i++) {
      const z = (i / 3 - 0.5) * st.tailSpan;
      const [, , under = 0, thick = 0] = TAILPIECE[4] ?? [];
      piece.add(
        lathe(FINE_TUNERS.profile, 6),
        INSTRUMENT_COLORS.silver,
        inFrame(frame, transform([FINE_TUNERS.x, under + thick, z])),
        'metal',
      );
    }
  }
}

/**
 * In meters before the instrument scale. At each ring of `tipProfile`, the height is at least 0.65
 * of the radius, so that no point of the tip goes below the floor at a lean of up to 33°.
 */
const END_PIN = {
  rod: 0.0015,
  tip: 0.004,
  /** In tip radii. */
  tipProfile: [
    [0, 0],
    [0.5, 0.33],
    [0.85, 0.62],
    [1, 0.95],
    [1, 1.3],
    [0.72, 1.5],
  ] satisfies readonly ProfilePoint[],
  /** The radius at the ring, the radius at the tail end, and the length outside the body. */
  holder: [0.0036, 0.0052, 0.008],
  holderShare: 0.3,
  /** The height and the outward projection of the silver ring. */
  ring: [0.0009, 0.0003],
  inside: 0.004,
} as const;

/** Runs along +y from the tip at the origin to `length` (before the piece scale). */
function addEndPin(piece: PieceBuilder, length: number): void {
  const e = END_PIN;
  const tip = e.tipProfile.map(([r, y]): ProfilePoint => [r * e.tip, y * e.tip]);
  const tipTop = tip.at(-1)?.[1] ?? 0;
  const [ringRadius, bodyRadius, longest] = e.holder;
  const holder = Math.min(longest, e.holderShare * length);
  const [ringHeight, ringOut] = e.ring;
  const ringBottom = length - holder;
  const ringTop = ringBottom + ringHeight;
  piece.add(lathe(tip, 8), INSTRUMENT_COLORS.endPinRubber, transform(), 'varnish');
  piece.add(
    cylinder(e.rod, e.rod, ringBottom + 0.001 - tipTop * 0.8, 6),
    INSTRUMENT_COLORS.silver,
    transform([0, tipTop * 0.8, 0]),
    'metal',
  );
  piece.add(
    cylinder(ringRadius + ringOut, ringRadius + ringOut, ringHeight, 8),
    INSTRUMENT_COLORS.silver,
    transform([0, ringBottom, 0]),
    'metal',
  );
  piece.add(
    lathe(
      [
        [ringRadius, ringTop],
        [bodyRadius, length],
        [bodyRadius, length + e.inside],
      ],
      8,
    ),
    INSTRUMENT_COLORS.fingerboard,
    transform(),
    'varnish',
  );
}

function addMachines(piece: PieceBuilder, frame: Transform, y: number): void {
  const m = MACHINES;
  const [plateX, length, height, thick] = m.plate;
  const wall = SCROLL.nutRing[0] + thick / 2;
  for (const side of [-1, 1]) {
    piece.add(
      box(length, height, thick),
      INSTRUMENT_COLORS.brass,
      inFrame(frame, transform([plateX, y, side * wall])),
      'metal',
    );
    const [dx, dy, dz] = m.keyDirection;
    const turn = toQuat(
      new Quaternion().setFromUnitVectors(
        new Vector3(0, 1, 0),
        new Vector3(dx, dy, side * dz).normalize(),
      ),
    );
    for (const x of m.keys[side < 0 ? 0 : 1]) {
      piece.add(
        lathe(m.profile, PEG_SEGMENTS),
        INSTRUMENT_COLORS.brass,
        inFrame(frame, transform([x, y, side * (wall + thick / 2)], turn, [1, 1, PEG_FLAT])),
        'metal',
      );
      const across = 2 * (SCROLL.nutRing[0] - PEGBOX.wall / 2);
      piece.add(
        cylinder(m.roller, m.roller, across, PEG_SEGMENTS),
        INSTRUMENT_COLORS.brass,
        inFrame(
          frame,
          transform(
            [x, y, -across / 2],
            toQuat(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)),
          ),
        ),
        'metal',
      );
    }
  }
}

/**
 * Adds the violin model parts in the violin axes: +x from the tail end at the origin to the
 * scroll, top plate facing +y, bottom at y = 0 (design 4.5).
 */
function addViolinParts(piece: PieceBuilder, frame: Transform, form: StringForm): void {
  const v = VIOLIN;
  const upright = form !== 'violin';
  const top = upright ? INSTRUMENT_COLORS.celloTop : INSTRUMENT_COLORS.violinTop;
  const wood = upright ? INSTRUMENT_COLORS.celloWood : INSTRUMENT_COLORS.violinWood;
  const dark = INSTRUMENT_COLORS.fingerboard;
  const part = (
    corners: number[],
    color: readonly [number, number, number],
    at: Vec3,
    rotation?: Quat,
  ): void => {
    piece.add(corners, color, inFrame(frame, transform(at, rotation)), 'varnish');
  };

  const bass = form === 'contrabass';
  const levels = { violin: VIOLIN_LEVELS, cello: CELLO_LEVELS, contrabass: BASS_LEVELS }[form];
  const outline = smoothHalf(bass ? BASS_OUTLINE : VIOLIN_OUTLINE, OUTLINE_POINTS[form]);
  const bands = bodyBands(mirrorOutline(outline), levels, v.bodyThickness);
  const ribTop = RIB_TOP * v.bodyThickness;
  const center = v.bodyLength / 2;
  const body = {
    top: tiltCorners(breakBack(bands.top, form, ribTop), form, center),
    edge: tiltCorners(breakBack(bands.edge, form, ribTop), form, center),
  };
  part(body.top, top, [center, 0, 0]);
  part(body.edge, wood, [center, 0, 0]);
  const arch = placeCorners(body.top, transform([center, 0, 0]));
  part(fHoles(arch), dark, [0, 0, 0]);
  part(sweep(NECK_RINGS.map((ring) => neckRing(ring, form))), wood, [0, 0, 0]);
  part(sweep([boardRing(v.fingerboardEnd, form), boardRing(v.nut, form)]), dark, [0, 0, 0]);
  const nutWidth = FINGERBOARD.nutWidth + 0.001;
  const nutTop = v.stringHeight - STRING_SIZE;
  const nutUnder = boardUnder(v.nut, form);
  part(box(FINGERBOARD.nutLength, nutTop - nutUnder, nutWidth), dark, [
    v.nut + FINGERBOARD.nutLength / 2,
    (nutTop + nutUnder) / 2,
    0,
  ]);
  const sc = SCROLL;
  const headLift = boardTop(v.nut, form) - boardTop(v.nut, 'cello');
  const hollow = pegbox(v.nut + FINGERBOARD.nutLength);
  part(hollow.wood, wood, [0, headLift, 0]);
  part(hollow.dark, dark, [0, headLift, 0]);
  part(scrollSpiral(), top, [0, headLift, 0]);
  part(
    cylinder(sc.coreRadius, sc.coreRadius, 2 * sc.coreHalfWidth, 6),
    wood,
    [sc.center[0], sc.center[1] + headLift, -sc.coreHalfWidth],
    toQuat(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2)),
  );
  const pegY = (sc.nutRing[1] + sc.nutRing[2]) / 2 + headLift;
  if (bass) {
    addMachines(piece, frame, pegY);
  }
  for (const [x, side] of bass ? [] : PEGS) {
    const turn = toQuat(
      new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), (side * Math.PI) / 2),
    );
    piece.add(
      lathe(PEG_PROFILE, PEG_SEGMENTS),
      dark,
      inFrame(frame, transform([x, pegY, -side * (sc.nutRing[0] + 0.001)], turn, [1, 1, PEG_FLAT])),
      'varnish',
    );
  }
  part(tiltCorners(sweep(TAILPIECE.map(tailRing)), form), dark, [0, 0, 0]);
  addTailEnd(piece, frame, form);
  if (!upright) {
    part(chinRestCup(), INSTRUMENT_COLORS.chinRest, [0, 0, 0]);
    const [radius, low, height] = CHIN_REST.barrel;
    for (const [x, z] of CHIN_REST.barrels) {
      const bottom = low + tiltRise(form, x);
      piece.add(
        cylinder(radius, radius, height - bottom, 3),
        INSTRUMENT_COLORS.silver,
        inFrame(frame, transform([x, bottom, z])),
        'metal',
      );
    }
    part(tiltCorners(shoulderRest(), form), INSTRUMENT_COLORS.shoulderRest, [0, 0, 0]);
  }
  const across = new Vector3(0, 0, 1);
  const along = new Vector3(1, 0, 0);
  const bridgeTurn = toQuat(
    new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(across, along, new Vector3().crossVectors(across, along)),
    ),
  );
  const feet = BRIDGE.feet + tiltRise(form, v.bridge);
  const bridgeTop = Math.max(...BRIDGE_OUTLINE.map(([, y]) => y));
  const bridgeHeight = (BRIDGE.feet + bridgeTop - feet) / bridgeTop;
  part(
    prism(
      BRIDGE_OUTLINE.map(([z, y]): OutlinePoint => [
        z,
        (y - BRIDGE.center) * bridgeHeight,
      ]).toReversed(),
      -BRIDGE.thickness / 2,
      BRIDGE.thickness / 2,
    ),
    INSTRUMENT_COLORS.bridge,
    [v.bridge, feet + BRIDGE.center * bridgeHeight, 0],
    bridgeTurn,
  );
  const st = STRINGS;
  const section = STRING_SECTIONS[STRING_SECTION[form]];
  const strings: number[] = [];
  const middle = v.stringHeight - STRING_SIZE / 2;
  for (let i = 0; i < 4; i++) {
    const share = i / 3 - 0.5;
    const outer = i === 0 || i === 3 ? 0 : 1;
    const tail: Vec3 = [
      st.tailEnd[0],
      st.tailEnd[1] + tiltRise(form, st.tailEnd[0]) + STRING_SIZE / 2,
      share * st.tailSpan,
    ];
    const bridge: Vec3 = [
      v.bridge,
      middle - st.bridgeDrop[outer],
      share * (v.stringsWidth - STRING_SIZE),
    ];
    const nut: Vec3 = [v.nut, middle - st.nutDrop[outer], share * st.nutSpan];
    strings.push(...strand(tail, bridge, section), ...strand(bridge, nut, section));
  }
  if (upright) {
    piece.add(strings, INSTRUMENT_COLORS.silver, inFrame(frame, transform()), 'metal');
  } else {
    piece.add(strings, INSTRUMENT_COLORS.strings, inFrame(frame, transform()));
  }
}

/** In meters in the bow axes: +x from the button to the tip, hair at -y. */
const BOW_PARTS = {
  /** Each entry is (x, radius, camber toward the hair). */
  stick: [
    [0.006, 0.0034, 0],
    [0.15, 0.0031, 0.0015],
    [0.3, 0.0026, 0.0015],
    [0.435, 0.0021, 0],
  ],
  button: [0.0075, 0.0028, 0.003],
  frog: [
    [0.007, -0.0028],
    [0.039, -0.0028],
    [0.0405, -0.0125],
    [0.031, -0.0165],
    [0.013, -0.017],
    [0.0065, -0.0135],
  ],
  frogWidth: 0.0085,
  ferrule: [0.0385, -0.012],
  eye: [0.022, -0.0095, 0.0013],
  head: [
    [0.432, 0.0022],
    [0.446, 0.0026],
    [0.4525, 0],
    [0.4515, -0.009],
    [0.447, -0.0135],
    [0.438, -0.0135],
    [0.4345, -0.004],
  ],
  headWidth: 0.0048,
  hair: [0.04, 0.437],
} as const;

/** Extrudes a clockwise (from +z) side outline into the bow axes. */
function bowSide(outline: readonly OutlinePoint[], width: number): number[] {
  const cx = outline.reduce((sum, [x]) => sum + x, 0) / outline.length;
  const cy = outline.reduce((sum, [, y]) => sum + y, 0) / outline.length;
  const corners = prism(
    outline.map(([x, y]): OutlinePoint => [x - cx, -(y - cy)]).toReversed(),
    -width / 2,
    width / 2,
  );
  const along = new Vector3(1, 0, 0);
  const across = new Vector3(0, 0, 1);
  const turn = toQuat(
    new Quaternion().setFromRotationMatrix(
      new Matrix4().makeBasis(along, across, new Vector3().crossVectors(along, across)),
    ),
  );
  return placeCorners(corners, transform([cx, cy, 0], turn));
}

function addBowParts(piece: PieceBuilder, frame: Transform): void {
  const b = BOW;
  const p = BOW_PARTS;
  const add = (corners: number[], color: Rgb, finish: Finish = 'matte'): void => {
    piece.add(corners, color, inFrame(frame, transform()), finish);
  };
  const alongX = toQuat(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(1, 0, 0)),
  );

  const stick = p.stick.map(([x, r, camber]): Vec3[] =>
    Array.from({ length: 8 }, (_, k): Vec3 => {
      const angle = ((k + 0.5) / 8) * 2 * Math.PI;
      return [x, r * Math.cos(angle) - camber, r * Math.sin(angle)];
    }),
  );
  add(sweep(stick), INSTRUMENT_COLORS.bowStick, 'varnish');
  add(bowSide(p.head, p.headWidth), INSTRUMENT_COLORS.bowStick, 'varnish');

  add(bowSide(p.frog, p.frogWidth), INSTRUMENT_COLORS.fingerboard, 'lacquer');
  const [eyeX, eyeY, eyeHalf] = p.eye;
  const across = toQuat(
    new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(0, 0, 1)),
  );
  // Only the two faces of the inlay show. Omit the cylinder wall inside the frog.
  const inlay = (radius: number, width: number): number[] => {
    const sides = 8;
    const faces = cylinder(radius, radius, width, sides).slice(-2 * sides * 9);
    return placeCorners(faces, transform([eyeX, eyeY, -width / 2], across));
  };
  add(inlay(eyeHalf * 1.4, p.frogWidth + 0.0002), INSTRUMENT_COLORS.silver, 'metal');
  add(inlay(eyeHalf, p.frogWidth + 0.0004), INSTRUMENT_COLORS.bowHair, 'lacquer');
  add(
    placeCorners(box(0.003, 0.0045, p.frogWidth + 0.0007), transform([...p.ferrule, 0])),
    INSTRUMENT_COLORS.silver,
    'metal',
  );
  const [buttonLength, buttonEnd, buttonStick] = p.button;
  add(
    placeCorners(cylinder(buttonEnd, buttonStick, buttonLength, 10), transform([0, 0, 0], alongX)),
    INSTRUMENT_COLORS.silver,
    'metal',
  );

  const [hairFrom, hairTo] = p.hair;
  add(
    placeCorners(
      box(hairTo - hairFrom, 0.0015, 0.008),
      transform([(hairFrom + hairTo) / 2, -b.hairGap, 0]),
    ),
    INSTRUMENT_COLORS.bowHair,
  );
}

function chinRotation(): Quat {
  const h = CHIN_HOLD;
  const axis = new Vector3(
    -Math.sin(h.yaw) * Math.cos(h.pitch),
    -Math.sin(h.pitch),
    -Math.cos(h.yaw) * Math.cos(h.pitch),
  );
  const up = new Vector3(0, 1, 0).projectOnPlane(axis).normalize();
  const front = new Vector3().crossVectors(axis, up).normalize();
  const top = up
    .clone()
    .multiplyScalar(Math.cos(h.roll))
    .addScaledVector(front, Math.sin(h.roll))
    .normalize();
  const basis = new Matrix4().makeBasis(axis, top, new Vector3().crossVectors(axis, top));
  return toQuat(new Quaternion().setFromRotationMatrix(basis));
}

interface BowPiece {
  readonly piece: InstrumentPiece;
  readonly targets: readonly PlayTarget[];
}

function uprightRotation(id: keyof typeof UPRIGHT_HOLDS): Quat {
  const { axis, front } = UPRIGHT_HOLDS[id];
  const up = new Vector3(...axis).normalize();
  const top = new Vector3(...front).projectOnPlane(up).normalize();
  const side = new Vector3().crossVectors(up, top.negate());
  const basis = new Matrix4().makeBasis(side, up, new Vector3().crossVectors(side, up));
  return toQuat(new Quaternion().setFromRotationMatrix(basis));
}

type StringForm = 'violin' | 'cello' | 'contrabass';

type BowedStringId = 'violin' | 'viola' | 'cello' | 'contrabass';

/**
 * The place of the bow stick at the grip, from the middle of the right palm, in head heights
 * (design 4.6). With a grip 0.07 H in front of the palm, inside the palm ball, the stick goes
 * through the hand.
 */
export const BOW_GRIP = [-0.127, 0.005, 0] as const satisfies Vec3;

/**
 * In the axes of the hanging right paw in the bind pose: the palm faces -x and the fingers point
 * down (`SpeciesParams.bowGrip`, design 4.6).
 */
export interface BowGrip {
  /** From the middle of the right palm, in head heights. */
  readonly at: Vec3;
  /** Around the normal of the palm, in radians. Positive moves the tip from -z toward +y. */
  readonly turn: number;
}

const SQUARE_GRIP: BowGrip = { at: BOW_GRIP, turn: 0 };

/**
 * Builds the bow piece with the grip at the origin, the stick along +x, and the hair at -y.
 */
function buildBow(size: number, grip: BowGrip): BowPiece {
  const b = BOW;
  const piece = new PieceBuilder(size);
  addBowParts(piece, transform([-b.grip, 0, 0]));
  addBowSpace(piece, transform([-b.grip, 0, 0]));
  const hairY = -b.hairGap * size;
  const xAxis = new Vector3(0, 0, -1);
  const yAxis = new Vector3(1, 0, 0);
  const basis = new Matrix4().makeBasis(xAxis, yAxis, new Vector3().crossVectors(xAxis, yAxis));
  const rotation = toQuat(
    new Quaternion()
      .setFromAxisAngle(new Vector3(1, 0, 0), grip.turn)
      .multiply(new Quaternion().setFromRotationMatrix(basis)),
  );
  return {
    piece: piece.build('bow', hold('palmR', grip.at, rotation)),
    targets: [
      {
        kind: 'bow-hair',
        bone: 'bow',
        from: [(0.025 - b.grip) * size, hairY, 0],
        to: [(b.length - 0.025 - b.grip) * size, hairY, 0],
        normal: [0, -1, 0],
        keys: null,
      },
    ],
  };
}

/**
 * Builds a bowed string instrument and its bow (design 4.6). The violin and the viola run along +x
 * from the tail end with the top at +y. The cello and the contrabass run along +y from the end pin
 * tip with the top at -z. `endPin` (in meters) applies only to the cello.
 */
export function buildBowedString(
  id: BowedStringId,
  scale = 1,
  grip: BowGrip = SQUARE_GRIP,
  endPin?: number,
): InstrumentModel {
  const v = VIOLIN;
  const s = STRING_SCALES[id] * scale;
  const upright = id === 'cello' || id === 'contrabass';
  const pin = upright ? ((id === 'cello' ? endPin : undefined) ?? endPinLength(id, scale)) : 0;
  const lengthAxis = new Vector3(0, 1, 0);
  const topAxis = new Vector3(0, 0, -1);
  const uprightBasis = new Matrix4().makeBasis(
    lengthAxis,
    topAxis,
    new Vector3().crossVectors(lengthAxis, topAxis),
  );
  const frame = upright
    ? transform(
        [0, pin / s, v.bodyThickness / 2],
        toQuat(new Quaternion().setFromRotationMatrix(uprightBasis)),
      )
    : transform([0, 0, 0], IDENTITY);
  const piece = new PieceBuilder(s);
  addViolinParts(piece, frame, id === 'viola' ? 'violin' : id);
  addLayoutSpace(piece, frame, upright);
  if (upright) {
    addEndPin(piece, pin / s);
    piece.footprint(cylinder(0, 0.003, pin / s, 5), transform([0, 0, 0]));
  }
  const at = (p: Vec3): Vec3 => toVec3(new Vector3(...applyTransform(frame, p)).multiplyScalar(s));
  const top = toVec3(new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...frame.rotation)));
  const instrumentHold =
    id === 'cello' || id === 'contrabass'
      ? hold('floor', UPRIGHT_HOLDS[id].offsetH, uprightRotation(id), UPRIGHT_HOLDS[id].offset)
      : hold('head', CHIN_HOLD.offsetH, chinRotation());
  const instrument = piece.build('instrument', instrumentHold);
  const bow = buildBow((upright ? LOW_BOW_SCALE : INSTRUMENT_SCALE) * scale, grip);
  const stringsY = v.stringHeight;
  return {
    id,
    parent: upright ? 'root' : 'chest',
    pieces: [instrument, bow.piece],
    grips: {
      palmL: { bone: 'instrument', at: at([v.neckGrip, v.bodyThickness - 0.035, 0]) },
      palmR: { bone: 'bow', at: [0, 0, 0] },
      mouth: null,
      chin: upright
        ? null
        : { bone: 'instrument', at: at([0.018, v.bodyThickness + 0.012, -0.03]) },
    },
    targets: [
      {
        kind: 'bow-contact',
        bone: 'instrument',
        from: at([v.bowContact, stringsY, 0]),
        to: at([v.bowContact, stringsY, 0]),
        normal: top,
        keys: null,
      },
      {
        kind: 'fingerboard',
        bone: 'instrument',
        from: at([v.nut, stringsY, 0]),
        to: at([v.fingerboardEnd, stringsY, 0]),
        normal: top,
        keys: null,
      },
      ...bow.targets,
    ],
    size: pieceSize(instrument),
  };
}
