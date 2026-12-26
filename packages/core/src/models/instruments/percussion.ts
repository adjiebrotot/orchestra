import { MathUtils, Matrix4, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { toQuat, toVec3 } from '../tuples.ts';
import type { Quat, Vec3 } from '../tuples.ts';
import { splitByFacing, transform } from '../mesh.ts';
import type { Finish, Rgb, Transform } from '../mesh.ts';
import { ball, box, cylinder, flowing, icosphere, lathe, latheBand, sweep } from '../primitives.ts';
import type { ProfilePoint } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize, placeCorners, pointing } from './piece.ts';
import type { PartSink } from './piece.ts';
import type { InstrumentId, InstrumentModel, InstrumentPiece, PlayTarget } from './types.ts';

/** Design 4.6. */
export type KettleCount = 2 | 3 | 4;

/**
 * The angle of each mallet below the level in the bind pose, toward the fingers, in radians
 * (`docs/reference/percussion-technique.md` 1). At 1.3 (15° from the fingers), the shaft leaves
 * the paw along the claws.
 */
const PAW_TILT: number = 30 * MathUtils.DEG2RAD;

/**
 * The grip of a mallet in the closed paw, in head heights `H` from the middle of the palm in the
 * bind pose (design 4.6).
 */
type MalletSpot = readonly [palm: number, fingers: number, thumb: number];

/**
 * The grip of the mallets in the paws of the badger mesh, where the claws curled 90° close on it.
 * At 120° curl, 11 to 20 faces at the knuckles turn over. At 90°, at most 5 do.
 */
const PAW_SPOT: MalletSpot = [0.08, -0.04, 0.018];

/** In meters (design 4.6). The heads have their real size (32, 29, 26, and 23 inches). */
export const TIMPANI = {
  /** The radius of each kettle at the corners of its first bowl of 8 faces, from the largest. */
  radii: [0.431, 0.391, 0.35, 0.31],
  keys: [
    [38, 45],
    [41, 48],
    [46, 53],
    [50, 57],
  ],
  headHeight: 0.76,
  arc: 0.74,
  /**
   * The distance of the outer kettles from the player, in meters. At `arc`, the third kettle cut
   * into the side of the elephant.
   */
  side: 0.95,
  /** The gap at the front on the arc so the trunk of the elephant stays between the kettles. */
  front: 0.12,
  /**
   * In radians (`docs/reference/percussion-technique.md` 1). At 30°, the shaft crossed under the
   * stump of the elephant at nearly a right angle to the forearm.
   */
  malletTilt: 60 * MathUtils.DEG2RAD,
  /** In head heights (`MalletSpot`). */
  malletSpotL: [0.06, 0.06, 0],
  malletSpotR: [0.06, 0.06, 0],
  /**
   * In meters (`docs/reference/percussion-technique.md` 1). At 0.165 m, the butt came out of the
   * lower forearm of the elephant. At 0.07 m, its tip showed on the side of the stump.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletButt: 0.04 as number,
  ball: 0.025,
  /** Thicker than {@link SHAFT}, which read as thin sticks in the large stump paws. */
  shaft: 0.007,
} as const;

/**
 * In meters (design 4.6). The bars are smaller than real bars because the short arms of the badger
 * reach only a narrow band: with real bars, the sharp bars stood out of reach.
 */
export const XYLOPHONE = {
  keys: [72, 101],
  /**
   * Below the shoulders of the badger. At 0.40 m, the mallets miss the far bars. At 0.72 m, they
   * strike from below.
   */
  barHeight: 0.44,
  pitch: 0.03,
  /** With 12 cm to 8 cm, fewer right strikes land within 5 mm than with 11 cm to 7 cm. */
  longest: 0.11,
  shortest: 0.07,
  /** At 0.40 m, the left wrist bends too far at the lowest bars and the paws go into the belly. */
  front: 0.42,
  rowGap: 0.005,
  head: 0.012,
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  mallet: 0.3 as number,
  /** The distance from the near end of a sharp bar (`docs/reference/percussion-technique.md` 9). */
  sharpStrike: 0.02,
  /**
   * In radians (`docs/reference/percussion-technique.md` 9). At 1.05, the shaft left the paw along
   * the claws with the claw tips off it.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletTilt: PAW_TILT,
  malletSpot: PAW_SPOT,
} as const;

/** In meters (design 4.6, `docs/reference/percussion-technique.md` 6). */
export const SNARE_DRUM = {
  radius: 0.15,
  depth: 0.13,
  top: 0.46,
  forward: 0.45,
  malletTilt: PAW_TILT,
  malletSpot: PAW_SPOT,
  tip: 0.008,
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  stick: 0.3 as number,
  /**
   * In meters (`docs/reference/percussion-technique.md` 6): one third of the whole stick. With
   * 0.24 m in front of the grip, the badger missed strikes. With 0.04 m behind, the grip sat 12%
   * up from the butt.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletButt: 0.15 as number,
} as const;

/**
 * The height of the standing badger (1.038 m) over the US adult mean height of 1.683 m (CDC,
 * Vital and Health Statistics series 3, no. 46, tables 9 and 11).
 */
const BADGER_SCALE = 1.038 / 1.683;

/** In meters (Vic Firth BD3, `docs/reference/percussion-technique.md` 5). */
const BEATER = { length: 0.419, head: 0.0349 } as const;

/** In meters and degrees (design 4.6, `docs/reference/percussion-technique.md` 5). */
export const BASS_DRUM = {
  /**
   * With the right head 0.23 m or 0.26 m to the right, the left forearm goes into the belly,
   * deeper at 0.26 m. At y = 0.48 m with a 36-inch drum, the snout touched the top hoop. Moving 4
   * cm further forward puts the beater short of its targets.
   */
  center: [0.0847, 0.45, -0.49],
  /** A 32 by 16 inch concert bass drum at {@link BADGER_SCALE}. */
  radius: 0.4064 * BADGER_SCALE,
  depth: 0.4064 * BADGER_SCALE,
  /** The turn of the drum axis from +x around +y, in degrees. */
  turn: 0,
  /**
   * In radians (`docs/reference/percussion-technique.md` 5). At {@link PAW_TILT}, the paw bent
   * more on the forearm than here (p95). At 0.9, the claw tips stood off the shaft and the paw
   * twisted.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletTilt: 0.7 as number,
  /** At {@link PAW_SPOT}, the claw tips stood off the steeper shaft. */
  malletSpot: [PAW_SPOT[0], PAW_SPOT[1], 0.05],
  /**
   * In meters (`docs/reference/percussion-technique.md` 5). At 14 cm, the butt end came out of the
   * forearm in some strikes.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletButt: 0.095 as number,
  /**
   * The unscaled front length of a real beater. At {@link BADGER_SCALE} (14.2 cm), only 5 cm of
   * the shaft showed between the fist and the head.
   */
  mallet: (2 * BEATER.length) / 3 - BEATER.head,
  ball: BEATER.head * BADGER_SCALE,
} as const;

/** In meters (design 4.6). */
export const TAMBOURINE = {
  /** Kept for the trap table footprint so seats do not move. */
  mount: [0.25, 0.45, -0.35],
  /** In the axes of the left-paw piece ({@link TRIANGLE_PINCH}). */
  grip: [0, -0.106, 0.0225],
} as const;

/** In meters in the player axes (design 4.6, `docs/reference/percussion-technique.md` 8). */
const TRAP_TABLE = {
  top: 0.42,
  min: [-0.36, -0.44],
  max: [0.26, -0.2],
  /** Keeps the lower side of the hanging triangle 0.8 cm over the pad. */
  hook: [-0.25, 0.65, -0.12],
  /**
   * The distance of the stand post to the left of the hook. At 0.04 m, the empty post stood close
   * beside the left arm.
   */
  post: 0.12,
} as const;

/** Design 4.6, 5.3. */
export interface TablePlace {
  /** In the player axes. */
  readonly at: Vec3;
  /** The world rotation of the paw from the bind pose that places the piece on the table. */
  readonly hand: Quat;
}

/**
 * Design 4.6, 5.3. The tambourine lies toward the middle and far edge of the table: at the left
 * and near edge, the lower corner of the held triangle went into its head.
 */
export const TABLE_PLACES = {
  tambourine: {
    at: [0, TRAP_TABLE.top + 0.0225, -0.29],
    hand: toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -54 * MathUtils.DEG2RAD)),
  },
  triangle: {
    at: TRAP_TABLE.hook,
    hand: [-0.664463, 0.241845, 0.241845, 0.664463],
  },
  beater: {
    at: [0.2, TRAP_TABLE.top + 0.008, -0.2],
    hand: toQuat(
      new Quaternion().setFromRotationMatrix(
        new Matrix4().makeBasis(new Vector3(0, 1, 0), new Vector3(0, 0, 1), new Vector3(1, 0, 0)),
      ),
    ),
  },
} as const satisfies Readonly<Record<'tambourine' | 'triangle' | 'beater', TablePlace>>;

