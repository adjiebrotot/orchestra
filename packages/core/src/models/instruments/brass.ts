import { MathUtils, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { transform } from '../mesh.ts';
import type { Rgb } from '../mesh.ts';
import { IDENTITY, toQuat, toVec3 } from '../tuples.ts';
import type { Vec3 } from '../tuples.ts';
import { flowing, latheBand } from '../primitives.ts';
import type { ProfilePoint } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize, pointing } from './piece.ts';
import { ROD_SEGMENTS, TUBE_SEGMENTS, arc, rounded, tubeAlong, turned } from './tubing.ts';
import { hornSpace, tromboneSpace, trumpetSpace, tubaSpace } from './wind-space.ts';
import type { GripTube, InstrumentModel, InstrumentPiece, PlayTarget } from './types.ts';

/** Design 4.6. */
type BrassId = 'horn' | 'trumpet' | 'trombone' | 'tuba';

/**
 * In meters (design 4.6). The horn, the trumpet, and the trombone are 0.85 of their real size, as
 * the violin. The tuba is 0.95 m tall, with a longer lead pipe (`SpeciesParams.tubaPipe`).
 */
export const BRASS = {
  horn: { coilRadius: 0.13, bellRadius: 0.13 },
  trumpet: { length: 0.41, bellRadius: 0.052 },
  /** `travel` is the move of the slide from the first position to the seventh. */
  trombone: { length: 0.95, bellRadius: 0.09, travel: 0.55 },
  tuba: { height: 0.95, bellRadius: 0.21 },
} as const;

/**
 * The lean of the upper bell branch of the tuba out to the left (`bend` in meters above the bottom
 * bow, `angle` in degrees from the vertical). A straight branch put the inner rim of the bell into
 * the left cheek and the left eye of the rhino. A turn of the whole tuba moved the left grip out
 * of the reach of the left arm.
 */
const TUBA_BELL_LEAN = { bend: 0.55, angle: 15 } as const;

/**
 * The length of the bell section of the trombone behind the mouthpiece, in meters. With the real
 * 0.25 m back over the left shoulder, the tuning slide goes into the head of the panda, and at
 * rest it stands in front of the eye. The layout keeps `BRASS.trombone.length`, so no seat moves.
 */
const TROMBONE_BACK = 0.08;

/**
 * The distance of the hand brace of the trombone from the rim of the mouthpiece, in meters
 * (`docs/reference/wind-technique.md` 1.1). At 0.08 m, the left paw of the panda lay against the
 * chin and hid the lips.
 */
const TROMBONE_HAND_BRACE = 0.15;

/**
 * The distance of the open ends of the outer slide from the rim of the mouthpiece in the first
 * position, in meters. It stays in front of {@link TROMBONE_HAND_BRACE}, so that the brace does
 * not go through the outer slide tubes.
 */
const TROMBONE_SLIDE_END = 0.18;

/**
 * The distance from the axis of the bow of the tuning slide to the axis of the counterweight, in
 * meters. The counterweight (radius 11 mm) covers the outer half of the tube (radius 6.8 mm). With
 * 14.8 mm, its shaded side read as a gap from 30° to 60° beside the player. At 32 mm, it floated
 * about 2 cm off the bow.
 */
const COUNTERWEIGHT_OFF = 0.0095;

const METAL = INSTRUMENT_COLORS.brass;

const TRIM = INSTRUMENT_COLORS.silver;

const BELL_SEGMENTS = 48;

const TUBA_SEGMENTS = 44;

const SMALL_BELL_SEGMENTS = 36;

/** The number of rings between two points of the flare of a bell. */
const FLARE_RINGS = 4;

/** The sheet of a bell and the wire that its rim rolls around, in meters. */
const BELL_RIM = { sheet: 0.0012, wire: 0.0016 } as const;

/**
 * Closes a bell whose outside is `flare`, from the throat to the rim: the rolled wire of the rim,
 * then the inside of the sheet down to the throat, so that the faces of the inside point into the
 * bell.
 */
function openBell(flare: readonly ProfilePoint[]): ProfilePoint[] {
  const [radius, depth] = flare.at(-1) ?? [0, 0];
  const { sheet, wire } = BELL_RIM;
  const inside = flare
    .slice(0, -1)
    .filter(([, y]) => y < depth - 2 * wire)
    .toReversed()
    .map(([r, y]): ProfilePoint => [Math.max(0, r - sheet), y]);
  const [, floor] = inside.at(-1) ?? [0, 0];
  return [
    [radius - 0.3 * wire, depth + 0.7 * wire],
    [radius - wire, depth + wire],
    [radius - 1.8 * wire, depth + 0.6 * wire],
    [radius - 2 * wire, depth - 0.4 * wire],
    ...inside,
    [0, floor],
  ];
}

