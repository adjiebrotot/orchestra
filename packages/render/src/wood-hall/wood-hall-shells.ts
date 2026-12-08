import { MathUtils } from 'three';

import type { Vec3 } from '@pawchestra/core/models/tuples.ts';
import { loftSurface } from './wood-hall-loft.ts';
import type { SurfaceGrid, SurfacePoint } from './wood-hall-loft.ts';
import { WOOD_ROOM, planPoint, woodHallUnit } from './wood-hall-room.ts';

/**
 * One curved wood shell of the wood hall (design 4.5, wood hall). An angle is in degrees around
 * the middle of the plan, from the stage end toward +x. A plan scale is a factor of the plan
 * (`planPoint()`): 1 is the wall of the camera room, so each scale of a shell is more than 1 below
 * `WOOD_ROOM.top`. A height is in hall units above the stage top. A pair gives the value at the
 * first end and at the second end of the shell.
 */
export interface ShellSpec {
  readonly span: readonly [number, number];
  /** The plan scale of the foot. */
  readonly reach: readonly [number, number];
  readonly foot: readonly [number, number];
  readonly top: readonly [number, number];
  /**
   * The rise of the middle of the top edge above the line between its ends. A value below 0 gives
   * a rim that hangs between two high ends.
   */
  readonly crown: number;
  /** The plan scale that the top edge adds to the foot. Two different values twist the shell. */
  readonly lean: readonly [number, number];
  /** The bulge of the middle of the section away from the room, as a plan scale. */
  readonly bow: number;
  /** The rise of the middle of the section, in hall units. */
  readonly arch: number;
  /**
   * How far each end of the top edge leads its foot around the room, in degrees. Two values of
   * opposite sign make the top edge longer than the foot, so each end is a point.
   */
  readonly rake: readonly [number, number];
  /**
   * The plan scale that each end adds. The middle of the shell then bulges into the room, and each
   * end goes behind the next shell.
   */
  readonly curl: number;
  /**
   * The part of its height that the shell keeps at each end, from 0 to 1. A value below 1 gives
   * the outline of a petal, and 1 gives straight ends.
   */
  readonly tip: number;
  /** The place of each narrow end across the shell, from 0 at the foot to 1 at the top. */
  readonly anchor: number;
}

/** The layers of the shells, from the stage up (design 4.5, wood hall). */
export type ShellLayer = 'front' | 'sail' | 'crown' | 'petal';

/** The edge of a shell that holds a cove lamp: the foot (across 0), the top (across 1), or none. */
export type CoveSide = 'foot' | 'top' | 'none';

export interface PlacedShell {
  readonly layer: ShellLayer;
  readonly spec: ShellSpec;
}

/** The edge of each layer that holds a cove lamp. */
export const COVE_SIDES: Readonly<Record<ShellLayer, CoveSide>> = {
  front: 'top',
  sail: 'foot',
  crown: 'foot',
  petal: 'foot',
};

/**
 * Below the floor, so that the foot of a terrace front meets the stage and the floor with no gap.
 */
const GROUND = -0.07;

type ShellPart = Partial<ShellSpec> & Pick<ShellSpec, 'reach' | 'top'>;

/** Gives a shell around `center`, `width` wide, both in degrees. */
function shellAt(center: number, width: number, base: ShellSpec, part: ShellPart): ShellSpec {
  return { ...base, ...part, span: [center - width / 2, center + width / 2] };
}

const FRONT: ShellSpec = {
  span: [0, 0],
  reach: [1.055, 1.055],
  foot: [GROUND, GROUND],
  top: [0.16, 0.16],
  crown: -0.008,
  lean: [0.05, 0.12],
  bow: -0.055,
  arch: 0,
  rake: [-2, 2],
  curl: 0.12,
  tip: 1,
  anchor: 0,
};

/**
 * The fronts of the seat terraces around the room: low hulls that bulge into the room and lean
 * away from it. The rim of a hull rises from a low end to a high end, and the high end leads its
 * foot, so it is a point. Each second front stands behind its neighbors, so the ends overlap.
 */