/** In meters and radians (design 4.6). */
export const TRIANGLE = {
  /**
   * At 1, the claw tips stood off the beater and never grasped it. With {@link PAW_TILT}, the paw
   * turn jumped.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletTilt: 0.6 as number,
  malletSpot: PAW_SPOT,
  /**
   * Sticks out 2 cm behind the paw (`docs/reference/percussion-technique.md` 1). At 4 cm, it
   * stayed inside the paw.
   */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  malletButt: 0.07 as number,
  side: 0.17,
  bend: 0.012,
  gap: 0.014,
  rod: 0.005,
  beater: 0.0035,
} as const;

/** In meters in the triangle piece axes (`docs/reference/percussion-technique.md` 8). */
export const TRIANGLE_CLIP = {
  clip: [0, 0.035, 0],
  /** At -0.025 m, the clip end and the top corner stayed inside the paw. */
  clipEnd: [0, -0.06, 0],
  loop: [0.006, -0.08],
  top: -0.07,
} as const satisfies Readonly<
  Record<'clip' | 'clipEnd', Vec3> & { loop: readonly number[]; top: number }
>;

/**
 * The left-paw hold for the triangle and the tambourine (design 4.6). With the origin 5 cm in
 * front of the palm in the hook of the claws, the claws curled 118°, folded their knuckle rows,
 * and still stood off the clip.
 */
const TRIANGLE_PINCH = {
  at: spotOffset(PAW_SPOT, 'malletL'),
  turn: toQuat(new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 90 * MathUtils.DEG2RAD)),
} satisfies { readonly at: Vec3; readonly turn: Quat };

/** The grip line of the clip in the bind pose of the hanging left paw. */
export const TRIANGLE_GRIP_LINE: Vec3 = [0, Math.sin(PAW_TILT), Math.cos(PAW_TILT)];

const KETTLE_SEGMENTS = 64;

/** Scales the 32-face kettle radius so its bounding box matches the earlier 8-face kettle. */
const KETTLE_FIT = Math.cos(Math.PI / 8) / Math.cos(Math.PI / 32);

/** In meters. `index` 0 is the largest kettle. */
export function kettleHeadRadius(index: number): number {
  return (TIMPANI.radii[index] ?? 0) * KETTLE_FIT;
}

/** In meters, or in kettle or head radii where noted (design 4.6). */
const KETTLE = {
  hoop: { width: 0.016, chrome: 0.014, band: 0.034 },
  /** The inner radius of the shaded head rim as a share of the head radius, and its linear shade. */
  headRim: { inner: 0.92, shade: 0.72 },
  rods: 8,
  rod: [0.013, 0.008],
  lug: [0.02, 0.03, 0.012],
  /** `below` in kettle radii, `radius` in head radii, `section` (height, width) in meters. */
  base: { below: 0.98, radius: 0.9, section: [0.022, 0.018] },
  /** The reach in head radii and the height of each caster in meters. */
  foot: [0.98, 0.035],
  /** `toe` and `heel` are (reach in head radii, height in meters). */
  pedal: { toe: [0.45, 0.15], heel: [0.92, 0.035], width: 0.09 },
} as const;

const BASE_SEGMENTS = 48;

const SHARPS: ReadonlySet<number> = new Set([1, 3, 6, 8, 10]);

/** Turns piece +x to the front of the player (-z), with +y up. */
const FORWARD = toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), Math.PI / 2));

/** Two kettles up to C3, three up to F3, and four above (design 4.6). */
export function kettleCount(highestKey: number): KettleCount {
  if (highestKey <= TIMPANI.keys[1][1]) {
    return 2;
  }
  return highestKey <= TIMPANI.keys[2][1] ? 3 : 4;
}

/** In meters (`docs/reference/percussion-technique.md` 1). */
const MALLET_BUTT = 0.04;

/** In meters. */
export function malletButt(id: InstrumentId): number {
  switch (id) {
    case 'timpani':
      return TIMPANI.malletButt;
    case 'bass-drum':
      return BASS_DRUM.malletButt;
    case 'small-percussion':
      return TRIANGLE.malletButt;
    case 'snare-drum':
      return SNARE_DRUM.malletButt;
    default:
      return MALLET_BUTT;
  }
}

/** Converts a {@link MalletSpot} into a palm offset in the bind-pose axes, in head heights. */
function spotOffset(spot: MalletSpot, bone: 'malletL' | 'malletR'): Vec3 {
  const [palm, fingers, thumb] = spot;
  return [bone === 'malletL' ? palm : -palm, -fingers, -thumb];
}

interface HandTool {
  readonly piece: InstrumentPiece;
  readonly target: PlayTarget;
}

/** Adds mallet geometry along +x from the grip at the origin. */
type MalletLook = (piece: PieceBuilder, length: number, butt: number) => void;

type BoxFace = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';

/** In the corner order of `box()` of `primitives.ts`. */
const BOX_FACES: readonly BoxFace[] = ['+x', '-x', '+y', '-y', '+z', '-z'];

function openBox(
  width: number,
  height: number,
  depth: number,
  faces: readonly BoxFace[],
): number[] {
  const all = box(width, height, depth);
  return BOX_FACES.flatMap((face, i) =>
    faces.includes(face) ? all.slice(i * 18, i * 18 + 18) : [],
  );
}

/**
 * Adds a box strut with only its outer face and two sides (`size` is width, depth toward
 * `outward`).
 */
function strut(
  piece: PieceBuilder,
  from: Vec3,
  to: Vec3,
  size: readonly [width: number, depth: number],
  outward: Vec3,
  color: Rgb,
  finish: Finish,
): void {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  const corners = openBox(a.distanceTo(b), size[1], size[0], ['+y', '+z', '-z']);
  const middle = toVec3(a.clone().add(b).multiplyScalar(0.5));
  piece.add(corners, color, transform(middle, pointing(toVec3(b.sub(a)), outward)), finish);
}

/** Turns the y axis of a lathe onto the x axis of a mallet. */
const ALONG_X = toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), -Math.PI / 2));

/** In meters. */
const SHAFT = 0.0055;

/** A mallet with a round head on a turned shaft. */
function roundMallet(
  head: number,
  headColor: Rgb,
  headFinish: Finish,
  segments = 18,
  shaftRadius = SHAFT,
  shaftColor: Rgb = INSTRUMENT_COLORS.stick,
): MalletLook {
  return (piece, length, butt) => {
    const shaft: readonly ProfilePoint[] = [
      [0, -butt],
      [shaftRadius, -butt],
      [shaftRadius, length - 0.5 * head],
    ];
    piece.add(latheBand(shaft, 10), shaftColor, transform([0, 0, 0], ALONG_X), 'varnish');
    piece.add(
      ball(head, segments, segments / 2),
      headColor,
      transform([length, 0, 0], ALONG_X),
      headFinish,
    );
  };
}

/** Design 4.6. */
const SNARE_STICK: MalletLook = (piece, length, butt) => {
  const tip = SNARE_DRUM.tip;
  const profile: readonly ProfilePoint[] = [
    [0, -butt],
    [SHAFT, 0.004 - butt],
    [SHAFT, length - 0.1],
    [0.45 * SHAFT, length - 0.013],
    [0.8 * tip, length - 0.006],
    [tip, length],
    [0.7 * tip, length + 0.6 * tip],
    [0, length + tip],
  ];
  piece.add(lathe(profile, 12), INSTRUMENT_COLORS.stick, transform([0, 0, 0], ALONG_X), 'varnish');
};

const TRIANGLE_BEATER: MalletLook = (piece, length, butt) => {
  const metal = INSTRUMENT_COLORS.silver;
  piece.rod([0.03, 0, 0], [length, 0, 0], TRIANGLE.beater, 10, metal, 'metal');
  piece.rod([-butt, 0, 0], [0.03, 0, 0], 0.006, 12, INSTRUMENT_COLORS.hardware);
};

interface MalletHold {
  readonly length: number;
  /** In radians below the level in the bind pose. */
  readonly tilt: number;
  readonly spot: MalletSpot;
  readonly butt: number;
  readonly look: MalletLook;
  /** The radius of the footprint icosphere, or 0 for none, so look changes do not shift seats. */
  readonly space: number;
}

function mallet(bone: 'malletL' | 'malletR', m: MalletHold): HandTool {
  const piece = new PieceBuilder();
  m.look(piece, m.length, m.butt);
  piece.footprintRod([-m.butt, 0, 0], [m.length, 0, 0], SHAFT, 4);
  if (m.space > 0) {
    piece.footprint(icosphere(m.space), transform([m.length, 0, 0]));
  }
  const palm = bone === 'malletL' ? 'palmL' : 'palmR';
  const turn =
    m.tilt === 0
      ? FORWARD
      : toQuat(
          new Quaternion()
            .setFromAxisAngle(new Vector3(1, 0, 0), -m.tilt)
            .multiply(new Quaternion(...FORWARD)),
        );
  return {
    piece: piece.build(bone, hold(palm, spotOffset(m.spot, bone), turn)),
    target: {
      kind: 'mallet-head',
      bone,
      from: [m.length, 0, 0],
      to: [m.length, 0, 0],
      normal: [0, -1, 0],
      keys: null,
    },
  };
}

