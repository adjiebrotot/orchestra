import { MathUtils, Quaternion, Vector3 } from 'three';
import { INSTRUMENT_COLORS } from '../colors.ts';
import { transform } from '../mesh.ts';
import { toQuat } from '../tuples.ts';
import type { Quat, Vec3 } from '../tuples.ts';
import type { Finish, Rgb } from '../mesh.ts';
import { box, lathe, plate } from '../primitives.ts';
import type { OutlinePoint, ProfilePoint } from '../primitives.ts';
import { PieceBuilder, hold, pieceSize, pointing } from './piece.ts';
import { ROD_SEGMENTS, TUBE_SEGMENTS, rounded, tubeAlong, turned } from './tubing.ts';
import { bassoonSpace, clarinetSpace, fluteSpace, oboeSpace } from './wind-space.ts';
import type { GripTube, InstrumentModel } from './types.ts';

export type WoodwindId = 'flute' | 'oboe' | 'clarinet' | 'bassoon';

/** Lengths and palm positions along the tube, in meters (design 4.6). */
export const WOODWINDS = {
  flute: { length: 0.57, palmL: 0.16, palmR: 0.34 },
  oboe: { length: 0.55, palmL: 0.17, palmR: 0.34 },
  clarinet: { length: 0.57, palmL: 0.18, palmR: 0.37 },
  bassoon: { length: 1.15, palmL: 0.55, palmR: 0.22 },
} as const satisfies Readonly<
  Record<WoodwindId, Readonly<Record<'length' | 'palmL' | 'palmR', number>>>
>;

/**
 * The reed tip in the bassoon drawing axes (boot at origin, tube along +y). At z = 0.155 m behind
 * the tube, the long joint crossed the beaver's left eye. Shifting back along `BOCAL_END` (paired
 * with `lipShift` of `BEAVER_BASSOON`) keeps the reed between the lips beside the front teeth.
 */
const BASSOON_REED: Vec3 = [0.117, 0.73, 0.035];

/** Kept at z = 0.155 m for `bassoonSpace()` so layout seats do not move. */
const BASSOON_SPACE_REED: Vec3 = [0.16, 0.7, 0.155];

const KEY_SEGMENTS = 14;

function tube(
  piece: PieceBuilder,
  profile: readonly ProfilePoint[],
  color: Rgb,
  finish: Finish = 'matte',
): void {
  turned(piece, [0, 0, 0], [1, 0, 0], profile, TUBE_SEGMENTS, color, finish);
}

function band(piece: PieceBuilder, from: number, to: number, radius: number): void {
  tube(
    piece,
    [
      [radius, from],
      [radius, to],
    ],
    INSTRUMENT_COLORS.silver,
    'metal',
  );
}

function keyWork(
  piece: PieceBuilder,
  cups: readonly number[],
  side: readonly [y: number, z: number],
  radius: number,
  cup: number,
  rods: readonly (readonly [number, number])[],
): void {
  const [y, z] = side;
  const metal = INSTRUMENT_COLORS.silver;
  for (const x of cups) {
    turned(
      piece,
      [x, y * radius * 0.92, z * radius * 0.92],
      [0, y, z],
      [
        [cup * 0.82, 0],
        [cup * 0.85, cup * 0.12],
        [cup, cup * 0.16],
        [cup, cup * 0.4],
        [cup * 0.88, cup * 0.52],
        [cup * 0.5, cup * 0.58],
        [0, cup * 0.6],
      ],
      KEY_SEGMENTS,
      metal,
    );
  }
  // The rod lies beside the cups, turned 55° around the tube from the cups.
  const turn = 55 * MathUtils.DEG2RAD;
  const ry = y * Math.cos(turn) + z * Math.sin(turn);
  const rz = z * Math.cos(turn) - y * Math.sin(turn);
  const out = radius + cup * 0.25;
  for (const [from, to] of rods) {
    piece.rod(
      [from, ry * out, rz * out],
      [to, ry * out, rz * out],
      cup * 0.22,
      ROD_SEGMENTS,
      metal,
      'metal',
    );
  }
}

