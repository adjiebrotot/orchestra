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
   * The part of its height that the shell keeps at its first end and at its second end, from 0 to
   * 1. A value below 1 gives the outline of a leaf, and 1 gives a straight end. A pair such as
   * [1, 0.04] gives a blade: the full height at the low end and a point at the high end.
   */
  readonly tip: readonly [number, number];
  /** The exponent of the outline at the ends. A value below 1 gives rounder ends. */
  readonly tipPower: number;
  /**
   * The skew of the outline along the shell. 0 puts the widest part in the middle. A value above 0
   * moves it toward the second end, so that end is broad and the first end is tapered. A value
   * below 0 does the opposite.
   */
  readonly skew: number;
  /** The place of each narrow end across the shell, from 0 at the foot to 1 at the top. */
  readonly anchor: number;
  /**
   * The exponent of the climb of the foot and of the top edge along the shell. 1 is a line. A
   * value above 1 keeps the shell low for a long way and then lifts it fast.
   */
  readonly sweep: number;
}

/** The layers of the shells, from the stage up (design 4.5, wood hall). */
export type ShellLayer = 'front' | 'ribbon' | 'wing' | 'canopy';

/** The edge of a shell that holds a cove lamp: the foot (across 0), the top (across 1), or none. */
export type CoveSide = 'foot' | 'top' | 'none';

export interface PlacedShell {
  readonly layer: ShellLayer;
  readonly spec: ShellSpec;
}

/** The edge of each layer that holds a cove lamp. */
export const COVE_SIDES: Readonly<Record<ShellLayer, CoveSide>> = {
  front: 'foot',
  ribbon: 'top',
  wing: 'foot',
  canopy: 'foot',
};

/** The height of the foot of a terrace front: the hull floats above the floor. */
const HULL_FOOT = 0.065;

/**
 * The wall of slats under the foot of a terrace front (design 4.5, wood hall): it goes from below
 * the floor of the hall up to a little above the foot. The wall stands a little behind the foot,
 * so the foot shows a lit lower edge and a lit slat wall below it.
 */
export const WOOD_PLINTH = {
  /** The height of its bottom and of its top, in hall units. */
  bottom: -0.07,
  top: HULL_FOOT + 0.01,
  /** The plan scale that it stands behind the foot. */
  setBack: 0.018,
  /** The light share of the wall. The shells do not shade it. */
  share: 0.3,
} as const;

type ShellPart = Partial<ShellSpec> & Pick<ShellSpec, 'reach' | 'top'>;

/** Gives a shell around `center`, `width` wide, both in degrees. */
function shellAt(center: number, width: number, base: ShellSpec, part: ShellPart): ShellSpec {
  return { ...base, ...part, span: [center - width / 2, center + width / 2] };
}

const FRONT: ShellSpec = {
  span: [0, 0],
  reach: [1.055, 1.055],
  foot: [HULL_FOOT, HULL_FOOT],
  top: [0.16, 0.16],
  crown: -0.008,
  lean: [0.05, 0.12],
  bow: -0.06,
  arch: 0,
  rake: [-2, 2],
  curl: 0.12,
  tip: [1, 1],
  tipPower: 1,
  skew: 0,
  anchor: 0,
  sweep: 1,
};

/**
 * The fronts of the seat terraces around the room: low hulls that float above the floor, bulge
 * into the room, and lean away from it. The first pair wraps the back corners of the stage. The
 * rim of a hull rises from a low end to a high end, and the high end leads its foot, so it is a
 * point. Each second front stands behind its neighbors, so the ends overlap. Each front stands at
 * a plan scale of 1.04 or more, so no front is in the camera room.
 */
const FRONTS: readonly ShellSpec[] = [
  shellAt(-55, 42, FRONT, {
    reach: [1.06, 1.04],
    top: [0.26, 0.1],
    lean: [0.09, 0.03],
    rake: [-5, 1],
    curl: 0.02,
    bow: -0.035,
  }),
  shellAt(55, 42, FRONT, {
    reach: [1.04, 1.06],
    top: [0.1, 0.26],
    lean: [0.03, 0.09],
    rake: [-1, 5],
    curl: 0.02,
    bow: -0.035,
  }),
  shellAt(-98, 40, FRONT, {
    reach: [1.1, 1.09],
    top: [0.3, 0.22],
    lean: [0.12, 0.03],
    rake: [-7, 1],
    curl: 0.06,
  }),
  shellAt(98, 40, FRONT, {
    reach: [1.09, 1.1],
    top: [0.22, 0.3],
    lean: [0.03, 0.12],
    rake: [-1, 7],
    curl: 0.06,
  }),
  shellAt(-137, 40, FRONT, { reach: [1.06, 1.06], top: [0.2, 0.25], curl: 0.08, rake: [-1, 6] }),
  shellAt(138, 40, FRONT, { reach: [1.06, 1.06], top: [0.25, 0.2], curl: 0.08, rake: [-6, 1] }),
  shellAt(-168, 36, FRONT, { reach: [1.1, 1.11], top: [0.3, 0.26], curl: 0.07, rake: [-6, 1] }),
  shellAt(169, 36, FRONT, { reach: [1.11, 1.1], top: [0.26, 0.3], curl: 0.07, rake: [-1, 6] }),
];