/** Adds a mouthpiece with its rim at the origin, pointing along `along` into the instrument. */
function mouthpiece(piece: PieceBuilder, along: Vec3, rim: number, length: number): void {
  turned(
    piece,
    [0, 0, 0],
    along,
    [
      [0, rim * 0.6],
      [rim * 0.45, rim * 0.5],
      [rim * 0.7, rim * 0.08],
      [rim * 0.82, 0],
      [rim * 0.95, rim * 0.08],
      [rim, rim * 0.25],
      [rim * 0.94, rim * 0.6],
      [rim * 0.72, rim * 1.2],
      [rim * 0.5, rim * 1.6],
      [rim * 0.4, length * 0.6],
      [rim * 0.5, length],
    ],
    TUBE_SEGMENTS,
    TRIM,
  );
}

/**
 * The share of the widening from the throat to the rim, and the share of the length of the flare.
 */
type BellStep = readonly [widening: number, length: number];

const BELL_FLARE: readonly BellStep[] = [
  [0, 0],
  [0.15, 0.5],
  [0.35, 0.75],
  [0.66, 0.9],
  [1, 1],
];

/** Adds a flared bell with its opening centered at `mouth`, facing `axis`. */
function bell(
  piece: PieceBuilder,
  mouth: Vec3,
  axis: Vec3,
  radius: number,
  depth: number,
  throat: number,
  segments: number,
  flare: readonly BellStep[] = BELL_FLARE,
): PlayTarget {
  const n = new Vector3(...axis).normalize();
  const normal = toVec3(n);
  const spread = radius - throat;
  const outside = flowing(
    flare.map(([widening, length]): ProfilePoint => [throat + spread * widening, depth * length]),
    FLARE_RINGS,
  );
  turned(
    piece,
    toVec3(new Vector3(...mouth).addScaledVector(n, -depth)),
    normal,
    [...outside, ...openBell(outside)],
    segments,
    METAL,
  );
  return { kind: 'bell', bone: 'instrument', from: mouth, to: mouth, normal, keys: null };
}

/** Adds a piston valve along y with the top of its casing at `at`. */
function piston(piece: PieceBuilder, at: Vec3, radius: number, height: number, stem: number): void {
  const [x, y, z] = at;
  // The bands share their rings, so the valve is one closed solid.
  const bands: readonly (readonly [readonly ProfilePoint[], Rgb])[] = [
    [
      [
        [0, -radius * 0.5],
        [radius * 0.5, -radius * 0.5],
        [radius * 0.6, -radius * 0.4],
        [radius * 0.62, -radius * 0.2],
        [radius * 0.95, -radius * 0.12],
        [radius * 1.08, 0],
        [radius * 1.08, radius * 0.35],
        [radius, radius * 0.42],
      ],
      TRIM,
    ],
    [
      [
        [radius, radius * 0.42],
        [radius, height - radius * 0.45],
      ],
      METAL,
    ],
    [
      [
        [radius, height - radius * 0.45],
        [radius * 1.1, height - radius * 0.38],
        [radius * 1.1, height - radius * 0.08],
        [radius, height],
        [radius * 0.36, height],
        [radius * 0.32, height + radius * 0.1],
        [0, height + radius * 0.1],
      ],
      TRIM,
    ],
  ];
  for (const [profile, color] of bands) {
    piece.add(latheBand(profile, TUBE_SEGMENTS), color, transform([x, y - height, z]), 'metal');
  }
  piece.rod([x, y, z], [x, y + stem * 0.6, z], radius * 0.22, ROD_SEGMENTS, TRIM, 'metal');
  turned(
    piece,
    [x, y + stem * 0.6, z],
    [0, 1, 0],
    [
      [radius * 0.55, 0],
      [radius * 0.7, stem * 0.08],
      [radius * 0.7, stem * 0.3],
      [radius * 0.6, stem * 0.38],
      [0, stem * 0.36],
    ],
    TUBE_SEGMENTS,
    INSTRUMENT_COLORS.pearl,
    'lacquer',
  );
}

function ferrule(piece: PieceBuilder, from: Vec3, to: Vec3, radius: number): void {
  piece.rod(from, to, radius, TUBE_SEGMENTS, TRIM, 'metal');
}

interface BrassBuild {
  readonly pieces: readonly InstrumentPiece[];
  readonly palmL: Vec3;
  /** On the slide for the trombone, and on the instrument for the others. */
  readonly palmR: Vec3;
  readonly tubes: Readonly<Partial<Record<'tubeL' | 'tubeR', GripTube>>>;
  readonly targets: readonly PlayTarget[];
}

/**
 * The distance of the right palm of the trumpet to the right of the axes of the valves, in meters
 * at the scale 1. With the palm straight above the valves, the paw of the monkey reached past them
 * to the left, onto the left paw.
 */
const VALVES_TO_RIGHT_PALM = 0.045;

/**
 * In meters at the scale 1, from the mouthpiece along +x (design 4.6,
 * `docs/reference/wind-technique.md` 6.1).
 */