function hanging(angle: number): Quat {
  return pointing([0, -Math.cos(angle), -Math.sin(angle)], [0, 0, 1]);
}

/**
 * Boehm flute with embouchure hole at the origin facing +y and tube along +x (`wind-technique.md`
 * 6.2).
 */
function fluteParts(piece: PieceBuilder): void {
  const f = WOODWINDS.flute;
  const metal = INSTRUMENT_COLORS.silver;
  const end = f.length - 0.05;
  tube(
    piece,
    [
      [0.0088, -0.045],
      [0.0092, 0.112],
      [0.0104, 0.116],
      [0.0104, 0.128],
      [0.0095, 0.132],
      [0.0095, 0.405],
      [0.0104, 0.409],
      [0.0104, 0.42],
      [0.0095, 0.424],
      [0.0095, end],
    ],
    metal,
    'metal',
  );
  // The crown that closes the head joint, with its round top.
  tube(
    piece,
    [
      [0, -0.064],
      [0.0055, -0.0625],
      [0.0098, -0.058],
      [0.0098, -0.045],
    ],
    metal,
    'metal',
  );
  // The lip plate: a curved oval plate around the embouchure hole, and the dark hole in it.
  piece.add(
    plate(LIP_PLATE, [
      [0.85, 0],
      [1, 0.0012],
      [0.9, 0.0022],
    ]),
    metal,
    transform([0, 0.0082, 0]),
    'metal',
  );
  piece.add(
    plate(EMBOUCHURE_HOLE, [
      [1, 0],
      [0.75, 0.0004],
    ]),
    INSTRUMENT_COLORS.windBore,
    transform([0, 0.0103, 0]),
  );
  keyWork(piece, [0.15, 0.178, 0.205, 0.232, 0.29, 0.318, 0.346], [1, 0], 0.0095, 0.0062, [
    [0.135, 0.4],
  ]);
  keyWork(piece, [0.47], [1, 0], 0.0095, 0.0062, [[0.43, end - 0.005]]);
}

const LIP_PLATE: readonly OutlinePoint[] = ellipse(0.0135, 0.0105, 24);

const EMBOUCHURE_HOLE: readonly OutlinePoint[] = ellipse(0.0052, 0.0042, 16);

/** Counterclockwise in the x-z plane when seen from +y. */
function ellipse(x: number, z: number, count: number): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (i / count) * 2 * Math.PI;
    out.push([x * Math.cos(angle), -z * Math.sin(angle)]);
  }
  return out;
}

/** Conservatory oboe with reed tip at the origin and tube along +x (`wind-technique.md` 6.2). */
function oboeParts(piece: PieceBuilder): void {
  const o = WOODWINDS.oboe;
  const wood = INSTRUMENT_COLORS.oboe;
  // Kept inside the simple model's profile: starting the thread 0.4 cm nearer the tip pushed the
  // oboe deeper into the mouse's mouth.
  piece.add(box(0.03, 0.0018, 0.0068), INSTRUMENT_COLORS.reed, transform([0.015, 0, 0]));
  tube(
    piece,
    [
      [0.0026, 0.03],
      [0.0032, 0.032],
      [0.0036, 0.04],
    ],
    INSTRUMENT_COLORS.reedThread,
  );
  band(piece, 0.04, 0.046, 0.0068);
  tube(
    piece,
    [
      [0.0064, 0.046],
      [0.0085, 0.2],
      [0.0094, 0.205],
      [0.0094, 0.215],
      [0.0092, 0.22],
      [0.0102, 0.431],
      [0.0112, 0.437],
      [0.0112, 0.447],
      [0.0145, 0.5],
      [0.0185, 0.536],
      [0.021, 0.548],
      [0.0205, o.length],
      [0.012, o.length - 0.02],
    ],
    wood,
    'lacquer',
  );
  band(piece, 0.204, 0.212, 0.0098);
  band(piece, 0.436, 0.443, 0.0116);
  keyWork(piece, [0.12, 0.15, 0.18, 0.27, 0.3, 0.33], [-1, 0], 0.009, 0.0055, [
    [0.08, 0.2],
    [0.23, 0.42],
  ]);
}