/** How far the terrace of a front goes back from its top edge, as a plan scale. */
export const TERRACE_DEPTH = 0.3;

/** The base of a ribbon: straight, with no twist, and with the same plan scale along its length. */
const RIBBON: ShellSpec = {
  span: [0, 0],
  reach: [1.5, 1.5],
  foot: [0, 0],
  top: [0.3, 0.3],
  crown: 0,
  lean: [0, 0],
  bow: 0,
  arch: 0,
  rake: [0, 0],
  curl: 0,
  tip: [1, 1],
  tipPower: 1,
  skew: 0,
  anchor: 0,
  sweep: 1,
};

/** Gives the mirror image of a shell on the other side of the stage axis. */
function mirrored(spec: ShellSpec): ShellSpec {
  return {
    ...spec,
    span: [-spec.span[0], -spec.span[1]],
    rake: [-spec.rake[0], -spec.rake[1]],
  };
}

/**
 * Half of the back wall in front of the organ. The wall stands right behind the top tier. Its foot
 * is on the floor, and its top edge is a wave: low at the foot of the organ, and rising toward the
 * side. The plan of the wall sweeps back as it rises, so its outer end stands where the side wall
 * starts. The top climbs late (`sweep`).
 */
const VALLEY: ShellSpec = {
  ...RIBBON,
  span: [0, 40],
  reach: [1.215, 1.28],
  foot: [0, 0],
  top: [0.15, 0.46],
  sweep: 1.6,
};

/**
 * The side wall: the first wall at each side. It starts at the outer end of the back wall, at the
 * same plan scale and the same height, so the two walls make one surface. The top edge of the back
 * wall thus runs on as the top edge of the side wall, and it rises on toward the side.
 */
const SIDE_WALL: ShellSpec = {
  ...RIBBON,
  span: [40, 112],
  reach: [1.3475, 1.6175],
  foot: [0, 0],
  top: [0.46, 0.6],
  curl: -0.0675,
  sweep: 0.8,
};

/**
 * The wings: two walls at each side of the stage that stand behind the side wall, one over the
 * other. Each wall rises outward toward the side wall of the room, and has its foot at the top
 * edge of the wall below it, so only a narrow step shows between two walls. Each wall has a cove
 * lamp at its foot. The top edges stand in the band that the views show, so each view shows the
 * walls as layers. Each wall stands at a plan scale of 1.4 or more, so no wing is in the camera
 * room.
 */
const WINGS: readonly ShellSpec[] = [
  {
    ...RIBBON,
    span: [38, 112],
    reach: [1.4075, 1.6775],
    foot: [0.46, 0.6],
    top: [0.6, 0.72],
    curl: -0.0675,
    sweep: 0.8,
  },
  {
    ...RIBBON,
    span: [36, 112],
    reach: [1.4675, 1.7375],
    foot: [0.6, 0.72],
    top: [0.72, 0.9],
    curl: -0.0675,
    sweep: 0.8,
  },
];

const BACK_WALL: readonly ShellSpec[] = [VALLEY, SIDE_WALL, mirrored(VALLEY), mirrored(SIDE_WALL)];

/** The base of a leaf of the canopy: a broad shell with a round end and a hollow face. */
const LEAF: ShellSpec = {
  ...RIBBON,
  arch: -0.015,
  tip: [0.08, 0.08],
  tipPower: 0.7,
  anchor: 0.5,
};

/**
 * The leaves of the canopy: five leaves that hang over the stage at different heights and overlap.
 * A leaf leans over the tiers. Its foot is the low back edge, and its top edge is high and near
 * the stage, so each camera sees its underside. Each leaf stands at a plan scale of 1.245 or more,
 * so the leaves stay outside the camera room.
 */