function malletPair(m: MalletHold, right: MalletHold = m): readonly [HandTool, HandTool] {
  return [mallet('malletL', m), mallet('malletR', right)];
}

const DRUM_SEGMENTS = 48;

/** In meters (design 4.6). */
interface DrumLook {
  readonly segments: number;
  readonly shell: Rgb;
  readonly shellFinish: Finish;
  readonly hoop: {
    readonly width: number;
    readonly down: number;
    readonly rise: number;
    readonly color: Rgb;
    readonly finish: Finish;
  };
  readonly lugs: { readonly count: number; readonly size: readonly [number, number, number] };
}

function addDrum(
  piece: PieceBuilder,
  center: Vec3,
  axis: Vec3,
  radius: number,
  depth: number,
  look: DrumLook,
): void {
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(...axis).normalize(),
  );
  const at = transform(center, toQuat(turn));
  const end = depth / 2;
  // Shared rings keep the drum one closed solid for the clearance probes (design 9.3).
  const { hoop, lugs } = look;
  const out = radius + hoop.width;
  const inside = radius - 0.003;
  const rim = end + hoop.rise;
  const steps: readonly (readonly [readonly ProfilePoint[], Rgb, Finish])[] = [
    [
      [
        [0, -end],
        [inside, -end],
      ],
      INSTRUMENT_COLORS.drumHead,
      'matte',
    ],
    [
      [
        [inside, -end],
        [inside, -rim],
        [out, -rim],
        [out, hoop.down - end],
        [radius, hoop.down - end],
      ],
      hoop.color,
      hoop.finish,
    ],
    [
      [
        [radius, hoop.down - end],
        [radius, end - hoop.down],
      ],
      look.shell,
      look.shellFinish,
    ],
    [
      [
        [radius, end - hoop.down],
        [out, end - hoop.down],
        [out, rim],
        [inside, rim],
        [inside, end],
      ],
      hoop.color,
      hoop.finish,
    ],
    [
      [
        [inside, end],
        [0, end],
      ],
      INSTRUMENT_COLORS.drumHead,
      'matte',
    ],
  ];
  for (const [profile, color, finish] of steps) {
    piece.add(latheBand(profile, look.segments), color, at, finish);
  }
  const [lugWidth, lugLength, lugDepth] = lugs.size;
  const rodLength = depth - 2 * hoop.down;
  const parts: number[] = [];
  const rods: number[] = [];
  for (let i = 0; i < lugs.count; i++) {
    const a = ((i + 0.5) / lugs.count) * 2 * Math.PI;
    const spin = toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a));
    const place = (lift: number): Transform =>
      transform([(radius + lift) * Math.sin(a), 0, (radius + lift) * Math.cos(a)], spin);
    parts.push(
      ...placeCorners(
        openBox(lugWidth, lugLength, lugDepth, ['+x', '-x', '+y', '-y', '+z']),
        place(lugDepth / 2),
      ),
    );
    rods.push(...placeCorners(openBox(0.004, rodLength, 0.004, ['+x', '-x', '+z']), place(0.004)));
  }
  piece.add(rods, INSTRUMENT_COLORS.silver, at, 'metal');
  piece.add(parts, INSTRUMENT_COLORS.silver, at, 'metal');
}

function drumSpace(piece: PartSink, center: Vec3, axis: Vec3, radius: number, depth: number): void {
  const corners = lathe(
    [
      [radius, -depth / 2],
      [radius, depth / 2],
    ],
    12,
  );
  const [top, rest] = splitByFacing(corners, [0, 1, 0], 0.99);
  const [bottom, wall] = splitByFacing(rest, [0, -1, 0], 0.99);
  const turn = new Quaternion().setFromUnitVectors(
    new Vector3(0, 1, 0),
    new Vector3(...axis).normalize(),
  );
  const at = transform(center, toQuat(turn));
  piece.add(wall, INSTRUMENT_COLORS.drumShell, at);
  piece.add([...top, ...bottom], INSTRUMENT_COLORS.drumHead, at);
}

function addKettle(piece: PieceBuilder, center: Vec3, r: number): void {
  const y = TIMPANI.headHeight;
  const { hoop, base, foot, pedal } = KETTLE;
  const colors = INSTRUMENT_COLORS;
  const at = transform(center);
  const head = KETTLE_FIT * r;
  const chrome = y - hoop.chrome;
  const under = chrome - hoop.band;
  // Shared rings keep the kettle one closed solid for the clearance probes (design 9.3).
  const out = head + hoop.width;
  const steps: readonly (readonly [readonly ProfilePoint[], Rgb, Finish])[] = [
    [
      [
        ...flowing(
          [
            [0, y - 1.05 * r],
            [0.4 * head, y - 1 * r],
            [0.68 * head, y - 0.89 * r],
            [0.87 * head, y - 0.7 * r],
            [0.97 * head, y - 0.45 * r],
            [head, y - 0.2 * r],
          ],
          3,
        ),
        [head, under],
      ],
      colors.kettle,
      'metal',
    ],
    [
      [
        [head, under],
        [out, under],
        [out, chrome],
      ],
      colors.timpaniBlack,
      'lacquer',
    ],
    [
      [
        [out, chrome],
        [head, y],
      ],
      colors.silver,
      'metal',
    ],
  ];
  for (const [profile, color, finish] of steps) {
    piece.add(latheBand(profile, KETTLE_SEGMENTS), color, at, finish);
  }
  const innerHead = head * KETTLE.headRim.inner;
  const rimCorners = latheBand(
    [
      [head, y],
      [innerHead, y],
    ],
    KETTLE_SEGMENTS,
  );
  const rimMid = (head + innerHead) / 2;
  const rimColors: number[] = [];
  for (let i = 0; i < rimCorners.length; i += 3) {
    const scale =
      Math.hypot(rimCorners[i] ?? 0, rimCorners[i + 2] ?? 0) > rimMid ? KETTLE.headRim.shade : 1;
    rimColors.push(
      colors.drumHead[0] * scale,
      colors.drumHead[1] * scale,
      colors.drumHead[2] * scale,
    );
  }
  piece.add(rimCorners, colors.drumHead, at, 'drumhead', rimColors);
  piece.add(
    latheBand(
      [
        [innerHead, y],
        [0, y],
      ],
      KETTLE_SEGMENTS,
    ),
    colors.drumHead,
    at,
    'drumhead',
  );
  const low = y - base.below * r;
  const [lugWidth, lugHeight, lugDepth] = KETTLE.lug;
  const around = (radius: number, height: number, turn: number): Vec3 => [
    center[0] + radius * Math.sin(turn),
    height,
    center[2] + radius * Math.cos(turn),
  ];
  for (let i = 0; i < KETTLE.rods; i++) {
    const turn = (i / KETTLE.rods) * 2 * Math.PI;
    const outward: Vec3 = [Math.sin(turn), 0, Math.cos(turn)];
    strut(
      piece,
      around(out, under + 0.002, turn),
      around(base.radius * head + base.section[1] / 2, low, turn),
      KETTLE.rod,
      outward,
      colors.timpaniBlack,
      'lacquer',
    );
    piece.add(
      openBox(lugWidth, lugHeight, lugDepth, ['+x', '-x', '+y', '+z']),
      colors.silver,
      transform(
        around(out + lugDepth / 2 - 0.004, under + lugHeight / 2, turn),
        toQuat(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn)),
      ),
      'metal',
    );
  }
  const [ringHeight, ringWidth] = base.section;
  const inner = base.radius * head;
  piece.add(
    latheBand(
      [
        [inner + ringWidth, low - ringHeight / 2],
        [inner + ringWidth, low + ringHeight / 2],
        [inner, low + ringHeight / 2],
      ],
      BASE_SEGMENTS,
    ),
    colors.timpaniBlack,
    at,
    'lacquer',
  );
  const toPlayer = Math.atan2(-center[0], -center[2]);
  const [reach, caster] = foot;
  for (let leg = 0; leg < 3; leg++) {
    const turn = toPlayer + ((leg + 0.5) / 3) * 2 * Math.PI;
    const outward: Vec3 = [Math.sin(turn), 0, Math.cos(turn)];
    const end = around(reach * head, caster, turn);
    strut(
      piece,
      around(inner + ringWidth / 2, low, turn),
      end,
      [0.02, 0.014],
      outward,
      colors.timpaniBlack,
      'lacquer',
    );
    piece.add(
      openBox(0.03, caster, 0.03, ['+x', '-x', '+y', '+z', '-z']),
      colors.hardware,
      transform([end[0], caster / 2, end[2]]),
    );
  }
  const toe = around(pedal.toe[0] * head, pedal.toe[1], toPlayer);
  const heel = around(pedal.heel[0] * head, pedal.heel[1], toPlayer);
  const step = new Vector3(...heel).sub(new Vector3(...toe));
  piece.add(
    box(step.length(), 0.014, pedal.width),
    colors.timpaniBlack,
    transform(
      toVec3(new Vector3(...toe).addScaledVector(step, 0.5)),
      pointing(toVec3(step), [0, 1, 0]),
    ),
    'metal',
  );
  strut(
    piece,
    toe,
    around(pedal.toe[0] * head, y - 0.96 * r, toPlayer),
    [0.016, 0.016],
    [Math.sin(toPlayer), 0, Math.cos(toPlayer)],
    colors.timpaniBlack,
    'lacquer',
  );
}