const TRUMPET = {
  valves: [0.15, 0.176, 0.202],
  valveRadius: 0.009,
  valveTop: 0.0125,
  valveBottom: -0.0625,
  leadSide: -0.0155,
  bellSide: 0.0145,
  bellHeight: 0.013,
  bellStart: 0.26,
  slideEnd: 0.32,
  bowEnd: 0.035,
  low: -0.047,
} as const;

/**
 * Builds the trumpet, with the mouthpiece at the origin, the bell along +x, and the valves up
 * (+y). It shrinks toward the mouthpiece (`scale` from `SpeciesParams.trumpetScale`), while the
 * layout keeps the scale 1 size. The right palm lies above and to the right of the valves
 * (`docs/reference/wind-technique.md` 2.1): with both palms at the sides of the casings, the paws
 * of the monkey pressed together like praying hands.
 */
function trumpet(scale: number): BrassBuild {
  const t = BRASS.trumpet;
  const v = TRUMPET;
  // The footprint keeps the scale 1 size, so that no seat moves.
  const piece = new PieceBuilder(scale, 1);
  const scaled = (at: Vec3): Vec3 => [at[0] * scale, at[1] * scale, at[2] * scale];
  const [first, middle, third] = v.valves;
  mouthpiece(piece, [1, 0, 0], 0.0095, 0.07);
  tubeAlong(
    piece,
    rounded(
      [
        [0.06, 0, 0],
        [0.1, 0, 0],
        [0.135, 0, v.leadSide],
        [v.slideEnd, 0, v.leadSide],
        [v.slideEnd, v.low, v.leadSide / 2],
        [third, v.low, 0],
      ],
      0.02,
      2,
    ),
    [0.0045, 0.0048, 0.005, 0.0052, 0.0054, 0.0055, 0.0055, 0.0056],
    TUBE_SEGMENTS,
    METAL,
  );
  tubeAlong(
    piece,
    rounded(
      [
        [first, v.low, 0],
        [first - 0.03, v.low, v.bellSide],
        [v.bowEnd, v.low, v.bellSide],
        [v.bowEnd, v.bellHeight, v.bellSide],
        [third + 0.02, v.bellHeight, v.bellSide],
        [v.bellStart, v.bellHeight, 0],
      ],
      0.028,
      2,
    ),
    [0.0052],
    TUBE_SEGMENTS,
    METAL,
  );
  const bellTarget = bell(
    piece,
    [t.length, v.bellHeight, 0],
    [1, 0, 0],
    t.bellRadius,
    t.length - v.bellStart,
    0.0056,
    SMALL_BELL_SEGMENTS,
  );
  for (const x of v.valves) {
    piston(piece, [x, v.valveTop, 0], v.valveRadius, v.valveTop - v.valveBottom, 0.016);
  }
  const slide = -0.028;
  tubeAlong(
    piece,
    rounded(
      [
        [first, slide, -0.004],
        [first - 0.045, slide, -0.004],
        [first - 0.045, slide - 0.012, -0.004],
        [first, slide - 0.012, -0.004],
      ],
      0.006,
      1,
    ),
    [0.0042],
    TUBE_SEGMENTS,
    METAL,
  );
  piece.bar(
    [first - 0.042, slide - 0.018, -0.004],
    [first - 0.042, slide - 0.03, -0.004],
    0.004,
    0.003,
    TRIM,
    'metal',
  );
  tubeAlong(
    piece,
    rounded(
      [
        [third, slide, -0.004],
        [third + 0.055, slide, -0.004],
        [third + 0.055, slide - 0.012, -0.004],
        [third, slide - 0.012, -0.004],
      ],
      0.006,
      1,
    ),
    [0.0042],
    TUBE_SEGMENTS,
    METAL,
  );
  tubeAlong(
    piece,
    arc([third + 0.04, slide + 0.004, -0.012], [1, 0, 0], [0, 1, 0], 0.006, 0, 2 * Math.PI, 14),
    [0.0012],
    ROD_SEGMENTS,
    TRIM,
  );
  piece.rod(
    [0.235, 0, v.leadSide],
    [0.235, v.bellHeight, v.bellSide / 2],
    0.0018,
    ROD_SEGMENTS,
    METAL,
    'metal',
  );
  trumpetSpace(piece, t.length, t.bellRadius);
  const bellMouth = scaled(bellTarget.from);
  return {
    pieces: [
      piece.build(
        'instrument',
        hold('mouth', [0, 0, 0], pointing([0, -Math.sin(5 * MathUtils.DEG2RAD), -1], [0, 1, 0])),
      ),
    ],
    palmL: scaled([middle, -0.07, -0.038]),
    palmR: scaled([middle, 0.045, VALVES_TO_RIGHT_PALM]),
    tubes: {
      tubeL: {
        bone: 'instrument',
        from: scaled([middle, v.valveBottom, 0]),
        to: scaled([middle, v.valveTop, 0]),
      },
      // The right palm faces down onto this line, offset to the right by the same distance.
      tubeR: {
        bone: 'instrument',
        from: scaled([first, v.valveTop, VALVES_TO_RIGHT_PALM]),
        to: scaled([third, v.valveTop, VALVES_TO_RIGHT_PALM]),
      },
    },
    targets: [{ ...bellTarget, from: bellMouth, to: bellMouth }],
  };
}