const LEAVES: readonly ShellSpec[] = [
  {
    ...LEAF,
    skew: 0.6,
    span: [-24, 22],
    reach: [1.38, 1.38],
    foot: [0.45, 0.43],
    top: [0.66, 0.62],
    lean: [-0.33, -0.33],
  },
  {
    ...LEAF,
    skew: -0.6,
    span: [-42, -6],
    reach: [1.34, 1.31],
    foot: [0.41, 0.33],
    top: [0.57, 0.47],
    lean: [-0.28, -0.26],
  },
  {
    ...LEAF,
    skew: 0.6,
    span: [5, 42],
    reach: [1.3, 1.34],
    foot: [0.34, 0.43],
    top: [0.49, 0.6],
    lean: [-0.25, -0.28],
  },
  {
    ...LEAF,
    skew: -0.6,
    span: [-34, -13],
    reach: [1.26, 1.25],
    foot: [0.23, 0.29],
    top: [0.34, 0.42],
    lean: [-0.16, -0.16],
  },
  {
    ...LEAF,
    skew: 0.6,
    span: [13, 34],
    reach: [1.245, 1.26],
    foot: [0.28, 0.25],
    top: [0.4, 0.36],
    lean: [-0.15, -0.15],
  },
];

/**
 * How far the canopy stands above its drawn height, in hall units. The leaves make a ceiling over
 * the room, so no frame of the app view or of the default view shows one.
 */
const CANOPY_LIFT = 0.45;

/** The shells of the wood hall, in the order of the layers. */
export const WOOD_SHELLS: readonly PlacedShell[] = [
  ...FRONTS.map((spec): PlacedShell => ({ layer: 'front', spec })),
  ...BACK_WALL.map((spec): PlacedShell => ({ layer: 'ribbon', spec })),
  ...[...WINGS, ...WINGS.map(mirrored)].map((spec): PlacedShell => ({ layer: 'wing', spec })),
  ...LEAVES.map((spec): PlacedShell => ({
    layer: 'canopy',
    spec: {
      ...spec,
      foot: [spec.foot[0] + CANOPY_LIFT, spec.foot[1] + CANOPY_LIFT],
      top: [spec.top[0] + CANOPY_LIFT, spec.top[1] + CANOPY_LIFT],
    },
  })),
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
export const DOWNLIGHT_LAYERS: readonly ShellLayer[] = ['canopy'];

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

/** The count of cells along a plinth. */
const PLINTH_COLUMNS = 24;

/** The wanted distance between two points of the grid of a shell, in meters. */
const GRID_STEP = 0.45;

const GRID_LIMITS = { columns: [12, 64], rows: [8, 24] } as const;

function blend(pair: readonly [number, number], s: number): number {
  return pair[0] + (pair[1] - pair[0]) * s;
}

/** Gives the height of the top edge of a shell at `s`, in hall units. */
export function shellTop(spec: ShellSpec, s: number): number {
  return blend(spec.top, s ** spec.sweep) + spec.crown * 4 * s * (1 - s);
}

/** Gives the surface of a shell in meters, with `unit` in meters. */
export function shellSurface(spec: ShellSpec, unit: number): SurfacePoint {
  return (s, t) => {
    const end = blend(spec.tip, s);
    const along = spec.skew >= 0 ? s ** (1 + spec.skew) : 1 - (1 - s) ** (1 - spec.skew);
    const keep = end + (1 - end) * Math.sin(Math.PI * along) ** spec.tipPower;
    const across = spec.anchor + (t - spec.anchor) * keep;
    const bulge = Math.sin(Math.PI * across);
    const angle = (blend(spec.span, s) + blend(spec.rake, s) * across) * MathUtils.DEG2RAD;
    const scale =
      blend(spec.reach, s) +
      blend(spec.lean, s) * across +
      spec.bow * bulge +
      spec.curl * (2 * s - 1) ** 2;
    const foot = blend(spec.foot, s ** spec.sweep);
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

/** Gives the wall of slats under the foot of a terrace front, with `stageSide` in meters. */
export function plinthGrid(spec: ShellSpec, stageSide: number): SurfaceGrid {
  const unit = woodHallUnit(stageSide);
  const plinth = WOOD_PLINTH;
  return loftSurface(
    (s, t) => {
      const [x, z] = planPoint(
        blend(spec.span, s) * MathUtils.DEG2RAD,
        blend(spec.reach, s) + spec.curl * (2 * s - 1) ** 2 + plinth.setBack,
      );
      return [x * unit, (plinth.bottom + (plinth.top - plinth.bottom) * t) * unit, z * unit];
    },
    PLINTH_COLUMNS,
    1,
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