const KETTLE_SPACE_SEGMENTS = 16;

const KETTLE_SPACE_FIT = Math.cos(Math.PI / 8) / Math.cos(Math.PI / 16);

/** Adds the layout footprint of one kettle so detail changes do not move seats (design 4.6). */
function addKettleSpace(piece: PieceBuilder, center: Vec3, r: number): void {
  const y = TIMPANI.headHeight;
  const head = KETTLE_SPACE_FIT * r;
  const profile: readonly ProfilePoint[] = [
    [0, y - 1.05 * r],
    [0.45 * head, y - 0.98 * r],
    [0.75 * head, y - 0.8 * r],
    [0.93 * head, y - 0.5 * r],
    [head, y - 0.2 * r],
    [head, y - 0.035],
    [head, y],
  ];
  piece.footprint(lathe(profile, KETTLE_SPACE_SEGMENTS), transform(center));
  for (let leg = 0; leg < 3; leg++) {
    const turn = ((leg + 0.5) / 3) * 2 * Math.PI + Math.PI / 2;
    const top = new Vector3(
      0.55 * head * Math.sin(turn),
      y - 0.9 * r,
      0.55 * head * Math.cos(turn),
    );
    const foot = new Vector3(0.85 * head * Math.sin(turn), 0.01, 0.85 * head * Math.cos(turn));
    piece.footprintRod(
      toVec3(top.add(new Vector3(...center))),
      toVec3(foot.add(new Vector3(...center))),
      0.012,
      4,
    );
  }
}

/** Builds the timpani with the largest `kettles` of {@link TIMPANI} (design 4.6). */
export function buildTimpani(kettles: KettleCount): InstrumentModel {
  const t = TIMPANI;
  const piece = new PieceBuilder();
  const radii = t.radii.slice(0, kettles);
  const widths = radii.map((r) => 2 * Math.asin((r / Math.cos(Math.PI / 8) + 0.03) / t.arc));
  const split = Math.ceil(radii.length / 2);
  const front = 2 * Math.asin(t.front / 2 / t.arc);
  const leftWidth = widths.slice(0, split).reduce((sum, w) => sum + w, 0);
  const total = widths.reduce((sum, w) => sum + w, 0);
  let angle = t.front > 0 ? -(leftWidth + front / 2) : -total / 2;
  const targets: PlayTarget[] = [];
  for (const [i, r] of radii.entries()) {
    if (i === split) {
      angle += front;
    }
    const w = widths[i] ?? 0;
    const a = angle + w / 2;
    angle += w;
    const distance = i === split - 1 || i === split ? t.arc : Math.max(t.arc, t.side);
    const center: Vec3 = [distance * Math.sin(a), 0, -distance * Math.cos(a)];
    const y = t.headHeight;
    addKettle(piece, center, r);
    addKettleSpace(piece, center, r);
    const keys = t.keys[i] ?? t.keys[0];
    const point = toVec3(new Vector3(...center).add(new Vector3(0, y, 0)));
    targets.push({
      kind: 'head',
      bone: 'instrument',
      from: point,
      to: point,
      normal: [0, 1, 0],
      keys,
    });
  }
  const tilt = t.malletTilt;
  const timpaniMallet: MalletHold = {
    length: 0.3,
    tilt,
    spot: t.malletSpotL,
    butt: t.malletButt,
    look: roundMallet(
      t.ball,
      INSTRUMENT_COLORS.felt,
      'felt',
      10,
      t.shaft,
      INSTRUMENT_COLORS.malletShaft,
    ),
    space: t.ball,
  };
  const [left, right] = malletPair(timpaniMallet, { ...timpaniMallet, spot: t.malletSpotR });
  const instrument = piece.build('instrument', hold('floor'));
  return {
    id: 'timpani',
    parent: 'root',
    pieces: [instrument, left.piece, right.piece],
    grips: handGrips(),
    targets: [...targets, left.target, right.target],
    size: pieceSize(instrument),
  };
}

function handGrips(): InstrumentModel['grips'] {
  return {
    palmL: { bone: 'malletL', at: [0, 0, 0] },
    palmR: { bone: 'malletR', at: [0, 0, 0] },
    mouth: null,
    chin: null,
  };
}

function tripodSpace(piece: PartSink, base: Vec3, top: Vec3, spread: number): void {
  const color = INSTRUMENT_COLORS.hardware;
  piece.rod(base, top, 0.01, 12, color);
  const knee = toVec3(new Vector3(...base).add(new Vector3(0, 0.12, 0)));
  // Raised by one leg radius so the slanted end stays above the floor.
  const leg = 0.007;
  for (let i = 0; i < 3; i++) {
    const a = (i * 120 + 60) * MathUtils.DEG2RAD;
    const foot = new Vector3(...base).add(
      new Vector3(spread * Math.sin(a), leg, spread * Math.cos(a)),
    );
    piece.rod(knee, toVec3(foot), leg, 10, color);
  }
}

/**
 * 20 faces around the axis: 16 faces showed corners on the large head in close shots (design 4.6).
 */
const BASS_DRUM_LOOK: DrumLook = {
  segments: 64,
  shell: INSTRUMENT_COLORS.drumShell,
  shellFinish: 'varnish',
  hoop: {
    width: 0.014,
    down: 0.03,
    rise: 0.006,
    color: INSTRUMENT_COLORS.drumHoop,
    finish: 'varnish',
  },
  lugs: { count: 12, size: [0.022, 0.07, 0.012] },
};

function addBassDrumStand(piece: PieceBuilder, axis: Vector3, across: Vector3): void {
  const { center, radius } = BASS_DRUM;
  const black = INSTRUMENT_COLORS.timpaniBlack;
  const floor = new Vector3(center[0], 0, center[2]);
  const caster = 0.03;
  const side = 0.57 * radius;
  const pad = center[1] - Math.sqrt(radius * radius - side * side) - 0.012;
  for (const s of [-1, 1]) {
    const top = floor
      .clone()
      .addScaledVector(across, s * side)
      .setY(pad);
    for (const t of [-1, 1]) {
      const foot = floor
        .clone()
        .addScaledVector(across, s * 0.62 * radius)
        .addScaledVector(axis, t * 0.55 * radius)
        .setY(caster);
      strut(
        piece,
        toVec3(top.clone().addScaledVector(axis, t * 0.03)),
        toVec3(foot),
        [0.02, 0.016],
        toVec3(across.clone().multiplyScalar(s)),
        black,
        'lacquer',
      );
      piece.add(
        openBox(0.03, caster, 0.03, ['+x', '-x', '+y', '+z', '-z']),
        INSTRUMENT_COLORS.hardware,
        transform([foot.x, caster / 2, foot.z]),
      );
    }
    piece.add(
      box(0.12, 0.024, 0.045),
      INSTRUMENT_COLORS.hardware,
      transform(toVec3(top.clone().setY(pad + 0.004)), pointing(toVec3(axis), [0, 1, 0])),
    );
  }
  piece.bar(
    toVec3(
      floor
        .clone()
        .addScaledVector(across, -0.62 * radius)
        .setY(0.08),
    ),
    toVec3(
      floor
        .clone()
        .addScaledVector(across, 0.62 * radius)
        .setY(0.08),
    ),
    0.02,
    0.02,
    black,
    'lacquer',
  );
}