const FRONTS: readonly ShellSpec[] = [
  shellAt(-68, 42, FRONT, {
    reach: [1.06, 1.07],
    top: [0.25, 0.12],
    lean: [0.15, 0.03],
    rake: [-7, 1],
  }),
  shellAt(69, 42, FRONT, {
    reach: [1.07, 1.06],
    top: [0.13, 0.26],
    lean: [0.03, 0.15],
    rake: [-1, 7],
  }),
  shellAt(-103, 40, FRONT, {
    reach: [1.12, 1.11],
    top: [0.3, 0.16],
    lean: [0.16, 0.04],
    rake: [-7, 1],
  }),
  shellAt(104, 40, FRONT, {
    reach: [1.11, 1.12],
    top: [0.17, 0.31],
    lean: [0.04, 0.16],
    rake: [-1, 7],
  }),
  shellAt(-137, 40, FRONT, { reach: [1.06, 1.06], top: [0.12, 0.22], curl: 0.08, rake: [-1, 6] }),
  shellAt(138, 40, FRONT, { reach: [1.06, 1.06], top: [0.23, 0.12], curl: 0.08, rake: [-6, 1] }),
  shellAt(-168, 36, FRONT, { reach: [1.1, 1.11], top: [0.26, 0.15], curl: 0.07, rake: [-6, 1] }),
  shellAt(169, 36, FRONT, { reach: [1.11, 1.1], top: [0.14, 0.27], curl: 0.07, rake: [-1, 6] }),
];

/** How far the terrace of a front goes back from its top edge, as a plan scale. */
export const TERRACE_DEPTH = 0.2;

const SAIL: ShellSpec = {
  span: [0, 0],
  reach: [1.5, 1.5],
  foot: [0.3, 0.3],
  top: [0.95, 0.95],
  crown: 0.04,
  lean: [0, 0],
  bow: -0.09,
  arch: 0,
  rake: [0, 0],
  curl: 0.14,
  tip: 0.1,
  anchor: 0.2,
};

/** A smaller petal that hangs in front of the tall petals. */
const HANG: ShellSpec = { ...SAIL, bow: -0.05, tip: 0.06, anchor: 0.5 };

/**
 * The tall petals behind the terraces, in two rows. A petal of the back row stands behind the last
 * row of a terrace. A smaller petal of the front row hangs in front of the place where two petals
 * of the back row meet. The plaster wall shows between the narrow ends. The two petals nearest to
 * the stage axis leave a gap for the organ.
 */
