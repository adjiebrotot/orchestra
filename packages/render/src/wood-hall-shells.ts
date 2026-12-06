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
  /** The rise of the middle of the top edge above the line between its ends. */
  readonly crown: number;
  /** The plan scale that the top edge adds to the foot. Two different values twist the shell. */
  readonly lean: readonly [number, number];
  /** The bulge of the middle of the section away from the room, as a plan scale. */
  readonly bow: number;
  /** The rise of the middle of the section, in hall units. */
  readonly arch: number;
  /** How far the top edge leads the foot around the room, in degrees. */
  readonly rake: number;
  /**
   * The plan scale that each end adds. The middle of the shell then bulges into the room, and each
   * end goes behind the next shell.
   */
  readonly curl: number;
}

/** The layers of the shells, from the stage up (design 4.5, wood hall). */
export type ShellLayer = 'front' | 'sail' | 'crown' | 'petal';

export interface PlacedShell {
  readonly layer: ShellLayer;
  readonly spec: ShellSpec;
}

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
  reach: [1.05, 1.05],
  foot: [GROUND, GROUND],
  top: [0.16, 0.16],
  crown: 0.012,
  lean: [0.08, 0.08],
  bow: -0.018,
  arch: 0,
  rake: 0,
  curl: 0.1,
};

/**
 * The fronts of the seat terraces around the room: low shells that bulge into the room and lean
 * away from it, as a bowl. Each second front stands behind its neighbors, so the ends overlap.
 */
const FRONTS: readonly ShellSpec[] = [
  shellAt(0, 42, FRONT, { reach: [1.045, 1.045], top: [0.15, 0.18], lean: [0.07, 0.09] }),
  shellAt(-34, 38, FRONT, { reach: [1.1, 1.09], top: [0.2, 0.26], rake: -2 }),
  shellAt(35, 38, FRONT, { reach: [1.09, 1.105], top: [0.28, 0.21], rake: 2 }),
  shellAt(-68, 42, FRONT, { reach: [1.04, 1.05], top: [0.13, 0.19], lean: [0.06, 0.09] }),
  shellAt(69, 42, FRONT, { reach: [1.05, 1.04], top: [0.2, 0.14], lean: [0.09, 0.06] }),
  shellAt(-103, 40, FRONT, { reach: [1.1, 1.09], top: [0.22, 0.17], curl: 0.08 }),
  shellAt(104, 40, FRONT, { reach: [1.09, 1.1], top: [0.18, 0.24], curl: 0.08 }),
  shellAt(-137, 40, FRONT, { reach: [1.04, 1.04], top: [0.12, 0.16], curl: 0.07 }),
  shellAt(138, 40, FRONT, { reach: [1.04, 1.04], top: [0.17, 0.12], curl: 0.07 }),
  shellAt(-168, 36, FRONT, { reach: [1.08, 1.09], top: [0.2, 0.16], curl: 0.06 }),
  shellAt(169, 36, FRONT, { reach: [1.09, 1.08], top: [0.15, 0.21], curl: 0.06 }),
];

/** How far the terrace of a front goes back from its top edge, as a plan scale. */
export const TERRACE_DEPTH = 0.2;

const SAIL: ShellSpec = {
  span: [0, 0],
  reach: [1.4, 1.4],
  foot: [0.1, 0.1],
  top: [0.7, 0.7],
  crown: 0.05,
  lean: [0, 0],
  bow: -0.02,
  arch: 0,
  rake: 0,
  curl: 0.13,
};

/**
 * The tall shells behind the terraces. Their feet stand behind the last row of each terrace, and
 * the two shells nearest to the stage axis leave a gap for the organ.
 */
const SAILS: readonly ShellSpec[] = [
  shellAt(-25, 38, SAIL, { reach: [1.4, 1.38], top: [0.86, 0.56], lean: [-0.04, 0.03], rake: -5 }),
  shellAt(26, 38, SAIL, { reach: [1.38, 1.41], top: [0.6, 0.95], lean: [0.03, -0.05], rake: 5 }),
  shellAt(-60, 42, SAIL, { reach: [1.46, 1.44], top: [0.6, 1.02], lean: [0.03, -0.05], rake: 6 }),
  shellAt(62, 42, SAIL, { reach: [1.44, 1.47], top: [1.08, 0.66], lean: [-0.06, 0.03], rake: -6 }),
  shellAt(-98, 46, SAIL, { reach: [1.38, 1.4], top: [0.92, 0.58], lean: [-0.04, 0.03], rake: -5 }),
  shellAt(99, 46, SAIL, { reach: [1.4, 1.38], top: [0.62, 0.98], lean: [0.03, -0.04], rake: 5 }),
  shellAt(-138, 44, SAIL, { reach: [1.45, 1.46], top: [0.56, 0.9], lean: [0.02, -0.03], rake: 4 }),
  shellAt(139, 44, SAIL, { reach: [1.46, 1.45], top: [0.94, 0.6], lean: [-0.03, 0.02], rake: -4 }),
  shellAt(-170, 36, SAIL, { reach: [1.38, 1.39], top: [0.84, 0.6], rake: -3 }),
  shellAt(171, 36, SAIL, { reach: [1.39, 1.38], top: [0.58, 0.8], rake: 3 }),
];