/** Design 4.6. */
export function buildBassDrum(): InstrumentModel {
  const piece = new PieceBuilder();
  const { radius, depth, center } = BASS_DRUM;
  const axis = new Vector3(1, 0, 0).applyQuaternion(
    new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), BASS_DRUM.turn * MathUtils.DEG2RAD),
  );
  const normal = toVec3(axis);
  addDrum(piece, center, normal, radius, depth, BASS_DRUM_LOOK);
  const across = new Vector3(axis.z, 0, -axis.x).normalize();
  addBassDrumStand(piece, axis, across);
  const space = piece.space();
  drumSpace(space, center, normal, radius, depth);
  for (const side of [-1, 1]) {
    const foot = new Vector3(center[0], 0, center[2]).addScaledVector(across, side * 0.57 * radius);
    space.rod(
      toVec3(foot),
      toVec3(foot.clone().add(new Vector3(0, center[1] - radius + 0.02, 0))),
      0.012,
      4,
      INSTRUMENT_COLORS.hardware,
    );
  }
  const barMiddle = new Vector3(center[0], 0.025, center[2]);
  space.bar(
    toVec3(barMiddle.clone().addScaledVector(across, -0.71 * radius)),
    toVec3(barMiddle.clone().addScaledVector(across, 0.71 * radius)),
    0.03,
    0.03,
    INSTRUMENT_COLORS.hardware,
  );
  const beater = mallet('malletR', {
    length: BASS_DRUM.mallet,
    tilt: BASS_DRUM.malletTilt,
    spot: BASS_DRUM.malletSpot,
    butt: BASS_DRUM.malletButt,
    look: roundMallet(BASS_DRUM.ball, INSTRUMENT_COLORS.felt, 'felt', 10),
    space: BASS_DRUM.ball,
  });
  const instrument = piece.build('instrument', hold('floor'));
  const head = toVec3(new Vector3(...center).addScaledVector(axis, depth / 2));
  return {
    id: 'bass-drum',
    parent: 'root',
    pieces: [instrument, beater.piece],
    grips: { palmL: null, palmR: { bone: 'malletR', at: [0, 0, 0] }, mouth: null, chin: null },
    targets: [
      { kind: 'head', bone: 'instrument', from: head, to: head, normal, keys: null },
      beater.target,
    ],
    size: pieceSize(instrument),
  };
}

/** Design 4.6. */
const SNARE_DRUM_LOOK: DrumLook = {
  segments: DRUM_SEGMENTS,
  shell: INSTRUMENT_COLORS.drumShell,
  shellFinish: 'varnish',
  hoop: {
    width: 0.008,
    down: 0.018,
    rise: 0.005,
    color: INSTRUMENT_COLORS.silver,
    finish: 'metal',
  },
  lugs: { count: 10, size: [0.016, 0.05, 0.012] },
};

function addSnares(piece: PieceBuilder, center: Vec3): void {
  const { radius, depth } = SNARE_DRUM;
  const metal = INSTRUMENT_COLORS.silver;
  piece.add(
    openBox(0.012, 0.045, 0.026, ['+x', '+y', '-y', '+z', '-z']),
    metal,
    transform([center[0] + radius + 0.006, center[1], center[2]]),
    'metal',
  );
  piece.add(
    openBox(2 * radius - 0.02, 0.003, 0.07, ['-y', '+z', '-z']),
    metal,
    transform([center[0], center[1] - depth / 2 - 0.0015, center[2]]),
    'metal',
  );
}

function addStand(piece: PieceBuilder, base: Vec3, top: Vec3, spread: number): void {
  const black = INSTRUMENT_COLORS.timpaniBlack;
  const at = (height: number): Vector3 => new Vector3(base[0], height, base[2]);
  piece.rod(toVec3(at(0.05)), top, 0.009, 14, INSTRUMENT_COLORS.silver, 'metal');
  const clamp = Math.min(top[1] - 0.06, 0.32);
  piece.add(box(0.03, 0.04, 0.03), black, transform(toVec3(at(clamp))));
  const hub = 0.16;
  piece.add(box(0.032, 0.03, 0.032), black, transform(toVec3(at(hub))));
  const foot = 0.012;
  for (let i = 0; i < 3; i++) {
    const a = (i * 120 + 60) * MathUtils.DEG2RAD;
    const out = new Vector3(Math.sin(a), 0, Math.cos(a));
    const end = at(foot).addScaledVector(out, spread);
    strut(piece, toVec3(at(hub)), toVec3(end), [0.014, 0.01], [0, 1, 0], black, 'lacquer');
    const middle = at(hub).lerp(end, 0.55);
    strut(piece, toVec3(at(0.06)), toVec3(middle), [0.008, 0.006], [0, 1, 0], black, 'lacquer');
    piece.add(
      openBox(0.03, 2 * foot, 0.022, ['+x', '-x', '+y', '+z', '-z']),
      INSTRUMENT_COLORS.hardware,
      transform([end.x, foot, end.z], pointing(toVec3(out), [0, 1, 0])),
    );
  }
}

function addBasket(piece: PieceBuilder, hub: Vec3, hoop: number): void {
  const reach = SNARE_DRUM.radius + 0.004;
  for (let i = 0; i < 3; i++) {
    const a = (i * 120 + 60) * MathUtils.DEG2RAD;
    const tip: Vec3 = [hub[0] + reach * Math.sin(a), hoop - 0.008, hub[2] + reach * Math.cos(a)];
    strut(piece, hub, tip, [0.01, 0.008], [0, 1, 0], INSTRUMENT_COLORS.silver, 'metal');
    piece.add(
      openBox(0.018, 0.026, 0.018, ['+x', '-x', '+y', '+z', '-z']),
      INSTRUMENT_COLORS.hardware,
      transform([tip[0], hoop - 0.002, tip[2]]),
    );
  }
}

/** Design 4.6. */
export function buildSnareDrum(): InstrumentModel {
  const piece = new PieceBuilder();
  const { radius, depth, top } = SNARE_DRUM;
  const center: Vec3 = [0, top - depth / 2, -SNARE_DRUM.forward];
  addDrum(piece, center, [0, 1, 0], radius, depth, SNARE_DRUM_LOOK);
  addSnares(piece, center);
  const hub: Vec3 = [center[0], top - depth - 0.05, center[2]];
  addStand(piece, [center[0], 0, center[2]], hub, 0.24);
  addBasket(piece, hub, top - depth - SNARE_DRUM_LOOK.hoop.down);
  const space = piece.space();
  drumSpace(space, center, [0, 1, 0], radius, depth);
  tripodSpace(space, [center[0], 0, center[2]], [center[0], top - depth, center[2]], 0.24);
  const tilt = SNARE_DRUM.malletTilt;
  const spot = SNARE_DRUM.malletSpot;
  const [left, right] = malletPair({
    length: SNARE_DRUM.stick,
    tilt,
    spot,
    butt: SNARE_DRUM.malletButt,
    look: SNARE_STICK,
    space: SNARE_DRUM.tip,
  });
  const instrument = piece.build('instrument', hold('floor'));
  const head: Vec3 = [center[0], top, center[2]];
  return {
    id: 'snare-drum',
    parent: 'root',
    pieces: [instrument, left.piece, right.piece],
    grips: handGrips(),
    targets: [
      { kind: 'head', bone: 'instrument', from: head, to: head, normal: [0, 1, 0], keys: null },
      left.target,
      right.target,
    ],
    size: pieceSize(instrument),
  };
}

/**
 * The height of the strap above the palm in the bind pose, in meters (design 4.6). With the strap
 * at the palm, the rim of a small player cut into the floor.
 */
const CYMBAL_LIFT = 0.12;

/** With 16 faces, the rim of the suspended cymbal showed corners in close shots. */
const CYMBAL_SEGMENTS = 56;

const CYMBAL_SPACE: readonly ProfilePoint[] = [
  [0, -0.023],
  [0.06, -0.041],
  [0.2 / Math.cos(15 * MathUtils.DEG2RAD), -0.045],
  [0.065, -0.033],
  [0.045, -0.017],
  [0, -0.01],
];

/**
 * In meters at the scale 1 (design 4.6). Five bow rings keep the hand cymbals within budget with
 * {@link CYMBAL_SEGMENTS} while staying within 1 mm of {@link CYMBAL_SPACE}.
 */
const CYMBAL_RINGS: readonly (readonly [readonly ProfilePoint[], Rgb])[] = (() => {
  const rim = 0.2 / Math.cos(Math.PI / CYMBAL_SEGMENTS);
  const bronze = INSTRUMENT_COLORS.brass;
  const groove = INSTRUMENT_COLORS.cymbalGroove;
  // Shared rings keep the cymbal one closed solid for the clearance probes (design 9.3).
  const bow: ProfilePoint[] = [0, 1, 2, 3, 4, 5].map((i) => {
    if (i === 5) {
      return [0.065, -0.033];
    }
    const r = rim - 0.004 - (i / 5) * (rim - 0.004 - 0.065);
    const share = (r - 0.065) / (rim - 0.065);
    return [r, -0.033 - 0.012 * share + 0.003 * share * (1 - share)];
  });
  return [
    [
      [[0, -0.023], [0.05, -0.034], [0.064, -0.041], [rim, -0.045], bow[0] ?? [rim, -0.045]],
      bronze,
    ],
    ...bow
      .slice(0, -1)
      .map((p, i): readonly [readonly ProfilePoint[], Rgb] => [
        [p, bow[i + 1] ?? p],
        i % 2 === 1 ? groove : bronze,
      ]),
    [
      [
        [0.065, -0.033],
        [0.058, -0.025],
        [0.046, -0.016],
        [0, -0.01],
      ],
      bronze,
    ],
  ];
})();