const SAILS: readonly ShellSpec[] = [
  shellAt(-31, 32, SAIL, {
    reach: [1.52, 1.45],
    top: [1.02, 0.84],
    lean: [-0.1, 0.06],
    rake: [-8, 3],
    curl: 0.04,
  }),
  shellAt(32, 32, SAIL, {
    reach: [1.45, 1.52],
    top: [0.8, 1.06],
    lean: [0.06, -0.1],
    rake: [-3, 8],
    curl: 0.04,
  }),
  shellAt(-75, 38, SAIL, {
    reach: [1.5, 1.53],
    top: [0.86, 1.12],
    lean: [0.07, -0.12],
    rake: [4, 9],
  }),
  shellAt(77, 38, SAIL, {
    reach: [1.53, 1.5],
    top: [1.16, 0.9],
    lean: [-0.12, 0.07],
    rake: [-9, -4],
  }),
  shellAt(-120, 38, SAIL, {
    reach: [1.5, 1.52],
    top: [1.04, 0.82],
    lean: [-0.1, 0.06],
    rake: [-7, 2],
  }),
  shellAt(121, 38, SAIL, {
    reach: [1.52, 1.5],
    top: [0.86, 1.08],
    lean: [0.06, -0.1],
    rake: [-2, 7],
  }),
  shellAt(-161, 34, SAIL, {
    reach: [1.5, 1.5],
    top: [0.84, 1.0],
    lean: [0.05, -0.08],
    rake: [3, 6],
  }),
  shellAt(162, 34, SAIL, {
    reach: [1.5, 1.5],
    top: [1.02, 0.86],
    lean: [-0.08, 0.05],
    rake: [-6, -3],
  }),

  shellAt(-53, 28, HANG, {
    reach: [1.38, 1.36],
    foot: [0.5, 0.58],
    top: [0.86, 1.0],
    lean: [0.1, -0.08],
    rake: [6, 12],
  }),
  shellAt(55, 28, HANG, {
    reach: [1.36, 1.38],
    foot: [0.6, 0.52],
    top: [1.02, 0.88],
    lean: [-0.08, 0.1],
    rake: [-12, -6],
  }),
  shellAt(-97, 30, HANG, {
    reach: [1.37, 1.39],
    foot: [0.56, 0.48],
    top: [1.0, 0.84],
    lean: [-0.09, 0.09],
    rake: [-10, -3],
  }),
  shellAt(99, 30, HANG, {
    reach: [1.39, 1.37],
    foot: [0.5, 0.58],
    top: [0.86, 1.02],
    lean: [0.09, -0.09],
    rake: [3, 10],
  }),
  shellAt(-141, 28, HANG, {
    reach: [1.38, 1.38],
    foot: [0.48, 0.54],
    top: [0.84, 0.96],
    lean: [0.08, -0.07],
    rake: [4, 9],
  }),
  shellAt(142, 28, HANG, {
    reach: [1.38, 1.38],
    foot: [0.56, 0.5],
    top: [1.0, 0.86],
    lean: [-0.07, 0.08],
    rake: [-9, -4],
  }),
  shellAt(-12, 26, HANG, {
    reach: [1.42, 1.4],
    foot: [0.34, 0.42],
    top: [0.62, 0.84],
    lean: [0.05, -0.04],
    bow: -0.04,
    rake: [2, 8],
    curl: 0.03,
    anchor: 0.3,
  }),
  shellAt(11, 28, HANG, {
    reach: [1.36, 1.39],
    foot: [0.5, 0.4],
    top: [0.92, 0.7],
    lean: [-0.04, 0.05],
    bow: -0.04,
    rake: [-8, -2],
    curl: 0.03,
    anchor: 0.65,
  }),
  shellAt(180, 30, HANG, {
    reach: [1.37, 1.37],
    foot: [0.5, 0.52],
    top: [0.9, 0.96],
    lean: [0.06, -0.06],
    rake: [-4, 4],
  }),
];

const CROWN: ShellSpec = {
  span: [0, 0],
  reach: [1.5, 1.5],
  foot: [0.8, 0.8],
  top: [1.3, 1.3],
  crown: 0.04,
  lean: [-0.24, -0.24],
  bow: 0.05,
  arch: 0.04,
  rake: [0, 0],
  curl: 0.1,
  tip: 0.16,
  anchor: 0.5,
};

/**
 * The high petals that lean into the room above the sails. The first hangs above the organ and
 * hides the tops of the pipes.
 */
const CROWNS: readonly ShellSpec[] = [
  shellAt(1, 46, CROWN, {
    reach: [1.42, 1.44],
    foot: [0.94, 0.86],
    top: [1.3, 1.24],
    rake: [2, 6],
    tip: 0.3,
  }),
  shellAt(-44, 46, CROWN, {
    reach: [1.5, 1.52],
    foot: [0.76, 0.92],
    top: [1.36, 1.28],
    lean: [-0.3, -0.16],
    rake: [-9, -3],
  }),
  shellAt(46, 46, CROWN, {
    reach: [1.52, 1.5],
    foot: [0.94, 0.8],
    top: [1.26, 1.38],
    lean: [-0.16, -0.3],
    rake: [3, 9],
  }),
  shellAt(-92, 50, CROWN, {
    reach: [1.46, 1.48],
    foot: [0.9, 0.76],
    top: [1.28, 1.36],
    lean: [-0.18, -0.3],
    rake: [2, 8],
  }),
  shellAt(94, 50, CROWN, {
    reach: [1.48, 1.46],
    foot: [0.74, 0.9],
    top: [1.38, 1.26],
    lean: [-0.3, -0.18],
    rake: [-8, -2],
  }),
  shellAt(-140, 48, CROWN, {
    reach: [1.52, 1.5],
    foot: [0.76, 0.88],
    top: [1.32, 1.24],
    lean: [-0.28, -0.18],
    rake: [-7, -2],
  }),
  shellAt(141, 48, CROWN, {
    reach: [1.5, 1.52],
    foot: [0.9, 0.78],
    top: [1.22, 1.34],
    lean: [-0.18, -0.28],
    rake: [2, 7],
  }),
  shellAt(180, 42, CROWN, {
    reach: [1.45, 1.45],
    foot: [0.82, 0.86],
    top: [1.26, 1.3],
    rake: [-3, 5],
  }),
];