/** Joint offsets along +x from the mouthpiece tip, in meters (`wind-technique.md` 6.2). */
const CLARINET = { mouthpiece: 0.07, barrel: 0.125, middle: 0.32, bell: 0.5 } as const;

/** Mouthpiece tip at the origin, tube along +x (`mockup.png`). */
function clarinetParts(piece: PieceBuilder): void {
  const c = WOODWINDS.clarinet;
  const k = CLARINET;
  const body = INSTRUMENT_COLORS.clarinet;
  const metal = INSTRUMENT_COLORS.silver;
  tube(
    piece,
    [
      [0.0035, 0],
      [0.0085, 0.012],
      [0.0105, 0.035],
      [0.0108, k.mouthpiece],
    ],
    body,
    'lacquer',
  );
  // The reed lies on the side of the player (+y), from the tip of the mouthpiece.
  piece.bar([0.003, 0.0042, 0], [0.058, 0.0118, 0], 0.011, 0.0015, INSTRUMENT_COLORS.reed);
  band(piece, 0.04, 0.052, 0.0118);
  for (const x of [0.042, 0.05]) {
    piece.rod([x, 0.011, 0.004], [x, 0.016, 0.004], 0.0012, ROD_SEGMENTS, metal, 'metal');
  }
  // The barrel, the two joints, and the bell, which turns in at the rim to the dark bore.
  tube(
    piece,
    [
      [0.0118, k.mouthpiece],
      [0.0132, (k.mouthpiece + k.barrel) / 2],
      [0.0122, k.barrel],
      [0.012, k.middle],
      [0.0124, k.bell],
      [0.0155, c.length - 0.045],
      [0.023, c.length - 0.018],
      [0.033, c.length],
      [0.026, c.length - 0.003],
      [0.012, c.length - 0.03],
    ],
    body,
    'lacquer',
  );
  // Silver rings at the ends of the barrel, at the middle tenon, at the bell tenon, and at the
  // rim of the bell.
  for (const [from, to, radius] of [
    [k.mouthpiece, k.mouthpiece + 0.006, 0.0128],
    [k.barrel - 0.006, k.barrel + 0.002, 0.0132],
    [k.middle - 0.005, k.middle + 0.005, 0.0132],
    [k.bell - 0.004, k.bell + 0.004, 0.0134],
    [c.length - 0.008, c.length - 0.001, 0.0338],
  ] as const) {
    band(piece, from, to, radius);
  }
  keyWork(piece, [0.17, 0.2, 0.235, 0.35, 0.385, 0.42, 0.465], [-1, 0], 0.012, 0.0058, [
    [0.14, 0.31],
    [0.33, 0.49],
  ]);
  // The thumb rest at the back of the lower joint.
  piece.add(box(0.012, 0.006, 0.01), metal, transform([0.345, 0.0135, 0]), 'metal');
}

/**
 * Heckel bassoon with reed tip at the origin and tube along +y (`wind-technique.md` 6.2, design
 * 4.6).
 */