/** The height of the rim from the strap at the scale 1. */
const CYMBAL_RIM = -0.045;

/** The height of the inner bell from the strap at the scale 1. */
const CYMBAL_INNER = -0.023;

interface Cymbal extends HandTool {
  readonly grip: Vec3;
}

function addCymbalPlate(piece: PieceBuilder, at: Vec3, scale: number): void {
  for (const [profile, color] of CYMBAL_RINGS) {
    const scaled = profile.map(([r, y]): ProfilePoint => [r * scale, y * scale]);
    piece.add(latheBand(scaled, CYMBAL_SEGMENTS), color, transform(at), 'metal');
  }
}

/** `docs/reference/percussion-technique.md` 7. */
function addStrap(piece: PieceBuilder): void {
  const leather = INSTRUMENT_COLORS.leather;
  piece.add(box(0.03, 0.012, 0.012), leather, transform([0, -0.004, 0]));
  const loop: readonly Vec3[] = [
    [-0.012, 0, 0],
    [-0.016, 0.022, 0],
    [0, 0.032, 0],
    [0.016, 0.022, 0],
    [0.012, 0, 0],
  ];
  for (let i = 0; i + 1 < loop.length; i++) {
    piece.bar(loop[i] ?? [0, 0, 0], loop[i + 1] ?? [0, 0, 0], 0.003, 0.016, leather);
  }
}

function addCymbalNut(piece: PieceBuilder, center: Vec3, scale: number): void {
  const felt = INSTRUMENT_COLORS.felt;
  const at = (dy: number): Vec3 => [center[0], center[1] + dy, center[2]];
  piece.add(cylinder(0.022, 0.022, 0.008, 20), felt, transform(at(CYMBAL_INNER * scale - 0.008)));
  piece.add(cylinder(0.022, 0.022, 0.008, 20), felt, transform(at(-0.0105 * scale)));
  piece.add(box(0.03, 0.01, 0.008), INSTRUMENT_COLORS.silver, transform(at(0.01)), 'metal');
}

function cymbal(bone: 'malletL' | 'malletR', scale: number): Cymbal {
  const piece = new PieceBuilder(scale);
  const lift = CYMBAL_LIFT * scale;
  addCymbalPlate(piece, [0, 0, 0], 1);
  addStrap(piece);
  const space = piece.space();
  space.add(lathe(CYMBAL_SPACE, 12), INSTRUMENT_COLORS.brass);
  space.add(box(0.03, 0.012, 0.012), INSTRUMENT_COLORS.hardware, transform([0, -0.004, 0]));
  const inward: Vec3 = bone === 'malletL' ? [1, 0, 0] : [-1, 0, 0];
  const palm = bone === 'malletL' ? 'palmL' : 'palmR';
  const rotation = new Quaternion().setFromUnitVectors(
    new Vector3(0, -1, 0),
    new Vector3(...inward),
  );
  return {
    piece: piece.build(bone, hold(palm, [0, 0, 0], toQuat(rotation), [0, lift, 0])),
    grip: toVec3(new Vector3(0, -lift, 0).applyQuaternion(rotation.clone().invert())),
    // The rims meet first, so `from` is the center of the rim plane and `to` is a rim corner.
    target: {
      kind: 'plate',
      bone,
      from: [0, CYMBAL_RIM * scale, 0],
      to: [(0.2 / Math.cos(Math.PI / CYMBAL_SEGMENTS)) * scale, CYMBAL_RIM * scale, 0],
      normal: [0, -1, 0],
      keys: null,
    },
  };
}

/** Builds crash cymbals of width `0.40 * scale` m with no `instrument` piece (design 4.6). */
export function buildCymbals(scale = 1): InstrumentModel {
  const left = cymbal('malletL', scale);
  const right = cymbal('malletR', scale);
  return {
    id: 'cymbals',
    parent: 'chest',
    pieces: [left.piece, right.piece],
    grips: {
      palmL: { bone: 'malletL', at: left.grip },
      palmR: { bone: 'malletR', at: right.grip },
      mouth: null,
      chin: null,
    },
    targets: [left.target, right.target],
    size: pieceSize(left.piece),
  };
}

/** In meters (design 4.6, `docs/reference/percussion-technique.md` 7). */
export const SUSPENDED_CYMBAL = {
  height: 0.5,
  forward: 0.42,
  ball: 0.02,
  /** With 0.3 m (snare sticks), the upper arms of the badger stood out as wings. */
  // SAFETY: the literal widens to a number, so that a hold tool can set it in memory.
  mallet: 0.25 as number,
  malletTilt: PAW_TILT,
  malletSpot: PAW_SPOT,
} as const;

/** Builds a suspended cymbal of width `0.40 * scale` m and two yarn mallets (design 4.6). */
export function buildSuspendedCymbal(scale: number): InstrumentModel {
  const c = SUSPENDED_CYMBAL;
  const piece = new PieceBuilder();
  // The plate lives on the `slide` bone with its pivot at the bell so that it can swing on strikes.
  const center: Vec3 = [0, c.height - CYMBAL_RIM * scale, -c.forward];
  const plate = new PieceBuilder();
  addCymbalPlate(plate, [0, 0, 0], scale);
  const under = center[1] + CYMBAL_INNER * scale;
  addStand(piece, [center[0], 0, center[2]], [center[0], center[1] + 0.035, center[2]], 0.24);
  addCymbalNut(piece, center, scale);
  const space = piece.space();
  const profile = CYMBAL_SPACE.map(([r, y]): ProfilePoint => [r * scale, y * scale]);
  space.add(lathe(profile, 12), INSTRUMENT_COLORS.brass, transform(center));
  tripodSpace(space, [center[0], 0, center[2]], [center[0], under, center[2]], 0.24);
  const [left, right] = malletPair({
    length: c.mallet,
    tilt: c.malletTilt,
    spot: c.malletSpot,
    butt: MALLET_BUTT,
    look: roundMallet(c.ball, INSTRUMENT_COLORS.yarn, 'felt', 10),
    space: c.ball,
  });
  const instrument = piece.build('instrument', hold('floor'));
  const spot: Vec3 = [center[0], c.height + c.ball, center[2]];
  return {
    id: 'cymbals',
    parent: 'root',
    pieces: [
      instrument,
      plate.build('slide', hold('instrument', [0, 0, 0], undefined, center)),
      left.piece,
      right.piece,
    ],
    grips: handGrips(),
    targets: [
      { kind: 'head', bone: 'instrument', from: spot, to: spot, normal: [0, 1, 0], keys: null },
      left.target,
      right.target,
    ],
    size: pieceSize(instrument),
  };
}

function addTambourine(piece: PieceBuilder, at: Transform): void {
  const r = 0.11;
  const top = 0.045;
  const wall = 0.008;
  // The head is a thin closed disc because the frame is open below it.
  const head = lathe(
    [
      [r - wall, top - 0.001],
      [r - wall, top],
    ],
    DRUM_SEGMENTS,
  );
  piece.add(placeCorners(head, at), INSTRUMENT_COLORS.drumHead);
  const frame = latheBand(
    [
      [r, 0],
      [r, top],
      [r - wall, top],
      [r - wall, 0],
      [r, 0],
    ],
    DRUM_SEGMENTS,
  );
  piece.add(placeCorners(frame, at), INSTRUMENT_COLORS.stick, transform(), 'varnish');
  for (let i = 0; i < 5; i++) {
    const a = (i * 72 + 36) * MathUtils.DEG2RAD;
    const jingles = placeCorners(
      cylinder(0.015, 0.015, 0.01, 14),
      transform([(r - wall / 2) * Math.sin(a), 0.0175, (r - wall / 2) * Math.cos(a)]),
    );
    piece.add(placeCorners(jingles, at), INSTRUMENT_COLORS.silver, transform(), 'metal');
  }
}

function tambourineSpace(sink: PartSink, tilt: Quaternion): void {
  const metal = INSTRUMENT_COLORS.silver;
  const { mount } = TAMBOURINE;
  const mountAt = new Vector3(...mount);
  tripodSpace(
    sink,
    [mount[0], 0, mount[2]],
    toVec3(mountAt.clone().add(new Vector3(0, -0.04, 0))),
    0.2,
  );
  const ring = lathe(
    [
      [0.11, 0],
      [0.11, 0.045],
    ],
    12,
  );
  const [head, shell] = splitByFacing(ring, [0, 1, 0], 0.99);
  const ringAt: Transform = transform(mount, toQuat(tilt));
  sink.add(shell, INSTRUMENT_COLORS.drumShell, ringAt);
  sink.add(head, INSTRUMENT_COLORS.drumHead, ringAt);
  for (let i = 0; i < 5; i++) {
    const a = (i * 72 + 36) * MathUtils.DEG2RAD;
    const at = new Vector3(0.11 * Math.sin(a), 0.022, 0.11 * Math.cos(a))
      .applyQuaternion(tilt)
      .add(mountAt);
    const turn = tilt.clone().multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), a));
    sink.add(box(0.03, 0.02, 0.012), metal, transform(toVec3(at), toQuat(turn)), 'metal');
  }
}