/**
 * Builds the trombone (`docs/reference/wind-technique.md` 6.1), with the mouthpiece at the origin,
 * the slide along +x, and the bell section at -z. The `slide` piece has its origin at the slide
 * brace in the first position and moves along +x by `travel`. `scale` is
 * `SpeciesParams.tromboneScale`.
 */
function trombone(scale: number): BrassBuild {
  const t = BRASS.trombone;
  // The footprint keeps the scale 1 size, so that no seat moves.
  const main = new PieceBuilder(scale, 1);
  const scaled = (at: Vec3): Vec3 => [at[0] * scale, at[1] * scale, at[2] * scale];
  mouthpiece(main, [1, 0, 0], 0.0115, 0.085);
  const low = -0.07;
  const side = -0.11;
  for (const y of [0, low]) {
    main.rod([0.04, y, 0], [0.62, y, 0], 0.0058, TUBE_SEGMENTS, TRIM, 'metal');
    ferrule(main, [0.04, y, 0], [0.12, y, 0], 0.0072);
  }
  main.rod(
    [TROMBONE_HAND_BRACE, 0, 0],
    [TROMBONE_HAND_BRACE, low, 0],
    0.0042,
    TUBE_SEGMENTS,
    TRIM,
    'metal',
  );
  main.rod(
    [TROMBONE_HAND_BRACE, low / 2, 0],
    [TROMBONE_HAND_BRACE, low / 2, side],
    0.0038,
    TUBE_SEGMENTS,
    TRIM,
    'metal',
  );
  const back = TROMBONE_BACK;
  const bellStart = 0.42;
  tubeAlong(
    main,
    rounded(
      [
        [bellStart, low / 2, side],
        [-back, low / 2, side],
        [-back, low - 0.006, side],
        [0.04, low - 0.006, side],
        [0.04, low, 0],
      ],
      0.022,
      3,
    ),
    [0.0105, 0.0075, 0.0068, 0.0068, 0.0068, 0.0068, 0.0068, 0.0068, 0.0068, 0.0068, 0.0068],
    TUBE_SEGMENTS,
    METAL,
  );
  for (const y of [low / 2, low - 0.006]) {
    ferrule(main, [0.03 - back, y, side], [0.08 - back, y, side], 0.0085);
  }
  turned(
    main,
    [-back - COUNTERWEIGHT_OFF, (low / 2 + low - 0.006) / 2, side],
    [0, 0, -1],
    [
      [0.006, -0.0158],
      [0.0095, -0.015],
      [0.011, -0.0125],
      [0.011, 0.0125],
      [0.0095, 0.015],
      [0.006, 0.0158],
    ],
    TUBE_SEGMENTS,
    TRIM,
  );
  main.rod([0.2, low / 2, side], [0.2, low - 0.006, side], 0.0025, ROD_SEGMENTS, TRIM, 'metal');
  const bellTarget = bell(
    main,
    [0.7, low / 2, side],
    [1, 0, 0],
    t.bellRadius,
    0.7 - bellStart,
    0.0105,
    SMALL_BELL_SEGMENTS,
  );

  const brace: Vec3 = [0.3, low / 2, 0];
  const slide = new PieceBuilder(scale, 1);
  const local = (p: Vec3): Vec3 => [p[0] - brace[0], p[1] - brace[1], p[2] - brace[2]];
  tubeAlong(
    slide,
    rounded(
      [
        local([TROMBONE_SLIDE_END, 0, 0]),
        local([0.7, 0, 0]),
        local([0.7, low, 0]),
        local([TROMBONE_SLIDE_END, low, 0]),
      ],
      0.035,
      4,
    ),
    [0.0088],
    TUBE_SEGMENTS,
    METAL,
  );
  for (const y of [0, low]) {
    ferrule(
      slide,
      local([TROMBONE_SLIDE_END, y, 0]),
      local([TROMBONE_SLIDE_END + 0.025, y, 0]),
      0.0102,
    );
  }
  slide.rod(local([0.3, 0, 0]), local([0.3, low, 0]), 0.0045, TUBE_SEGMENTS, TRIM, 'metal');
  slide.rod(
    local([0.7, low / 2, 0]),
    local([0.718, low / 2, 0]),
    0.006,
    TUBE_SEGMENTS,
    INSTRUMENT_COLORS.hardware,
  );

  tromboneSpace(main, slide, t.length, t.bellRadius, brace);

  const rotation = pointing(
    [0, -Math.sin(15 * MathUtils.DEG2RAD), -Math.cos(15 * MathUtils.DEG2RAD)],
    [0, 1, 0],
  );
  return {
    pieces: [
      main.build('instrument', hold('mouth', [0, 0, 0], rotation)),
      slide.build('slide', hold('instrument', [0, 0, 0], IDENTITY, scaled(brace))),
    ],
    palmL: scaled([TROMBONE_HAND_BRACE, low / 2, side / 2]),
    palmR: scaled([0, 0, 0.02]),
    // `docs/reference/wind-technique.md` 1.1.
    tubes: {
      tubeL: {
        bone: 'instrument',
        from: scaled([0.04, low / 2, 0]),
        to: scaled([0.3, low / 2, 0]),
      },
      tubeR: { bone: 'slide', from: scaled([0, -low / 2, 0]), to: scaled([0, low / 2, 0]) },
    },
    targets: [
      { ...bellTarget, from: scaled(bellTarget.from), to: scaled(bellTarget.to) },
      {
        kind: 'slide',
        bone: 'slide',
        from: scaled([0, 0, 0.02]),
        to: scaled([t.travel, 0, 0.02]),
        normal: [0, 0, 1],
        keys: null,
      },
    ],
  };
}