const CROWN: ShellSpec = {
  span: [0, 0],
  reach: [1.5, 1.5],
  foot: [0.8, 0.8],
  top: [1.3, 1.3],
  crown: 0.04,
  lean: [-0.2, -0.2],
  bow: 0.03,
  arch: 0.03,
  rake: 0,
  curl: 0.1,
};

/**
 * The high shells that lean into the room above the sails. The first hangs above the organ and
 * hides the tops of the pipes.
 */
const CROWNS: readonly ShellSpec[] = [
  shellAt(1, 48, CROWN, { reach: [1.4, 1.42], foot: [0.92, 0.84], top: [1.3, 1.24], rake: 4 }),
  shellAt(-44, 50, CROWN, { reach: [1.5, 1.52], foot: [0.74, 0.9], top: [1.34, 1.28], rake: -6 }),
  shellAt(46, 50, CROWN, { reach: [1.52, 1.5], foot: [0.92, 0.78], top: [1.26, 1.36], rake: 6 }),
  shellAt(-92, 54, CROWN, { reach: [1.44, 1.46], foot: [0.86, 0.72], top: [1.28, 1.34], rake: 5 }),
  shellAt(94, 54, CROWN, { reach: [1.46, 1.44], foot: [0.7, 0.88], top: [1.36, 1.26], rake: -5 }),
  shellAt(-140, 52, CROWN, { reach: [1.52, 1.5], foot: [0.72, 0.84], top: [1.3, 1.24], rake: -4 }),
  shellAt(141, 52, CROWN, { reach: [1.5, 1.52], foot: [0.86, 0.74], top: [1.22, 1.32], rake: 4 }),
  shellAt(180, 44, CROWN, { reach: [1.43, 1.43], foot: [0.8, 0.82], top: [1.26, 1.28], rake: 3 }),
];

const PETAL: ShellSpec = {
  span: [0, 0],
  reach: [1.3, 1.3],
  foot: [1.14, 1.14],
  top: [1.44, 1.44],
  crown: 0,
  lean: [-0.95, -0.95],
  bow: 0,
  arch: 0.05,
  rake: 0,
  curl: 0.06,
};

/**
 * The petals of the ceiling. A petal goes from the wall to the middle of the room above
 * `WOOD_ROOM.top`, so its end near the middle is narrow.
 */
const PETALS: readonly ShellSpec[] = [
  shellAt(1, 78, PETAL, { reach: [1.3, 1.3], top: [1.43, 1.45], rake: 6 }),
  shellAt(-71, 82, PETAL, { reach: [1.34, 1.28], foot: [1.22, 1.28], top: [1.52, 1.5], rake: -10 }),
  shellAt(73, 83, PETAL, { reach: [1.28, 1.34], foot: [1.29, 1.22], top: [1.5, 1.53], rake: 10 }),
  shellAt(-140, 72, PETAL, { reach: [1.3, 1.32], foot: [1.12, 1.16], top: [1.4, 1.44], rake: 8 }),
  shellAt(142, 72, PETAL, { reach: [1.32, 1.3], foot: [1.16, 1.12], top: [1.44, 1.4], rake: -8 }),
  shellAt(182, 44, PETAL, { reach: [1.28, 1.28], foot: [1.26, 1.24], top: [1.56, 1.55], rake: 5 }),
];

/** The shells of the wood hall, in the order of the layers. */
export const WOOD_SHELLS: readonly PlacedShell[] = [
  ...FRONTS.map((spec): PlacedShell => ({ layer: 'front', spec })),
  ...SAILS.map((spec): PlacedShell => ({ layer: 'sail', spec })),
  ...CROWNS.map((spec): PlacedShell => ({ layer: 'crown', spec })),
  ...PETALS.map((spec): PlacedShell => ({ layer: 'petal', spec })),
];

/** The wanted distance between two points of the grid of a shell, in meters. */
const GRID_STEP = 0.55;

const GRID_LIMITS = { columns: [10, 56], rows: [6, 20] } as const;

function blend(pair: readonly [number, number], s: number): number {
  return pair[0] + (pair[1] - pair[0]) * s;
}

/** Gives the surface of a shell in meters, with `unit` in meters. */
export function shellSurface(spec: ShellSpec, unit: number): SurfacePoint {
  return (s, t) => {
    const bulge = Math.sin(Math.PI * t);
    const angle = (blend(spec.span, s) + spec.rake * t) * MathUtils.DEG2RAD;
    const scale =
      blend(spec.reach, s) +
      blend(spec.lean, s) * t +
      spec.bow * bulge +
      spec.curl * (2 * s - 1) ** 2;
    const foot = blend(spec.foot, s);
    const top = blend(spec.top, s) + spec.crown * 4 * s * (1 - s);
    const [x, z] = planPoint(angle, scale);
    return [x * unit, (foot + (top - foot) * t + spec.arch * bulge) * unit, z * unit];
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
 * Gives the angle (in degrees) and the plan scale of the top edge of a shell at `s`, from 0 to 1.
 */
export function shellRim(spec: ShellSpec, s: number): readonly [angle: number, scale: number] {
  return [
    blend(spec.span, s) + spec.rake,
    blend(spec.reach, s) + blend(spec.lean, s) + spec.curl * (2 * s - 1) ** 2,
  ];
}