/** Sweeps a capped round tube along a path in the x-y plane. */
function tube(path: readonly Vec3[], radius: number, sides: number): number[] {
  const z = new Vector3(0, 0, 1);
  const rings = path.map((p, i) => {
    const before = new Vector3(...(path[Math.max(i - 1, 0)] ?? p));
    const after = new Vector3(...(path[Math.min(i + 1, path.length - 1)] ?? p));
    const along = after.sub(before).normalize();
    const across = new Vector3().crossVectors(along, z);
    return Array.from({ length: sides }, (_, k): Vec3 => {
      const angle = (k / sides) * 2 * Math.PI;
      return toVec3(
        new Vector3(...p)
          .addScaledVector(z, radius * Math.cos(angle))
          .addScaledVector(across, radius * Math.sin(angle)),
      );
    });
  });
  return sweep(rings);
}

function addTriangle(piece: PieceBuilder): void {
  const metal = INSTRUMENT_COLORS.silver;
  const { side, bend, gap } = TRIANGLE;
  const top = new Vector3(0, TRIANGLE_CLIP.top, 0);
  const low = TRIANGLE_CLIP.top - side * Math.sin(60 * MathUtils.DEG2RAD);
  const right = new Vector3(side / 2, low, 0);
  const left = new Vector3(-side / 2, low, 0);
  const toward = (from: Vector3, to: Vector3, d: number): Vec3 =>
    toVec3(from.clone().add(to.clone().sub(from).setLength(d)));
  const path: Vec3[] = [
    toward(left, right, gap),
    toward(right, left, bend),
    toward(right, top, bend),
    // Keep the cross section square to the bar at the strike, clear of the two bends.
    toward(right, top, side / 2),
    toward(top, right, bend),
    toward(top, left, bend),
    toward(left, top, gap),
  ];
  piece.add(tube(path, TRIANGLE.rod, 14), metal, transform(), 'metal');
  const { clip, clipEnd, loop } = TRIANGLE_CLIP;
  piece.bar(clip, clipEnd, 0.012, 0.006, metal, 'metal');
  for (const sideX of [-1, 1]) {
    const onSide: Vec3 = [sideX * loop[0], loop[1], 0];
    piece.rod(clipEnd, onSide, 0.0018, 4, INSTRUMENT_COLORS.bowHair);
  }
}

function triangleSpace(sink: PartSink): void {
  const metal = INSTRUMENT_COLORS.silver;
  const side = TRIANGLE.side;
  const topCorner: Vec3 = [0, TRIANGLE_CLIP.top, 0];
  const low = TRIANGLE_CLIP.top - side * Math.sin(60 * MathUtils.DEG2RAD);
  const corners: Vec3[] = [topCorner, [side / 2, low, 0], [-side / 2, low, 0], topCorner];
  for (let i = 0; i + 1 < corners.length; i++) {
    sink.rod(corners[i] ?? topCorner, corners[i + 1] ?? topCorner, 0.005, 4, metal, 'metal');
  }
  const { clip, clipEnd, loop } = TRIANGLE_CLIP;
  sink.bar(clip, clipEnd, 0.012, 0.006, metal, 'metal');
  for (const sideX of [-1, 1]) {
    const onSide: Vec3 = [sideX * loop[0], loop[1], 0];
    sink.rod(clipEnd, onSide, 0.0018, 4, INSTRUMENT_COLORS.bowHair);
  }
}

function addTrapTable(piece: PieceBuilder): void {
  const { top, min, max } = TRAP_TABLE;
  const width = max[0] - min[0];
  const depth = max[1] - min[1];
  const middle = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2] as const;
  piece.add(
    box(width, 0.006, depth),
    INSTRUMENT_COLORS.timpaniBlack,
    transform([middle[0], top - 0.003, middle[1]]),
  );
  piece.add(
    box(width, 0.02, depth),
    INSTRUMENT_COLORS.xylophoneFrame,
    transform([middle[0], top - 0.016, middle[1]]),
    'varnish',
  );
  for (const x of [min[0] + 0.03, max[0] - 0.03]) {
    for (const z of [min[1] + 0.03, max[1] - 0.03]) {
      piece.rod([x, 0, z], [x, top - 0.026, z], 0.01, 14, INSTRUMENT_COLORS.timpaniBlack, 'metal');
    }
  }
  const [hx, hy, hz] = TRAP_TABLE.hook;
  const px = hx - TRAP_TABLE.post;
  const post: Vec3 = [px, hy + 0.02, hz];
  piece.add(
    cylinder(0.06, 0.06, 0.012, 32),
    INSTRUMENT_COLORS.timpaniBlack,
    transform([px, 0, hz]),
    'metal',
  );
  piece.rod([px, 0.012, hz], post, 0.006, 12, INSTRUMENT_COLORS.timpaniBlack, 'metal');
  piece.rod(post, [hx, hy + 0.02, hz], 0.003, 10, INSTRUMENT_COLORS.timpaniBlack, 'metal');
}

/** Places a switched piece copy on the trap table with no footprint (design 4.6). */
function tableCopy(piece: InstrumentPiece, place: TablePlace, copy: number): InstrumentPiece {
  const turn = new Quaternion(...place.hand).multiply(new Quaternion(...piece.hold.rotation));
  const at = transform(place.at, toQuat(turn));
  return {
    bone: 'instrument',
    parts: piece.parts.map((part) => ({ ...part, corners: placeCorners(part.corners, at), copy })),
    hold: hold('floor'),
    footprint: [],
  };
}

function pawCopy(piece: InstrumentPiece, copy: number): InstrumentPiece {
  return { ...piece, parts: piece.parts.map((part) => ({ ...part, copy })) };
}

/**
 * Builds the small percussion instruments (design 4.6, 5.3): each switched piece (tambourine,
 * triangle, beater) has a copy on the trap table and a copy in a paw.
 */
export function buildSmallPercussion(): InstrumentModel {
  const table = new PieceBuilder();
  addTrapTable(table);
  // The footprint keeps the old tambourine stand so seats do not move.
  const tilt = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 30 * MathUtils.DEG2RAD);
  tambourineSpace(table.space(), tilt);
  const tablePiece = table.build('instrument', hold('floor'));
  const held = new PieceBuilder();
  const headTurn = toQuat(
    new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -90 * MathUtils.DEG2RAD),
  );
  addTambourine(held, transform(TAMBOURINE.grip, headTurn));
  const tambourine = held.build('malletL', hold('palmL', TRIANGLE_PINCH.at, TRIANGLE_PINCH.turn));
  const headInPaw = toVec3(
    new Vector3(0, 0.045, 0)
      .applyQuaternion(new Quaternion(...headTurn))
      .add(new Vector3(...TAMBOURINE.grip)),
  );
  const normalInPaw = toVec3(new Vector3(0, 1, 0).applyQuaternion(new Quaternion(...headTurn)));
  const onTable = TABLE_PLACES.tambourine;
  const tableTurn = new Quaternion(...onTable.hand).multiply(
    new Quaternion(...tambourine.hold.rotation),
  );
  const headOnTable = toVec3(
    new Vector3(...headInPaw).applyQuaternion(tableTurn).add(new Vector3(...onTable.at)),
  );

  // Points forward in the bind pose so it stays above the floor instead of cutting into it.
  const triangle = new PieceBuilder();
  addTriangle(triangle);
  triangleSpace(triangle.space());
  const side = TRIANGLE.side;
  const sin60 = Math.sin(60 * MathUtils.DEG2RAD);
  const normal = new Vector3(sin60, 0.5, 0);
  const barMiddle = new Vector3(side / 4, TRIANGLE_CLIP.top - (side * sin60) / 2, 0);
  // The hexagonal bar presents a flat face. The beater meets it at an angle. At the sum
  // of the two radii, the meshes miss by 1.7 to 1.9 mm on the percussion test score.
  const contact = toVec3(barMiddle.addScaledVector(normal, 0.007));
  const beater = mallet('malletR', {
    length: 0.15,
    tilt: TRIANGLE.malletTilt,
    spot: TRIANGLE.malletSpot,
    butt: TRIANGLE.malletButt,
    look: TRIANGLE_BEATER,
    space: 0,
  });
  const trianglePiece = triangle.build(
    'malletL',
    hold('palmL', TRIANGLE_PINCH.at, TRIANGLE_PINCH.turn),
  );
  return {
    id: 'small-percussion',
    parent: 'root',
    pieces: [
      tablePiece,
      tableCopy(tambourine, TABLE_PLACES.tambourine, 0),
      tableCopy(trianglePiece, TABLE_PLACES.triangle, 2),
      tableCopy(beater.piece, TABLE_PLACES.beater, 4),
      pawCopy(tambourine, 1),
      pawCopy(trianglePiece, 3),
      pawCopy(beater.piece, 5),
    ],
    grips: handGrips(),
    targets: [
      {
        kind: 'head',
        bone: 'instrument',
        from: headOnTable,
        to: headOnTable,
        normal: toVec3(new Vector3(...normalInPaw).applyQuaternion(tableTurn)),
        keys: [54, 54],
      },
      {
        kind: 'head',
        bone: 'malletL',
        from: headInPaw,
        to: headInPaw,
        normal: normalInPaw,
        keys: [54, 54],
      },
      {
        kind: 'bar',
        bone: 'malletL',
        from: contact,
        to: contact,
        normal: toVec3(normal),
        keys: null,
      },
      beater.target,
    ],
    size: pieceSize(tablePiece),
  };
}