const PETAL: ShellSpec = {
  span: [0, 0],
  reach: [1.3, 1.3],
  foot: [1.14, 1.14],
  top: [1.44, 1.44],
  crown: 0,
  lean: [-0.95, -0.95],
  bow: 0,
  arch: 0.07,
  rake: [0, 0],
  curl: 0.06,
  tip: 0.3,
  anchor: 0.5,
};

/**
 * The petals of the ceiling. A petal goes from the wall to the middle of the room above
 * `WOOD_ROOM.top`, so its end near the middle is narrow. The plaster dome shows between them.
 */
const PETALS: readonly ShellSpec[] = [
  shellAt(1, 70, PETAL, { reach: [1.3, 1.3], top: [1.43, 1.45], rake: [4, 8] }),
  shellAt(-71, 74, PETAL, {
    reach: [1.34, 1.28],
    foot: [1.22, 1.28],
    top: [1.52, 1.5],
    rake: [-12, -8],
  }),
  shellAt(73, 75, PETAL, {
    reach: [1.28, 1.34],
    foot: [1.29, 1.22],
    top: [1.5, 1.53],
    rake: [8, 12],
  }),
  shellAt(-140, 64, PETAL, {
    reach: [1.3, 1.32],
    foot: [1.12, 1.16],
    top: [1.4, 1.44],
    rake: [6, 10],
  }),
  shellAt(142, 64, PETAL, {
    reach: [1.32, 1.3],
    foot: [1.16, 1.12],
    top: [1.44, 1.4],
    rake: [-10, -6],
  }),
  shellAt(182, 40, PETAL, {
    reach: [1.28, 1.28],
    foot: [1.26, 1.24],
    top: [1.56, 1.55],
    rake: [3, 7],
  }),
];

/** The shells of the wood hall, in the order of the layers. */
export const WOOD_SHELLS: readonly PlacedShell[] = [
  ...FRONTS.map((spec): PlacedShell => ({ layer: 'front', spec })),
  ...SAILS.map((spec): PlacedShell => ({ layer: 'sail', spec })),
  ...CROWNS.map((spec): PlacedShell => ({ layer: 'crown', spec })),
  ...PETALS.map((spec): PlacedShell => ({ layer: 'petal', spec })),
];

/**
 * Gives the distance of each point of a grid from the edge with the cove lamp, in meters, or
 * `undefined` for a shell with no lamp.
 */
export function coveDistances(grid: SurfaceGrid, side: CoveSide): Float32Array | undefined {
  if (side === 'none') {
    return undefined;
  }
  const width = grid.columns + 1;
  const total = grid.uvs[grid.rows * width * 2 + 1] ?? 0;
  const distances = new Float32Array(width * (grid.rows + 1));
  for (let k = 0; k < distances.length; k++) {
    const across = grid.uvs[k * 2 + 1] ?? 0;
    distances[k] = side === 'foot' ? across : total - across;
  }
  return distances;
}

/** The place of a downlight on a shell: a point of its grid and the normal there. */
export interface DownlightSpot {
  readonly center: Vec3;
  readonly normal: Vec3;
}

/** The layers that hold downlights. */
export const DOWNLIGHT_LAYERS: readonly ShellLayer[] = ['crown', 'petal'];

/**
 * Gives the places of the downlights of a shell: `lines` rows of points along its middle part,
 * each row `perLine` points. The points are on the grid, so a lamp sits on the wood.
 */