/**
 * The turn of the horn around the mouthpiece. `hornSpace()` of `wind-space.ts` uses the same turn,
 * so that no seat moves.
 */
const HORN_TURN = toQuat(
  new Quaternion()
    .setFromAxisAngle(new Vector3(1, 0, 0), 12 * MathUtils.DEG2RAD)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 12 * MathUtils.DEG2RAD)),
);

/**
 * In meters and degrees in the coil axes: coil in z = 0, +x right, +y up, +z toward the player,
 * angles from +x toward +y.
 */
const HORN = {
  /**
   * The middle of the mouthpiece rim, 0.17 m from the hoop. With the coil 0.3 m below the mouth,
   * the straight lead pipe looked like a drinking straw.
   */
  mouth: [-0.043, 0.207],
  leadEnd: 300,
  leadOut: 0.016,
  exit: 283,
  tail: 0.19,
  /**
   * The first of the 26 steps of one whole turn ending at the exit, at 48° past the last valve.
   */
  hoopFrom: 9,
  valves: [0.04, 0.05],
  valveStep: [0.02, -0.014],
  lever: [0.028, 0.03, 0.03],
  palmOut: 0.05,
  /**
   * The move from the middle of the bell opening to the right palm. The hoof of the pig is long,
   * so it fits only near the axis: at 4 cm in the bell or at 3.5 cm from the axis, it goes through
   * the wall.
   */
  palm: [-0.015, 0.012, 0.013],
} as const;

/**
 * Turns the coil from {@link HORN} axes to the piece axes, less {@link HORN_TURN}, fitting the
 * pig hornist (`PIG_HORN` of `pose/winds.ts`).
 */
const HORN_PLANE = pointing([0.733, -0.008, 0.681], [-0.111, 0.985, 0.131]);

/** The throat is wider than on the trumpet and the trombone, so that it takes the right hand. */
const HORN_FLARE: readonly BellStep[] = [
  [0, 0],
  [0.25, 0.5],
  [0.44, 0.75],
  [0.68, 0.9],
  [1, 1],
];

/** In meters. */
const HORN_THROAT = 0.028;

/**
 * Builds the double horn (`docs/reference/wind-technique.md` 2.2, 6.1), with the mouthpiece at
 * the origin. Parts lie in {@link HORN} axes and are turned by {@link HORN_PLANE}.
 */