function bassoonParts(piece: PieceBuilder): void {
  const b = WOODWINDS.bassoon;
  const wood = INSTRUMENT_COLORS.bassoonStain;
  const metal = INSTRUMENT_COLORS.silver;
  // The axes of the drawing: the bottom of the boot is at y = 0, and the reed at `BASSOON_REED`.
  const reed = BASSOON_REED;
  const at = (p: Vec3): Vec3 => [p[0] - reed[0], p[1] - reed[1], p[2] - reed[2]];
  const wing = 0.065;
  const boot = 0.2;
  // The boot joint holds both bores: an oval around the two tubes, with the silver cap of the
  // U-tube at its bottom.
  piece.add(
    plate(BOOT, [
      [0.86, 0.03],
      [1, 0.045],
      [1, boot],
    ]),
    wood,
    transform(at([0, 0, wing / 2])),
    'varnish',
  );
  piece.add(
    plate(BOOT, [
      [0.88, 0],
      [1.04, 0.008],
      [1.04, 0.045],
    ]),
    metal,
    transform(at([0, 0, wing / 2])),
    'metal',
  );
  // The wing joint, on the side of the player, and the long joint with the bell joint.
  piece.add(
    lathe(
      [
        [0.021, boot],
        [0.022, boot + 0.12],
        [0.019, 0.62],
        [0.012, 0.625],
      ],
      TUBE_SEGMENTS,
    ),
    wood,
    transform(at([0, 0, wing])),
    'varnish',
  );
  piece.add(
    lathe(
      [
        [0.028, boot],
        [0.027, 0.8],
        [0.03, 0.81],
        [0.03, b.length - 0.03],
        [0.036, b.length],
        [0.026, b.length - 0.006],
      ],
      TUBE_SEGMENTS,
    ),
    wood,
    transform(at([0, 0, 0])),
    'varnish',
  );
  for (const [y, z, radius] of [
    [boot + 0.004, wing, 0.0225],
    [boot + 0.004, 0, 0.0292],
    [0.8, 0, 0.0305],
  ] as const) {
    piece.rod(at([0, y - 0.008, z]), at([0, y + 0.008, z]), radius, TUBE_SEGMENTS, metal, 'metal');
  }
  // Each cup sits on the wood. At (0.03, 0.27) between the two joints, the upper cup floated 1.8 cm
  // off both.
  for (const [x, from, to] of [
    [0.027, 0.07, 0.62],
    [0.02, 0.1, 0.78],
  ] as const) {
    piece.rod(at([x, from, -0.012]), at([x, to, -0.012]), 0.0018, ROD_SEGMENTS, metal, 'metal');
  }
  for (const [x, y, z] of [
    [0.03, 0.11, wing / 2],
    [0.0205, 0.27, wing],
  ] as const) {
    turned(
      piece,
      at([x, y, z]),
      [1, 0, 0],
      [
        [0.007, 0],
        [0.007, 0.003],
        [0, 0.0042],
      ],
      KEY_SEGMENTS,
      metal,
    );
  }
  // With a 1.6 cm straight end and 4.2 to 2.6 mm radius, the bocal read as a short vertical wire.
  const [ex, ey, ez] = BOCAL_END;
  const back = (distance: number): Vec3 => [-ex * distance, -ey * distance, -ez * distance];
  tubeAlong(
    piece,
    rounded(
      [at([0, 0.62, wing]), at([0, 0.68, wing]), at([0.03, 0.76, 0.02]), back(0.08), back(0.031)],
      0.025,
      2,
    ),
    [0.009, 0.0085, 0.008, 0.0075, 0.007, 0.0066, 0.0063, 0.006],
    TUBE_SEGMENTS,
    metal,
  );
  // The reed: the thread around its tube, and the blade of cane up to the tip at the origin.
  piece.rod(back(0.031), back(0.019), 0.0065, TUBE_SEGMENTS, INSTRUMENT_COLORS.reedThread);
  piece.add(
    box(0.014, 0.003, 0.02),
    INSTRUMENT_COLORS.reed,
    transform(
      back(0.01),
      toQuat(new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), new Vector3(...BOCAL_END))),
    ),
  );
}

/**
 * Direction of the straight bocal end (`wind-technique.md` 3). With the beaver's play turn
 * (`BEAVER_PLAY`), the reed stays beside the front teeth. Along +z, the bocal crossed in front of
 * the teeth.
 */
const BOCAL_END: Vec3 = (() => {
  const v = new Vector3(0.549, -0.45, 0.705).normalize();
  return [v.x, v.y, v.z];
})();

const BOOT: readonly OutlinePoint[] = stadium(0.034, 0.0325, 8);

/** Stadium in the x-z plane with half circles at z = ±`half`, counterclockwise from +y. */
function stadium(radius: number, half: number, steps: number): OutlinePoint[] {
  const out: OutlinePoint[] = [];
  for (const side of [-1, 1]) {
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI + (side < 0 ? 0 : Math.PI);
      out.push([radius * Math.cos(angle), side * half - radius * Math.sin(angle)]);
    }
  }
  return out;
}