export function downlightSpots(grid: SurfaceGrid, lines: number, perLine: number): DownlightSpot[] {
  const width = grid.columns + 1;
  const spots: DownlightSpot[] = [];
  for (let line = 0; line < lines; line++) {
    const j = Math.round(grid.rows * (0.3 + (0.4 * (line + 0.5)) / lines));
    for (let k = 0; k < perLine; k++) {
      const i = Math.round(grid.columns * (0.2 + (0.6 * (k + 0.5)) / perLine));
      const index = j * width + i;
      spots.push({
        center: [
          grid.positions[index * 3] ?? 0,
          grid.positions[index * 3 + 1] ?? 0,
          grid.positions[index * 3 + 2] ?? 0,
        ],
        normal: [
          grid.normals[index * 3] ?? 0,
          grid.normals[index * 3 + 1] ?? 0,
          grid.normals[index * 3 + 2] ?? 0,
        ],
      });
    }
  }
  return spots;
}

/** The wanted distance between two points of the grid of a shell, in meters. */
const GRID_STEP = 0.45;

const GRID_LIMITS = { columns: [12, 64], rows: [8, 24] } as const;

function blend(pair: readonly [number, number], s: number): number {
  return pair[0] + (pair[1] - pair[0]) * s;
}

/** The exponent of the outline of a petal. A lower value gives rounder ends. */
const TIP_POWER = 1;

/** Gives the height of the top edge of a shell at `s`, in hall units. */
export function shellTop(spec: ShellSpec, s: number): number {
  return blend(spec.top, s) + spec.crown * 4 * s * (1 - s);
}

/** Gives the surface of a shell in meters, with `unit` in meters. */
export function shellSurface(spec: ShellSpec, unit: number): SurfacePoint {
  return (s, t) => {
    const keep = spec.tip + (1 - spec.tip) * Math.sin(Math.PI * s) ** TIP_POWER;
    const across = spec.anchor + (t - spec.anchor) * keep;
    const bulge = Math.sin(Math.PI * across);
    const angle = (blend(spec.span, s) + blend(spec.rake, s) * across) * MathUtils.DEG2RAD;
    const scale =
      blend(spec.reach, s) +
      blend(spec.lean, s) * across +
      spec.bow * bulge +
      spec.curl * (2 * s - 1) ** 2;
    const foot = blend(spec.foot, s);
    const [x, z] = planPoint(angle, scale);
    return [
      x * unit,
      (foot + (shellTop(spec, s) - foot) * across + spec.arch * bulge) * unit,
      z * unit,
    ];
  };
}

/** A point of the room that each shell turns its face to, in meters. */
export function roomHeart(unit: number): Vec3 {
  return [0, 0.25 * unit, WOOD_ROOM.centerZ * unit];
}

function clampCount(value: number, limits: readonly [number, number]): number {
  return Math.min(limits[1], Math.max(limits[0], Math.ceil(value)));
}

/** Gives the grid of a shell, with `stageSide` in meters. Its normals point into the room. */
export function shellGrid(spec: ShellSpec, stageSide: number): SurfaceGrid {
  const unit = woodHallUnit(stageSide);
  const surface = shellSurface(spec, unit);
  const [a, b, c, d] = [surface(0, 0.5), surface(1, 0.5), surface(0.5, 0), surface(0.5, 1)];
  // The chord is shorter than the arc, so the factor keeps the step of a long shell.
  const along = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 1.15;
  const across = Math.hypot(d[0] - c[0], d[1] - c[1], d[2] - c[2]);
  return loftSurface(
    surface,
    clampCount(along / GRID_STEP, GRID_LIMITS.columns),
    clampCount(across / GRID_STEP, GRID_LIMITS.rows),
    roomHeart(unit),
  );
}

/**
 * Gives the angle (in degrees) and the plan scale of the top edge of a shell with straight ends at
 * `s`, from 0 to 1.
 */
export function shellRim(spec: ShellSpec, s: number): readonly [angle: number, scale: number] {
  return [
    blend(spec.span, s) + blend(spec.rake, s),
    blend(spec.reach, s) + blend(spec.lean, s) + spec.curl * (2 * s - 1) ** 2,
  ];
}