function horn(): BrassBuild {
  const h = BRASS.horn;
  const f = HORN;
  const piece = new PieceBuilder();
  const plane = new Quaternion(...HORN_PLANE);
  const mouth = new Vector3(f.mouth[0], f.mouth[1], 0);
  const at = (x: number, y: number, z = 0): Vec3 =>
    toVec3(new Vector3(x, y, z).sub(mouth).applyQuaternion(plane));
  const along = (x: number, y: number, z = 0): Vector3 =>
    new Vector3(x, y, z).applyQuaternion(plane).normalize();
  const ring = (angle: number, r: number, out = 0): Vec3 =>
    at(r * Math.cos(angle), r * Math.sin(angle), out);
  const join = Math.atan2(mouth.y, mouth.x) + Math.acos(h.coilRadius / mouth.length());
  const into = new Vector3(-Math.sin(join), Math.cos(join), 0);
  mouthpiece(piece, toVec3(along(into.x, into.y)), 0.009, 0.065);
  const valve = (i: number, z = 0): Vec3 =>
    at(f.valves[0] + f.valveStep[0] * (i - 1.5), f.valves[1] + f.valveStep[1] * (i - 1.5), z);
  const leverTip = (i: number): Vec3 =>
    at(
      f.valves[0] + f.lever[0] + f.valveStep[0] * (i - 1.5) * 0.6,
      f.valves[1] + f.lever[1] + f.valveStep[1] * (i - 1.5) * 0.6,
      f.lever[2],
    );
  for (let i = 0; i < 4; i++) {
    piece.rod(valve(i, -0.02), valve(i, 0.02), 0.0105, TUBE_SEGMENTS, METAL, 'metal');
    piece.rod(valve(i, 0.02), valve(i, 0.024), 0.0115, TUBE_SEGMENTS, TRIM, 'metal');
    piece.bar(valve(i, 0.024), leverTip(i), 0.004, 0.0025, TRIM, 'metal');
  }
  const leadEnd = f.leadEnd * MathUtils.DEG2RAD;
  const leadSteps = 14;
  const lead: Vec3[] = [at(mouth.x + into.x * 0.06, mouth.y + into.y * 0.06)];
  for (let i = 0; i <= leadSteps; i++) {
    lead.push(ring(join + ((leadEnd - join) * i) / leadSteps, h.coilRadius, f.leadOut));
  }
  lead.push(ring(leadEnd + 0.3, h.coilRadius * 0.86, f.leadOut), valve(0, f.leadOut));
  tubeAlong(
    piece,
    lead,
    lead.map((_, i) => 0.0055 + (0.0025 * i) / (lead.length - 1)),
    TUBE_SEGMENTS,
    METAL,
  );
  const center = at(0, 0);
  const coilU = toVec3(along(1, 0));
  const coilV = toVec3(along(0, 1));
  for (const [r, from, to, first, last] of [
    [0.1, 100, 380, 0, 3],
    [0.076, 115, 365, 1, 2],
  ] as const) {
    tubeAlong(
      piece,
      [
        valve(first),
        ...arc(center, coilU, coilV, r, from * MathUtils.DEG2RAD, to * MathUtils.DEG2RAD, 14),
        valve(last),
      ],
      [0.006],
      TUBE_SEGMENTS,
      METAL,
    );
  }
  // Both legs leave the casing 6 mm from its axis, inside it: at 12 mm, one leg stood 0.3 cm out.
  for (let i = 1; i < 4; i++) {
    const x = f.valves[0] + f.valveStep[0] * (i - 1.5);
    const y = f.valves[1] + f.valveStep[1] * (i - 1.5);
    const reach = 0.035 + 0.012 * i;
    tubeAlong(
      piece,
      rounded(
        [
          at(x - 0.006, y, -0.012),
          at(x - 0.006, y + reach, -0.012),
          at(x + 0.006, y + reach, -0.012),
          at(x + 0.006, y, -0.012),
        ],
        0.008,
        1,
      ),
      [0.0045],
      TUBE_SEGMENTS,
      METAL,
    );
  }
  // The outer hoop starts at `hoopFrom`: starting one full turn back left its end 1.2 cm off the
  // lead pipe and the F loop.
  const exit = f.exit * MathUtils.DEG2RAD;
  const bellAxis = along(-Math.sin(exit), Math.cos(exit));
  const hoop: Vec3[] = [];
  const radii: number[] = [];
  const turnSteps = 26;
  for (let i = f.hoopFrom; i <= turnSteps; i++) {
    const share = i / turnSteps;
    const out = MathUtils.smoothstep(share, 0.55, 1);
    hoop.push(
      ring(
        exit - 2 * Math.PI * (1 - share),
        h.coilRadius * (0.9 + 0.1 * Math.min(1, share / 0.55)) + (f.tail - h.coilRadius) * out,
      ),
    );
    radii.push(0.0065 + (HORN_THROAT - 0.0065) * share * share);
  }
  const [first = [0, 0, 0], second = [0, 0, 0], ...rest] = hoop;
  const [firstRadius = 0, ...restRadii] = radii;
  // The branch clears the last valve slide, and the tail extends 2 cm into the throat of the bell.
  const branch = rounded([valve(3, 0.004), first, second], 0.02, 2);
  const tailEnd = toVec3(new Vector3(...ring(exit, f.tail)).addScaledVector(bellAxis, 0.02));
  tubeAlong(
    piece,
    [...branch, ...rest, tailEnd],
    [...branch.slice(0, -1).map(() => firstRadius), ...restRadii, HORN_THROAT],
    TUBE_SEGMENTS,
    METAL,
  );
  const bellTarget = bell(
    piece,
    toVec3(new Vector3(...ring(exit, f.tail)).addScaledVector(bellAxis, 0.2)),
    toVec3(bellAxis),
    h.bellRadius,
    0.2,
    HORN_THROAT,
    BELL_SEGMENTS,
    HORN_FLARE,
  );
  hornSpace(piece, h.coilRadius, h.bellRadius);
  return {
    pieces: [piece.build('instrument', hold('mouth', [0, 0, 0], HORN_TURN))],
    palmL: at(f.valves[0] + f.lever[0], f.valves[1] + f.lever[1], f.palmOut),
    palmR: toVec3(
      new Vector3(...f.palm).applyQuaternion(plane).add(new Vector3(...bellTarget.from)),
    ),
    tubes: {
      tubeL: { bone: 'instrument', from: leverTip(0), to: leverTip(2) },
      tubeR: { bone: 'instrument', from: ring(exit, f.tail), to: bellTarget.from },
    },
    targets: [bellTarget],
  };
}