function naturalsBelow(key: number): number {
  let count = 0;
  for (let k = XYLOPHONE.keys[0]; k < key; k++) {
    if (!SHARPS.has(k % 12)) {
      count++;
    }
  }
  return count;
}

const NATURALS = naturalsBelow(XYLOPHONE.keys[1] + 1);

function barLength(position: number): number {
  return XYLOPHONE.longest + (XYLOPHONE.shortest - XYLOPHONE.longest) * position;
}

function barTop(key: number): readonly [top: Vec3, length: number] {
  const x = XYLOPHONE;
  const left = (-NATURALS * x.pitch) / 2;
  const index = naturalsBelow(key);
  const length = barLength(index / (NATURALS - 1));
  if (SHARPS.has(key % 12)) {
    const near = x.front + length + x.rowGap;
    return [[left + index * x.pitch, x.barHeight + 0.02, -(near + length / 2)], length];
  }
  return [[left + (index + 0.5) * x.pitch, x.barHeight, -(x.front + length / 2)], length];
}

/** Gives the mallet strike point in the xylophone axes, clamped to the xylophone range. */
export function xylophoneBarPosition(key: number): Vec3 {
  const x = XYLOPHONE;
  const k = Math.min(Math.max(Math.round(key), x.keys[0]), x.keys[1]);
  const [top, length] = barTop(k);
  if (SHARPS.has(k % 12)) {
    return [top[0], top[1], top[2] + length / 2 - x.sharpStrike];
  }
  return top;
}

/** In meters (design 4.6). */
const XYLOPHONE_FRAME = {
  tube: 0.011,
  gap: 0.012,
  /** The speed of sound at 20 °C, in meters per second. */
  sound: 343,
  /** The share of a free bar from each end to its vibration node. */
  node: 0.224,
  rail: [0.03, 0.02],
  caster: 0.035,
} as const;

function addResonator(piece: PieceBuilder, key: number, top: Vec3): void {
  const f = XYLOPHONE_FRAME;
  const pitch = 440 * 2 ** ((key - 69) / 12);
  const length = f.sound / (4 * pitch);
  const mouth = top[1] - 0.02 - f.gap;
  piece.add(
    latheBand(
      [
        [f.tube, mouth - length],
        [f.tube, mouth],
      ],
      6,
    ),
    INSTRUMENT_COLORS.silver,
    transform([top[0], 0, top[2]]),
    'metal',
  );
}

function beam(
  piece: PieceBuilder,
  from: Vec3,
  to: Vec3,
  size: readonly [height: number, width: number],
  color: Rgb,
  finish: Finish,
): void {
  const a = new Vector3(...from);
  const b = new Vector3(...to);
  piece.add(
    box(a.distanceTo(b), size[0], size[1]),
    color,
    transform(toVec3(a.clone().add(b).multiplyScalar(0.5)), pointing(toVec3(b.sub(a)), [0, 1, 0])),
    finish,
  );
}

function addXylophoneFrame(piece: PieceBuilder): void {
  const x = XYLOPHONE;
  const f = XYLOPHONE_FRAME;
  const color = INSTRUMENT_COLORS.xylophoneFrame;
  const half = (NATURALS * x.pitch) / 2 + 0.03;
  const [railHeight, railWidth] = f.rail;
  const nodeLines: readonly (readonly [near: number, share: number, top: number])[] = [
    [0, f.node, x.barHeight - 0.02],
    [0, 1 - f.node, x.barHeight - 0.02],
    [1, f.node, x.barHeight],
    [1, 1 - f.node, x.barHeight],
  ];
  const nodeZ = (row: number, share: number, length: number): number =>
    -(x.front + row * (length + x.rowGap) + share * length);
  const ends: number[] = [];
  for (const [row, share, top] of nodeLines) {
    const y = top - railHeight / 2;
    const left = nodeZ(row, share, x.longest);
    const right = nodeZ(row, share, x.shortest);
    beam(piece, [-half, y, left], [half, y, right], f.rail, color, 'varnish');
    ends.push(left, right);
  }
  const low = f.caster;
  for (const side of [-1, 1]) {
    const zs = ends.filter((_, i) => i % 2 === (side < 0 ? 0 : 1));
    const near = Math.max(...zs);
    const far = Math.min(...zs);
    const topY = x.barHeight - 0.02 - railHeight;
    const sx = side * (half + railWidth / 2);
    beam(piece, [sx, topY, near + 0.02], [sx, topY, far - 0.02], [0.03, 0.024], color, 'varnish');
    for (const z of [near, far]) {
      strut(
        piece,
        [sx, topY, z],
        [sx, low + 0.02, z],
        [0.026, 0.02],
        [side, 0, 0],
        color,
        'varnish',
      );
      piece.add(
        openBox(0.03, low, 0.03, ['+x', '-x', '+y', '+z', '-z']),
        INSTRUMENT_COLORS.hardware,
        transform([sx, low / 2, z]),
      );
    }
    beam(
      piece,
      [sx, low + 0.02, near + 0.02],
      [sx, low + 0.02, far - 0.02],
      [0.03, 0.03],
      color,
      'varnish',
    );
  }
  const middle = -(x.front + x.longest);
  beam(piece, [-half, 0.12, middle], [half, 0.12, middle], [0.025, 0.02], color, 'varnish');
}

function xylophoneSpace(sink: PartSink): void {
  const x = XYLOPHONE;
  const bar = (length: number): number[] => {
    const corners = box(x.pitch - 0.005, 0.02, length);
    return [...corners.slice(0, 54), ...corners.slice(72)];
  };
  for (let k = x.keys[0]; k <= x.keys[1]; k++) {
    const [top, length] = barTop(k);
    sink.add(
      bar(length),
      INSTRUMENT_COLORS.xylophoneBars,
      transform([top[0], top[1] - 0.01, top[2]]),
    );
  }
  const half = (NATURALS * x.pitch) / 2 + 0.03;
  const frame = INSTRUMENT_COLORS.xylophoneFrame;
  for (const z of [-(x.front + 0.05), -(x.front + 2 * x.longest)]) {
    sink.bar([-half, x.barHeight - 0.04, z], [half, x.barHeight - 0.04, z], 0.04, 0.03, frame);
  }
  for (const side of [-1, 1]) {
    for (const z of [-(x.front + 0.05), -(x.front + 2 * x.longest)]) {
      sink.rod(
        [side * (half - 0.02), 0, z],
        [side * (half - 0.02), x.barHeight - 0.04, z],
        0.015,
        4,
        frame,
      );
    }
  }
}

/** Design 4.6. */
export function buildXylophone(): InstrumentModel {
  const x = XYLOPHONE;
  const piece = new PieceBuilder();
  const bar = (length: number): number[] =>
    openBox(x.pitch - 0.005, 0.02, length, ['+x', '-x', '+y', '+z', '-z']);
  for (let k = x.keys[0]; k <= x.keys[1]; k++) {
    const [top, length] = barTop(k);
    piece.add(
      bar(length),
      INSTRUMENT_COLORS.rosewood,
      transform([top[0], top[1] - 0.01, top[2]]),
      'varnish',
    );
    addResonator(piece, k, top);
  }
  addXylophoneFrame(piece);
  xylophoneSpace(piece.space());
  const tilt = x.malletTilt;
  const [left, right] = malletPair({
    length: x.mallet,
    tilt,
    spot: x.malletSpot,
    butt: MALLET_BUTT,
    look: roundMallet(x.head, INSTRUMENT_COLORS.malletRubber, 'varnish'),
    space: x.head,
  });
  const instrument = piece.build('instrument', hold('floor'));
  return {
    id: 'xylophone',
    parent: 'root',
    pieces: [instrument, left.piece, right.piece],
    grips: handGrips(),
    targets: [
      {
        kind: 'bars',
        bone: 'instrument',
        from: xylophoneBarPosition(x.keys[0]),
        to: xylophoneBarPosition(x.keys[1]),
        normal: [0, 1, 0],
        keys: x.keys,
      },
      left.target,
      right.target,
    ],
    size: pieceSize(instrument),
  };
}