/**
 * Explicit grip axis along the bassoon body, because the reed sits off the tube at the bocal end.
 */
function bassoonTubes(scale: number): Record<'tubeL' | 'tubeR', GripTube> {
  const reed = BASSOON_REED;
  const at = (y: number): Vec3 => [
    -reed[0] * scale,
    (y - reed[1]) * scale,
    (0.035 - reed[2]) * scale,
  ];
  const line: GripTube = { bone: 'instrument', from: at(0.1), to: at(0.9) };
  return { tubeL: line, tubeR: line };
}

/** Design 4.6. */
function woodwindRotation(id: WoodwindId): Quat {
  switch (id) {
    case 'flute':
      return pointing(
        [
          Math.cos(8 * MathUtils.DEG2RAD) * Math.cos(10 * MathUtils.DEG2RAD),
          -Math.sin(8 * MathUtils.DEG2RAD),
          -Math.sin(10 * MathUtils.DEG2RAD),
        ],
        [0, 1, 0],
      );
    case 'oboe':
      return hanging(30 * MathUtils.DEG2RAD);
    case 'clarinet':
      return hanging(25 * MathUtils.DEG2RAD);
    case 'bassoon':
      return toQuat(
        new Quaternion()
          .setFromAxisAngle(new Vector3(0, 0, 1), 35 * MathUtils.DEG2RAD)
          .multiply(
            new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -8 * MathUtils.DEG2RAD),
          ),
      );
    default: {
      const unhandled: never = id;
      throw new Error(`The woodwind "${String(unhandled)}" is not known.`);
    }
  }
}

const WOODWIND_PARTS = {
  flute: fluteParts,
  oboe: oboeParts,
  clarinet: clarinetParts,
  bassoon: bassoonParts,
} as const satisfies Readonly<Record<WoodwindId, (piece: PieceBuilder) => void>>;

const WOODWIND_SPACE = {
  flute: (piece) => fluteSpace(piece, WOODWINDS.flute.length),
  oboe: (piece) => oboeSpace(piece, WOODWINDS.oboe.length),
  clarinet: (piece) => clarinetSpace(piece, WOODWINDS.clarinet.length),
  bassoon: (piece) => bassoonSpace(piece, WOODWINDS.bassoon.length, BASSOON_SPACE_REED),
} as const satisfies Readonly<Record<WoodwindId, (piece: PieceBuilder) => void>>;

/**
 * Builds a woodwind with the mouthpiece at the origin, scaled toward the mouthpiece so it stays at
 * the mouth (design 4.6, 4.7).
 */
export function buildWoodwind(id: WoodwindId, scale = 1): InstrumentModel {
  const w = WOODWINDS[id];
  const piece = new PieceBuilder(scale);
  WOODWIND_PARTS[id](piece);
  WOODWIND_SPACE[id](piece);
  const instrument = piece.build('instrument', hold('mouth', [0, 0, 0], woodwindRotation(id)));
  // The palms hold the tube from below, on the side away from the keys. The bassoon tube runs
  // along +y, and the palms hold its wing joint from the side of the player.
  const palm = (along: number): Vec3 => {
    const at: Vec3 =
      id === 'bassoon'
        ? [-BASSOON_REED[0], along - BASSOON_REED[1], 0.065 + 0.03 - BASSOON_REED[2]]
        : [along, -0.025, 0];
    return [at[0] * scale, at[1] * scale, at[2] * scale];
  };
  const grips = {
    palmL: { bone: 'instrument', at: palm(w.palmL) },
    palmR: { bone: 'instrument', at: palm(w.palmR) },
    mouth: { bone: 'instrument', at: [0, 0, 0] },
    chin: null,
  } as const;
  return {
    id,
    parent: 'chest',
    pieces: [instrument],
    grips: id === 'bassoon' ? { ...grips, ...bassoonTubes(scale) } : grips,
    targets: [],
    size: pieceSize(instrument),
  };
}