/**
 * The radius at each distance below the rim, in meters. With a straight cone up to 5 cm below the
 * rim, the bell read as a funnel.
 */
const TUBA_FLARE: readonly (readonly [radius: number, below: number])[] = [
  [0.118, 0.19],
  [0.14, 0.135],
  [0.162, 0.1],
  [0.188, 0.065],
  [0.207, 0.035],
];

/** The points of the flare, counted from the bend, that bound the garland of nickel silver. */
const TUBA_GARLAND = [3, 4] as const;

/**
 * Adds the bell above the bend of the bell branch. The bands share their rings for a closed solid.
 */
function tubaBell(piece: PieceBuilder, bend: Vec3, axis: Vec3, top: number, radius: number): void {
  const flare = flowing(
    [
      [0.085, 0],
      ...TUBA_FLARE.map(([r, below]): ProfilePoint => [r, top - below]),
      [radius * 1.02, top - 0.01],
      [radius, top],
    ],
    FLARE_RINGS,
  );
  const [from, to] = [TUBA_GARLAND[0] * FLARE_RINGS, TUBA_GARLAND[1] * FLARE_RINGS];
  const at = transform(
    bend,
    toQuat(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), new Vector3(...axis))),
  );
  const bands: readonly (readonly [readonly ProfilePoint[], Rgb])[] = [
    [[[0, 0], ...flare.slice(0, from + 1)], METAL],
    [flare.slice(from, to + 1), TRIM],
    [[...flare.slice(to), ...openBell(flare)], METAL],
  ];
  for (const [profile, color] of bands) {
    piece.add(latheBand(profile, TUBA_SEGMENTS), color, at, 'metal');
  }
}

/** In meters in the drawing axes of {@link tuba}. */
const TUBA_VALVES = {
  x: 0.1,
  top: 0.475,
  bottom: 0.365,
  radius: 0.0125,
  z: [-0.06, -0.025, 0.01, 0.045],
} as const;

/**
 * In meters in the drawing axes of {@link tuba}. The loop crosses the front below the left grip:
 * with only the short slides at the right, the tuba read as a large saxophone.
 */
const TUBA_LONG_SLIDE = { upper: 0.33, lower: 0.26, front: -0.12, left: -0.11 } as const;

function tubaLongSlide(piece: PieceBuilder, at: (p: Vec3) => Vec3): void {
  const s = TUBA_LONG_SLIDE;
  const v = TUBA_VALVES;
  const front = v.z[0];
  const bow = (s.upper - s.lower) / 2;
  const upper = rounded(
    [at([v.x, 0.43, front]), at([0.06, s.upper, s.front]), at([s.left, s.upper, s.front])],
    0.03,
    1,
  );
  const around = arc(
    at([s.left, s.lower + bow, s.front]),
    [0, 1, 0],
    [-1, 0, 0],
    bow,
    0,
    Math.PI,
    4,
  );
  const lower = rounded(
    [
      at([s.left, s.lower, s.front]),
      at([0.1, s.lower, s.front]),
      at([v.x, v.bottom + 0.012, front]),
    ],
    0.03,
    1,
  );
  tubeAlong(piece, [...upper, ...around.slice(1, -1), ...lower], [0.0095], TUBE_SEGMENTS, METAL);
}

/**
 * Builds the top-action piston tuba (`docs/reference/wind-technique.md` 6.1), with the mouthpiece
 * at the origin in the axes of the player. `lead` is `SpeciesParams.tubaPipe`, in meters. The lead
 * pipe starts in front of the lips: with its end behind the rim, it goes into the chin of the
 * rhino.
 */
function tuba(lead: readonly [back: number, left: number]): BrassBuild {
  const [back, left] = lead;
  const t = BRASS.tuba;
  const v = TUBA_VALVES;
  const piece = new PieceBuilder();
  mouthpiece(piece, [0, 0, -1], 0.014, 0.09);
  // The drawing axes put the bottom bow at y = 0, 0.72 m below the mouthpiece.
  const bottom = new Vector3(-0.06 - left, -0.72, back - 0.2);
  const at = (p: Vec3): Vec3 => toVec3(new Vector3(...p).add(bottom));
  // The branch bends into the bell axis and ends 3 cm inside the bell: with a flat top at the
  // bend, the leaned bell left a notch of 2.2 cm on the outer side.
  const rise = 0.13;
  const lean = TUBA_BELL_LEAN.angle * MathUtils.DEG2RAD;
  const bellAxis = new Vector3(-Math.sin(lean), Math.cos(lean), 0);
  const bend = at([-0.06, TUBA_BELL_LEAN.bend, 0]);
  tubeAlong(
    piece,
    [at([-0.06, rise, 0]), bend, toVec3(new Vector3(...bend).addScaledVector(bellAxis, 0.03))],
    [0.068, 0.085, 0.084],
    TUBA_SEGMENTS,
    METAL,
  );
  const top = t.height - TUBA_BELL_LEAN.bend;
  tubaBell(piece, bend, toVec3(bellAxis), top, t.bellRadius);
  // The bow starts 2 cm inside the bell branch: starting at the bottom leaned the first ring 15°
  // and left a notch of 1.8 cm. The valve branch ends 0.7 cm above the valve bottoms so the middle
  // casings stand in it.
  tubeAlong(
    piece,
    [
      at([-0.06, rise + 0.02, 0]),
      ...arc(at([0.02, rise, 0]), [-1, 0, 0], [0, -1, 0], 0.08, 0, Math.PI, 6),
      at([v.x, v.bottom + 0.007, 0]),
    ],
    [0.066, 0.068, 0.066, 0.061, 0.055, 0.049, 0.044, 0.04, 0.03],
    TUBA_SEGMENTS,
    METAL,
  );
  const valveZ = v.z;
  for (const z of valveZ) {
    piston(piece, at([v.x, v.top, z]), v.radius, v.top - v.bottom, 0.026);
  }
  tubaLongSlide(piece, at);
  for (const [i, z] of valveZ.entries()) {
    if (i === 0) {
      continue;
    }
    const reach = 0.06 + 0.035 * i;
    tubeAlong(
      piece,
      rounded(
        [
          at([v.x, 0.43, z]),
          at([0.13 + 0.012 * i, 0.43, z]),
          at([0.13 + 0.012 * i, 0.43 - reach, z]),
          at([v.x, 0.43 - reach, z]),
          at([v.x, v.bottom + 0.012, z]),
        ],
        0.014,
        1,
      ),
      [0.0085],
      TUBE_SEGMENTS,
      METAL,
    );
  }
  // The bend stays 0.13 m in front of the rim, so that the lead pipe passes in front of the chin.
  const front = v.z[0];
  tubeAlong(
    piece,
    rounded(
      [
        at([v.x, v.top - 0.02, front]),
        at([v.x, v.top + 0.015, front - 0.035]),
        at([v.x, 0.65 - back / 4, 0.07 - back]),
        [0, 0, -0.09],
      ],
      0.08,
      4,
    ),
    [0.013, 0.012, 0.011, 0.01, 0.0095, 0.009, 0.0085, 0.008],
    TUBE_SEGMENTS,
    METAL,
  );
  tubaSpace(piece, at, back, t.height, t.bellRadius);
  const bellMouth = toVec3(new Vector3(...bend).addScaledVector(bellAxis, top));
  const bellTarget: PlayTarget = {
    kind: 'bell',
    bone: 'instrument',
    from: bellMouth,
    to: bellMouth,
    normal: toVec3(bellAxis),
    keys: null,
  };
  return {
    pieces: [piece.build('instrument', hold('mouth', [0, 0, 0], IDENTITY))],
    // The left palm is 0.17 m from the axis of the main branch. At 0.09 m, the paw of the rhino
    // goes into it.
    palmL: at([-0.22, 0.4, 0.06]),
    palmR: at([0.1, 0.47, 0.05]),
    tubes: {
      tubeL: { bone: 'instrument', from: at([-0.06, 0.3, 0]), to: at([-0.06, 0.5, 0]) },
      tubeR: { bone: 'instrument', from: at([0.1, 0.475, -0.06]), to: at([0.1, 0.475, 0.045]) },
    },
    targets: [bellTarget],
  };
}

/**
 * Builds a brass instrument (design 4.6, 4.7), with the mouthpiece at the origin. `scale` applies
 * only to the trumpet and the trombone, and `lead` (in meters) only to the tuba.
 */
export function buildBrass(
  id: BrassId,
  scale = 1,
  lead: readonly [back: number, left: number] = [0, 0],
): InstrumentModel {
  const built =
    id === 'horn'
      ? horn()
      : id === 'trumpet'
        ? trumpet(scale)
        : id === 'trombone'
          ? trombone(scale)
          : tuba(lead);
  const main = built.pieces[0];
  if (!main) {
    throw new Error(`The ${id} has no piece.`);
  }
  return {
    id,
    parent: 'chest',
    pieces: built.pieces,
    grips: {
      palmL: { bone: 'instrument', at: built.palmL },
      palmR: { bone: id === 'trombone' ? 'slide' : 'instrument', at: built.palmR },
      mouth: { bone: 'instrument', at: [0, 0, 0] },
      chin: null,
      ...built.tubes,
    },
    targets: built.targets,
    size: pieceSize(main),
  };
}
